/// <reference lib="dom.asynciterable" />
import CryptoJS from 'crypto-js/core';
import 'crypto-js/lib-typedarrays';
import sha256 from 'crypto-js/sha256';
import { basename, dirname, join, normalize } from 'path-browserify';
import { AuthorError } from '../course/authorError';
import { hasErrorCode, hasErrorName } from '../git/gitErrors';
import { UnfinishedProjectError } from './reserveRoot';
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

/** How long a call may go on without progress. */
const ANSWER_TIMEOUT_MS = 60_000;

/** The largest part of a file that is read or written at once. */
const PART_BYTES = 4 * 1024 * 1024;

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
  busy: 'may still be changed by an earlier write that the browser has not finished. Close this tab and open the project again.',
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

/** A read that the browser never answered. It changed nothing. */
export class StalledReadError extends FolderFileError {
  constructor(path: string, cause?: unknown) {
    super(
      'EIO',
      path,
      cause,
      'the project folder does not answer. Check that its drive is connected, then try again',
    );
    this.name = 'StalledReadError';
  }
}

/** A write that the browser never finished. It can still end later. */
export class StalledWriteError extends FolderFileError {
  /** The new project whose folder may still be receiving this write. */
  folderName?: string;

  /** @param settled Ends when the browser no longer holds the path. */
  constructor(
    path: string,
    readonly settled: Promise<unknown>,
    reason = 'the browser has not finished an earlier write, and holds the file until this tab is closed. Download your latest edits, close the tab and open the project again',
  ) {
    super('EBUSY', path, undefined, reason);
    this.name = 'StalledWriteError';
  }
}

/**
 * A move of which the browser has not finished one side. The other side is
 * complete, and is the only one once the browser answers.
 */
export class StalledMoveError extends StalledWriteError {
  /** @param isMoved Whether the new file or folder is the complete one. */
  constructor(
    path: string,
    readonly complete: string,
    settled: Promise<unknown>,
    readonly isMoved = true,
  ) {
    super(
      path,
      settled,
      `the browser has not finished changing it. "${complete}" is complete. Keep that one, download your latest edits, close the tab and open the project again`,
    );
    this.name = 'StalledMoveError';
  }
}

