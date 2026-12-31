import type { PromiseFsClient } from 'isomorphic-git';
import { repoNameInUseMessage } from '../course/messages';

/**
 * Some disks hold one entry for names that differ in case or in Unicode form.
 * Upper case also makes some other letters equal, such as "ß" and "ss", so a
 * name can be refused that the disk would keep apart.
 */
export const foldName = (name: string) =>
  name.normalize().toUpperCase().normalize();

/** The entry that has the name already, perhaps in another spelling. */
export function nameInUse(names: unknown[], name: string) {
  const wanted = foldName(name);
  return names.map(String).find((entry) => foldName(entry) === wanted);
}

/** Checks the actual names on disk, including files and empty folders. */
export function checkProjectName(names: unknown[], name: string) {
  if (!name || name === '.' || name === '..' || /[\\/]/.test(name))
    throw new Error('Choose a project folder name.');
  if (nameInUse(names, name) !== undefined)
    throw new Error(repoNameInUseMessage);
}

let reserving: Promise<void> = Promise.resolve();

/**
 * The writer lease excludes other tabs. Within the same writer, two pickers
 * can name the same parent through different handles. Only the listing and
 * mkdir need to wait for one another.
 */
export function reserveRoot(
  name: string,
  list: () => Promise<unknown[]>,
  make: () => Promise<unknown>,
) {
  const reservation = reserving.then(async () => {
    checkProjectName(await list(), name);
    await make();
  });
  reserving = Promise.allSettled([reservation]).then(() => undefined);
  return reservation;
}

/** Git asks for a recursive removal after a failed clone. Only the caller knows what it made. */
export function cloneFiles(fs: PromiseFsClient): PromiseFsClient {
  return {
    promises: new Proxy(fs.promises, {
      get(target, key) {
        if (key === 'rm')
          return async () => {
            throw new Error('The project creator handles cleanup.');
          };
        return Reflect.get(target, key);
      },
    }),
  };
}

/** The folder may still contain work after creation stopped. */
export class UnfinishedProjectError extends Error {
  constructor(
    readonly folderName: string,
    readonly cause: unknown,
  ) {
    const reason =
      cause &&
      typeof cause === 'object' &&
      'message' in cause &&
      typeof cause.message === 'string'
        ? cause.message
        : 'Could not finish the project.';
    super(
      `${reason} Check the folder "${folderName}" before trying again. It may contain unfinished files.`,
    );
    this.name = 'UnfinishedProjectError';
  }
}

interface Entry {
  dev?: number | bigint;
  ino?: number | bigint;
  birthtimeNs?: bigint;
  mtimeMs: number | bigint;
  size: number | bigint;
  isDirectory(): boolean;
  isFile(): boolean;
}

interface Disk {
  lstat(path: string): Promise<Entry>;
  readdir(path: string): Promise<unknown[]>;
  readFile(path: string): Promise<unknown>;
  mkdir(path: string): Promise<unknown>;
  unlink(path: string): Promise<unknown>;
  rmdir(path: string): Promise<unknown>;
}

const sameEntry = (then: Entry, now: Entry) =>
  !!then.ino &&
  then.ino === now.ino &&
  then.dev === now.dev &&
  then.birthtimeNs === now.birthtimeNs &&
  (then.isDirectory()
    ? now.isDirectory()
    : then.isFile() &&
      now.isFile() &&
      then.size === now.size &&
      then.mtimeMs === now.mtimeMs);

/**
 * A desktop or mounted filesystem can create a directory exclusively.
 * Keep the identities of the Git entries made before checkout. A failed
 * checkout may have left work files, so in that case keep the whole folder.
 */
export async function makeGitProject(
  disk: Disk,
  dir: string,
  gitdir: string,
  fs: PromiseFsClient,
  write: (files: PromiseFsClient) => Promise<void>,
) {
  const split = Math.max(dir.lastIndexOf('/'), dir.lastIndexOf('\\'));
  const name = dir.slice(split + 1);
  const parent = dir.slice(0, split);
  await reserveRoot(
    name,
    () => disk.readdir(parent),
    () => disk.mkdir(dir),
  );

  const made = new Map<string, Entry>();
  const contents = new Map<string, Uint8Array>();
  let checkout = false;
  const normal = (path: string) => path.replaceAll('\\', '/');
  const gitPath = normal(gitdir);
  const files = cloneFiles(fs);
  const promises = new Proxy(files.promises, {
    get(target, method) {
      const call = Reflect.get(target, method);
      if (method !== 'writeFile' && method !== 'mkdir' && method !== 'symlink')
        return call;
      return async (path: string, ...args: unknown[]) => {
        const file = normal(path);
        if (
          method === 'symlink' ||
          (file !== normal(dir) &&
            file !== gitPath &&
            !file.startsWith(gitPath + '/'))
        ) {
          checkout = true;
          contents.clear();
        }
        const result = await Reflect.apply(call, target, [path, ...args]);
        if (!checkout) {
          made.set(file, await disk.lstat(file));
          const data = args[0];
          if (method === 'writeFile') {
            if (typeof data === 'string')
              contents.set(file, new TextEncoder().encode(data));
            else if (ArrayBuffer.isView(data))
              contents.set(
                file,
                new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
              );
          }
        }
        return result;
      };
    },
  });

  try {
    made.set(normal(dir), await disk.lstat(dir));
    await write({ promises });
  } catch (error) {
    if (checkout || !made.size) throw new UnfinishedProjectError(name, error);
    try {
      // Check the whole tree before removing anything. Never descend into a
      // replacement directory or remove a file that another program added.
      for (const [path, entry] of made) {
        if (!sameEntry(entry, await disk.lstat(path)))
          throw new Error('Changed entry');
        if (entry.isDirectory()) {
          for (const child of await disk.readdir(path)) {
            if (!made.has(path + '/' + child)) throw new Error('Added entry');
          }
        } else {
          const expected = contents.get(path);
          const current = await disk.readFile(path);
          if (!expected || !ArrayBuffer.isView(current))
            throw new Error('Unknown content');
          const bytes = new Uint8Array(
            current.buffer,
            current.byteOffset,
            current.byteLength,
          );
          if (
            expected.length !== bytes.length ||
            !expected.every((byte, i) => byte === bytes[i])
          )
            throw new Error('Changed content');
        }
      }
      for (const [path, entry] of [...made].reverse()) {
        if (!sameEntry(entry, await disk.lstat(path)))
          throw new Error('Changed entry');
        if (entry.isDirectory()) await disk.rmdir(path);
        else await disk.unlink(path);
      }
    } catch {
      throw new UnfinishedProjectError(name, error);
    }
    throw error;
  }
}
