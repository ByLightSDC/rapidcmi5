import { normalize } from 'path-browserify';
import { randomUuid } from '../../shared/randomUuid';
import type { FileSystemObject } from './fileSystem';
import {
  FolderFileError,
  FolderPermissionError,
  FolderStore,
  StalledWriteError,
} from './folderStore';
import { fsType } from './repository';
import { StepTimeoutError, withTimeout } from './withTimeout';

/** A failure that ends only when the author does something. */
export type FolderTrouble = FolderPermissionError | StalledWriteError;

/** A folder that the author chose for a project it may not belong to. */
export interface ChosenFolder {
  name: string;
  /** The paths of its courses. */
  courses: string[];
}

/** Where the picked folders are, below a key of their own. */
export const PICKED_FOLDERS_ROOT = `/${fsType.localFileSystem}`;

const COMPARE_TIMEOUT_MS = 2_000;

/** The calls that a folder store answers. */
const folderCalls = new Set<PropertyKey>([
  'lstat',
  'mkdir',
  'readFile',
  'readdir',
  'readlink',
  'rename',
  'rm',
  'rmdir',
  'stat',
  'symlink',
  'unlink',
  'writeFile',
]);

/** The positions of the paths that a call gets, when it is not only the first. */
const pathPositions = new Map<PropertyKey, number[]>([
  ['copyFile', [0, 1]],
  ['cp', [0, 1]],
  ['link', [0, 1]],
  ['rename', [0, 1]],
  // A link names its target before its own path.
  ['symlink', [1]],
]);

const isWithin = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder}/`);

/**
 * The folders that this tab has open. The path of each one starts with a random
 * key, because two folders can have the same name, and a save of one project
 * must never reach the other.
 */
export class PickedFolders {
  private readonly stores = new Map<string, FolderStore>();
  private readonly listeners = new Set<(trouble: FolderTrouble) => void>();

  mount(path: string, store: FolderStore) {
    this.stores.set(path, store);
  }

  unmount(path: string) {
    this.stores.delete(path);
  }

  clear() {
    this.stores.clear();
  }

  isMounted = (path: string) => this.stores.has(normalize(path));

  /** Reports each failure that ends only when the author does something. */
  onTrouble = (listener: (trouble: FolderTrouble) => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Asks the author to allow the folder of a project again. */
  async requestPermission(path: string): Promise<boolean> {
    const { store } = this.find(path);
    const permission = await store.root.requestPermission({
      mode: 'readwrite',
    });
    return permission === 'granted';
  }

  /** Stops every further write, also in the middle of a call that is running. */
  refuseWrites() {
    this.stores.forEach((store) => store.refuseWrites());
  }

  /** The key under which a folder is open already, or a new one. */
  async keyFor(folder: FileSystemDirectoryHandle): Promise<string> {
    for (const [path, { root }] of this.stores) {
      const isSame = await withTimeout(
        `comparing with the open folder "${root.name}"`,
        root.isSameEntry(folder),
        COMPARE_TIMEOUT_MS,
      ).catch((error) => {
        // Another key only means that the project is opened anew.
        if (error instanceof StepTimeoutError) return false;
        throw error;
      });
      if (isSame) return path.split('/')[2];
    }
    return randomUuid();
  }

  /** The path of the project that holds a file. */
  rootOf = (path: string) =>
    path.slice(0, path.length - this.find(normalize(path)).file.length);

  private find(path: string) {
    const [mount] = [...this.stores.keys()]
      .filter((point) => isWithin(path, point))
      .sort((a, b) => b.length - a.length);
    const store = this.stores.get(mount);
    if (!store) throw new FolderFileError('ENOENT', path);
    return { store, file: path.slice(mount.length) };
  }

  private async call(method: PropertyKey, args: unknown[]) {
    const [position] = pathPositions.get(method) ?? [0];
    const path = normalize(String(args[position]));
    // A new folder is made one part of its path at a time, and the parts above
    // the project are there already.
    if (
      method === 'mkdir' &&
      [...this.stores.keys()].some((mount) => mount.startsWith(`${path}/`))
    )
      throw new FolderFileError('EEXIST', path);
    const { store, file } = this.find(path);
    if (!folderCalls.has(method))
      throw new Error(`${String(method)} does not work in a picked folder.`);
    const relative = [...args];
    relative[position] = file;
    if (method === 'rename') {
      const target = this.find(normalize(String(args[1])));
      if (target.store !== store)
        throw new Error('A file cannot be moved to another project.');
      relative[1] = target.file;
    }
    try {
      return await Reflect.apply(Reflect.get(store, method), store, relative);
    } catch (error) {
      if (
        error instanceof FolderPermissionError ||
        error instanceof StalledWriteError
      )
        this.listeners.forEach((listener) => listener(error));
      throw error;
    }
  }

  /** Sends the calls on picked folders to their stores, and all others on. */
  route(fs: FileSystemObject): FileSystemObject {
    const isPicked = (path: unknown) =>
      typeof path === 'string' &&
      isWithin(normalize(path), PICKED_FOLDERS_ROOT);
    // The calls are looked up when they are used, because the library can
    // replace them until then.
    const promises = new Proxy(fs.promises, {
      get: (_, method) => {
        const original = Reflect.get(fs.promises, method);
        if (typeof original !== 'function') return original;
        return (...args: unknown[]) =>
          // Only paths decide this, because the text of a file can look like one.
          (pathPositions.get(method) ?? [0]).some((at) => isPicked(args[at]))
            ? this.call(method, args)
            : Reflect.apply(original, fs.promises, args);
      },
    });
    return new Proxy(fs, {
      get: (target, property) =>
        property === 'promises' ? promises : Reflect.get(target, property),
    });
  }
}
