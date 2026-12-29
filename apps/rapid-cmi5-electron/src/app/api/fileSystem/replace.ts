import { GitRefusedError } from '@rapid-cmi5/react-editor/pull-rules';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { setTimeout as pause } from 'timers/promises';
import { codeOf, lstatIfThere } from './onDisk';
import { temporaryFilesInUse, temporaryPath } from './temporaryFiles';

// Every project file is written to a temporary file on the same disk, which is
// flushed, read back and then moved over it. The file itself is never cut
// short, so a crash or a full disk leaves its old bytes or its new ones. The
// methods of Node are looked up at each call, so that a test that replaces one
// is seen.

type FileHandle = fs.promises.FileHandle;

/** How long the replaces of one call wait, in all, for a file that another program holds. */
const busyLimit = 5000;

/** The most files that are replaced at once, because Git asks for a whole checkout at once. */
const replacesAtOnce = 8;

const isWindows = process.platform === 'win32';

/** Another program, such as a virus scanner, can hold a file for a moment. */
export const busyCodes = isWindows ? ['EBUSY', 'EPERM', 'EACCES'] : ['EBUSY'];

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
   * Whether the file is a script that can be run. A file that is there keeps
   * its other permissions. Windows has no such permission.
   */
  isExecutable?: boolean;
  /**
   * Whatever file is at the target gives way, as if it had been removed first.
   * It can be marked as read-only, and its permissions are not kept.
   */
  givesWay?: boolean;
  /**
   * Nothing was at the target when the caller first looked, so a file that is
   * there now is of another program and stays.
   */
  isNew?: boolean;
  /**
   * Whether the file can be had again after a power cut, so that nothing waits
   * for the disk to store it.
   */
  isRestorable?: boolean;
  /**
   * Is told once the new file is in place. A replace that fails after that
   * could not have the disk store the name of the file.
   */
  onPlaced?: () => void;
  /** The time to wait that is left, shared by all replaces of one call. */
  busyTime?: BusyTime;
  /** Git uses the lock itself as the temporary file. */
  gitLock?: GitLock;
}

/** The time a call can still wait for files that other programs hold. */
export interface BusyTime {
  left: number;
}

export const createBusyTime = (): BusyTime => ({ left: busyLimit });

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
    /** The name of the folder that does not allow the new file, when that is why. */
    readonly refusingFolder: string | null = null,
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

export interface GitLock {
  target: string;
  file: FileHandle;
  published: boolean;
  ownsFile: () => Promise<boolean>;
  failure?: unknown;
  /** Runs once the new bytes are stored in the lock and before they take their place. */
  beforePublish?: () => Promise<void>;
}

const lockOf = (target: string) => target + '.lock';

/**
 * The refusal of a change while a lock is there. The app cannot know whether a
 * program outside it still uses the lock, so it never removes one that it finds.
 */
function heldLock(target: string) {
  const parts = lockOf(target).split(path.sep);
  return new GitRefusedError(
    'gitHeld',
    parts.slice(parts.lastIndexOf('.git')).join('/'),
  );
}

/** Refuses to go ahead while another Git program holds one of these files. */
export async function assertNotHeld(targets: string[]): Promise<void> {
  for (const target of targets)
    if (await lstatIfThere(lockOf(target))) throw heldLock(target);
}

