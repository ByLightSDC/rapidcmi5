import { getFailedMergePath } from '../../services/git/gitMetadata';
import { ReadCommitResult } from 'isomorphic-git';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ModifiedFile } from '../../services/git/types';

import { stagedStatuses } from '../../services/git/StatusMatrix';
import { RootState } from '../store/store';
import { useSelector } from 'react-redux';
import { RepoAccessObject, RepoState } from '../store/repoManagerReducer';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import {
  FolderStructWithMtime,
  getRepoPath,
  GitFS,
} from '../../services/storage/fileSystem';
import { useGitOperator } from './useGitOperator';

// A new file that was staged and then deleted leaves the index at the next
// commit, so it is not a change to list. Reading the status never writes the
// index.
const isListed = (file: ModifiedFile) => file.status !== 'added_then_deleted';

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
  // The list is out of date while the last full read of the status failed.
  const [isStatusStale, setIsStatusStale] = useState(false);

  const [modifiedFiles, setModifiedFiles] = useState<ModifiedFile[]>([]);
  const [stashFiles, setStashFiles] = useState<ModifiedFile[]>([]);
  const [hasOlderMerge, setHasOlderMerge] = useState(false);
  const [isInMerge, setIsInMerge] = useState<boolean>(false);

  const [gitRepoCommits, setGitRepoCommits] = useState<ReadCommitResult[]>([]);
  const [isHistoryUnread, setIsHistoryUnread] = useState(false);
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
    setHasOlderMerge(false);
    setGitRepoCommits([]);
    setIsHistoryUnread(false);
    setIsStatusStale(false);
  };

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
          : [await gitOperator.gitResolveFile(r, filepath)]);
      const open = openRepoRef.current;
      // Another project can be opened while a large file is staged.
      if (!open || getRepoPath(open) !== getRepoPath(r)) return;

      const affected = new Set(paths);
      const changed = status.filter(
        (file) =>
          isListed(file) &&
          file.status !== 'unknown' &&
          file.status !== 'unmodified',
      );
      setModifiedFiles((previous) => [
        ...previous.filter((file) => !affected.has(file.name)),
        ...changed,
      ]);
      // The modifiedFiles effect refreshes stash actions. Staging only changes
      // the index; it doesn't require reloading history or scanning the worktree.
    },
    [gitOperator],
  );

  const resolveDir = async (r: RepoAccessObject, dirpath: string) => {
    const status = await gitOperator.gitRepoStatus(r, [dirpath]);
    const changedFiles = status.filter(isListed);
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
          status = (await gitOperator.gitRepoStatus(r)).filter(isListed);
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

          // A new file that was staged and then deleted is in neither list.
          const { untracked, deleted } =
            await gitOperator.gitGetUntrackedAndDeletedFiles(r, allFilePaths);

          const untrackedSet = new Set(untracked);

          const trackedFiles = allFilePaths.filter(
            (path) => !untrackedSet.has(path),
          );

          const untrackedStatus: ModifiedFile[] = untracked.map((file) => {
            return { name: file, status: 'untracked' };
          });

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

        const isUnread =
          !commits.length && !(await gitOperator.isBeforeFirstCommit(r));
        setIsHistoryUnread(isUnread);

        // Only a branch without a commit has no stash to look for.
        if (commits.length || isUnread) await resolveStashStatus(r, status);
        else {
          setStashFiles([]);
          setCanStash(false);
          setCanPop(false);
        }

        try {
          const isMerging = await gitOperator.isInMerge(r);
          setIsInMerge(isMerging);
          // An older version noted only that the merge had failed.
          const isOlderMerge =
            !isMerging &&
            status.some((file) => file.status !== 'untracked') &&
            (await fsInstance.getFileContent(
              r,
              getFailedMergePath(fsInstance.isElectron),
            )) != null;
          setHasOlderMerge(isOlderMerge);
          if (isMerging || isOlderMerge) {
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
          setHasOlderMerge(false);
        }
        setIsStatusStale(false);
      } catch (error) {
        debugLogError('Failed to get repo status: ' + error);
        setIsStatusStale(true);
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

  const hasCommit = gitRepoCommits.length > 0 || isHistoryUnread;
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
    // A list that is out of date cannot tell what a commit would hold.
    setCanCommit(hasStaged && !isStatusStale);
    setCanStage(hasUnstaged && !isStatusStale);

    if (repoAccessObject && isGitLoaded && hasCommit) {
      resolveStashStatus(repoAccessObject, modifiedFiles).catch(() => {
        debugLogError('Could not retrieve stash status');
        setStashFiles([]);
        setCanStash(false);
        setCanPop(false);
      });
    }
  }, [
    modifiedFiles,
    hasCommit,
    isGitLoaded,
    isStatusStale,
    repoAccessObject,
    resolveStashStatus,
  ]);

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
    hasOlderMerge,
    markStatusStale: (r: RepoAccessObject) => {
      const open = openRepoRef.current;
      if (open && getRepoPath(open) === getRepoPath(r)) setIsStatusStale(true);
    },
    resetRepoStatus,
    resolveFile,
    resolveDir,
    resolveStashStatus,
    gettingRepoStatus: isGettingRepoStatus,
    isStatusStale,
  };
}
