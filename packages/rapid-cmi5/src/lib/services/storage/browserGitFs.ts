import type { Stats } from '@zenfs/core';
import type { FileSystemObject } from './fileSystem';
import { isGitMetadataPath } from '../git/gitMetadata';

const adapters = new WeakMap<object, FileSystemObject>();

// Every save reads through an adapter of its own, so all of them share this time.
let lastRacyCtime = 0;

/**
 * Hide Git metadata from working-tree directory listings in browser storage
 * and local folders.
 */
export function wrapBrowserGitFs(fs: FileSystemObject): FileSystemObject {
  const cached = adapters.get(fs);
  if (cached) return cached;

  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (typeof original !== 'function') return original;
      return (...args: unknown[]) => {
        let result = Reflect.apply(original, target, args);
        if (method === 'lstat' || method === 'stat') {
          result = (result as Promise<Stats | undefined>).then((stats) => {
            if (!stats) return stats;
            // ZenFS advances ctime on reads, invalidating Git's file and index caches.
            // Until the write millisecond ends, force a fresh comparison so a
            // second write of the same size cannot reuse the staged hash.
            if (stats.mtimeMs === Date.now()) {
              lastRacyCtime = Math.max(lastRacyCtime, stats.mtimeMs) + 1;
              stats.ctimeMs = lastRacyCtime;
            } else {
              stats.ctimeMs = stats.mtimeMs;
            }
            return stats;
          });
        }
        // Git normally ignores .git itself. Also hide our custom directory
        // during working-tree walks, including recursive add and stash.
        if (method === 'readdir') {
          result = Promise.resolve(result as Promise<string[]>).then(
            (entries) =>
              entries.filter((entry) => !isGitMetadataPath(String(entry))),
          );
        }
        return result;
      };
    },
  });
  const adapter = new Proxy(fs, {
    get(target, property) {
      return property === 'promises' ? promises : Reflect.get(target, property);
    },
  });
  adapters.set(fs, adapter);
  return adapter;
}
