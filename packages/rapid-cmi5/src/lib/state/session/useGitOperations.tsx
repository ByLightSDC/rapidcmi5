// hooks/useGitOperations.ts
import { useCallback, useState } from 'react';
import type { CommitPlace, Reviewed } from '../../services/git/commitRules';
import { pullFailure } from '../../services/git/pullMessages';
import type { RemoteTarget } from '../../services/git/pullRules';
import {
  gitErrorMessage,
  RemoteChangeError,
} from '../../services/git/gitErrors';
import type { runPull } from '../../services/course/exclusiveSave';
import type { ModifiedFile } from '../../services/git/types';
import {
  CreateCloneType,
  CreateCommitType,
  PullType,
  PushType,
} from '../dialogs/CourseBuilderApiTypes';
import type { GitConfigType } from '../../services/git/types';
import { useDispatch, useSelector } from 'react-redux';
import {
  addRepo,
  fsType,
  removeRepo,
  RepoAccessObject,
  RepoState,
  setCurrentRepo,
  setCurrentWorkingDir,
  setFileContent,
  setSelectedFile,
} from '../store/repoManagerReducer';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import { AppDispatch, RootState } from '../store/store';
import { cloneFailMessage, pullFailMessage } from './constants';
import {
  handleRepoDeletion,
  setRepoViewScrollTop,
} from '../store/courseBuilderReducer';
import { getRepoAccess } from './GitContext';
import { useGitOperator } from './useGitOperator';
import { GitFS } from '../../services/storage/fileSystem';
import { StalledWriteError } from '../../services/storage/folderStore';
import { UnfinishedProjectError } from '../../services/storage/reserveRoot';
import { slugifyPath } from '../../services/course/useCourseOperationsUtils';

