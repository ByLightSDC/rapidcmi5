import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector, useStore } from 'react-redux';

import type { GitFS } from '../../services/storage/fileSystem';
import type { FolderTrouble } from '../../services/storage/pickedFolders';
import {
  isProjectLost,
  storeOfProject,
} from '../../services/storage/projectWork';
import { getRepoPath } from '../../services/storage/repository';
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
import { updateDirtyDisplay } from '../store/courseBuilderReducer';
import type { RootState } from '../store/store';

/** Why this tab no longer writes the project that was open. */
export type StorageEnd = 'handed-over' | 'lost';

/** How far a request for the permission to the folder has come. */
export type FolderAccess = 'needed' | 'asking' | 'refused' | 'granted';

type ProjectTroubles = Record<
  string,
  { trouble: FolderTrouble; access: FolderAccess }
>;

const roots: StorageRoot[] = ['browser-store', 'picked-folders'];

/**
 * Whether a dialog or a menu is open. Both can hold text that the author has
 * not submitted yet, and many keep it in fields that nothing else can read.
 * Some menus stay in the page while they are closed.
 */
const hasOpenDialog = () =>
  document.querySelector(
    '.MuiDialog-root:not(.MuiModal-hidden), .MuiPopover-root:not(.MuiModal-hidden)',
  ) !== null;

/**
 * Follows which stores this tab may write while projects are opened, handed
 * over to another tab, or lost to one.
 * @param closeProject Leaves the open project after its store was handed over.
 */
export function useStorageOwnership(gitFs: GitFS, closeProject: () => void) {
  const store = useStore<RootState>();
  const [heldStore, setHeldStore] = useState<StorageRoot | null>(null);
  const [storageEnd, setStorageEnd] = useState<StorageEnd | null>(null);

  // What keeps each project from reaching its folder. Work on a project can end
  // after another one was opened, so only the open one shows its trouble.
  const [troubles, setTroubles] = useState<ProjectTroubles>({});
  const openProject = useSelector((state: RootState) => {
    const { repoAccessObject } = state.repoManager;
    return repoAccessObject && getRepoPath(repoAccessObject);
  });
  const folder = openProject ? troubles[openProject] : undefined;
  useEffect(
    () =>
      gitFs.onFolderTrouble((trouble, project) =>
        setTroubles((all) => ({
          ...all,
          [project]: { access: all[project]?.access ?? 'needed', trouble },
        })),
      ),
    [gitFs],
  );

  /** Asks for the permission again. The next save then writes as before. */
  const askingFor = useRef(new Set<string>());
  const restoreAccess = async () => {
    const { repoAccessObject } = store.getState().repoManager;
    if (!repoAccessObject) return;
    const project = getRepoPath(repoAccessObject);
    if (askingFor.current.has(project)) return;
    askingFor.current.add(project);
    const setAccess = (access: FolderAccess) =>
      setTroubles(({ [project]: known, ...others }) =>
        known && access !== 'granted'
          ? { ...others, [project]: { ...known, access } }
          : others,
      );
    setAccess('asking');
    try {
      const isGranted = await gitFs.restoreAccess(repoAccessObject);
      setAccess(isGranted ? 'granted' : 'refused');
    } catch (error) {
      console.error('Failed to ask for the project folder:', error);
      setAccess('refused');
    } finally {
      askingFor.current.delete(project);
    }
  };

  const closeProjectRef = useRef(closeProject);
  useEffect(() => {
    closeProjectRef.current = closeProject;
  }, [closeProject]);

  useEffect(() => {
    const isProjectIn = (root: StorageRoot) => {
      const { repoAccessObject } = store.getState().repoManager;
      return (
        repoAccessObject !== null && storeOfProject(repoAccessObject) === root
      );
    };
    const stopAnswering = answerStoreRequests({
      hasUnsavedText: (root) => isProjectIn(root) && hasUnsavedText(),
      hasOpenDialog: (root) => isProjectIn(root) && hasOpenDialog(),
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
      for (const root of roots) {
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
        setTroubles({});
        // The store can be lost again before the opening has finished.
        const { repoAccessObject } = store.getState().repoManager;
        const isLost = repoAccessObject && isProjectLost(repoAccessObject);
        // The opening replaced the text that was left in a lost project.
        if (storageEnd === 'lost' && !isLost) {
          store.dispatch(updateDirtyDisplay({ counter: 0 }));
        }
        setStorageEnd(isLost ? 'lost' : null);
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
    folderTrouble: folder?.trouble ?? null,
    folderAccess: folder?.access ?? 'needed',
    restoreAccess,
  };
}
