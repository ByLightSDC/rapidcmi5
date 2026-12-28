import { normalize } from 'path-browserify';
import { randomUuid } from '../../shared/randomUuid';
import type { FileSystemObject } from './fileSystem';
import {
  FolderFileError,
  FolderPermissionError,
  FolderStore,
  FolderUnavailableError,
  isWithin,
  KeptFileError,
  StalledWriteError,
} from './folderStore';
import { fsType } from './repository';
import { withTimeout } from './withTimeout';

/** A failure that ends only when the author does something. */
export type FolderTrouble =
  | FolderPermissionError
  | KeptFileError
  | StalledWriteError;

/** A folder that the author chose for a project it may not belong to. */
export interface ChosenFolder {
  name: string;
  /** The paths of its courses. */
  courses: string[];
}

/** Where the picked folders are, below a key of their own. */
export const PICKED_FOLDERS_ROOT = `/${fsType.localFileSystem}`;

const COMPARE_TIMEOUT_MS = 2_000;

/** Compares two folders. A browser that cannot tell gives the safe answer. */
const answerOr = (safe: boolean, compare: () => Promise<boolean>) =>
  withTimeout('comparing two folders', compare(), COMPARE_TIMEOUT_MS).catch(
    () => safe,
  );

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

/** Hears of a failure, with the path of the project that it happened in. */
type TroubleListener = (trouble: FolderTrouble, project: string) => void;

/**
 * The folders that this tab has open. The path of each one starts with a random
 * key, because two folders can have the same name, and a save of one project
 * must never reach the other.
 */
export class PickedFolders {
  private readonly stores = new Map<string, FolderStore>();
  /** Folders that are closed, and that a change has not let go of yet. */
  private readonly leaving = new Set<FolderStore>();
  private readonly listeners = new Set<TroubleListener>();

  mount(path: string, store: FolderStore) {
    // A new project was made through the folder that it is in.
    const parent = this.mountOf(path);
    const parentStore = parent && this.stores.get(parent);
    if (parentStore)
      store.takeModesFrom(parentStore, path.slice(parent.length));
    this.stores.set(path, store);
  }

  unmount(path: string) {
    const store = this.stores.get(path);
    this.stores.delete(path);
    if (!store?.isBusy) return;
    this.leaving.add(store);
    const settled = () => this.leaving.delete(store);
    store.settle().then(settled, settled);
  }

  clear() {
    this.stores.clear();
  }

  isMounted = (path: string) => this.stores.has(normalize(path));

  /** Whether a path is in a folder that is open, or is that folder. */
  isOpen = (path: string) => this.mountOf(normalize(path)) !== undefined;

  /** Reports each failure that ends only when the author does something. */
  onTrouble = (listener: TroubleListener) => {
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

  /**
   * The key under which a folder is open already, or a new one. It fails for a
   * folder that a change of another one can still reach, because that change
   * would replace what is written meanwhile.
   * @param mount Opens the folder under a new key. It runs before any other
   * opening can go on, so two of them at once cannot give one folder two keys.
   */
  async keyFor(
    folder: FileSystemDirectoryHandle,
    mount?: (key: string) => void,
  ): Promise<string> {
    const isOpenAs = (store: FolderStore) =>
      answerOr(false, () => store.root.isSameEntry(folder));
    const open = [...this.stores.values()];
    for (const store of [...open, ...this.leaving]) {
      if (!store.isBusy) continue;
      // The folder keeps its own store, which holds what may still change.
      if (open.includes(store) && (await isOpenAs(store))) continue;
      const isApart = await answerOr(
        false,
        async () =>
          !(await store.root.resolve(folder)) &&
          !(await folder.resolve(store.root)),
      );
      if (!isApart) throw new FolderUnavailableError(folder.name, 'busy');
    }
    // A folder that another opening mounts meanwhile is compared as well.
    for (const [path, store] of this.stores)
      if (await isOpenAs(store)) return path.split('/')[2];
    const key = randomUuid();
    mount?.(key);
    return key;
  }

  /** The path of the project that holds a file. */
  rootOf = (path: string) =>
    path.slice(0, path.length - this.find(normalize(path)).file.length);

  /** The innermost open folder that a path is in. */
  private mountOf(path: string): string | undefined {
    return [...this.stores.keys()]
      .filter((point) => isWithin(path, point))
      .sort((a, b) => b.length - a.length)[0];
  }

  private find(path: string) {
    const mount = this.mountOf(path);
    const store = mount === undefined ? undefined : this.stores.get(mount);
    if (!store || mount === undefined)
      throw new FolderFileError('ENOENT', path);
    return { store, mount, file: path.slice(mount.length) };
  }

  /** Returns the folder reserved by the current creation. */
  madeFolder(path: string) {
    const { store, file } = this.find(normalize(path));
    return store.madeFolder(file);
  }

  /** Takes back a folder that was made here, without what others put in it. */
  removeMade(path: string): Promise<void> {
    const { store, file } = this.find(normalize(path));
    return store.removeMade(file);
  }

  /** Removes a file that was copied, unless it is not the same as its copy. */
  removeCopied(path: string, copy: string | Uint8Array): Promise<boolean> {
    const { store, mount, file } = this.find(normalize(path));
    return this.reportTrouble(mount, () =>
      store.removeCopied(
        file,
        typeof copy === 'string' ? this.find(normalize(copy)).file : copy,
      ),
    );
  }

  /** Fails while a change of a path, or of something in it, has not ended. */
  assertSettled(path: string) {
    if (!this.isOpen(path)) return;
    const { store, file } = this.find(normalize(path));
    store.assertSettled(file);
  }

  /** Runs work on a folder once a change that stalled in it has ended. */
  repairAfter(
    settled: Promise<unknown>,
    path: string,
    work: () => Promise<unknown>,
  ): Promise<unknown> {
    const { store, mount, file } = this.find(normalize(path));
    return store.repairAfter(settled, file, () =>
      this.reportTrouble(mount, work),
    );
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
    const { store, mount, file } = this.find(path);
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
    return this.reportTrouble(mount, async () =>
      Reflect.apply(Reflect.get(store, method), store, relative),
    );
  }

  /** Moves a file of a project through another name that is free. */
  moveThrough(source: string, through: string, target: string): Promise<void> {
    const { store, mount, file } = this.find(normalize(source));
    const [halfway, end] = [through, target].map(
      (path) => this.find(normalize(path)).file,
    );
    return this.reportTrouble(mount, () =>
      store.moveThrough(file, halfway, end),
    );
  }

  private async reportTrouble<T>(mount: string, work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (
        error instanceof FolderPermissionError ||
        error instanceof KeptFileError ||
        error instanceof StalledWriteError
      )
        this.listeners.forEach((listener) => listener(error, mount));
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
