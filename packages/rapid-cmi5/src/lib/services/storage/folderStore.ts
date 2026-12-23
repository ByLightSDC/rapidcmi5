/// <reference lib="dom.asynciterable" />
import { basename, dirname, join, normalize } from 'path-browserify';
import { AuthorError } from '../course/authorError';
import { hasErrorName } from '../git/gitErrors';
import { StepTimeoutError, withTimeout } from './withTimeout';
import { StorageNotOwnedError } from './writerLock';

// Reads and writes a folder that the author picked. Every read asks the disk
// again, because other programs change the same files. A file is written whole
// into a copy that the browser keeps beside it, and takes the place of the old
// one only when it is closed, so a write that fails leaves the old bytes.

declare global {
  interface FileSystemCreateWritableOptions {
    /** Chromium refuses a second writer of the same file in this mode. */
    mode?: 'exclusive' | 'siloed';
  }
  interface FileSystemHandle {
    queryPermission(options: {
      mode: 'read' | 'readwrite';
    }): Promise<PermissionState>;
    requestPermission(options: {
      mode: 'read' | 'readwrite';
    }): Promise<PermissionState>;
  }
  interface Window {
    showDirectoryPicker(options: {
      mode: 'read' | 'readwrite';
      startIn: 'documents';
    }): Promise<FileSystemDirectoryHandle>;
  }
}

/** How long a change may take. A large file on a slow drive needs a while. */
const CHANGE_TIMEOUT_MS = 60_000;

/** The largest part of a file that is read at once to check it. */
const CHECKED_BYTES = 4 * 1024 * 1024;

const FILE_MODE = 0o100644;
const EXECUTABLE_MODE = 0o100755;
const LINK_MODE = 0o120000;
const FOLDER_MODE = 0o040000;

type FileErrorCode =
  | 'EACCES'
  | 'EBUSY'
  | 'EEXIST'
  | 'EINVAL'
  | 'EIO'
  | 'EISDIR'
  | 'ENOENT'
  | 'ENOSPC'
  | 'ENOTDIR'
  | 'ENOTEMPTY';

const reasons: Record<FileErrorCode, string> = {
  EACCES: 'the browser refused access to it',
  EBUSY: 'it is read-only or in use by another program',
  EEXIST: 'the name is already in use',
  EINVAL: 'the browser does not allow this name',
  EIO: 'it could not be read',
  EISDIR: 'it is a folder',
  ENOENT: 'it does not exist',
  ENOSPC: 'the disk is full',
  ENOTDIR: 'it is not a folder',
  ENOTEMPTY:
    'it is not empty. It can hold links or other entries that the browser does not show',
};

/** A refused call, with the code that a Node file system gives the same refusal. */
export class FolderFileError extends AuthorError {
  constructor(
    readonly code: FileErrorCode,
    path: string,
    /** What the browser said, for the console. */
    readonly cause?: unknown,
    reason = reasons[code],
  ) {
    super(`"${path}": ${reason}.`);
    this.name = 'FolderFileError';
  }
}

/** The browser took back the permission that the author gave for the folder. */
export class FolderPermissionError extends FolderFileError {
  constructor(
    readonly folderName: string,
    cause?: unknown,
  ) {
    super('EACCES', folderName, cause);
    this.message = `RapidCMI5 needs permission to the folder "${folderName}" again.`;
    this.name = 'FolderPermissionError';
  }
}

const unavailable = {
  missing:
    'was not found. It may have been moved, or its drive may not be connected.',
  stalled: 'does not answer. Choose the folder again.',
};

/** A recent project whose folder cannot be opened, although it may still exist. */
export class FolderUnavailableError extends AuthorError {
  constructor(
    readonly folderName: string,
    readonly reason: keyof typeof unavailable,
  ) {
    super(`The folder "${folderName}" ${unavailable[reason]}`);
    this.name = 'FolderUnavailableError';
  }
}

/** A write that the browser never finished. It can still end later. */
export class StalledWriteError extends FolderFileError {
  constructor(path: string) {
    super(
      'EBUSY',
      path,
      undefined,
      'the browser has not finished an earlier write, and holds the file until this tab is closed. Download your latest edits, close the tab and open the project again',
    );
    this.name = 'StalledWriteError';
  }
}

