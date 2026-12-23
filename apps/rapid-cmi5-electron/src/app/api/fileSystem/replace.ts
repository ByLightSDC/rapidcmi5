import { createHash, randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { setTimeout as pause } from 'timers/promises';

// Every project file is written to a temporary file beside it, which is
// flushed, read back and then moved over it. The file itself is never cut
// short, so a crash or a full disk leaves its old bytes or its new ones. The
// methods of Node are looked up at each call, so that a test that replaces one
// is seen.

type FileHandle = fs.promises.FileHandle;

/** The end of a temporary file's name keeps two saves of one file apart. */
const temporaryName = /^\.rc5-tmp-.+-[0-9a-f]{16}$/s;

/**
 * The most of a file's own name that its temporary name repeats, in bytes. It
 * holds the name of a Git object, and leaves room for the rest of the name on
 * disks that allow 255 bytes.
 */
const repeatedBytes = 64;

/** How long the replaces of one call wait, in all, for a file that another program holds. */
const busyLimit = 5000;

/** The most files that are replaced at once, because Git asks for a whole checkout at once. */
const replacesAtOnce = 8;

const isWindows = process.platform === 'win32';

/** Another program, such as a virus scanner, can hold a file for a moment. */
const busyCodes = isWindows ? ['EBUSY', 'EPERM', 'EACCES'] : ['EBUSY'];

/**
 * What a disk without hard links answers. Some disks that a program provides
 * have no such call at all (ENOSYS), and Node reports the answer of Windows for
 * FAT disks as EISDIR.
 */
const noLinkCodes = ['EPERM', 'ENOTSUP', 'EXDEV', 'ENOSYS', 'EISDIR'];

/** What a disk answers that cannot flush a file or keep its permissions. */
const unsupportedCodes = ['EINVAL', 'ENOTSUP', 'ENOSYS'];

/** What a disk can lack. The files on it are saved all the same. */
export type DiskLimit = 'flush' | 'permissions';

export interface ReplaceOptions {
  /** Is told what the disk lacks, each time a save meets it. */
  onDiskLimit: (limit: DiskLimit) => void;
  /** The permissions of a new file, from which the system takes the ones it masks. */
  mode?: number;
  /**
   * Git writes a file it has made itself whatever is there by then, and
   * whether or not the file is marked as read-only.
   */
  forGit?: boolean;
  /**
   * Whether the file can be had again after a power cut, so that nothing waits
   * for the disk to store it.
   */
  isRestorable?: boolean;
  /** The time to wait that is left, shared by all replaces of one call. */
  busyTime?: BusyTime;
}

/** The time a call can still wait for files that other programs hold. */
export interface BusyTime {
  left: number;
}

export const createBusyTime = (): BusyTime => ({ left: busyLimit });

const codeOf = (error: unknown) =>
  (error as NodeJS.ErrnoException | null)?.code ?? '';

/**
 * A file that was not written. Its message and its advice are shown to the
 * author, so they never hold a path of the computer. The original error does.
 */
export class ReplaceError extends Error {
  override name = 'ReplaceError';
  readonly code: string;

  constructor(
    target: string,
    readonly original: unknown,
    /** What the author can do about it, as sentences, or nothing. */
    readonly advice = '',
  ) {
    const code = codeOf(original);
    super(
      [
        `Could not write "${path.basename(target)}"${code && ` (${code})`}.`,
        advice,
      ]
        .filter(Boolean)
        .join(' '),
    );
    this.code = code;
  }
}

/** What a look at the disk finds, or null when nothing is there. */
export async function ifThere<T>(look: Promise<T>): Promise<T | null> {
  try {
    return await look;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return null;
    throw error;
  }
}

/** What is at a path, a link itself included, or null when nothing is. */
export const lstatIfThere = (target: string) =>
  ifThere(fs.promises.lstat(target, { bigint: true }));

/** Whether a name is one that this file gives to temporary files. */
export const isTemporaryName = (name: string) => temporaryName.test(name);

function temporaryPath(target: string) {
  let repeated = '';
  for (const character of path.basename(target)) {
    if (Buffer.byteLength(repeated + character) > repeatedBytes) break;
    repeated += character;
  }
  return path.join(
    path.dirname(target),
    `.rc5-tmp-${repeated}-${randomBytes(8).toString('hex')}`,
  );
}

/** The temporary files that this process is writing now. */
const inUse = new Set<string>();

/**
 * Removes the temporary files that a process before this one left in a folder
 * and the folders in it. A file is removed only when its name is one of ours,
 * it is a file and not a link, and it is older than this process. What cannot
 * be read or removed stays, because it only takes up space.
 */
export async function removeLeftovers(folder: string): Promise<void> {
  try {
    const entries = await fs.promises.readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) await removeLeftovers(full);
      if (!entry.isFile() || !isTemporaryName(entry.name) || inUse.has(full))
        continue;
      const { mtimeMs } = await fs.promises.lstat(full);
      if (mtimeMs < performance.timeOrigin) await fs.promises.unlink(full);
    }
  } catch (error) {
    console.warn(`Could not clean up temporary files in ${folder}`, error);
  }
}

