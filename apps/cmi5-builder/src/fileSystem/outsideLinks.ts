import { constants } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { FolderStruct } from '@rapid-cmi5/cmi5-build-common';
import { contains, getNodeId } from './fileSystem';

/**
 * Keeps the links of a course that lead outside its folder, and which of them the
 * course needs. The files are named by their path inside the course folder.
 */
export class OutsideLinks {
  private readonly links = new Set<string>();
  private readonly needed = new Set<string>();

  constructor(private readonly inputPath: string) {}

  add(entryPath: string) {
    const entry = path.relative(this.inputPath, entryPath);
    this.links.add(entry.split(path.sep).join('/'));
  }

  /** Returns the link that a file is or lies behind. */
  find(file: string): string | undefined {
    const name = path.posix.normalize(file);
    return [...this.links].find((link) => `${name}/`.startsWith(`${link}/`));
  }

  /** Marks the link of a file as needed. Returns false for a file without one. */
  need(file: string): boolean {
    const link = this.find(file);
    if (link !== undefined) this.needed.add(path.join(this.inputPath, link));
    return link !== undefined;
  }

  /** Does the same for a path that can also lead outside without a link. */
  async needPath(file: string): Promise<boolean> {
    if (this.need(file)) return true;
    const place = path.resolve(this.inputPath, file);
    const isInside = await fs.realpath(place).then(
      async (target) => contains(await fs.realpath(this.inputPath), target),
      () => contains(path.resolve(this.inputPath), place),
    );
    if (!isInside) this.needed.add(place);
    return !isInside;
  }

  /**
   * Reads a needed file, only to find the other links that the course needs. The
   * build stops after that, so the text is never used for anything else.
   */
  async read(file: string): Promise<string | undefined> {
    // A named pipe would keep the build waiting. Windows does not have this flag.
    const flags = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);
    let opened: fs.FileHandle | undefined;
    try {
      opened = await fs.open(path.join(this.inputPath, file), flags);
      if (!(await opened.stat()).isFile()) return undefined;
      return await opened.readFile('utf8');
    } catch {
      return undefined;
    } finally {
      await opened?.close();
    }
  }

  listNeeded(): string[] {
    return [...this.needed];
  }

  listLinks(): string[] {
    return [...this.links].map((link) => path.join(this.inputPath, link));
  }
}

/** Throws one error that names every link that the courses need. */
export function stopForNeededLinks(...courses: OutsideLinks[]) {
  const needed = courses.flatMap((course) => course.listNeeded());
  if (needed.length === 0) return;
  throw new Error(
    'The build needs files that are outside the course folder:\n' +
      needed.map((place) => `- ${place}\n`).join('') +
      'Put a copy of each file or folder into the course folder and use the copy instead.',
  );
}

/** Stops for the links that the courses need, or names those that are left out. */
export function finishLinks(...courses: OutsideLinks[]) {
  stopForNeededLinks(...courses);
  for (const link of courses.flatMap((course) => course.listLinks()))
    console.warn(
      `The link "${link}" leads outside the course folder, so it was left out.`,
    );
}

/**
 * Lists the names behind a link without reading a file. A folder that cannot be
 * listed, or that holds one of the folders around it, counts as a file.
 */
export async function listNames(
  entryPath: string,
  around: string[],
): Promise<FolderStruct> {
  const node: FolderStruct = {
    id: getNodeId(entryPath),
    name: path.basename(entryPath),
    isBranch: false,
    isLink: true,
  };
  try {
    const target = await fs.realpath(entryPath);
    if (around.some((folder) => contains(target, folder))) return node;
    if (!(await fs.stat(target)).isDirectory()) return node;
    const children: FolderStruct[] = [];
    for (const name of await fs.readdir(target))
      children.push(
        await listNames(`${entryPath}/${name}`, [...around, target]),
      );
    return { ...node, isBranch: true, children };
  } catch {
    return node;
  }
}

/**
 * Returns a check for the entries of a course. It keeps the links that lead
 * outside the course folder and gives only the names behind them.
 */
export async function createCourseLinkCheck(
  inputPath: string,
  outside: OutsideLinks,
) {
  const root = await fs.realpath(inputPath);

  return async (entryPath: string): Promise<boolean | FolderStruct> => {
    if (!(await fs.lstat(entryPath)).isSymbolicLink()) return true;
    if (contains(root, await fs.realpath(entryPath))) return true;
    outside.add(entryPath);
    return listNames(entryPath, [root]);
  };
}
