import { join } from 'path-browserify';
import {
  getFailedMergePath,
  getGitDirectory,
} from '../../services/git/gitMetadata';
import { ReadCommitResult } from 'isomorphic-git';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ModifiedFile } from '../../services/git/types';

import { stagedStatuses } from '../../services/git/StatusMatrix';
import { RepoAccessObject } from '../store/repoManagerReducer';
import { debugLogError } from '@rapid-cmi5/ui';
import { useProjectFacts } from './useProjectFacts';
import {
  FolderStructWithMtime,
  statIfExists,
  getRepoPath,
  GitFS,
} from '../../services/storage/fileSystem';
import { useGitOperator } from './useGitOperator';
import { setReviewOpen } from '../../services/course/exclusiveSave';
import type { ReviewState } from '../../services/git/pullReview';

const noReview: ReviewState = { status: 'none' };

// A new file has nothing to stash or to compare once it is deleted, although
// the index still holds it.
const isOnlyNew = (file: ModifiedFile) =>
  file.status === 'untracked' || file.status === 'added_then_deleted';

/** Whether the files have to stay as they are for a review. */
export const isHoldingFiles = (review: ReviewState) =>
  review.status === 'outdated' ? review.isHalfway : review.status !== 'none';

export function useGitRepoStatus(
  repoAccessObject: RepoAccessObject | null,
  isGitLoaded: boolean,
  fsInstance: GitFS,
) {
  const gitOperator = useGitOperator(fsInstance, repoAccessObject);

  const runningRead = useRef<Promise<void>>();
  const nextRead = useRef<{ repo: RepoAccessObject; done: Promise<void> }>();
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
  const [pullReview, setPullReview] = useState(noReview);

  const [gitRepoCommits, setGitRepoCommits] = useState<ReadCommitResult[]>([]);
  const [isHistoryUnread, setIsHistoryUnread] = useState(false);
  const [canStage, setCanStage] = useState(false);
  const [canCommit, setCanCommit] = useState(false);
  const [canStash, setCanStash] = useState(false);
  const [canPop, setCanPop] = useState(false);

  const [numStaged, setNumStaged] = useState(0);
  const facts = useProjectFacts(
    repoAccessObject,
    gitOperator,
    fsInstance.isElectron,
  );

  const resetRepoStatus = async () => {
    setModifiedFiles([]);
    setCanCommit(false);
    setCanPop(false);
    facts.resetFacts();
    setNumStaged(0);
    setIsInMerge(false);
    setPullReview(noReview);
    setReviewOpen(false);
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
        (file) => file.status !== 'unknown' && file.status !== 'unmodified',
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
    const changedFiles = await gitOperator.gitRepoStatus(r, [dirpath]);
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
      // Listing stashes can create Git directories in a plain folder.
      const folder = getGitDirectory(getRepoPath(r), fsInstance.isElectron);
      if (!(await statIfExists(fsInstance.fs, join(folder, 'HEAD')))) {
        setStashFiles([]);
        setCanStash(false);
        setCanPop(false);
        return;
      }
      const stashList = await gitOperator.gitListStash(r);

      const stashStatus = await gitOperator.getStashStatus(r);

      if (stashStatus) {
        setStashFiles((prev) => {
          const isSame = JSON.stringify(prev) === JSON.stringify(stashStatus);
          return isSame ? prev : stashStatus;
        });
      }

      const stashableFiles = status.filter((f) => !isOnlyNew(f));

      const hasModified = stashableFiles.length > 0;
      const hasStashes = stashList.length > 0;

      setCanStash(hasModified && !hasStashes);
      setCanPop(hasStashes);
    },
    [gitOperator, fsInstance],
  );

  const readStatus = useCallback(
    async (r: RepoAccessObject) => {
      setIsGettingRepoStatus(true);

      try {
        const review = await gitOperator.readPullReview(r, []);
        const open = openRepoRef.current;
        if (open && getRepoPath(open) === getRepoPath(r)) {
          setPullReview(review);
          setReviewOpen(isHoldingFiles(review));
        }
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

        const commits = await gitOperator.gitCommits(r).catch(() => null);
        setGitRepoCommits(commits ?? []);
        setIsHistoryUnread(commits === null);

        // Only a branch without a commit has no stash to look for.
        if (!commits || commits.length) await resolveStashStatus(r, status);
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
            status.some((file) => !isOnlyNew(file)) &&
            (await fsInstance.getFileContent(
              r,
              getFailedMergePath(fsInstance.isElectron),
            )) != null;
          setHasOlderMerge(isOlderMerge);
          if (isMerging || isOlderMerge) {
            for (const file of status) {
              if (await gitOperator.hasConflictMarks(r, file)) {
                file.hasMergeConflict = true;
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
        setIsGettingRepoStatus(false);
      }
    },
    [fsInstance, gitOperator, resolveStashStatus],
  );

  /**
   * Reads the status of the whole project. A read that is running can have
   * passed the file that changed since, so the calls that come during one
   * share one more read after it.
   */
  const resolveGitRepoStatus = useCallback(
    (r: RepoAccessObject): Promise<void> => {
      const start = (repo: RepoAccessObject) => {
        const read = readStatus(repo).finally(() => {
          if (runningRead.current === read) runningRead.current = undefined;
        });
        runningRead.current = read;
        return read;
      };
      if (nextRead.current) {
        nextRead.current.repo = r;
        return nextRead.current.done;
      }
      if (!runningRead.current) return start(r);
      const done = runningRead.current
        .catch(() => undefined)
        .then(() => {
          const repo = nextRead.current?.repo ?? r;
          nextRead.current = undefined;
          return start(repo);
        });
      nextRead.current = { repo: r, done };
      return done;
    },
    [readStatus],
  );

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
    setGitRepoCommits,
    ...facts,
    checkError: isHistoryUnread
      ? 'The local commit history could not be read.'
      : facts.checkError,
    isInMerge,
    pullReview,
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
