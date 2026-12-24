import type { Stats } from '@zenfs/core';
import * as git from 'isomorphic-git';
import type { FileSystemObject } from './fileSystem';
import { hasErrorCode } from '../git/gitErrors';
import { isBrowserLocalPath, isGitMetadataPath } from '../git/gitMetadata';
import { isDamagedObject } from '../git/gitIndex';
import { withTimeout } from './withTimeout';

const adapters = new WeakMap<object, FileSystemObject>();

// Every save reads through an adapter of its own, so all of them share this time.
let lastRacyCtime = 0;

const FS_OP_WARN_MS = 5_000;
const FS_OP_TIMEOUT_MS = 60_000;

function watchFsOp<T>(label: string, op: Promise<T>): Promise<T> {
  const warn = setTimeout(
    () => console.warn(`[rc5] git fs op still pending after 5s: ${label}`),
    FS_OP_WARN_MS,
  );
  return withTimeout(`git fs op: ${label}`, op, FS_OP_TIMEOUT_MS).finally(() =>
    clearTimeout(warn),
  );
}

/**
 * Hide Git metadata from working-tree directory listings in browser storage
 * and local folders. Time out Git operations on browser-mounted local folders
 * so stalled File System Access handles produce useful errors.
 */
export function wrapBrowserGitFs(fs: FileSystemObject): FileSystemObject {
  const cached = adapters.get(fs);
  if (cached) return cached;

  /**
   * Takes away the link that a new one replaces. Git writes over it as over a
   * file, but storage makes a link only where nothing is.
   */
  const removeOldLink = async (filepath: string) => {
    const old = await fs.promises.lstat(filepath).catch((error: unknown) => {
      if (hasErrorCode(error, 'ENOENT')) return null;
      throw error;
    });
    if (old?.isSymbolicLink()) await fs.promises.unlink(filepath);
  };

  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (typeof original !== 'function') return original;
      return (...args: unknown[]) => {
        // A link is made at its second path, and its first one is where it leads.
        const place = args[method === 'symlink' ? 1 : 0];
        const filepath = typeof place === 'string' ? place : '';
        let result =
          method === 'symlink'
            ? removeOldLink(filepath).then(() =>
                Reflect.apply(original, target, args),
              )
            : Reflect.apply(original, target, args);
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
        // Git writes an object only when no file has its name, so one that a save
        // cut short is reported as missing.
        if (method === 'stat') {
          result = (result as Promise<Stats | undefined>).then(
            async (stats) => {
              if (stats && (await isDamagedObject(git, adapter, filepath)))
                throw Object.assign(
                  new Error(`ENOENT: the Git object is damaged, '${filepath}'`),
                  { code: 'ENOENT' },
                );
              return stats;
            },
          );
        }
        // Git normally ignores .git itself. Also hide our custom directory
        // during working-tree walks, including recursive add and stash.
        if (method === 'readdir') {
          result = Promise.resolve(result as Promise<string[]>).then(
            (entries) =>
              entries.filter((entry) => !isGitMetadataPath(String(entry))),
          );
        }
        return isBrowserLocalPath(filepath) && result instanceof Promise
          ? watchFsOp(`${String(method)} ${filepath}`, result)
          : result;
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