/** The bytes of a new file, and the check that the disk holds them. */
interface Content {
  write: (file: FileHandle) => Promise<void>;
  isIn: (file: FileHandle) => Promise<boolean>;
}

/** Reads an open file to its end in pieces, each of which is gone when the next one is asked for. */
async function* piecesOf(file: FileHandle) {
  const buffer = Buffer.allocUnsafe(64 * 1024);
  for (;;) {
    const { bytesRead } = await file.read(buffer);
    if (bytesRead === 0) return;
    yield buffer.subarray(0, bytesRead);
  }
}

function contentOfBytes(data: string | Uint8Array): Content {
  if (typeof data !== 'string' && !ArrayBuffer.isView(data))
    throw new TypeError('Only text and bytes can be written to a file.');
  const bytes =
    typeof data === 'string'
      ? Buffer.from(data)
      : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return {
    write: (file) => file.writeFile(bytes),
    isIn: async (file) => {
      let read = 0;
      for await (const piece of piecesOf(file)) {
        if (!piece.equals(bytes.subarray(read, read + piece.length)))
          return false;
        read += piece.length;
      }
      return read === bytes.length;
    },
  };
}

/** The bytes of another file, which can be too large to hold in memory and is compared by its digest. */
function contentOfFile(source: string): Content {
  let copied = '';
  return {
    write: async (file) => {
      const hash = createHash('sha256');
      const from = await fs.promises.open(source, 'r');
      try {
        for await (const piece of piecesOf(from)) {
          hash.update(piece);
          await file.writeFile(piece);
        }
      } finally {
        await from.close();
      }
      copied = hash.digest('hex');
    },
    isIn: async (file) => {
      const hash = createHash('sha256');
      for await (const piece of piecesOf(file)) hash.update(piece);
      return hash.digest('hex') === copied;
    },
  };
}

/** Tries again while another program holds a file, until the call's time is used up. */
async function retryWhileBusy(
  codes: string[],
  time: BusyTime,
  run: () => Promise<void>,
) {
  for (let delay = 20; ; delay = Math.min(delay * 2, 500)) {
    try {
      return await run();
    } catch (error) {
      if (!codes.includes(codeOf(error)) || time.left <= 0) throw error;
      const wait = Math.min(delay, time.left);
      time.left -= wait;
      await pause(wait);
    }
  }
}

/** Has the disk store an open file or folder, where it can. */
async function flush(
  file: FileHandle,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
) {
  try {
    await file.sync();
  } catch (error) {
    if (!unsupportedCodes.includes(codeOf(error))) throw error;
    onDiskLimit('flush');
  }
}

/** Has the disk store the names in a folder, which Windows has no call for. */
async function flushFolder(
  folder: string,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
) {
  if (isWindows) return;
  let opened: FileHandle;
  try {
    opened = await fs.promises.open(folder, 'r');
  } catch (error) {
    // A folder can accept files and still refuse to be read.
    if (!['EACCES', 'EPERM'].includes(codeOf(error))) throw error;
    onDiskLimit('flush');
    return;
  }
  try {
    await flush(opened, onDiskLimit);
  } finally {
    await opened.close();
  }
}

/** Gives an open file the permissions of the one it replaces, where the disk keeps any. */
async function keepPermissions(
  file: FileHandle,
  permissions: number,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
) {
  if (((await file.stat()).mode & 0o777) === permissions) return;
  try {
    await file.chmod(permissions);
  } catch (error) {
    if (![...unsupportedCodes, 'EPERM', 'EACCES'].includes(codeOf(error)))
      throw error;
    onDiskLimit('permissions');
  }
}

const closeOther =
  'It was not saved, and the file on the disk is as it was. Another program may have it open. Close it there and save again.';
const createdMeanwhile =
  'A file with this name was created at the same moment, so it was left as it is.';

