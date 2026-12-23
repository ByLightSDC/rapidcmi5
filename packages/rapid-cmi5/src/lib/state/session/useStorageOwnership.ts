import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'react-redux';

import type { GitFS } from '../../services/storage/fileSystem';
import { fsType } from '../../services/storage/repository';
import { hasUnsavedText } from '../../services/storage/unsavedText';
import {
  answerStoreRequests,
  newTakeOverRequest,
  TakeOverResult,
} from '../../services/storage/writerHandover';
import {
  StorageHeldError,
  StorageRoot,
} from '../../services/storage/writerLock';
import type { RootState } from '../store/store';

/** Why this tab no longer writes the project that was open. */
export type StorageEnd = 'handed-over' | 'lost';

const stores: Record<fsType, StorageRoot> = {
  [fsType.inBrowser]: 'browser-store',
  [fsType.localFileSystem]: 'picked-folders',
};

/**
 * Follows which stores this tab may write while projects are opened, handed
 * over to another tab, or lost to one.
 * @param closeProject Leaves the open project after its store was handed over.
 */
export function useStorageOwnership(gitFs: GitFS, closeProject: () => void) {
  const store = useStore<RootState>();
  const [heldStore, setHeldStore] = useState<StorageRoot | null>(null);
  const [storageEnd, setStorageEnd] = useState<StorageEnd | null>(null);

  const closeProjectRef = useRef(closeProject);
  useEffect(() => {
    closeProjectRef.current = closeProject;
  }, [closeProject]);

  useEffect(() => {
    const isProjectIn = (root: StorageRoot) => {
      const { repoAccessObject } = store.getState().repoManager;
      return (
        repoAccessObject !== null &&
        stores[repoAccessObject.fileSystemType] === root
      );
    };
    const stopAnswering = answerStoreRequests({
      hasUnsavedText: (root) => isProjectIn(root) && hasUnsavedText(),
      handOver: async (root) => {
        const closing = gitFs.closeStore(root);
        if (isProjectIn(root)) {
          closeProjectRef.current();
          setStorageEnd('handed-over');
        }
        await closing;
      },
    });
    const stopListening = gitFs.onStoreLost((root) => {
      if (isProjectIn(root)) setStorageEnd('lost');
    });
    return () => {
      stopListening();
      stopAnswering();
      for (const root of Object.values(stores)) {
        gitFs
          .closeStore(root)
          .catch((error) =>
            console.error('Failed to close the project storage:', error),
          );
      }
    };
  }, [gitFs, store]);

  /** Runs an action that opens a project, and notes when another tab has it. */
  const trackOpening =
    <A extends unknown[]>(open: (...args: A) => Promise<void>) =>
    async (...args: A) => {
      try {
        await open(...args);
        setHeldStore(null);
        setStorageEnd(null);
      } catch (error) {
        if (error instanceof StorageHeldError) setHeldStore(error.store);
        throw error;
      }
    };

  const dismissHeldStore = useCallback(() => setHeldStore(null), []);

  const takeOverStore = useCallback(
    (root: StorageRoot): Promise<TakeOverResult> =>
      gitFs.takeOver(root, newTakeOverRequest()),
    [gitFs],
  );

  return {
    heldStore,
    dismissHeldStore,
    storageEnd,
    trackOpening,
    acquireStore: gitFs.acquireStore,
    takeOverStore,
  };
}
