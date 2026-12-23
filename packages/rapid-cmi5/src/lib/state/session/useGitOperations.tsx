// hooks/useGitOperations.ts
import { useCallback, useState } from 'react';
import { gitErrorMessage } from '../../services/git/gitErrors';
import type { ModifiedFile } from '../../services/git/types';
import {
  CreateCloneType,
  CreateCommitType,
  ImportRepoZipType,
  PullType,
  PushType,
} from '../dialogs/CourseBuilderApiTypes';
import type { GitConfigType } from '../../services/git/types';
import { useDispatch, useSelector } from 'react-redux';
import {
  addRepo,
  fsType,
  recalculateFileTree,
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
import {
  cloneFailMessage,
  importFailMessage,
  pullFailMessage,
} from './constants';
import { repoNameInUseMessage } from '../../services/course/messages';
import {
  handleRepoDeletion,
  setRepoViewScrollTop,
} from '../store/courseBuilderReducer';
import JSZip from 'jszip';
import { getRepoAccess } from './GitContext';
import { useGitOperator } from './useGitOperator';
import { getRepoPath, GitFS } from '../../services/storage/fileSystem';
import { slugifyPath } from '../../services/course/useCourseOperationsUtils';

export const useGitOperations = (
  fsInstance: GitFS,
  repoAccessObject: RepoAccessObject | null,
) => {
  const [isPerformingOperation, setIsPerformingOperation] = useState(false);

  const dispatch = useDispatch<AppDispatch>();
  const gitOperator = useGitOperator(fsInstance, repoAccessObject);

  const { currentBranch, fileSystemType }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );

  const removeRepoFileSelection = () => {
    dispatch(setFileContent({ content: null, type: null }));
    dispatch(setSelectedFile(null));
  };

  const cloneRemoteRepo = async (req: CreateCloneType, folderKey?: string) => {
    // Redact: req carries the git password/token
    debugLog('clone repo', { ...req, repoPassword: '[redacted]' });
    const currentRepos = await gitOperator.listRepos(fileSystemType);

    if (currentRepos.includes(req.repoDirName)) {
      throw Error(repoNameInUseMessage);
    }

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

      // await fsInstance.writeModifiedFiles(r, []);
      debugLog('adding repo', r.repoName);
      dispatch(setRepoViewScrollTop(0));
      dispatch(addRepo(r.repoName));

      await setConfig(r, {
        authorEmail: req.authorEmail,
        authorName: req.authorName,
        remoteRepoUrl: req.repoRemoteUrl,
      });
    } catch (error) {
      debugLog('Failed to add repo ', req.repoDirName);
      const errorMessage = gitErrorMessage(error, cloneFailMessage);
      throw Error(errorMessage);
    }
  };

  const handleImportRepoZip = async (req: ImportRepoZipType) => {
    debugLog('import repo zip', req);

    const cleanedName = slugifyPath(req.repoDirName);

    const r: RepoAccessObject = { repoName: cleanedName, fileSystemType };

    if (!req.zipFile) return;

    // Browser storage keeps nothing of an import that failed, so a project that
    // is there afterwards was made by another tab and must not be deleted.
    const isStoredWhole = fsInstance.savesTogether(getRepoPath(r));

    // This check stays outside the try block because the catch deletes the repo.
    const currentRepos = await gitOperator.listRepos(fileSystemType);
    if (currentRepos.includes(cleanedName)) {
      throw Error(repoNameInUseMessage);
    }

    try {
      const arrayBuffer = await req.zipFile.arrayBuffer();

      const zip = await JSZip.loadAsync(arrayBuffer);
      await fsInstance.importGitRepoZip(zip, r);

      const remoteRepoUrls = await gitOperator.listRepoRemotes(r);
      await setConfig(r, {
        authorEmail: req.authorEmail,
        authorName: req.authorName,
        remoteRepoUrl: remoteRepoUrls[0]?.url || '',
      });

      debugLog('adding repo', cleanedName);
      dispatch(setRepoViewScrollTop(0));
      dispatch(addRepo(cleanedName));
      removeRepoFileSelection();
      dispatch(setCurrentRepo(cleanedName));
    } catch (error) {
      debugLog('Failed to import repo ', cleanedName);
      const errorMessage = gitErrorMessage(error, importFailMessage);
      if (!isStoredWhole) await fsInstance.deleteRepo(r);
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

  const stageFiles = async (modifiedFiles: ModifiedFile[]) => {
    try {
      setIsPerformingOperation(true);
      const r: RepoAccessObject = getRepoAccess(repoAccessObject);
      return await gitOperator.gitAddAllModified(r, modifiedFiles);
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

  const commit = async (req: CreateCommitType) => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);

    await gitOperator.setGitConfig(r, {
      authorEmail: req.authorEmail,
      authorName: req.authorName,
      remoteRepoUrl: currentGitConfig.remoteRepoUrl,
    });

    await gitOperator.gitCommit(
      r,
      req.commitMessage,
      req.authorEmail,
      req.authorName,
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

  const pushRepo = async (req: PushType) => {
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    await gitOperator.gitPush(r, req.repoUsername, req.repoPassword, req.force);
  };

  const setConfig = async (r: RepoAccessObject, req: GitConfigType) => {
    await gitOperator.setGitConfig(r, req);
    setCurrentGitConfig(req);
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

  const pullRepo = async (req: PullType) => {
    if (!currentBranch) return;
    const r: RepoAccessObject = getRepoAccess(repoAccessObject);
    debugLog('pulling repo', r.repoName);

    try {
      await gitOperator.gitPull(
        r,
        currentBranch,
        req.repoUsername,
        req.repoPassword,
        req.allowConflicts,
      );
      // Need to show the new files created or deleted from the pull
    } catch (error) {
      debugLog('Failed to pull repo', r.repoName);
      const errorMessage = gitErrorMessage(error, pullFailMessage);
      throw Error(errorMessage);
    } finally {
      void dispatch(recalculateFileTree(r));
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
    handleImportRepoZip,
    getFileDiff,
    handleRenameCurrentRepo,
    resolveGitConfig,
    isPerformingOperation,
  };
};
