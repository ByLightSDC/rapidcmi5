import { randomUuid } from '../../design-tools/course-builder/modals/courses/cmi5PlayerTests/cmi5LaunchLinks';

// Every export or player launch in the browser builds its package in a folder
// of its own under the editor's cache directory, and holds a Web Lock named for
// that folder while it runs. All tabs of the editor share the cache directory,
// so a tab that starts removes only the folders whose lock nobody holds: what a
// build left behind when its tab was closed or crashed.

/**
 * The editor's own directory in the origin private file system. The root of
 * that file system is shared with any host application, so the editor never
 * touches anything outside this directory. Earlier versions built every export
 * in one shared folder of `rapid-cmi5-cache` and cleared that directory at
 * start, so this version keeps out of it: a tab of either version can run
 * beside the other without removing what the other is building.
 */
export const BUILD_CACHE_DIRECTORY = 'rapid-cmi5-cache-v2';

/** Where the editor mounts its cache directory. */
export const BUILD_CACHE_ROOT = '/gitfs';

const BUILD_LOCK_PREFIX = 'rapid-cmi5:build:';

/** A directory handle that lists the names of its entries. */
type ListableDirectory = FileSystemDirectoryHandle & {
  keys(): AsyncIterable<string>;
};

// The DOM typings this project builds with do not declare the iterators of a
// directory handle, although every browser with a private file system has them.
function canList(
  directory: FileSystemDirectoryHandle,
): directory is ListableDirectory {
  return 'keys' in directory && typeof directory.keys === 'function';
}

function hasWebLocks() {
  return typeof navigator !== 'undefined' && Boolean(navigator.locks);
}

/**
 * Gives a build a new folder name and holds the lock named for it until the
 * build has finished, so that no other tab removes the folder meanwhile. The
 * build must create the folder only once it runs, which is after the lock is
 * held, and remove it before it returns.
 */
export async function withBuildLock<T>(
  build: (name: string) => Promise<T>,
): Promise<T> {
  // crypto.randomUUID exists only in secure contexts. Over plain HTTP the
  // cache is in memory, and the helper's fallback still gives a unique name.
  const name = randomUuid();
  // Without Web Locks no tab removes any build folder, so a build that cannot
  // take a lock is still never removed by another tab.
  if (!hasWebLocks()) return build(name);
  return navigator.locks.request(BUILD_LOCK_PREFIX + name, () => build(name));
}

/**
 * Removes the folders of the cache directory whose build no longer holds its
 * lock. The names are listed before the locks are read, and a build creates
 * its folder only after its lock is held, so every listed folder belongs to a
 * build whose lock shows as held or to one that has already ended.
 */
export async function removeAbandonedBuildFolders(
  cache: FileSystemDirectoryHandle,
) {
  if (!hasWebLocks() || !canList(cache)) return;

  const names: string[] = [];
  for await (const name of cache.keys()) names.push(name);

  const { held = [] } = await navigator.locks.query();
  const running = new Set(held.map((lock) => lock.name));

  for (const name of names) {
    if (running.has(BUILD_LOCK_PREFIX + name)) continue;
    try {
      await cache.removeEntry(name, { recursive: true });
    } catch (error) {
      // A folder that cannot be removed now is tried again at the next start.
      console.error(`Failed to remove the build folder ${name}:`, error);
    }
  }
}
