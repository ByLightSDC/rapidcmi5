import type { FileSystem } from '@zenfs/core';
import { normalize } from 'path-browserify';
import type { FileSystemObject } from './fileSystem';
import {
  StorageNotOwnedError,
  StorageRoot,
  WriterLease,
  writerLease,
} from './writerLock';

/** The calls that write, with the position of each path that they change. */
const writtenPaths = new Map<PropertyKey, number[]>([
  ['appendFile', [0]],
  ['chmod', [0]],
  ['chown', [0]],
  ['copyFile', [1]],
  ['cp', [1]],
  ['lchmod', [0]],
  ['lchown', [0]],
  ['link', [1]],
  ['lutimes', [0]],
  ['mkdir', [0]],
  ['mkdtemp', [0]],
  // A file handle can write later, so opening one counts as a write.
  ['open', [0]],
  ['rename', [0, 1]],
  ['rm', [0]],
  ['rmdir', [0]],
  ['symlink', [1]],
  ['truncate', [0]],
  ['unlink', [0]],
  ['utimes', [0]],
  ['writeFile', [0]],
]);

const mountPoints: Record<StorageRoot, string> = {
  'browser-store': '/inBrowser',
  'picked-folders': '/localFileSystem',
};

/** The store that holds a path, or nothing for the build cache and memory. */
function storeOf(path: unknown): StorageRoot | undefined {
  const target = normalize(String(path));
  return (Object.keys(mountPoints) as StorageRoot[]).find(
    (store) =>
      target === mountPoints[store] ||
      target.startsWith(`${mountPoints[store]}/`),
  );
}

/** The leases a write needs. It fails when this tab does not have one. */
function leasesFor(paths: unknown[]): WriterLease[] {
  const stores = new Set(paths.map(storeOf));
  return [...stores].flatMap((store) => {
    if (!store) return [];
    const lease = writerLease(store);
    if (!lease) throw new StorageNotOwnedError();
    return lease;
  });
}

/**
 * Refuses every write to a store that this tab does not own, and keeps the
 * lock until each write has settled. Without this, a write that comes after the
 * store was unmounted would succeed in memory and be lost.
 */
export function fenceWrites(fs: FileSystemObject): FileSystemObject {
  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      const positions = writtenPaths.get(method);
      if (!positions || typeof original !== 'function') return original;
      return async (...args: unknown[]) => {
        const leases = leasesFor(positions.map((position) => args[position]));
        const write = Promise.resolve(Reflect.apply(original, target, args));
        leases.forEach((lease) => lease.track(write));
        return write;
      };
    },
  });
  return new Proxy(fs, {
    get(target, property) {
      return property === 'promises' ? promises : Reflect.get(target, property);
    },
  });
}

const refuse = () => Promise.reject(new StorageNotOwnedError());
const refuseSync = () => {
  throw new StorageNotOwnedError();
};

/**
 * Stops a mounted file system from writing any further, also in the middle of
 * a call that has several steps. What was read before stays readable.
 */
export function refuseMountWrites(mount: FileSystem) {
  Object.assign(mount, {
    createFile: refuse,
    createFileSync: refuseSync,
    link: refuse,
    linkSync: refuseSync,
    mkdir: refuse,
    mkdirSync: refuseSync,
    rename: refuse,
    renameSync: refuseSync,
    rmdir: refuse,
    rmdirSync: refuseSync,
    touch: refuse,
    touchSync: refuseSync,
    unlink: refuse,
    unlinkSync: refuseSync,
    write: refuse,
    writeSync: refuseSync,
  });
}

const discard = () => Promise.resolve();
const discardSync = () => undefined;

/**
 * Drops what a failed write left in memory. Unmounting would otherwise write
 * it, although the author was told that it was not saved and another tab may
 * have changed the file since.
 */
export function discardMountWrites(mount: FileSystem) {
  Object.assign(mount, {
    touch: discard,
    touchSync: discardSync,
    write: discard,
    writeSync: discardSync,
  });
}