const codes: Record<string, FileErrorCode> = {
  InvalidModificationError: 'ENOTEMPTY',
  NoModificationAllowedError: 'EBUSY',
  NotAllowedError: 'EACCES',
  NotFoundError: 'ENOENT',
  NotReadableError: 'EIO',
  QuotaExceededError: 'ENOSPC',
  SecurityError: 'EACCES',
};

const isMissing = (error: unknown) => hasErrorName(error, 'NotFoundError');
const isOtherKind = (error: unknown) =>
  hasErrorName(error, 'TypeMismatchError');

/** Copies the data, because its owner may change it before the write starts. */
const toBytes = (data: string | ArrayBuffer | ArrayBufferView) => {
  if (typeof data === 'string')
    return new Uint8Array(new TextEncoder().encode(data));
  return ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
    : new Uint8Array(data.slice(0));
};

/** Decodes text and keeps a byte order mark, which belongs to the author's file. */
const decode = (bytes: Uint8Array) =>
  new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

const isSame = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

/** Compares a file on disk with its bytes, one part at a time. */
async function holds(handle: FileSystemFileHandle, bytes: Uint8Array) {
  const file = await handle.getFile();
  if (file.size !== bytes.length) return false;
  for (let start = 0; start < bytes.length; start += CHECKED_BYTES) {
    const end = start + CHECKED_BYTES;
    const part = new Uint8Array(await file.slice(start, end).arrayBuffer());
    if (!isSame(part, bytes.subarray(start, end))) return false;
  }
  return true;
}

/** What a file system says about a file or a folder. */
class FolderStats {
  // The browser does not tell these. Git compares them with what it stored.
  readonly dev = 0;
  readonly ino = 0;
  readonly uid = 0;
  readonly gid = 0;
  ctimeMs: number;

  constructor(
    readonly mode: number,
    readonly size: number,
    readonly mtimeMs: number,
  ) {
    this.ctimeMs = mtimeMs;
  }

  private is = (type: number) => (this.mode & 0o170000) === type;
  isFile = () => this.is(0o100000);
  isDirectory = () => this.is(FOLDER_MODE);
  isSymbolicLink = () => this.is(LINK_MODE);
}

type Encoding = string | null | undefined;
type EncodingOption = Encoding | { encoding?: Encoding };

const encodingOf = (options: EncodingOption) =>
  typeof options === 'object' ? options?.encoding : options;

/** The part of a path that a handle is asked for: its folder and its name. */
interface Place {
  parent: FileSystemDirectoryHandle;
  name: string;
}

/**
 * The files of one picked folder. Paths are relative to it, and the calls and
 * their errors are those of a Node file system, which Git needs.
 */
export class FolderStore {
  // A handle finds its folder by path each time it is used, so a kept handle
  // is right even after another program replaced the folder.
  private readonly folders = new Map<string, FileSystemDirectoryHandle>();
  // Git asks for every file several times, and finding one by its name takes
  // as long as reading it.
  private readonly files = new Map<string, FileSystemFileHandle>();
  /** The last change of each path that has not ended. */
  private readonly changes = new Map<string, Promise<unknown>>();
  private readonly stalled = new Set<string>();
  private isWritable = true;
  /** Whether the browser may know the option that keeps other writers out. */
  private knowsWriterMode = true;
  /**
   * What Git said about a file and the browser cannot store: that it is
   * executable, or a link. It lasts as long as the project stays open.
   */
  private readonly modes = new Map<string, number>();

  /**
   * @param track Hears of every change, which can go on after its caller has
   * stopped waiting for it.
   */
  constructor(
    readonly root: FileSystemDirectoryHandle,
    private readonly track: (change: Promise<unknown>) => void,
  ) {
    this.folders.set('', root);
  }

  /** Stops every further write, also in the middle of a change that is running. */
  refuseWrites() {
    this.isWritable = false;
  }

  private assertWritable() {
    if (!this.isWritable) throw new StorageNotOwnedError();
  }

  /** The path below the root, without a slash at either end. */
  private relative(path: string) {
    return normalize(`/${path}`).slice(1).replace(/\/$/, '');
  }

  private async openFolder(path: string): Promise<FileSystemDirectoryHandle> {
    const known = this.folders.get(path);
    if (known) return known;
    const parent = await this.openFolder(this.parentOf(path));
    const folder = await parent.getDirectoryHandle(basename(path));
    this.folders.set(path, folder);
    return folder;
  }

  private parentOf(path: string) {
    const parent = dirname(path);
    return parent === '.' ? '' : parent;
  }