export const useGitOperations = (
  fsInstance: GitFS,
  repoAccessObject: RepoAccessObject | null,
) => {
  const [isPerformingOperation, setIsPerformingOperation] = useState(false);

  const dispatch = useDispatch<AppDispatch>();
  const gitOperator = useGitOperator(fsInstance, repoAccessObject);

  const { currentBranch }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );

  const removeRepoFileSelection = () => {
    dispatch(setFileContent({ content: null, type: null }));
    dispatch(setSelectedFile(null));
  };

  const cloneRemoteRepo = async (req: CreateCloneType, folderKey?: string) => {
    // Redact: req carries the git password/token
    debugLog('clone repo', { ...req, repoPassword: '[redacted]' });
    try {
      const r = await gitOperator.cloneRepo(
        req.repoDirName,
        fsType.localFileSystem,
        req.repoRemoteUrl,
        req.repoBranch,
        req.repoUsername,
        req.repoPassword,
        req.shallowClone,
        folderKey,
      );

      debugLog('adding repo', r.repoName);
      dispatch(setRepoViewScrollTop(0));
      dispatch(addRepo(r.repoName));
    } catch (error) {
      debugLog('Failed to add repo ', req.repoDirName);
      if (
        error instanceof StalledWriteError ||
        error instanceof UnfinishedProjectError
      )
        throw error;
      const errorMessage = gitErrorMessage(error, cloneFailMessage);
      throw Error(errorMessage);
    }
  };

  const [currentGitConfig, setCurrentGitConfig] = useState<GitConfigType>({
    authorEmail: '',
    authorName: '',
    remoteRepoUrl: '',
  });

  const revertFile = async (filepath: string) => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    await gitOperator.revertFileToHEAD(r, filepath);
  };

  const getFileDiff = async (filepath: string) => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);

    return await gitOperator.handleGetFileDiff(r, filepath);
  };

  const stageFile = useCallback(
    async (filepath: string) => {
      try {
        setIsPerformingOperation(true);
        const r: RepoAccessObject = getRepoAccess(repoAccessObject);
        await gitOperator.gitStageFile(r, filepath);
      } finally {
        setIsPerformingOperation(false);
      }
    },
    [gitOperator, repoAccessObject, setIsPerformingOperation],
  );

  const unStageFile = async (filepath: string) => {
    try {
      setIsPerformingOperation(true);
      const r: RepoAccessObject = getRepoAccess(repoAccessObject);
      await gitOperator.gitUnStageFile(r, filepath);
    } finally {
      setIsPerformingOperation(false);
    }
  };

  const stageFiles = async (
    modifiedFiles: ModifiedFile[],
    texts?: Record<string, string>,
  ) => {
    try {
      setIsPerformingOperation(true);
      const r: RepoAccessObject = getRepoAccess(repoAccessObject);
      return await gitOperator.gitAddAllModified(r, modifiedFiles, texts);
    } catch (error) {
      debugLogError('Could not stage files: ' + error);
      throw error;
    } finally {
      setIsPerformingOperation(false);
    }
  };

  const unstageFiles = async (modifiedFiles: ModifiedFile[]) => {
    try {
      setIsPerformingOperation(true);
      const r: RepoAccessObject = getRepoAccess(repoAccessObject);
      return await gitOperator.gitRemoveAllModified(r, modifiedFiles);
    } finally {
      setIsPerformingOperation(false);
    }
  };

  const commit = async (
    req: CreateCommitType,
    from?: CommitPlace | Reviewed,
  ) => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);

    await gitOperator.setGitAuthor(r, req);

    return gitOperator.gitCommit(
      r,
      req.commitMessage,
      req.authorEmail,
      req.authorName,
      from,
      req.branch || undefined,
    );
  };

  const stashChanges = async () => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    await gitOperator.gitStash(r);
  };

  const stashPopChanges = async (): Promise<ModifiedFile[]> => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    return await gitOperator.gitStashPop(r);
  };

  const pushRepo = async (req: PushType, target: RemoteTarget) => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    return gitOperator.gitPush(
      r,
      req.repoUsername,
      req.repoPassword,
      req.force,
      target,
    );
  };

  const setConfig = async (r: RepoAccessObject, req: GitConfigType) => {
    try {
      await gitOperator.setGitConfig(r, req);
      // A blank URL saves just the author. Clearing the displayed URL does not remove it.
      if (
        r === repoAccessObject &&
        currentGitConfig.remoteRepoUrl &&
        !req.remoteRepoUrl
      ) {
        throw new RemoteChangeError();
      }
      setCurrentGitConfig(req);
    } catch (error) {
      if (error instanceof RemoteChangeError) {
        setCurrentGitConfig((current) => ({
          ...current,
          authorName: req.authorName,
          authorEmail: req.authorEmail,
        }));
      }
      throw error;
    }
  };

  const changeRepo = async (repo: RepoAccessObject | string) => {
    dispatch(
      setCurrentRepo(typeof repo === 'string' ? slugifyPath(repo) : repo),
    );
    dispatch(setCurrentWorkingDir('/'));
  };

  const getCurrentGitConfig = async (r: RepoAccessObject) => {
    try {
      const gitConfig = await gitOperator.getGitConfig(r);
      return gitConfig;
    } catch (error) {
      return {
        authorName: '',
        authorEmail: '',
        remoteRepoUrl: '',
      } as GitConfigType;
    }
  };

  const gitCommitReset = async (commitHash: string) => {
    if (!currentBranch) return;
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    await gitOperator.resetBranch(r, currentBranch, commitHash);
  };

  const pullRepo = async (
    req: PullType,
    target: RemoteTarget,
    replaceFiles: typeof runPull,
    onFetched: (commit: string) => void,
  ) => {
    if (!currentBranch) return;
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    debugLog('pulling repo', r.repoName);

    try {
      const outcome = await gitOperator.gitPull(
        r,
        currentBranch,
        req.repoUsername,
        req.repoPassword,
        req.allowConflicts,
        target,
        replaceFiles,
        onFetched,
      );
      const failure = pullFailure(outcome, fsInstance.isElectron);
      if (failure) throw new Error(failure);
      return outcome;
    } catch (error) {
      debugLog('Failed to pull repo', r.repoName);
      const errorMessage = gitErrorMessage(error, pullFailMessage);
      throw Error(errorMessage);
    }
  };

  const handleRenameCurrentRepo = async (destR: RepoAccessObject) => {
    debugLog('rename repo');
    try {
      const srcR = getRepoAccess(repoAccessObject);
      await fsInstance.renameRepo(srcR, destR);
      dispatch(removeRepo(srcR.repoName));
      dispatch(addRepo(destR.repoName));
      dispatch(setCurrentRepo(destR));
    } catch (error) {
      debugLogError('Could not change the repo name');
      throw error;
    }
  };

  const deleteRepo = async (r: RepoAccessObject) => {
    debugLog('delete repo');

    try {
      // Handle synchronous task first, changing repo will set off UEs
      await fsInstance.deleteRepo(r);
      dispatch(setCurrentRepo(null));
      removeRepoFileSelection();
      dispatch(removeRepo(r.repoName));
      dispatch(handleRepoDeletion(r.repoName));
    } catch (error) {
      console.error(
        'Could not delete the old repository ' + (error as Error).message,
      );
    }
  };

  const resolveGitConfig = async (r: RepoAccessObject) => {
    const gitConfig = await getCurrentGitConfig(r);
    setCurrentGitConfig(gitConfig);
  };

  return {
    cloneRemoteRepo,
    deleteRepo,
    changeRepo,
    stageFiles,
    commit,
    stashChanges,
    stashPopChanges,
    pushRepo,
    pullRepo,
    gitCommitReset,
    setConfig,
    currentGitConfig,
    stageFile,
    unStageFile,
    unstageFiles,
    revertFile,
    getFileDiff,
    handleRenameCurrentRepo,
    resolveGitConfig,
    isPerformingOperation,
  };
};