/** Moves a checked temporary file to its target, which is whole before and after. */
async function publish(
  temporary: string,
  target: string,
  isNew: boolean,
  { forGit = false, busyTime = createBusyTime() }: ReplaceOptions,
) {
  const move = () =>
    retryWhileBusy(busyCodes, busyTime, () =>
      fs.promises.rename(temporary, target),
    ).catch((error: unknown) => {
      throw busyCodes.includes(codeOf(error))
        ? new ReplaceError(target, error, closeOther)
        : error;
    });
  if (!isNew || forGit) return move();

  // A link fails when the name is taken, where a move would replace the file
  // that another program has just created there.
  try {
    await retryWhileBusy(['EBUSY'], busyTime, () =>
      fs.promises.link(temporary, target),
    );
  } catch (error) {
    if (codeOf(error) === 'EEXIST')
      throw new ReplaceError(target, error, createdMeanwhile);
    if (!noLinkCodes.includes(codeOf(error))) throw error;
    if (await lstatIfThere(target))
      throw new ReplaceError(target, { code: 'EEXIST' }, createdMeanwhile);
    return move();
  }
  await removeTemporary(temporary);
}

/** Removes a temporary file of this process. One that stays is removed when its project is next opened. */
async function removeTemporary(temporary: string) {
  try {
    await fs.promises.unlink(temporary);
  } catch (error) {
    console.warn(`Could not remove the temporary file ${temporary}`, error);
  }
}

async function replaceNow(
  target: string,
  content: Content,
  existing: fs.BigIntStats | null,
  options: ReplaceOptions,
) {
  const { onDiskLimit, forGit = false, isRestorable = false, mode } = options;
  if (existing && !existing.isFile())
    throw new ReplaceError(
      target,
      null,
      'Something other than a file has this name.',
    );
  // A move replaces a file that is marked as read-only, so this is asked first.
  if (existing && !forGit) await fs.promises.access(target, fs.constants.W_OK);

  const folder = path.dirname(target);
  const temporary = temporaryPath(target);
  inUse.add(temporary);
  try {
    const file = await fs.promises
      .open(temporary, 'wx', mode)
      .catch((error: unknown) => {
        throw ['EACCES', 'EPERM'].includes(codeOf(error))
          ? new ReplaceError(
              target,
              error,
              `The folder "${path.basename(folder)}" does not allow new files, and saving needs to create one there. Allow this for your account and save again.`,
            )
          : error;
      });
    try {
      try {
        await content.write(file);
        if (existing)
          await keepPermissions(
            file,
            Number(existing.mode) & 0o777,
            onDiskLimit,
          );
        if (!isRestorable) await flush(file, onDiskLimit);
      } finally {
        await file.close();
      }
      const stored = await fs.promises.open(temporary, 'r');
      try {
        if (!(await content.isIn(stored)))
          throw new ReplaceError(
            target,
            null,
            'The disk did not return what was written to it, so the file was left as it was.',
          );
      } finally {
        await stored.close();
      }
      await publish(temporary, target, !existing, options);
    } catch (error) {
      await removeTemporary(temporary);
      throw error;
    }
  } finally {
    inUse.delete(temporary);
  }
  if (!isRestorable) await flushFolder(folder, onDiskLimit);
}

let running = 0;
const waiting: (() => void)[] = [];

/** Runs a replace once fewer than the limit are running. */
async function whenFree(run: () => Promise<void>) {
  if (running < replacesAtOnce) running++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    await run();
  } finally {
    // The place goes straight to the next one, so the count stays as it is.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** The last replace of each file that is still under way. */
const lastOf = new Map<string, Promise<void>>();

/**
 * Replaces a file after the ones asked for before it, so that an older save
 * that waits for another program never lands on a newer one. Whether the file
 * is new is settled when the call is made, so the second of two saves that
 * create one file is refused.
 */
async function replaceInTurn(
  target: string,
  content: Content,
  options: ReplaceOptions,
) {
  const found = lstatIfThere(target);
  const turn = Promise.allSettled([lastOf.get(target), found])
    .then(() =>
      whenFree(async () => replaceNow(target, content, await found, options)),
    )
    .catch((error: unknown) => {
      throw error instanceof ReplaceError
        ? error
        : new ReplaceError(target, error);
    });
  lastOf.set(target, turn);
  try {
    await turn;
  } finally {
    if (lastOf.get(target) === turn) lastOf.delete(target);
  }
}

/** Writes text or bytes as the whole of a file, which holds its old bytes until then. */
export async function replaceFile(
  target: string,
  data: string | Uint8Array,
  options: ReplaceOptions,
): Promise<void> {
  await replaceInTurn(target, contentOfBytes(data), options);
}

/** Copies a file over another, which holds its old bytes until then. */
export async function replaceWithCopy(
  source: string,
  target: string,
  options: ReplaceOptions,
): Promise<void> {
  const { mode } = await fs.promises.stat(source);
  await replaceInTurn(target, contentOfFile(source), { ...options, mode });
}
