import type { FileSystem, IndexFS } from '@zenfs/core';
import { dirname, normalize } from 'path-browserify';

type IndexedDirectories = Pick<FileSystem, 'mkdir'> & {
  index: Pick<IndexFS['index'], 'has' | 'delete'>;
};

/**
 * Wait for in-flight parent handles without serializing unrelated folders, and
 * forget a folder that could not be created.
 */
export function serializeDirectoryCreation<T extends IndexedDirectories>(
  fs: T,
): T {
  const createDirectory = fs.mkdir.bind(fs);
  const mkdir: FileSystem['mkdir'] = async (...args) => {
    const existed = fs.index.has(args[0]);
    try {
      return await createDirectory(...args);
    } catch (error) {
      // ZenFS lists the folder before creating it and keeps the entry when that
      // fails, which would block the name until the project is opened again.
      if (!existed) fs.index.delete(args[0]);
      throw error;
    }
  };
  const pending = new Map<string, Promise<void>>();

  fs.mkdir = (...args) => {
    const path = normalize(args[0]);
    const dependencies: Promise<void>[] = [];
    // Include this path to serialize duplicate requests and every parent to
    // keep WebAccess's inode/handle creation race protection.
    for (let ancestor = path; ; ancestor = dirname(ancestor)) {
      const dependency = pending.get(ancestor);
      if (dependency) dependencies.push(dependency);
      if (dirname(ancestor) === ancestor) break;
    }
    const result = Promise.all(dependencies).then(() => mkdir(...args));
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    pending.set(path, settled);
    void settled.then(() => {
      if (pending.get(path) === settled) pending.delete(path);
    });
    return result;
  };

  return fs;
}