/** Files of a moved folder that were kept, as nothing else holds the same. */
export class KeptFileError extends AuthorError {
  /** @param isMoved Whether they are in the old folder, and the new one is used. */
  constructor(
    files: string[],
    folder: string,
    readonly isMoved = false,
  ) {
    super(
      `${files.map((file) => `"${file}"`).join(', ')}: kept, because "${folder}" does not hold the same any more. Look for a newer version before you remove one.`,
    );
    this.name = 'KeptFileError';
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

const isSame = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Records what belongs to a pending operation without retaining the file. */
export const contentDigest = (bytes: Uint8Array) =>
  sha256(CryptoJS.lib.WordArray.create(bytes)).toString();
type CreatedEntry =
  | 'folder'
  | { handle: FileSystemFileHandle; lastModified: number; digest: string };

/** Hears that work on a file got on, so that it is not taken for a stall. */
type OnProgress = () => void;

/** Reads a file one part at a time, so that a slow drive shows its progress. */
async function* partsOf(file: File, onProgress: OnProgress) {
  for (let start = 0; start < file.size; start += PART_BYTES) {
    // Most files are one part, and a slice is one more question to the browser.
    const part =
      file.size > PART_BYTES ? file.slice(start, start + PART_BYTES) : file;
    const bytes = new Uint8Array(await part.arrayBuffer());
    onProgress();
    yield { start, bytes };
  }
}

/** Compares a file on disk with its bytes. */
async function isFileOf(
  file: File,
  expected: Uint8Array,
  onProgress: OnProgress,
) {
  if (file.size !== expected.length) return false;
  for await (const { start, bytes } of partsOf(file, onProgress))
    if (!isSame(bytes, expected.subarray(start, start + PART_BYTES)))
      return false;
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

export const isWithin = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder}/`);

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
  /** When the changes of each path last got on. */
  private readonly progress = new Map<string, number>();
  /** The paths that nothing may change until a change that stalled has ended. */
  private readonly held = new Map<string, Promise<unknown>>();
  /**
   * The temporary parent mount remembers what the clone wrote.
   * Only an entry in here may go when making a project fails.
   */
  private readonly made = new Map<string, CreatedEntry>();
  /** Work of several changes that has not ended. */
  private readonly repairs = new Set<Promise<unknown>>();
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
    private readonly rememberCreations = false,
  ) {
    this.folders.set('', root);
  }

  /**
   * Takes over which files in a folder of another store are executable or links,
   * because the browser cannot tell.
   */
  takeModesFrom(parent: FolderStore, path: string) {
    const folder = this.relative(path);
    for (const [file, mode] of parent.modes)
      if (isWithin(file, folder))
        this.modes.set(file.slice(folder.length + 1), mode);
  }

  /** Stops every further write, also in the middle of a change that is running. */
  refuseWrites() {
    this.isWritable = false;
  }

  /** Whether a change is running that could still reach the disk. */
  get isBusy() {
    return this.changes.size > 0 || this.repairs.size > 0;
  }

  /** Resolves when no change is running any more. */
  async settle() {
    while (this.isBusy)
      await Promise.allSettled([...this.changes.values(), ...this.repairs]);
  }

  /**
   * Holds a path until a stalled change has ended, and then runs the work that
   * the change was in the way of.
   */
  repairAfter(
    settled: Promise<unknown>,
    path: string,
    work: () => Promise<unknown>,
  ): Promise<unknown> {
    const target = this.relative(path);
    const release = () => {
      this.held.delete(target);
      return work();
    };
    const repair = settled.then(release, release);
    this.held.set(target, repair);
    this.keepBusyWith(repair);
    // The author was already told where the complete copy is, and it stays.
    repair.catch((error) =>
      console.error('Failed to tidy up after a stalled change:', error),
    );
    return repair;
  }

  /** Counts work of several changes as one, so that nothing comes between. */
  private keepBusyWith(work: Promise<unknown>) {
    this.repairs.add(work);
    this.track(work);
    const ended = () => this.repairs.delete(work);
    work.then(ended, ended);
  }

  /** The change that a path has to wait for, also when its folder is held. */
  private holderOf(path: string) {
    for (const [held, settled] of this.held)
      if (isWithin(path, held)) return settled;
    return undefined;
  }

  /** Fails while a change of a path, or of something in it, has not ended. */
  assertSettled = (path: string) => {
    const target = this.relative(path);
    for (const [held, settled] of this.held)
      if (isWithin(target, held) || isWithin(held, target))
        throw new StalledWriteError(held, settled);
  };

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

  /** Runs a call that only reads. The author can try again when it ends late. */
  private async read<T>(
    path: string,
    call: (onProgress: OnProgress) => Promise<T>,
  ): Promise<T> {
    let progress = 0;
    const onProgress = () => {
      progress = performance.now();
    };
    try {
      return await withTimeout(
        `reading ${path || this.root.name}`,
        this.run(path, () => call(onProgress)),
        ANSWER_TIMEOUT_MS,
        () => progress,
      );
    } catch (error) {
      if (error instanceof StepTimeoutError)
        throw new StalledReadError(path || this.root.name, error);
      throw error;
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
        ANSWER_TIMEOUT_MS,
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
   * @param call Gets a check that it has to make right before each step that
   * changes the disk. It fails once the author was told that nothing was saved,
   * or once this tab may no longer write. Each check also counts as progress.
   */
  private async change<T>(
    path: string,
    call: (assertWanted: () => void, onProgress: OnProgress) => Promise<T>,
  ): Promise<T> {
    const holder = this.holderOf(path);
    if (holder) throw new StalledWriteError(path, holder);
    const before = this.changes.get(path);
    let isGivenUp = false;
    // A change that waits for this one gets more time as well.
    const onProgress = () => this.progress.set(path, performance.now());
    const change: Promise<T> = this.run(path, async () => {
      await before?.catch(() => undefined);
      const assertWanted = () => {
        if (isGivenUp) throw new StalledWriteError(path, change);
        this.assertWritable();
        onProgress();
      };
      assertWanted();
      return call(assertWanted, onProgress);
    });
    this.changes.set(path, change);
    this.track(change);
    const ended = () => {
      if (this.changes.get(path) !== change) return;
      this.changes.delete(path);
      this.progress.delete(path);
      this.held.delete(path);
    };
    change.then(ended, ended);
    try {
      return await withTimeout(
        `changing ${path}`,
        change,
        ANSWER_TIMEOUT_MS,
        () => this.progress.get(path) ?? 0,
      );
    } catch (error) {
      if (!(error instanceof StepTimeoutError)) throw error;
      isGivenUp = true;
      // A change that waited for this one also has to end first.
      const last = this.changes.get(path) ?? change;
      this.held.set(path, last);
      throw new StalledWriteError(path, change);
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
    return this.read(path, (onProgress) => this.loadBytes(path, onProgress));
  }

  private async loadBytes(path: string, onProgress: OnProgress) {
    const load = async () => {
      const file = await this.openFile(path);
      const content = new Uint8Array(file.size);
      for await (const { start, bytes } of partsOf(file, onProgress))
        content.set(bytes, start);
      return content;
    };
    try {
      return await load();
    } catch (error) {
      // Another program wrote the file between these two steps.
      if (!hasErrorName(error, 'NotReadableError')) throw error;
      return load();
    }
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
    options?: EncodingOption | { mode?: number; flag?: string },
  ) => {
    const target = this.relative(path);
    const bytes = toBytes(data);
    if (
      typeof options === 'object' &&
      options &&
      'flag' in options &&
      options.flag === 'wx'
    )
      return this.createFile(target, bytes);
    const mode =
      typeof options === 'object' && options && 'mode' in options
        ? options.mode
        : undefined;
    await this.change(target, (assertWanted, onProgress) =>
      this.write(target, bytes, assertWanted, onProgress),
    );
    if (mode !== undefined)
      this.modes.set(target, mode & 0o100 ? EXECUTABLE_MODE : FILE_MODE);
    else if (this.modes.get(target) === LINK_MODE) this.modes.delete(target);
  };

  private async write(
    path: string,
    bytes: Uint8Array<ArrayBuffer>,
    assertWanted: () => void,
    onProgress: OnProgress,
  ) {
    if (!path) throw new FolderFileError('EISDIR', this.root.name);
    const place = await this.locate(path);
    const existing = await this.findFile(place, path);
    if (this.rememberCreations && existing && !this.made.has(path))
      throw new FolderFileError('EEXIST', path);
    assertWanted();
    const handle =
      existing ??
      (await place.parent.getFileHandle(place.name, { create: true }));
    // The browser also returns a file that another program has just made. Ours
    // stays empty until it is closed, so one with content is not ours.
    const assertOurs = async () => {
      if (this.rememberCreations && !existing && (await handle.getFile()).size)
        throw new FolderFileError('EEXIST', path);
    };
    try {
      const saved = await this.replaceBytes(
        path,
        handle,
        bytes,
        assertWanted,
        onProgress,
        assertOurs,
      );
      if (this.rememberCreations && (!existing || this.made.has(path)))
        this.made.set(path, {
          handle,
          lastModified: saved.lastModified,
          digest: contentDigest(bytes),
        });
    } catch (error) {
      if (!existing) await this.removeEmptyFile(place, handle);
      throw error;
    }
  }

  private async openWritable(
    handle: FileSystemFileHandle,
    assertWanted: () => void,
  ) {
    const options = { keepExistingData: false };
    assertWanted();
    if (!this.knowsWriterMode) return handle.createWritable(options);
    try {
      return await handle.createWritable({ ...options, mode: 'exclusive' });
    } catch (error) {
      // A browser that has the option without this value refuses it this way. One
      // without the option ignores it, and then only our own lock keeps the
      // other tabs of the editor out.
      if (!(error instanceof TypeError)) throw error;
      this.knowsWriterMode = false;
      assertWanted();
      return handle.createWritable(options);
    }
  }

  /**
   * Replaces the bytes of a file, or leaves the old ones and fails.
   * @param assertOurs Fails when the file is not one to replace. It is asked
   * last, because the browser cannot refuse a name that is taken.
   * @returns The file as it was read back.
   */
  private async replaceBytes(
    path: string,
    handle: FileSystemFileHandle,
    bytes: Uint8Array<ArrayBuffer>,
    assertWanted: () => void,
    onProgress: OnProgress,
    assertOurs: () => Promise<void>,
  ) {
    const writable = await this.openWritable(handle, assertWanted);
    try {
      let start = 0;
      // An empty file also gets one write.
      do {
        assertWanted();
        await writable.write(bytes.subarray(start, start + PART_BYTES));
        start += PART_BYTES;
      } while (start < bytes.length);
      await assertOurs();
      assertWanted();
      await writable.close();
      onProgress();
    } catch (error) {
      // The stream may have ended already, and then there is nothing to drop.
      await writable.abort().catch(() => undefined);
      // Another program can have written the same bytes.
      if (hasErrorCode(error, 'EEXIST')) throw error;
      // A refused close does not say which bytes are there.
      const saved = await handle.getFile().catch(() => undefined);
      if (
        saved &&
        (await isFileOf(saved, bytes, onProgress).catch(() => false))
      )
        return saved;
      throw error;
    }
    const saved = await handle.getFile();
    if (!(await isFileOf(saved, bytes, onProgress))) {
      throw new FolderFileError(
        'EIO',
        path,
        undefined,
        'another program changed it while it was saved',
      );
    }
    return saved;
  }

  /**
   * Removes the file that a failed write created, unless it has content by now.
   * Without the lock it may belong to the next writer, so it stays.
   */
  private async removeEmptyFile(
    { parent, name }: Place,
    handle: FileSystemFileHandle,
  ) {
    try {
      if (!this.isWritable || (await handle.getFile()).size > 0) return;
      if (
        this.rememberCreations &&
        !(await handle.isSameEntry(await parent.getFileHandle(name)))
      )
        return;
      if (this.isWritable) await parent.removeEntry(name);
    } catch (error) {
      // The failed write is what the author hears about.
      console.error(`Failed to remove the empty file ${name}:`, error);
    }
  }

  unlink = async (path: string) => {
    await this.removeFile(this.relative(path));
  };

  /**
   * @param isExpected Whether this is still the file to remove, or it stays.
   * @returns Whether it was removed.
   */
  private removeFile(
    path: string,
    isExpected?: (file: File, onProgress: OnProgress) => Promise<boolean>,
  ): Promise<boolean> {
    return this.change(path, async (assertWanted, onProgress) => {
      // Without this check, an empty folder of this name would be removed.
      const file = await this.getFile(path);
      if (isExpected && !(await isExpected(await file.getFile(), onProgress)))
        return false;
      const { parent, name } = await this.locate(path);
      assertWanted();
      await parent.removeEntry(name);
      this.files.delete(path);
      this.modes.delete(path);
      this.made.delete(path);
      return true;
    });
  }

  /**
   * Removes a file that was copied. It stays when it is not the same as its
   * copy, or when there is no copy any more.
   * @param copy The path of the copy, or the bytes that the file has to hold.
   * @returns Whether the file is gone.
   */
  removeCopied = async (
    path: string,
    copy: string | Uint8Array,
  ): Promise<boolean> => {
    const source = this.relative(path);
    const load = (target: string, onProgress: OnProgress) =>
      this.run(target, () => this.loadBytes(target, onProgress));
    const isCopied = async (file: File, onProgress: OnProgress) => {
      try {
        const bytes =
          typeof copy === 'string'
            ? await load(this.relative(copy), onProgress)
            : copy;
        return await isFileOf(file, bytes, onProgress);
      } catch (error) {
        if (hasErrorCode(error, 'ENOENT')) return false;
        throw error;
      }
    };
    try {
      return await this.removeFile(source, isCopied);
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) return true;
      throw error;
    }
  };

  readdir = (path: string) => {
    const target = this.relative(path);
    return this.read(target, async (onProgress) => {
      const names: string[] = [];
      const folder = await this.openFolder(target);
      for await (const name of folder.keys()) {
        names.push(name);
        onProgress();
      }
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
    await this.change(target, async (assertWanted) => {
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
      assertWanted();
      const folder = await parent.getDirectoryHandle(name, { create: true });
      if (this.rememberCreations && !parentPath) {
        // The picker API also returns an existing directory on creation.
        let isNew: boolean;
        try {
          const current = await parent.getDirectoryHandle(name);
          isNew =
            (await folder.isSameEntry(current)) &&
            !!(await folder.keys().next()).done;
        } catch (error) {
          // Nothing shows whose folder it is, so it stays and is named.
          throw new UnfinishedProjectError(
            name,
            await this.explain(target, error),
          );
        }
        if (!isNew) throw new FolderFileError('EEXIST', target);
      }
      this.folders.set(target, folder);
      if (this.rememberCreations) this.made.set(target, 'folder');
    });
  };

  /** The handle returned when this store made the folder. */
  madeFolder(path: string) {
    const target = this.relative(path);
    return this.made.get(target) === 'folder'
      ? this.folders.get(target)
      : undefined;
  }

  /**
   * Takes back a folder that this store made. A file that another program wrote
   * or changed stays, and so do the folders that lead to it.
   */
  removeMade = (path: string): Promise<void> => {
    const target = this.relative(path);
    const inside = [...this.made].filter(([made]) => isWithin(made, target));
    const removal = this.removeUnchanged(inside);
    this.keepBusyWith(removal);
    return removal;
  };

  private async removeUnchanged(entries: [string, CreatedEntry][]) {
    for (const [path, written] of entries) {
      if (written !== 'folder') continue;
      const { parent, name } = await this.locate(path);
      const original = this.folders.get(path);
      if (
        !original ||
        !(await original.isSameEntry(await parent.getDirectoryHandle(name)))
      )
        return;
    }
    // A folder was made before what is in it, so the last one goes first.
    for (const [path, written] of entries.reverse()) {
      const removal =
        written === 'folder'
          ? this.rmdir(path)
          : this.removeFile(
              path,
              async (file) =>
                (await written.handle.isSameEntry(await this.getFile(path))) &&
                file.lastModified === written.lastModified &&
                contentDigest(new Uint8Array(await file.arrayBuffer())) ===
                  written.digest,
            );
      await removal.catch((error) => {
        // An entry that others changed, filled or removed is not ours any more.
        if (error instanceof StalledWriteError) throw error;
      });
    }
  }

  /** Removes an empty folder. An entry that the browser hides also counts. */
  rmdir = async (path: string) => {
    const target = this.relative(path);
    await this.change(target, (assertWanted) =>
      this.removeFolder(target, false, assertWanted),
    );
  };

  private async removeFolder(
    path: string,
    isRecursive: boolean,
    assertWanted: () => void,
  ) {
    // The author picked this folder, so it is theirs to remove.
    if (!path) throw new FolderFileError('EBUSY', this.root.name);
    // What a stalled move left inside can be the only complete copy.
    this.assertSettled(path);
    const { parent, name } = await this.locate(path);
    // Without this check, a file of this name would be removed.
    const current = await parent.getDirectoryHandle(name);
    if (this.rememberCreations) {
      const original = this.folders.get(path);
      if (!original || !(await original.isSameEntry(current)))
        throw new FolderFileError('EBUSY', path);
    }
    assertWanted();
    await parent.removeEntry(name, { recursive: isRecursive });
    for (const kept of [this.folders, this.files, this.modes, this.made])
      for (const known of [...kept.keys()])
        if (isWithin(known, path)) kept.delete(known);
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
        await this.change(target, (assertWanted) =>
          this.removeFolder(target, true, assertWanted),
        );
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
    return this.read(target, async () => {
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

  /** Writes a file under a name that has to be free. */
  private createFile(path: string, bytes: Uint8Array<ArrayBuffer>) {
    return this.change(path, async (assertWanted, onProgress) => {
      if (await this.findFile(await this.locate(path), path))
        throw new FolderFileError('EEXIST', path);
      await this.write(path, bytes, assertWanted, onProgress);
    });
  }

  /** The browser cannot make a link, so a file holds the target, as Git does on such a disk. */
  symlink = async (linkTarget: string, path: string) => {
    const target = this.relative(path);
    const bytes = toBytes(linkTarget);
    await this.createFile(target, bytes);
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
    // Only a disk that ignores case has a file under the other name already.
    if (
      source.toLowerCase() !== target.toLowerCase() ||
      !(await this.isThere(target))
    ) {
      await this.moveFile(source, target);
      return;
    }
    await this.moveThrough(source, await this.freeName(source), target);
  };

  /**
   * Moves a file through a name of its own, because a disk that ignores case has
   * one file under both of the other names.
   */
  moveThrough = async (from: string, through: string, to: string) => {
    const [source, halfway, target] = [from, through, to].map((path) =>
      this.relative(path),
    );
    await this.moveFile(source, halfway);
    try {
      await this.moveFile(halfway, target);
    } catch (error) {
      // The file is not touched again before the browser has answered.
      if (error instanceof StalledWriteError) throw error;
      await this.moveFile(halfway, source);
      throw error;
    }
  };

  private isThere(path: string) {
    return this.read(path, async () =>
      Boolean(await this.findFile(await this.locate(path), path)),
    );
  }

  /** A free name beside a file, as the editor's own rename uses. */
  private freeName(path: string) {
    return this.read(path, async () => {
      const name = `.${basename(path)}.renaming`;
      for (let copy = 0; ; copy++) {
        const free = join(dirname(path), copy ? `${name}-${copy}` : name);
        if (!(await this.findFile(await this.locate(free), free))) return free;
      }
    });
  }

  private async moveFile(source: string, target: string) {
    // The removal could not begin, and there would be two files.
    this.assertSettled(source);
    const bytes = await this.readBytes(source);
    const mode = this.modes.get(source);
    // A name that something else still writes to is not one to clean up.
    this.assertSettled(target);
    try {
      await this.createFile(target, bytes);
    } catch (error) {
      if (!(error instanceof StalledWriteError)) throw error;
      // The new file can still appear, and two would stop the next save.
      const repair = this.repairAfter(error.settled, target, () =>
        this.removeCopied(target, source),
      );
      throw new StalledMoveError(target, source, repair, false);
    }
    if (mode !== undefined) this.modes.set(target, mode);
    let refusal: unknown;
    try {
      if (await this.removeCopied(source, target)) return;
    } catch (error) {
      if (error instanceof StalledWriteError) {
        const repair = this.repairAfter(error.settled, source, () =>
          this.removeCopied(source, target),
        );
        throw new StalledMoveError(source, target, repair);
      }
      // The browser can refuse a removal that it made.
      if (!(await this.isThere(source))) return;
      // Two copies would stop the next save, so the new one goes again.
      if (await this.removeCopied(target, source).catch(() => false))
        throw error;
      refusal = error;
    }
    throw new FolderFileError(
      'EIO',
      source,
      refusal,
      `it could not be moved. A copy of it is "${target}", so check both`,
    );
  }
}