/** Keeps the lock from the first read until the checked file takes its place. */
export async function withGitLock<T>(
  target: string,
  work: (lock: GitLock) => Promise<T>,
): Promise<T> {
  const name = lockOf(target);
  const existing = await lstatIfThere(target);
  const mode = existing ? Number(existing.mode) & 0o777 : undefined;
  const file = await fs.promises
    .open(name, 'wx+', mode)
    .catch((error: unknown) => {
      const code = codeOf(error);
      if (code === 'EEXIST') throw heldLock(target);
      if (code === 'EPERM' || code === 'EACCES')
        throw refusedByFolder(target, path.dirname(target), error);
      throw error;
    });
  let own: fs.BigIntStats | undefined;
  const ownsFile = async () => {
    const left = await lstatIfThere(name);
    return !!own && left?.ino === own.ino && left.dev === own.dev;
  };
  const lock: GitLock = { target, file, published: false, ownsFile };
  try {
    own = await file.stat({ bigint: true });
    return await work(lock);
  } finally {
    await file.close();
    // A lock that stays keeps Git out of the project, so its removal is tried
    // again after a disk error too.
    if (!lock.published)
      await retryWhileBusy(
        [...busyCodes, 'EIO'],
        createBusyTime(),
        async () => {
          // A lock replaced by another program belongs to that program.
          if (await ownsFile()) await fs.promises.unlink(name);
        },
      );
  }
}

/** The bytes of a new file, and the check that the disk holds them. */
interface Content {
  write: (file: FileHandle) => Promise<void>;
  isIn: (file: FileHandle) => Promise<boolean>;
}

