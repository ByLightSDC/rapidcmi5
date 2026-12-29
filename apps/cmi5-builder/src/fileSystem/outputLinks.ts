import fs from 'fs/promises';
import path from 'path';
import { FolderStruct } from '@rapid-cmi5/cmi5-build-common';
import { contains } from './fileSystem';
import { listNames, OutsideLinks } from './outsideLinks';

/** Resolves the links of a path of which the last parts may not exist yet. */
async function resolveLinks(entryPath: string): Promise<string> {
  try {
    return await fs.realpath(entryPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = await resolveLinks(path.dirname(entryPath));
    const entry = path.join(parent, path.basename(entryPath));
    const stats = await fs.lstat(entry).catch(() => undefined);
    if (!stats?.isSymbolicLink()) return entry;
    // A new file at this path would be written to the place the link names.
    return resolveLinks(path.resolve(parent, await fs.readlink(entry)));
  }
}

/**
 * Throws for a link that leads outside the course folder when the output folder
 * lies in the course folder and holds the link, or when the course folder lies in
 * the output folder. Other links of the player are its own. Folders behind links
 * are searched too, because the package has their files. The blocks of the last
 * build are not searched, because a build removes them.
 */
export async function checkOutputFolder(outputPath: string, inputPath: string) {
  const root = await fs.realpath(inputPath);
  const output = await resolveLinks(outputPath);
  const outputInCourse = contains(root, output);
  // The path of the course can also lead through a link in the output folder.
  const courseInOutput =
    contains(output, root) || contains(outputPath, inputPath);
  if (!outputInCourse && !courseInOutput) return;

  const compiledCourse = path.join(output, 'compiled_course');
  const lastBuild = path.join(await resolveLinks(compiledCourse), 'blocks');
  const searched = new Set([lastBuild]);

  const search = async (folder: string): Promise<void> => {
    if (searched.has(folder)) return;
    searched.add(folder);
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const entryPath = path.join(folder, entry.name);
      if (entry.isDirectory()) await search(entryPath);
      if (!entry.isSymbolicLink() || entryPath === lastBuild) continue;

      const target = await resolveLinks(entryPath).catch((error) => {
        // A link that leads back to itself has no target.
        if (error.code === 'ELOOP') return entryPath;
        throw error;
      });
      if (!contains(root, target)) {
        throw new Error(
          `The link "${entryPath}" in the output folder leads outside the course folder. ` +
            'Remove the link or choose another output folder.',
        );
      }
      const stats = await fs.lstat(target).catch(() => undefined);
      if (stats?.isDirectory()) await search(target);
    }
  };
  const start = outputInCourse ? output : root;
  const stats = await fs.stat(start).catch(() => undefined);
  if (stats?.isDirectory()) await search(start);
}

/**
 * Returns a check for the entries of a course that has its RC5.yaml. It keeps the
 * links that lead outside the course folder and gives only the names behind them,
 * or nothing for a link in Assets. It throws for a link to a folder around the
 * output, which would be copied into itself, and for a link into the output, which
 * is removed before the course is copied.
 */
export async function createOutputLinkCheck(
  outputPath: string,
  inputPath: string,
  outside: OutsideLinks,
) {
  const root = await fs.realpath(inputPath);
  const compiledCourse = path.join(outputPath, 'compiled_course');
  const output = path.join(await resolveLinks(compiledCourse), 'blocks');

  return async (entryPath: string): Promise<boolean | FolderStruct> => {
    const parts = path.relative(inputPath, entryPath).split(path.sep);
    const asset = parts.includes('Assets');
    if (asset && parts.some((part) => part.startsWith('.'))) return false;
    if (!(await fs.lstat(entryPath)).isSymbolicLink()) return true;
    if (!asset) await fs.stat(entryPath);

    const target = await fs.realpath(entryPath);
    const inside = contains(root, target);
    if (asset && !inside) {
      outside.add(entryPath);
      return false;
    }
    if (
      asset &&
      path
        .relative(root, target)
        .split(path.sep)
        .some((part) => part.startsWith('.'))
    )
      return false;
    if (contains(target, output) || contains(output, target)) {
      throw new Error(
        `The link "${entryPath}" leads to the output of the build, which cannot be copied into itself. ` +
          'Remove the link or choose another output folder.',
      );
    }
    if (inside) return true;
    outside.add(entryPath);
    return listNames(entryPath, [root]);
  };
}
