import { getFailedMergePath } from '../../services/git/gitMetadata';
import { ReadCommitResult } from 'isomorphic-git';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ModifiedFile } from '../../design-tools/course-builder/GitViewer/Components/GitActions/GitFileStatus';

import { stagedStatuses } from '../../services/git/StatusMatrix';
import { RootState } from '../store/store';
import { useSelector } from 'react-redux';
import {
  RepoAccessObject,
  RepoState,
} from '../store/repoManagerReducer';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import {
  FolderStructWithMtime,
  getRepoPath,
  GitFS,
} from '../../services/storage/fileSystem';
import { useGitOperator } from './useGitOperator';

export function useGitRepoStatus(
  repoAccessObject: RepoAccessObject | null,
  isGitLoaded: boolean,
  fsInstance: GitFS,
) {
  const { currentBranch }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );
  const gitOperator = useGitOperator(fsInstance, repoAccessObject);

  const inFlightRef = useRef(false);
  // Work that started in an earlier render reads here which project is open.
  const openRepoRef = useRef(repoAccessObject);
  openRepoRef.current = repoAccessObject;
  const [isGettingRepoStatus, setIsGettingRepoStatus] = useState(false);

  const [modifiedFiles, setModifiedFiles] = useState<ModifiedFile[]>([]);
  const [stashFiles, setStashFiles] = useState<ModifiedFile[]>([]);
  const [isInMerge, setIsInMerge] = useState<boolean>(false);

  const [gitRepoCommits, setGitRepoCommits] = useState<ReadCommitResult[]>([]);
  const [canStage, setCanStage] = useState(false);
  const [canCommit, setCanCommit] = useState(false);
  const [canStash, setCanStash] = useState(false);
  const [canPop, setCanPop] = useState(false);

  const [canPush, setCanPush] = useState(false); //TODO
  const [unpushedCommits, setUnpushedCommits] = useState(0); //TODO
  const [numStaged, setNumStaged] = useState(0);
  const [isRepoConnectedToRemote, setIsRepoConnectedToRemote] = useState(true);

  const resolvePushStatus = async (r: RepoAccessObject) => {
    try {
      if (!currentBranch) return;

      const numberCommits = await gitOperator.getCommitsToPushCount(
        r,
        currentBranch,
      );
      setCanPush(numberCommits > 0);
      setUnpushedCommits(numberCommits);
    } catch (error) {
      debugLogError('Could not retrieve push status');
      setCanPush(false);
      setUnpushedCommits(0);
    }
  };

  const resetRepoStatus = async () => {
    setModifiedFiles([]);
    setCanCommit(false);
    setCanPop(false);
    setCanPush(false);
    setUnpushedCommits(0);
    setNumStaged(0);
    setIsInMerge(false);
    setGitRepoCommits([]);
  };

  const readFileStatus = useCallback(
    async (r: RepoAccessObject, filepath: string) => {
      const file = await gitOperator.gitResolveFile(r, filepath);
      if (file.status !== 'added_then_deleted') return file;
      // A new file that was staged and then deleted would still be committed.
      // It leaves the index here, like it does when the whole project is read.
      await gitOperator.gitUnStageFile(r, filepath);
      return gitOperator.gitResolveFile(r, filepath);
    },
    [gitOperator],
  );

  const resolveFile = useCallback(
    async (
      r: RepoAccessObject,
      filepath: string | string[],
      resolvedStatus?: ModifiedFile[],
    ) => {
      const paths = Array.isArray(filepath) ? filepath : [filepath];
      const status =
        resolvedStatus ??
        (Array.isArray(filepath)
          ? await gitOperator.gitRepoStatus(r, paths)
          : [await readFileStatus(r, filepath)]);
      const open = openRepoRef.current;
      // Another project can be opened while a large file is staged.
      if (!open || getRepoPath(open) !== getRepoPath(r)) return;

      const affected = new Set(paths);
      const changed = status.filter(
        (file) => file.status !== 'unknown' && file.status !== 'unmodified',
      );
      setModifiedFiles((previous) => [
        ...previous.filter((file) => !affected.has(file.name)),
        ...changed,
      ]);
      // The modifiedFiles effect refreshes stash actions. Staging only changes
      // the index; it doesn't require reloading history or scanning the worktree.
    },
    [gitOperator, readFileStatus],
  );

  const resolveDir = async (r: RepoAccessObject, dirpath: string) => {
    const status = await gitOperator.gitRepoStatus(r, [dirpath]);
    const isDeletedNewFile = (file: ModifiedFile) =>
      file.status === 'added_then_deleted';
    // A deleted new file leaves the index, like in readFileStatus.
    await gitOperator.gitRemoveFromIndex(
      r,
      status.filter(isDeletedNewFile).map(({ name }) => name),
    );
    const changedFiles = status.filter((file) => !isDeletedNewFile(file));
    const open = openRepoRef.current;
    // Another project can be opened while the status is read.
    if (!open || getRepoPath(open) !== getRepoPath(r)) return;

    const changed = new Set(changedFiles.map(({ name }) => name));
    // A new file that was removed again has no status, so it leaves the list.
    setModifiedFiles((previous) => [
      ...previous.filter(
        ({ name }) => !changed.has(name) && !name.startsWith(`${dirpath}/`),
      ),
      ...changedFiles,
    ]);
  };

  const flattenFolders = (
    folders: FolderStructWithMtime[],
  ): FolderStructWithMtime[] => {
    const result: FolderStructWithMtime[] = [];

    function recurse(folderList: FolderStructWithMtime[]) {
      for (const folder of folderList) {
        result.push(folder);
        if (folder.children) {
          recurse(folder.children);
        }
      }
    }

    recurse(folders);
    return result;
  };

  const resolveStashStatus = useCallback(
    async (r: RepoAccessObject, status: ModifiedFile[]) => {
      const stashList = await gitOperator.gitListStash(r);

      const stashStatus = await gitOperator.getStashStatus(r);

      if (stashStatus) {
        setStashFiles((prev) => {
          const isSame = JSON.stringify(prev) === JSON.stringify(stashStatus);
          return isSame ? prev : stashStatus;
        });
      }

      const stashableFiles = status.filter((f) => f.status !== 'untracked');

      const hasModified = stashableFiles.length > 0;
      const hasStashes = stashList.length > 0;

      setCanStash(hasModified && !hasStashes);
      setCanPop(hasStashes);
    },
    [gitOperator],
  );

  const resolveGitRepoStatus = useCallback(
    async (r: RepoAccessObject) => {
      if (inFlightRef.current) return;

      inFlightRef.current = true;
      setIsGettingRepoStatus(true);

      try {
        const repoPath = getRepoPath(r);
        let status: ModifiedFile[];

        if (fsInstance.isElectron) {
          status = await gitOperator.gitRepoStatus(r);
        } else {
          const folderStructure = await fsInstance.getFolderStructureWithMtime(
            repoPath,
            '',
          );
          const flattenedStruct = flattenFolders(folderStructure).filter(
            (node) => !node.isBranch,
          );

          // Get all file paths
          const allFilePaths = flattenedStruct.map((folder) => folder.id);

          // Get untracked files
          const { untracked, deleted, needsUnstage } =
            await gitOperator.gitGetUntrackedAndDeletedFiles(r, allFilePaths);

          const untrackedSet = new Set(untracked);

          const trackedFiles = allFilePaths.filter(
            (path) => !untrackedSet.has(path),
          );

          const untrackedStatus: ModifiedFile[] = untracked.map((file) => {
            return { name: file, status: 'untracked' };
          });

          // unstage these files
          const unstageFiles = await gitOperator.gitRepoStatus(r, needsUnstage);
          await gitOperator.gitRemoveAllModified(r, unstageFiles);

          const combined = [...deleted, ...trackedFiles];
          status =
            combined.length > 0
              ? await gitOperator.gitRepoStatus(r, combined)
              : [];
          status = [...status, ...untrackedStatus];
        }

        setModifiedFiles((prev) => {
          const isSame = JSON.stringify(prev) === JSON.stringify(status);
          return isSame ? prev : status;
        });

        const commits = await gitOperator.gitCommits(r);
        setGitRepoCommits(commits);

        await resolveStashStatus(r, status);

        try {
          const res = await fsInstance.getFileContent(
            r,
            getFailedMergePath(fsInstance.isElectron),
          );
          const mergeFileExists = res != null;
          setIsInMerge(mergeFileExists);
          if (mergeFileExists) {
            for (const file of status) {
              // this could be a file with merge conflicts
              if (
                file.status === 'staged_with_changes' ||
                file.status === 'modified'
              ) {
                const res = await fsInstance.getFileContent(r, file.name);
                if (!res) continue;

                const conflictRegex = /^<{7}[\s\S]*?={7}[\s\S]*?>{7}/m;
                if (conflictRegex.test(res?.content)) {
                  file.hasMergeConflict = true;
                }
              }
            }
          }
        } catch (error) {
          setIsInMerge(false);
        }
      } catch (error) {
        debugLogError('Failed to get repo status: ' + error);
        throw error;
      } finally {
        inFlightRef.current = false;
        setIsGettingRepoStatus(false);
      }
    },
    [fsInstance, gitOperator, resolveStashStatus],
  );

  const resolveRemoteRepoStatus = async (r: RepoAccessObject) => {
    try {
      const remoteRepos = await gitOperator.listRepoRemotes(r);
      setIsRepoConnectedToRemote(remoteRepos.length > 0);
    } catch (error) {
      debugLog('Failed to list repo remotes:', error);
      setIsRepoConnectedToRemote(false);
    }
  };

  useEffect(() => {
    if (!repoAccessObject) {
      return;
    }
    let hasStaged = false;
    let hasUnstaged = false;
    let numOfStaged = 0;

    for (const file of modifiedFiles) {
      if (stagedStatuses.includes(file.status)) {
        hasStaged = true;
        numOfStaged++;
      } else {
        hasUnstaged = true;
      }
    }
    setNumStaged(numOfStaged);
    setCanCommit(hasStaged);
    setCanStage(hasUnstaged);

    if (repoAccessObject && isGitLoaded) {
      resolveStashStatus(repoAccessObject, modifiedFiles).catch(() => {
        debugLogError('Could not retrieve stash status');
        setStashFiles([]);
        setCanStash(false);
        setCanPop(false);
      });
    }
  }, [modifiedFiles, isGitLoaded, repoAccessObject, resolveStashStatus]);

  return {
    modifiedFiles,
    stashFiles,
    gitRepoCommits,
    canStage,
    canCommit,
    setCanCommit,
    canStash,
    canPop,
    numStaged,
    resolveGitRepoStatus,
    resolveRemoteRepoStatus,
    setGitRepoCommits,
    resolvePushStatus,
    canPush,
    unpushedCommits,
    isRepoConnectedToRemote,
    setIsRepoConnectedToRemote,
    isInMerge,
    resetRepoStatus,
    resolveFile,
    resolveDir,
    resolveStashStatus,
    gettingRepoStatus: isGettingRepoStatus,
  };
}