/** Reads an open file from its start to its end in pieces, each of which is gone when the next one is asked for. */
async function* piecesOf(file: FileHandle) {
  const buffer = Buffer.allocUnsafe(64 * 1024);
  for (let position = 0; ; ) {
    const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
    if (bytesRead === 0) return;
    position += bytesRead;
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

/**
 * The bytes of another file, which can be too large to hold in memory and is
 * compared by its length and its digest. A copy of a file that changes
 * meanwhile holds parts of two versions, so it is refused.
 */
function contentOfFile(source: string, target: string): Content {
  let length = 0;
  let digest = '';
  return {
    write: async (file) => {
      const hash = createHash('sha256');
      const from = await fs.promises.open(source, 'r');
      try {
        const before = await from.stat({ bigint: true });
        for await (const piece of piecesOf(from)) {
          length += piece.length;
          if (length > before.size) break;
          hash.update(piece);
          await file.writeFile(piece);
        }
        const after = await from.stat({ bigint: true });
        if (
          BigInt(length) !== before.size ||
          after.size !== before.size ||
          after.mtimeNs !== before.mtimeNs
        )
          throw new ReplaceError(
            target,
            null,
            'The file to copy was changed at the same moment, so nothing was copied. Copy it again.',
          );
      } finally {
        await from.close();
      }
      digest = hash.digest('hex');
    },
    isIn: async (file) => {
      const hash = createHash('sha256');
      let stored = 0;
      for await (const piece of piecesOf(file)) {
        stored += piece.length;
        if (stored > length) return false;
        hash.update(piece);
      }
      return stored === length && hash.digest('hex') === digest;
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

/** The permissions with which everyone who can read a file can run it, or nobody can. */
const withExecutable = (permissions: number, isExecutable: boolean) =>
  isExecutable
    ? permissions | ((permissions & 0o444) >> 2)
    : permissions & ~0o111;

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

/**
 * Gives an open file the permissions it needs, where the disk keeps any. It was
 * created with them, less the ones that the system masks, so it was never open
 * to more accounts than the finished file. Some disks accept a change that they
 * do not make, so what the file has then is looked up.
 */
async function givePermissions(
  file: FileHandle,
  permissions: number,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
) {
  const has = async () => (await file.stat()).mode & 0o777;
  if ((await has()) === permissions) return;
  try {
    await file.chmod(permissions);
  } catch (error) {
    if (![...unsupportedCodes, 'EPERM', 'EACCES'].includes(codeOf(error)))
      throw error;
  }
  if ((await has()) !== permissions) onDiskLimit('permissions');
}

const closeOther =
  'It was not saved, and the file on the disk is as it was. Another program may have it open. Close it there and save again.';
const createdMeanwhile =
  'A file with this name was created at the same moment, so it was left as it is.';

/** The refusal of a save by a folder that it has to create or place a file in. */
const refusedByFolder = (target: string, folder: string, error: unknown) => {
  const name = path.basename(folder);
  return new ReplaceError(
    target,
    error,
    `The folder "${name}" does not allow new files, and saving needs to create one there. Allow this for your account and save again.`,
    name,
  );
};

/**
 * Asks beforehand what a replace asks for each file, for a call that changes
 * many files and must not stop halfway. It fails with the refusal of the
 * replace, and gives false where something other than a file is in the way.
 * @param written The files that are written.
 * @param named The other names that come or go.
 */
export async function canReplaceAll(
  written: string[],
  named: string[],
): Promise<boolean> {
  const { access } = fs.promises;
  const { constants } = fs;
  const folders = new Map<string, unknown>();
  /** Why a folder does not let names come and go, or null when it does. */
  const refusalOf = async (folder: string): Promise<unknown> => {
    if (!folders.has(folder))
      folders.set(
        folder,
        await access(folder, constants.W_OK | constants.X_OK).then(
          () => null,
          (error: unknown) => error,
        ),
      );
    return folders.get(folder);
  };
  const mayReplace = new Set(written);
  for (const target of [...written, ...named]) {
    // The folders that are missing are made in the first one that is there.
    let folder = path.dirname(target);
    while (!(await lstatIfThere(folder))) folder = path.dirname(folder);
    const refusal = await refusalOf(folder);
    if (!mayReplace.has(target)) {
      if (refusal) throw new ReplaceError(target, refusal);
      continue;
    }
    if (refusal) throw refusedByFolder(target, folder, refusal);
    const existing = await lstatIfThere(target);
    if (!existing) continue;
    if (!existing.isFile()) return false;
    await access(target, constants.W_OK).catch((error: unknown) => {
      throw new ReplaceError(target, error);
    });
  }
  return true;
}

/** Moves a checked temporary file to its target, which is whole before and after. */
async function publish(
  temporary: string,
  target: string,
  mayReplace: boolean,
  busyTime = createBusyTime(),
) {
  const move = () =>
    retryWhileBusy(busyCodes, busyTime, () =>
      fs.promises.rename(temporary, target),
    ).catch((error: unknown) => {
      throw busyCodes.includes(codeOf(error))
        ? new ReplaceError(target, error, closeOther)
        : error;
    });
  if (mayReplace) return move();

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

/** Makes the temporary file of a target and finishes a save with it. It is gone when the save fails. */
async function throughTemporary<T>(
  target: string,
  create: (temporary: string) => Promise<T>,
  finish: (temporary: string, created: T) => Promise<void>,
) {
  const temporary = await temporaryPath(target);
  temporaryFilesInUse.add(temporary);
  try {
    const created = await create(temporary);
    try {
      await finish(temporary, created);
    } catch (error) {
      await removeTemporary(temporary);
      throw error;
    }
  } finally {
    temporaryFilesInUse.delete(temporary);
  }
}

async function replaceNow(
  target: string,
  content: Content,
  existing: fs.BigIntStats | null,
  options: ReplaceOptions,
) {
  const { onDiskLimit, givesWay = false, isRestorable = false } = options;
  if (existing && options.isNew)
    throw new ReplaceError(target, { code: 'EEXIST' }, createdMeanwhile);
  if (existing && !existing.isFile())
    throw new ReplaceError(
      target,
      null,
      'Something other than a file has this name.',
    );
  const { isExecutable } = options;
  const kept = existing && !givesWay ? Number(existing.mode) & 0o777 : null;
  const permissions =
    kept === null || isExecutable === undefined || isWindows
      ? kept
      : withExecutable(kept, isExecutable);
  const newMode = isExecutable ? 0o777 : options.mode;
  // A move replaces a file that is marked as read-only, so this is asked first.
  if (permissions !== null) await fs.promises.access(target, fs.constants.W_OK);

  const folder = path.dirname(target);
  const finish = async (temporary: string, file: FileHandle) => {
    try {
      await content.write(file);
      if (permissions !== null)
        await givePermissions(file, permissions, onDiskLimit);
      if (!isRestorable) await flush(file, onDiskLimit);
      if (!(await content.isIn(file)))
        throw new ReplaceError(
          target,
          null,
          'The disk did not return what was written to it, so the file was left as it was.',
        );
    } finally {
      await file.close();
    }
    if (options.gitLock && !(await options.gitLock.ownsFile()))
      throw heldLock(target);
    await options.gitLock?.beforePublish?.();
    await publish(
      temporary,
      target,
      existing !== null || givesWay,
      options.busyTime,
    ).catch((error: unknown) => {
      // The temporary file of a branch is in another folder, which can allow
      // new files where the one of the branch does not.
      const isElsewhere = path.relative(path.dirname(temporary), folder) !== '';
      throw isElsewhere &&
        !(error instanceof ReplaceError) &&
        codeOf(error) === 'EACCES'
        ? refusedByFolder(target, folder, error)
        : error;
    });
  };
  const lock = options.gitLock;
  if (lock) {
    // Git retries failed writes. A second write must never use a closed lock.
    if (lock.failure) throw lock.failure;
    if (lock.published)
      throw new Error('The Git lock has already been released.');
    try {
      await finish(lockOf(lock.target), lock.file);
      lock.published = true;
    } catch (error) {
      lock.failure = error;
      throw error;
    }
  } else {
    await throughTemporary(
      target,
      // The file is read back through the same handle, because its permissions
      // can keep even its owner from opening it again.
      (temporary) =>
        fs.promises
          .open(temporary, 'wx+', permissions ?? newMode)
          .catch((error: unknown) => {
            throw ['EACCES', 'EPERM'].includes(codeOf(error))
              ? refusedByFolder(target, path.dirname(temporary), error)
              : error;
          }),
      finish,
    );
  }
  options.onPlaced?.();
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
      throw error instanceof ReplaceError || error instanceof GitRefusedError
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

/** Makes a link in the place of a file, which is there until then. */
export async function replaceWithLink(
  leadsTo: string,
  target: string,
  busyTime: BusyTime,
): Promise<void> {
  try {
    await throughTemporary(
      target,
      (temporary) => fs.promises.symlink(leadsTo, temporary),
      (temporary) => publish(temporary, target, true, busyTime),
    );
  } catch (error) {
    throw error instanceof ReplaceError
      ? error
      : new ReplaceError(target, error);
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

/**
 * Remembers what is in the place of a file before that gets new bytes, and
 * gives a way to put it back. A text that was saved there since then stays.
 */
export async function rememberFile(
  target: string,
  next: Uint8Array,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
): Promise<() => Promise<void>> {
  const old = await lstatIfThere(target);
  const bytes = old?.isFile() ? await fs.promises.readFile(target) : null;
  // The folders that are missing are made with the file and go with it.
  const missing: string[] = [];
  let folder = path.dirname(target);
  while (!(await lstatIfThere(folder))) {
    missing.push(folder);
    folder = path.dirname(folder);
  }
  return async () => {
    const now = await lstatIfThere(target);
    if (now?.isFile() && (await fs.promises.readFile(target)).equals(next)) {
      if (!old) await fs.promises.unlink(target);
      else if (bytes) {
        if (!bytes.equals(next))
          await replaceFile(target, bytes, { onDiskLimit });
        if (now.mode !== old.mode)
          await fs.promises.chmod(target, Number(old.mode) & 0o777);
      }
    }
    for (const made of missing)
      await fs.promises.rmdir(made).catch((error: unknown) => {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(codeOf(error)))
          throw error;
      });
  };
}

/**
 * Copies a file over another, which holds its old bytes until then. A new file
 * gets the permissions of the source, unless the options name others.
 */
export async function replaceWithCopy(
  source: string,
  target: string,
  options: ReplaceOptions,
): Promise<void> {
  const { mode } = await fs.promises.stat(source);
  await replaceInTurn(target, contentOfFile(source, target), {
    mode,
    ...options,
  });
}