  private async locate(path: string): Promise<Place> {
    const parent = await this.openFolder(this.parentOf(path));
    return { parent, name: basename(path) };
  }

  /** Runs a call and gives its refusal the code that Git and the editor know. */
  private async run<T>(path: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw await this.explain(path, error);
    }
  }

  private async explain(path: string, error: unknown): Promise<unknown> {
    if (error instanceof FolderFileError) return error;
    if (error instanceof TypeError)
      return new FolderFileError('EINVAL', path, error);
    // Only a folder on the way can be of the other kind at this point.
    if (isOtherKind(error)) return new FolderFileError('ENOTDIR', path, error);
    if (!(error instanceof DOMException)) return error;
    const code = codes[error.name];
    if (code === 'EACCES' && !(await this.isAllowed()))
      return new FolderPermissionError(this.root.name, error);
    return code ? new FolderFileError(code, path, error) : error;
  }

  /** Whether the author's permission for the folder still stands. */
  private async isAllowed() {
    try {
      const state = await withTimeout(
        `checking permission for "${this.root.name}"`,
        this.root.queryPermission({ mode: 'readwrite' }),
        CHANGE_TIMEOUT_MS,
      );
      return state === 'granted';
    } catch {
      // Without an answer the refusal is reported as it came.
      return true;
    }
  }

  /**
   * Runs the changes of one path one after another. A change that does not end
   * holds its path, because a second writer could be overtaken by the first.
   */
  private async change<T>(path: string, call: () => Promise<T>): Promise<T> {
    if (this.stalled.has(path)) throw new StalledWriteError(path);
    const before = this.changes.get(path);
    let isGivenUp = false;
    const change = this.run(path, async () => {
      await before?.catch(() => undefined);
      // The author was told that this change was not saved.
      if (isGivenUp) throw new StalledWriteError(path);
      this.assertWritable();
      return call();
    });
    this.changes.set(path, change);
    this.track(change);
    const ended = () => {
      if (this.changes.get(path) !== change) return;
      this.changes.delete(path);
      this.stalled.delete(path);
    };
    change.then(ended, ended);
    try {
      return await withTimeout(`changing ${path}`, change, CHANGE_TIMEOUT_MS);
    } catch (error) {
      if (!(error instanceof StepTimeoutError)) throw error;
      isGivenUp = true;
      this.stalled.add(path);
      throw new StalledWriteError(path);
    }
  }

  /** The handle of a file, or nothing when the name is free. */
  private async findFile({ parent, name }: Place, path: string) {
    try {
      return await parent.getFileHandle(name);
    } catch (error) {
      if (isMissing(error)) return undefined;
      if (isOtherKind(error)) throw new FolderFileError('EISDIR', path, error);
      throw error;
    }
  }

  private async getFile(path: string) {
    if (!path) throw new FolderFileError('EISDIR', this.root.name);
    const file = await this.findFile(await this.locate(path), path);
    if (!file) throw new FolderFileError('ENOENT', path);
    return file;
  }

  /** What a file holds now. A kept handle that fails is looked up again. */
  private async openFile(path: string): Promise<File> {
    try {
      const known = await this.files.get(path)?.getFile();
      if (known) return known;
    } catch {
      // The name may be free or belong to a folder now, which the lookup tells.
      this.files.delete(path);
    }
    const handle = await this.getFile(path);
    const file = await handle.getFile();
    this.files.set(path, handle);
    return file;
  }

  private readBytes(path: string) {
    return this.run(path, async () => {
      const read = async () => (await this.openFile(path)).arrayBuffer();
      try {
        return new Uint8Array(await read());
      } catch (error) {
        // Another program wrote the file between these two steps.
        if (!hasErrorName(error, 'NotReadableError')) throw error;
        return new Uint8Array(await read());
      }
    });
  }

  // Git finds out whether calls return promises by calling this one without a
  // path, so it has to be a rejection and never an exception.
  readFile = async (path: string, options?: EncodingOption) => {
    const bytes = await this.readBytes(this.relative(path));
    return encodingOf(options) ? decode(bytes) : bytes;
  };

  writeFile = async (
    path: string,
    data: string | ArrayBuffer | ArrayBufferView,
    options?: EncodingOption | { mode?: number },
  ) => {
    const target = this.relative(path);
    const bytes = toBytes(data);
    const mode =
      typeof options === 'object' && options && 'mode' in options
        ? options.mode
        : undefined;
    await this.change(target, () => this.write(target, bytes));
    if (mode !== undefined)
      this.modes.set(target, mode & 0o100 ? EXECUTABLE_MODE : FILE_MODE);
    else if (this.modes.get(target) === LINK_MODE) this.modes.delete(target);
  };

  private async write(path: string, bytes: Uint8Array<ArrayBuffer>) {
    if (!path) throw new FolderFileError('EISDIR', this.root.name);
    const place = await this.locate(path);
    const existing = await this.findFile(place, path);
    const handle =
      existing ??
      (await place.parent.getFileHandle(place.name, { create: true }));
    try {
      await this.replaceBytes(path, handle, bytes);
    } catch (error) {
      if (!existing) await this.removeEmptyFile(place, handle);
      throw error;
    }
  }

  private async openWritable(handle: FileSystemFileHandle) {
    const options = { keepExistingData: false };
    if (!this.knowsWriterMode) return handle.createWritable(options);
    try {
      return await handle.createWritable({ ...options, mode: 'exclusive' });
    } catch (error) {
      // A browser that has the option without this value refuses it this way. One
      // without the option ignores it, and then only our own lock keeps the
      // other tabs of the editor out.
      if (!(error instanceof TypeError)) throw error;
      this.knowsWriterMode = false;
      return handle.createWritable(options);
    }
  }

  /** Replaces the bytes of a file, or leaves the old ones and fails. */
  private async replaceBytes(
    path: string,
    handle: FileSystemFileHandle,
    bytes: Uint8Array<ArrayBuffer>,
  ) {
    const writable = await this.openWritable(handle);
    try {
      await writable.write(bytes);
      this.assertWritable();
      await writable.close();
    } catch (error) {
      // The stream may have ended already, and then there is nothing to drop.
      await writable.abort().catch(() => undefined);
      // A refused close does not say which bytes are there.
      if (await holds(handle, bytes).catch(() => false)) return;
      throw error;
    }
    if (!(await holds(handle, bytes))) {
      throw new FolderFileError(
        'EIO',
        path,
        undefined,
        'another program changed it while it was saved',
      );
    }
  }

  /** Removes the file that a failed write created, unless it has content by now. */
  private async removeEmptyFile(
    { parent, name }: Place,
    handle: FileSystemFileHandle,
  ) {
    try {
      if ((await handle.getFile()).size === 0) await parent.removeEntry(name);
    } catch (error) {
      // The failed write is what the author hears about.
      console.error(`Failed to remove the empty file ${name}:`, error);
    }
  }

  unlink = async (path: string) => {
    const target = this.relative(path);
    await this.change(target, async () => {
      // Without this check, an empty folder of this name would be removed.
      await this.getFile(target);
      const { parent, name } = await this.locate(target);
      this.assertWritable();
      await parent.removeEntry(name);
      this.files.delete(target);
      this.modes.delete(target);
    });
  };

  readdir = (path: string) => {
    const target = this.relative(path);
    return this.run(target, async () => {
      const names: string[] = [];
      const folder = await this.openFolder(target);
      for await (const name of folder.keys()) names.push(name);
      return names;
    });
  };

  mkdir = async (
    path: string,
    options?: number | { recursive?: boolean },
  ): Promise<void> => {
    const target = this.relative(path);
    const isRecursive = typeof options === 'object' && options.recursive;
    if (!target) {
      if (isRecursive) return;
      throw new FolderFileError('EEXIST', this.root.name);
    }
    const parentPath = this.parentOf(target);
    if (isRecursive && parentPath) await this.mkdir(parentPath, options);
    await this.change(target, async () => {
      const { parent, name } = await this.locate(target);
      const isThere = await parent.getDirectoryHandle(name).then(
        () => true,
        (error) => {
          if (isMissing(error)) return false;
          if (isOtherKind(error))
            throw new FolderFileError('EEXIST', target, error);
          throw error;
        },
      );
      if (isThere) {
        if (isRecursive) return;
        throw new FolderFileError('EEXIST', target);
      }
      this.assertWritable();
      this.folders.set(
        target,
        await parent.getDirectoryHandle(name, { create: true }),
      );
    });
  };

  /** Removes an empty folder. An entry that the browser hides also counts. */
  rmdir = async (path: string) => {
    const target = this.relative(path);
    await this.change(target, () => this.removeFolder(target, false));
  };

  private async removeFolder(path: string, isRecursive: boolean) {
    // The author picked this folder, so it is theirs to remove.
    if (!path) throw new FolderFileError('EBUSY', this.root.name);
    const { parent, name } = await this.locate(path);
    // Without this check, a file of this name would be removed.
    await parent.getDirectoryHandle(name);
    this.assertWritable();
    await parent.removeEntry(name, { recursive: isRecursive });
    const isInside = (known: string) =>
      known === path || known.startsWith(`${path}/`);
    for (const kept of [this.folders, this.files, this.modes])
      for (const known of [...kept.keys()])
        if (isInside(known)) kept.delete(known);
  }

  rm = async (
    path: string,
    options: { recursive?: boolean; force?: boolean } = {},
  ) => {
    const target = this.relative(path);
    try {
      if (!(await this.stat(target)).isDirectory()) {
        await this.unlink(target);
      } else if (options.recursive) {
        await this.change(target, () => this.removeFolder(target, true));
      } else {
        throw new FolderFileError('EISDIR', target);
      }
    } catch (error) {
      const isGone =
        error instanceof FolderFileError && error.code === 'ENOENT';
      if (!(isGone && options.force)) throw error;
    }
  };

  /** Reports a link as the file that holds its target, as after a reopening. */
  stat = async (path: string) => {
    const { mode, size, mtimeMs } = await this.lstat(path);
    return new FolderStats(
      mode === LINK_MODE ? FILE_MODE : mode,
      size,
      mtimeMs,
    );
  };

  lstat = (path: string) => {
    const target = this.relative(path);
    return this.run(target, async () => {
      if (!target) return new FolderStats(FOLDER_MODE, 0, 0);
      try {
        const file = await this.openFile(target);
        const mode = this.modes.get(target) ?? FILE_MODE;
        return new FolderStats(mode, file.size, file.lastModified);
      } catch (error) {
        if (!(error instanceof FolderFileError && error.code === 'EISDIR'))
          throw error;
        // The browser does not tell when a folder was changed.
        return new FolderStats(FOLDER_MODE, 0, 0);
      }
    });
  };

  /** The browser cannot make a link, so a file holds the target, as Git does on such a disk. */
  symlink = async (linkTarget: string, path: string) => {
    const target = this.relative(path);
    const bytes = toBytes(linkTarget);
    await this.change(target, async () => {
      if (await this.findFile(await this.locate(target), target))
        throw new FolderFileError('EEXIST', target);
      await this.write(target, bytes);
    });
    this.modes.set(target, LINK_MODE);
  };

  readlink = async (path: string, options?: EncodingOption) => {
    const target = this.relative(path);
    if (!(await this.lstat(target)).isSymbolicLink())
      throw new FolderFileError(
        'EINVAL',
        target,
        undefined,
        'it is not a link',
      );
    const bytes = await this.readBytes(target);
    return encodingOf(options) === 'buffer' ? bytes : decode(bytes);
  };

  /**
   * Moves a file by writing its copy first. It never replaces another file, so
   * the copy can be removed again when the source cannot.
   */
  rename = async (from: string, to: string) => {
    const source = this.relative(from);
    const target = this.relative(to);
    if ((await this.stat(source)).isDirectory())
      throw new FolderFileError('EISDIR', source);
    if (source === target) return;
    if (source.toLowerCase() !== target.toLowerCase()) {
      await this.moveFile(source, target);
      return;
    }
    // A disk that ignores case has one file under both names, so the file goes
    // through a name of its own.
    const halfway = await this.freeName(source);
    await this.moveFile(source, halfway);
    try {
      await this.moveFile(halfway, target);
    } catch (error) {
      await this.moveFile(halfway, source);
      throw error;
    }
  };

  /** A free name beside a file, as the editor's own rename uses. */
  private async freeName(path: string) {
    const name = `.${basename(path)}.renaming`;
    for (let copy = 0; ; copy++) {
      const free = join(dirname(path), copy ? `${name}-${copy}` : name);
      if (!(await this.findFile(await this.locate(free), free))) return free;
    }
  }

  private async moveFile(source: string, target: string) {
    const bytes = await this.readBytes(source);
    const mode = this.modes.get(source);
    await this.change(target, async () => {
      if (await this.findFile(await this.locate(target), target))
        throw new FolderFileError('EEXIST', target);
      await this.write(target, bytes);
    });
    try {
      await this.unlink(source);
    } catch (error) {
      // Two copies would stop the next save, so the new one goes again.
      await this.unlink(target);
      throw error;
    }
    if (mode !== undefined) this.modes.set(target, mode);
  }
}
