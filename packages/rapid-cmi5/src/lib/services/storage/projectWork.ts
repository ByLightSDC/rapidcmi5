import { fsType, RepoAccessObject } from './repository';
import {
  isStoreLost,
  runStorageWork,
  StorageNotOwnedError,
  StorageRoot,
} from './writerLock';

const stores: Record<fsType, StorageRoot> = {
  [fsType.inBrowser]: 'browser-store',
  [fsType.localFileSystem]: 'picked-folders',
};

/** The store that holds a project. */
export const storeOfProject = (r: RepoAccessObject) => stores[r.fileSystemType];

/** Whether another page took the storage of a project away from this tab. */
export const isProjectLost = (r: RepoAccessObject) =>
  isStoreLost(storeOfProject(r));

/**
 * Runs an action on the open project as one step, so that another tab gets the
 * project before the action or after it, and never halfway. A project that was
 * lost may not even be readable, and the reason of a failed read would not tell
 * the author what is wrong, so the action then fails before it reads anything.
 */
export const runProjectWork = <T>(
  r: RepoAccessObject | null,
  work: () => Promise<T>,
): Promise<T> =>
  runStorageWork(async () => {
    if (r && isProjectLost(r)) throw new StorageNotOwnedError();
    return work();
  });
