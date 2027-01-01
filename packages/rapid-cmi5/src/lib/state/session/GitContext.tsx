/* eslint-disable @typescript-eslint/no-empty-function */

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { Buffer } from 'buffer';

import { basename, dirname, join } from 'path-browserify';
import { nanoid } from '@reduxjs/toolkit';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { CourseData, DirMeta } from '@rapid-cmi5/cmi5-build-common';
import {
  CreateCommitType,
  CreateCourseType,
  ConfirmLabLinks,
  DownloadCmi5Outcome,
  DownloadCmi5Type,
  PullType,
  PushType,
} from '../dialogs/CourseBuilderApiTypes';
import {
  DestinationChangeError,
  errorMessage,
  SlideChangedError,
  StagingNotConfirmedError,
} from '../../services/git/gitErrors';
import type {
  CommitOutcome,
  CommitPlace,
  Reviewed,
} from '../../services/git/commitRules';
import type { GitConfigType } from '../../services/git/types';
import {
  holdTypedAccount,
  type TypedSignIn,
} from '../../services/git/typedAccounts';
import { describeTarget } from '../../services/git/destinations';
import type { RemoteAction, RemoteTarget } from '../../services/git/pullRules';
import {
  findRemoteTarget,
  remoteReadTimeout,
} from '../../services/git/remoteTargets';

import { type SlidePlace, ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import {
  debugLog,
  debugLogError,
  defaultCourseData,
  setModal,
  useToaster,
} from '@rapid-cmi5/ui';
import { warningModalId } from '../dialogs/constants';
import type { CloneProject, ModifiedFile } from '../../services/git/types';
import { ReadCommitResult } from 'isomorphic-git';
import {
  type NewProject,
  ProjectNotOpenedError,
  writeNewProject,
} from '../../services/course/writeNewProject';
import { getGitDirectory } from '../../services/git/gitMetadata';
import type { ProjectFacts } from '../../services/git/projectFacts';
import {
  applyFailure,
  commitWarning,
  indexBehindMessage,
  notPutBackMessage,
  notStagedMessage,
} from '../../services/git/pullMessages';
import {
  type ApplyRequest,
  canEndReview,
  type Decision,
  type ReviewState,
} from '../../services/git/pullReview';
import type { PullOutcome } from '../../services/git/pullRules';
import type { ProjectChanges } from '../../services/git/projectChanges';
import { emptyProjectFacts } from './useProjectFacts';
import {
  stagedStatuses,
  type FileStatus,
} from '../../services/git/StatusMatrix';
import { isHoldingFiles, useGitRepoStatus } from './useGitRepoStatus';
import { useGitOperations } from './useGitOperations';
import {
  courseCreatedNotStagedMessage,
  courseRenamedNotStagedMessage,
  gitStatusNotReadMessage,
  gitStatusNotReadTitle,
  statusNotReadAfterCommitMessage,
  statusNotReadAfterSaveMessage,
  statusNotReadAgainMessage,
  unfinishedSaveMessage,
} from './constants';
import {
  nameInUse,
  UnfinishedProjectError,
} from '../../services/storage/reserveRoot';
import {
  runFilesChange,
  assertNoExclusiveWork,
  assertNoOpenReview,
  runPull,
  runReviewStep,
  runUpload,
} from '../../services/course/exclusiveSave';
import {
  courseIdKeptMessage,
  sandBoxName,
  sandboxBlockedMessage,
  slidePathsKeptMessage,
  earlierVersionMessage,
  unsavedHalfwayMessage,
  unsavedInReviewMessage,
  unsavedFileMessage,
  unsavedTextMessage,
} from '../../services/course/messages';
import { hasTextToSave, unsavedFile } from '../../services/storage/unsavedText';
import {
  AuthorError,
  CommitRefusedError,
} from '../../services/course/authorError';
import { FileRenameError } from '../../services/course/partialSaveError';
import { useCourseOperations } from './useCourseOperations';
import { type SavedCourse, usePublishActions } from './usePublishActions';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import { INode } from 'react-accessible-treeview';
import {
  FileContent,
  OpenedRepo,
  getRepoPath,
  type KeptInCopy,
  statIfExists,
} from '../../services/storage/fileSystem';
import { useGitOperator } from './useGitOperator';
import { useStorageOwnership } from './useStorageOwnership';
import type { FolderAccess, StorageEnd } from './useStorageOwnership';
import { withTimeout } from '../../services/storage/withTimeout';
import type { TakeOverResult } from '../../services/storage/writerHandover';
import { runProjectWork } from '../../services/storage/projectWork';
import { runStorageWork } from '../../services/storage/writerLock';
import type { StorageRoot } from '../../services/storage/writerLock';
import type {
  ChosenFolder,
  FolderTrouble,
} from '../../services/storage/pickedFolders';
import type { RepositoryCompatibilityWarning } from '../../services/storage/repositoryCompatibility';

import {
  openCourse,
  setIsLessonMounted,
  setRepoViewScrollTop,
  changeViewMode,
  currentViewMode,
  hasUnfinishedSave,
  countFileChange,
  endFileChange,
  setIsChangingFiles,
  setOpeningSlide,
  setMatchedSlides,
  forgetSavedSlides,
  isListed,
} from '../store/courseBuilderReducer';
import {
  RepoAccessObject,
  RepoState,
  fsType,
  recalculateFileTree,
  setCurrentFileSystemType,
  setCurrentRepo,
  setFileContent,
  setSelectedFile,
  setLastSelectedPath,
  addRepo,
  countEndedAction,
  setCurrentBranch,
  setAllBranches,
  Course,
  setLoadingState,
  LoadingState,
  currentRepoAccessObjectSel,
} from '../store/repoManagerReducer';
import { AppDispatch, RootState } from '../store/store';
import { getFsInstance } from '../../services/storage/gitFsInstance';
import {
  assertNoCourseNames,
  writeSampleCourses,
  createUniquePath,
  findAllCourses,
  slugifyPath,
} from '../../services/course/useCourseOperationsUtils';

import { useRapidCmi5Opts } from './RapidCmi5OptsContext';

const RESOLVE_STEP_TIMEOUT_MS = 90_000;

interface IGitContext {
  currentCourse?: Course | null;
  currentRepo: string | null;
  availableCourses: Course[];
  availableRepos: string[];
  gitRepoCommits: ReadCommitResult[];
  canStage: boolean;
  canCommit: boolean;
  canStash: boolean;
  canPop: boolean;
  canPush: boolean;
  isFsLoaded: boolean;
  isGitLoaded: boolean;
  pushBranch?: string;
  unpushedCommits: number | null;
  isRepoConnectedToRemote: boolean | null;
  noPushConfirmed: boolean;
  checkError: string | null;
  readProjectFacts: () => ProjectFacts;
  /** Compares the project with its last commit, by course and lesson. */
  readChanges: (
    onCompared?: (count: number) => void,
  ) => Promise<ProjectChanges>;
  /** Reads a file of a commit, or of the project for the version 'current'. */
  readVersion: (version: string, path: string) => Promise<Uint8Array | null>;
  currentGitConfig: GitConfigType;
  isElectron: boolean;
  handleChangeRepo: (repo: RepoAccessObject | string) => void;
  handleChangeFileSystem: (fsType: fsType) => void;
  handleChangeRepoName: (name: string) => void;
  /** Opens a saved course, on this slide if there is one. */
  handleLoadCourse: (
    coursePath: string,
    slide?: SlidePlace,
    canLeaveFields?: () => boolean,
  ) => Promise<void>;
  handleDiscardChanges: (canClose: boolean) => Promise<void>;
  handlePathExists: (path: string) => Promise<boolean>;
  handleBlobImageFile: (
    r: RepoAccessObject,
    filePath: string,
    fileType: string,
  ) => Promise<Blob | MediaSource | null>;

  handleStageAll: (
    useCache?: boolean,
    changedFiles?: string[],
    /** Also stages the slides of earlier saves that were not staged. */
    withSavedSlides?: boolean,
    onListed?: (paths: string[]) => void,
  ) => Promise<string[] | undefined>;
  handleGetDiff: (
    filepath: string,
  ) => Promise<{ oldFile: string; newFile: string }>;
  handleUnstageAll: () => Promise<void>;
  handleGitStashChanges: () => Promise<void>;
  handleGitStashPopChanges: () => Promise<void>;
  handleGitCommitReset: (commitHash: string) => Promise<void>;
  handlePull: (req: PullType) => Promise<void>;
  handleDownloadCmi5Zip: (
    req: DownloadCmi5Type,
    reportMissingSlide?: (message: string) => void,
    confirmLinks?: ConfirmLabLinks,
  ) => Promise<DownloadCmi5Outcome>;
  clearExport: () => void;
  readSavedCourse: (
    reportMissingSlide?: (message: string) => void,
  ) => Promise<SavedCourse | undefined>;
  /** The bytes of the package, unless this host cannot tell before it is built. */
  measurePackage: (course: SavedCourse) => Promise<number | undefined>;
  syncCurrentCourseWithGit: (
    courseData: CourseData,
    hasTypedText?: () => boolean,
  ) => Promise<string[]>;
  /** Clones a project, and resolves when it is open. */
  cloneProject: CloneProject;
  handleDeleteCurrentRepo: () => Promise<void>;
  handleDeleteCourse: (courseName: string) => Promise<void>;
  /** The course that is being deleted now, or null. */
  deletingCourse: string | null;
  /**
   * Commits what is staged, or what the author has reviewed. A caller with its
   * own notice passes a function for a status not read, and names the files that
   * were left out.
   */
  handleCommit: (
    req: CreateCommitType,
    from?: CommitPlace | Reviewed,
    onStatusUnread?: () => void,
  ) => Promise<CommitOutcome | undefined>;
  handleCheckoutBranch: (branch: string) => Promise<void>;
  handleResolveMerge: () => Promise<void>;
  handleGitSetConfig: (req: GitConfigType) => void;
  handleCreateCourse: (
    req: CreateCourseType,
    canLeaveFields?: () => boolean,
  ) => Promise<void>;
  handleStageFile: (filepath: string) => Promise<void>;
  /** The status is unknown for a file that Git ignores or that is not there. */
  readFileStatus: (filepath: string) => Promise<FileStatus>;
  handleUnStageFile: (filepath: string) => Promise<void>;
  handleGetUniqueFilePath: (
    r: RepoAccessObject,
    slideTitle: string,
    currentAuDir: string,
    extension?: string,
  ) => Promise<string>;
  handleGetUniqueDirPath: (
    r: RepoAccessObject,
    slideTitle: string,
    currentAuDir: string,
  ) => Promise<string>;
  handleRevertFile: (filepath: string) => void;
  handleRemoveFile: (filepath: string) => Promise<void>;
  handleCreateFile: (
    filepath: string,
    isDir: boolean,
    data?: string | Uint8Array,
  ) => Promise<void>;
  handleUpdateFile: (filepath: string, data: string) => Promise<void>;
  /** Fails when a course names the file or folder, before anything is asked. */
  assertCanMoveFile: (path: string) => Promise<void>;
  handleDeleteFile: (filepath: string, isDir: boolean) => Promise<void>;
  handleRenameFile: (
    oldFilepath: string,
    newName: string,
    isDir: boolean,
  ) => Promise<void>;
  handleGetFileContents: (filepath: string) => Promise<FileContent | null>;
  handleCopyFile: (src: string, dest: string) => Promise<void>;
  handleNavToDesigner: () => void;
  handleNavToGitView: () => Promise<void>;
  handleNavToFile: (filePath: string) => void;
  /** A caller with its own notice passes a function for a status not read. */
  handlePushRepo: (req: PushType, onStatusUnread?: () => void) => Promise<void>;
  /** Reads where a pull or a push of the open project goes. */
  getRemoteTarget: (action: RemoteAction) => Promise<RemoteTarget | undefined>;
  modifiedFiles: ModifiedFile[];
  stashFiles: ModifiedFile[];
  isInMerge: boolean;
  /** What the last read of the status found of a pull that waits for decisions. */
  pullReview: ReviewState;
  handleReadReview: (decisions: readonly Decision[]) => Promise<ReviewState>;
  handleApplyReview: (request: Required<ApplyRequest>) => Promise<void>;
  /** Returns the files that hold neither version and stay as they are. */
  handlePutBackReview: () => Promise<void>;
  handleEndReview: () => Promise<void>;
  hasOlderMerge: boolean;
  numStaged: number;
  handleGetCourseData: (coursePath: string) => Promise<CourseData>;
  directoryTree: INode<IFlatMetadata>[];
  handleRenameCourse: (
    newCourseName: string,
    storeSlide?: () => boolean,
  ) => Promise<void>;
  /** Makes a project with its first course, and resolves when it is open. */
  createProject: (
    project: NewProject,
    onStep: (step: 'folder' | 'course' | 'opening') => void,
  ) => Promise<void>;
  openSandbox: () => Promise<void>;
  getLocalFolders: () => Promise<DirMeta[]>;
  openLocalRepo: (
    id?: string,
    onCompatibilityWarning?: RepositoryCompatibilityWarning,
  ) => Promise<void>;
  /** Opens another folder for a recent project, once the author confirms it. */
  locateLocalRepo: (
    id: string,
    confirm: (folder: ChosenFolder) => Promise<boolean>,
    onCompatibilityWarning?: RepositoryCompatibilityWarning,
  ) => Promise<void>;
  deleteRecentProject: (id: string) => Promise<void>;
  getDirHandle: () => Promise<FileSystemDirectoryHandle | null>;
  gettingRepoStatus: boolean;
  isStatusStale: boolean;
  handleReadStatus: () => Promise<void>;
  downloadCmi5Player?: () => Promise<Pick<Response, 'blob'>>;
  /** The store that could not be opened because another tab writes it. */
  heldStore: StorageRoot | null;
  dismissHeldStore: () => void;
  /** Why this tab no longer writes the project that was open, if so. */
  storageEnd: StorageEnd | null;
  /** Gets a store for this tab, or fails while another tab writes it. */
  acquireStore: (store: StorageRoot) => Promise<void>;
  /** Asks the other tab for a store and waits for its answer. */
  takeOverStore: (store: StorageRoot) => Promise<TakeOverResult>;
  /** What keeps the open project from reaching its folder, if anything. */
  folderTrouble: FolderTrouble | null;
  folderAccess: FolderAccess;
  /** Asks the author to allow the folder again. Call it right after a click. */
  restoreAccess: () => Promise<void>;
}

interface tProviderProps {
  isEnabled?: boolean;
  children?: JSX.Element;
}

/**
 * Context for Building CMI5 Course
 * @see ICourseBuilderContext
 * @return {Context} React Context
 */
const defaultGitContext: IGitContext = {
  currentRepo: null,
  currentCourse: null,
  availableCourses: [],
  availableRepos: [],
  canStage: false,
  canCommit: false,
  canStash: false,
  canPop: false,
  canPush: false,
  isFsLoaded: false,
  isGitLoaded: false,
  unpushedCommits: null,
  isRepoConnectedToRemote: null,
  noPushConfirmed: false,
  checkError: null,
  readProjectFacts: emptyProjectFacts,
  readChanges: async () => ({
    commit: null,
    reviewed: { branch: null, commit: null, files: new Map() },
    courses: [],
    files: [],
    problems: [],
    hasAppData: false,
  }),
  readVersion: async () => null,
  currentGitConfig: {} as GitConfigType,
  gitRepoCommits: [],
  handlePathExists: async () => false,
  handleBlobImageFile: async (r, filePath, fileType) => null,
  handleDeleteCurrentRepo: async () => {},
  handleDeleteCourse: async () => {},
  deletingCourse: null,
  handleGitStashChanges: async () => {},
  handleGitStashPopChanges: async () => {},
  handleGitCommitReset: async () => {},
  handleChangeRepo: () => {},
  handleChangeFileSystem: () => {},
  handleChangeRepoName: () => {},
  handleGitSetConfig: () => {},
  cloneProject: async (): Promise<void> => {},
  handleCommit: async () => undefined,
  handleResolveMerge: async () => {},
  handleLoadCourse: async (): Promise<void> => {},
  handleDiscardChanges: async (): Promise<void> => {},
  handleCheckoutBranch: async () => {},
  handlePull: async (): Promise<void> => {},
  handleDownloadCmi5Zip: async () => 'canceled',
  clearExport: () => undefined,
  readSavedCourse: async () => undefined,
  measurePackage: async () => undefined,
  handleNavToDesigner: () => {},
  handleNavToGitView: async () => {},
  handleNavToFile: () => {},
  handleStageAll: async () => undefined,
  handleGetDiff: async () => ({ oldFile: '', newFile: '' }),
  handleUnstageAll: async () => {},
  modifiedFiles: [],
  isElectron: false,
  isInMerge: false,
  pullReview: { status: 'none' },
  handleReadReview: async () => ({ status: 'none' }),
  handleApplyReview: async () => {},
  handlePutBackReview: async () => undefined,
  handleEndReview: async () => {},
  hasOlderMerge: false,
  stashFiles: [],
  handleStageFile: async () => {},
  readFileStatus: async () => 'unknown',
  handleUnStageFile: async () => {},
  handleGetUniqueFilePath: async (
    r: RepoAccessObject,
    slideTitle: string,
    currentAuDir: string,
    extension?: string,
  ): Promise<string> => '',
  handleGetUniqueDirPath: async (
    r: RepoAccessObject,
    auDir: string,
    repoPath: string,
  ): Promise<string> => '',
  assertCanMoveFile: async (_path: string): Promise<void> => {},
  handleRenameFile: async (
    _oldpath: string,
    _newname: string,
    _isDir: boolean,
  ): Promise<void> => {},
  handleUpdateFile: async (
    _filePath: string,
    _data: string,
  ): Promise<void> => {},
  handleCreateFile: async (
    _filePath: string,
    _isDir: boolean,
    _data?: string | Uint8Array,
  ): Promise<void> => {},
  handleDeleteFile: async (
    _filePath: string,
    _isDir: boolean,
  ): Promise<void> => {},
  handleGetFileContents: async (
    _filePath: string,
  ): Promise<FileContent | null> => null,
  handleCopyFile: async (_src: string, _dest: string): Promise<void> => {},
  handleRevertFile: () => {},
  handleRemoveFile: async () => {},
  syncCurrentCourseWithGit: async () => [],
  handleCreateCourse: async () => {},
  handlePushRepo: async () => {},
  getRemoteTarget: async () => undefined,
  handleGetCourseData: async (_coursePath: string): Promise<CourseData> =>
    defaultCourseData,
  directoryTree: [],
  handleRenameCourse: async () => {},
  createProject: async () => {},
  numStaged: 0,
  getLocalFolders: async (): Promise<DirMeta[]> => [],
  openSandbox: async (): Promise<void> => {},
  openLocalRepo: async (): Promise<void> => {},
  locateLocalRepo: async (): Promise<void> => {},
  deleteRecentProject: async (): Promise<void> => {},
  getDirHandle: async (): Promise<FileSystemDirectoryHandle | null> => null,
  gettingRepoStatus: false,
  isStatusStale: false,
  handleReadStatus: async () => {},
  heldStore: null,
  dismissHeldStore: () => {},
  storageEnd: null,
  acquireStore: async () => {},
  takeOverStore: async () => ({ requestId: '', status: 'done' }),
  folderTrouble: null,
  folderAccess: 'needed',
  restoreAccess: async () => {},
};

export const GitContext = createContext<IGitContext>(defaultGitContext);

//Required for files
if (typeof window !== 'undefined' && !window.Buffer) {
  window.Buffer = window.Buffer || Buffer;
}

export const getRepoAccess = (repoAccessObject: RepoAccessObject | null) => {
  if (!repoAccessObject) throw Error('Repo access object was not defined');
  return repoAccessObject;
};

/**
 * Makes an action count as one piece of storage work, so that another tab gets
 * the project before the action or after it, and never halfway.
 */
const asOneStep =
  <A extends unknown[], T>(action: (...args: A) => Promise<T>) =>
  (...args: A) =>
    runStorageWork(() => action(...args));

// Project Context Provider
// Simple functions should stay in their own hooks, functions which need data from other hooks should be created
// in this context
export const GitContextProvider = (props: tProviderProps) => {
  const { children } = props;
  const rapidCmi5Opts = useRapidCmi5Opts();
  const { developerTools } = rapidCmi5Opts;
  const gitFs = getFsInstance();
  const isElectron = gitFs.isElectron;

  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<RootState>();
  const displayToaster = useToaster();
  const viewMode = useSelector(currentViewMode);

  const {
    availableRepos,
    repoAccessObject,
    fileState,
    allBranches,
    currentBranch,
    fileSystemType,
  }: RepoState = useSelector((state: RootState) => state.repoManager);

  const gitOperator = useGitOperator(gitFs, repoAccessObject);
  const availableCourses = fileState?.availableCourses ?? [];
  const currentCourse = fileState.selectedCourse;
  const directoryTree = fileState.directoryTree;

  const currentRepo = repoAccessObject?.repoName || null;
  const [localFileSystemLoaded, setLocalFileSystemLoaded] = useState(false);
  const [browserFileSystemLoaded, setBrowserFileSystemLoaded] = useState(false);

  const [isGitLoaded, setIsGitLoaded] = useState(false);

  const {
    heldStore,
    dismissHeldStore,
    storageEnd,
    trackOpening,
    acquireStore,
    takeOverStore,
    folderTrouble,
    folderAccess,
    restoreAccess,
  } = useStorageOwnership(gitFs, () => {
    dispatch(setModal({ type: '', id: null, name: null }));
    dispatch(changeViewMode(ViewModeEnum.RepoSelector));
    dispatch(setCurrentRepo(null));
    dispatch(openCourse({ courseData: defaultCourseData, source: null }));
    setIsGitLoaded(false);
  });

  // An action that fails can have changed a part of the project.
  const onOpenProject =
    <A extends unknown[], T>(action: (...args: A) => Promise<T>) =>
    (...args: A) =>
      runProjectWork(repoAccessObject, () => action(...args)).finally(() =>
        dispatch(countEndedAction()),
      );

  // A change in Project Files cannot run beside an action that replaces files.
  const inCourseFiles =
    <A extends unknown[], T>(
      change: (...args: A) => Promise<T>,
      /** Gives every file and folder that the change writes, moves or removes. */
      pathsOf: (...args: A) => string[],
    ) =>
    (...args: A) => {
      // The author can change the file of a slide that was read before, or that
      // is read while the change still runs.
      dispatch(countFileChange());
      return runUpload(() => change(...args)).finally(() =>
        dispatch(endFileChange(pathsOf(...args))),
      );
    };

  const isFsLoaded = useMemo(() => {
    if (fileSystemType === fsType.inBrowser) return browserFileSystemLoaded;
    if (fileSystemType === fsType.localFileSystem) return localFileSystemLoaded;
    return false;
  }, [fileSystemType, browserFileSystemLoaded, localFileSystemLoaded]);

  const {
    handleDownloadCmi5Zip,
    readSavedCourse,
    measurePackage,
    clearExport,
  } = usePublishActions(
    gitFs,
    repoAccessObject,
    rapidCmi5Opts.downloadCmi5Player,
  );

  const {
    modifiedFiles,
    stashFiles,
    gitRepoCommits,
    canStage,
    canCommit,
    canStash,
    canPop,
    numStaged,
    resolveGitRepoStatus,
    readProjectFacts,
    checkError,
    recordSave,
    resolvePushStatus,
    canPush,
    pushBranch,
    unpushedCommits,
    isRepoConnectedToRemote,
    noPushConfirmed,
    isInMerge,
    pullReview,
    hasOlderMerge,
    markStatusStale,
    resetRepoStatus,
    resolveFile,
    setCanCommit,
    resolveDir,
    gettingRepoStatus,
    isStatusStale,
  } = useGitRepoStatus(repoAccessObject, isGitLoaded, gitFs);

  const {
    updateFile,
    openChosenCourse,
    discardChanges,
    rereadOpenCourse,
    listCoursesAgain,
    showSelectedCourse,
    showNoCourse,
    isCourseInEditor,
    handleAutoSelectCourse,
    getCourseData,
    createCourse,
    syncCurrentCourseWithGit,
    slideQuestion,
    deleteCourse,
    deletingCourse,
    renameCourse,
    getFirstCoursePath,
    assertNoCourseRead,
  } = useCourseOperations(gitFs, repoAccessObject, fileState);

  const {
    cloneRemoteRepo,
    changeRepo,
    stageFiles,
    commit,
    stashChanges,
    stashPopChanges,
    pushRepo,
    setConfig,
    deleteRepo,
    pullRepo,
    currentGitConfig,
    gitCommitReset,
    stageFile,
    unStageFile,
    unstageFiles,
    revertFile,
    getFileDiff,
    handleRenameCurrentRepo,
    resolveGitConfig,
    isPerformingOperation,
  } = useGitOperations(gitFs, repoAccessObject);

  const handleNavToDesigner = async () => {
    dispatch(changeViewMode(ViewModeEnum.Designer));
  };

  // No project is open while the list of projects is shown. A record that stays
  // is overwritten or goes stale, so a failure is only logged.
  const isInProjectList = viewMode === ViewModeEnum.RepoSelector;
  const closeListedProject = useCallback(() => {
    if (!isInProjectList) return;
    gitFs
      .closeProject()
      .catch((error: unknown) =>
        debugLogError(`Could not note that the project is closed: ${error}`),
      );
  }, [gitFs, isInProjectList]);

  useEffect(closeListedProject, [closeListedProject]);

  const coursePath = currentCourse?.basePath;

  useEffect(() => {
    if (!repoAccessObject) return;
    const r = repoAccessObject;
    let cancelled = false;

    async function setUpCourseData() {
      if (isCourseInEditor()) {
        void dispatch(recalculateFileTree(r));
        // The lesson can be mounted before the last position in the course is set.
        dispatch(setIsLessonMounted(false));
        return;
      }

      const path = coursePath ?? (await getFirstCoursePath(r))?.basePath;
      if (cancelled) return;
      if (path !== undefined) {
        await showSelectedCourse(r, path, () => !cancelled);
      } else {
        await showNoCourse(() => !cancelled);
      }
      if (cancelled) return;
      void dispatch(recalculateFileTree(r));
      dispatch(setIsLessonMounted(false));
    }

    setUpCourseData().catch(() => {
      debugLogError('Could not set up course data');
    });
    return () => {
      cancelled = true;
    };
  }, [
    coursePath,
    dispatch,
    getFirstCoursePath,
    isCourseInEditor,
    repoAccessObject,
    showNoCourse,
    showSelectedCourse,
  ]);

  const handleDeleteCurrentRepo = async () => {
    const r = getRepoAccess(repoAccessObject);

    setIsGitLoaded(false);
    const deleted = await deleteRepo(r);
    if (isElectron) {
      // The desktop app lists a project by the name of its folder. A project
      // whose folder could not be deleted stays listed.
      if (deleted) {
        // The files are gone, so the list that fails to update is only told.
        await gitFs.removeRecentProject(r.repoName).catch((error: unknown) => {
          debugLogError(`Could not update Recent projects: ${error}`);
          displayToaster({
            message:
              'The project was deleted, but Recent projects could not be updated.',
            severity: 'warning',
            autoHideDuration: 10000,
          });
        });
      }
    } else {
      await gitFs.removeDeletedFolder(r);
    }

    await resetRepoStatus();
    dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  };

  const handleNavToGitView = async () => {
    const r = getRepoAccess(repoAccessObject);
    await resolvePushStatus(r);
  };

  /**
   * Reads the list again when a file has changed since it was read. A read that
   * fails marks the list as out of date.
   */
  const readStatusAfterRefusal = (r: RepoAccessObject) =>
    resolveGitRepoStatus(r).catch((error: unknown) => {
      debugLogError(`Could not read the status again: ${error}`);
    });

  /**
   * Finds the slides of earlier saves that still have the text that was saved.
   * Each is read on its own, so one that cannot be read is left out and does
   * not stop the save. The index can still hold an earlier edit.
   */
  const checkSavedSlides = async (
    r: RepoAccessObject,
    saved: Record<string, string>,
  ) => {
    const chosen: ModifiedFile[] = [];
    const leftOut: string[] = [];
    const texts: Record<string, string> = {};
    for (const [path, text] of Object.entries(saved)) {
      try {
        const [slide] = await gitOperator.gitRepoStatus(r, [path], [path]);
        if (!slide) continue;
        const canStage = [
          'untracked',
          'modified',
          'added',
          'staged',
          'added_with_changes',
          'staged_with_changes',
        ].includes(slide.status);
        const file = canStage ? await gitFs.getFileContent(r, path) : null;
        if (file?.content === text) {
          chosen.push(slide);
          texts[path] = text;
        } else if (!stagedStatuses.includes(slide.status)) leftOut.push(path);
      } catch (error) {
        debugLogError(`Could not read ${path}: ${error}`);
        leftOut.push(path);
      }
    }
    return { chosen, leftOut, texts };
  };

  /** Returns the slides of earlier saves that the author has to decide about. */
  const handleStageAll = async (
    useCache = false,
    changedFiles?: string[],
    withSavedSlides = false,
    onListed?: (paths: string[]) => void,
  ) => {
    try {
      const r = getRepoAccess(repoAccessObject);

      if (withSavedSlides && r.fileSystemType === fsType.localFileSystem) {
        if (!(await usesGit(r))) {
          dispatch(setMatchedSlides({}));
          dispatch(forgetSavedSlides());
          return;
        }
      }
      const { matchedSlides = {}, savedSlides = {} } =
        store.getState().courseBuilder;
      const saved = Object.fromEntries(
        Object.entries(savedSlides).filter(
          ([path]) =>
            withSavedSlides && changedFiles && !isListed(changedFiles, path),
        ),
      );
      // This is required due to timing issues, the exported modified files above is based on state
      // this is good for eventual consistency in the UI, but to get the most current we need to use
      // this helper for functions that require real time data
      const changes: ModifiedFile[] = useCache
        ? modifiedFiles
        : await gitOperator
            .gitRepoStatus(r, changedFiles, changedFiles)
            .catch((error) => {
              throw new StagingNotConfirmedError(
                r.fileSystemType === fsType.inBrowser,
                error instanceof AuthorError
                  ? error.message
                  : 'Could not stage all files.',
              );
            });

      // A retry must not include files added to a renamed lesson later.
      onListed?.(changes.map((file) => file.name));
      // The author did not choose these files one by one, so a slide that the
      // save did not write must still have the text that the save found.
      const matched = Object.fromEntries(
        Object.entries(matchedSlides).filter(([path]) =>
          changedFiles?.includes(path),
        ),
      );
      const waiting = await checkSavedSlides(r, saved);
      const filesForStaging = [...changes, ...waiting.chosen];
      const texts = { ...matched, ...waiting.texts };
      const stagedFiles = await stageFiles(filesForStaging, texts);
      dispatch(setMatchedSlides({}));
      if (withSavedSlides) dispatch(forgetSavedSlides());
      await resolveFile(
        r,
        filesForStaging.map((file) => file.name),
        stagedFiles,
      );
      return waiting.leftOut;
    } catch (error) {
      debugLogError('Failed to stage all files' + error);
      if (error instanceof StagingNotConfirmedError && repoAccessObject)
        markStatusStale(repoAccessObject);
      // The files are written, and the next save can leave some of them out.
      if (error instanceof SlideChangedError && repoAccessObject)
        await readStatusAfterRefusal(repoAccessObject);
      if (error instanceof AuthorError) throw error;
      throw Error('Could not stage all files.');
    }
  };

  const handleUnstageAll = async () => {
    const r = getRepoAccess(repoAccessObject);

    let unstageError: unknown;
    dispatch(forgetSavedSlides());
    try {
      await unstageFiles(modifiedFiles);
    } catch (error) {
      unstageError = error;
    }
    // A reset that failed leaves its file staged, so the list is read again.
    try {
      await resolveGitRepoStatus(r);
    } catch (statusError) {
      // The files that stay staged are still named, with the reason the list
      // may be out of date.
      if (!unstageError) throw statusError;
      if (unstageError instanceof AuthorError) {
        throw new AuthorError(
          `${unstageError.message} ${statusNotReadAgainMessage}`,
        );
      }
    }
    if (unstageError) throw unstageError;
    setCanCommit(false);
  };

  /**
   * Fails while there is work that the files do not hold. The course is read
   * again after an action has changed its files, which would drop that work.
   */
  const assertNothingUnsaved = () => {
    if (hasUnfinishedSave(store.getState())) {
      throw new AuthorError(unfinishedSaveMessage);
    }
    if (hasTextToSave() && isHoldingFiles(pullReview))
      throw new AuthorError(
        canEndReview(pullReview)
          ? unsavedInReviewMessage
          : unsavedHalfwayMessage,
      );
    if (unsavedFile()) throw new AuthorError(unsavedFileMessage);
    if (hasTextToSave()) throw new AuthorError(unsavedTextMessage);
  };

  const showNotice = (message: string | null) => {
    if (!message) return;
    displayToaster({ message, severity: 'warning', autoHideDuration: 10000 });
  };

  /**
   * Runs an action that replaces files of the project, and reads the open
   * course and file again before anything can be saved. That also follows an
   * action that failed, because it can have changed a part of the files.
   */
  const changeFiles = async <T,>(
    r: RepoAccessObject,
    change: () => Promise<T>,
    runAlone: typeof runPull = runFilesChange,
  ): Promise<T> => {
    let notice: string | null = null;
    try {
      return await runAlone(async () => {
        // The author can type until the other work has ended.
        assertNothingUnsaved();
        dispatch(setIsChangingFiles(true));
        try {
          return await change();
        } finally {
          try {
            notice = await rereadOpenCourse(r);
            await dispatch(recalculateFileTree(r));
          } finally {
            dispatch(setIsChangingFiles(false));
          }
        }
      });
    } finally {
      showNotice(notice);
    }
  };

  const handleRevertFile = async (filepath: string) => {
    const r = getRepoAccess(repoAccessObject);

    await changeFiles(r, () => revertFile(filepath), runReviewStep);
    await resolveFile(r, filepath);
  };

  const handleGetDiff = async (filepath: string) => {
    return await getFileDiff(filepath);
  };

  const handleDeleteCourse = async (courseName: string) => {
    const r = getRepoAccess(repoAccessObject);
    await deleteCourse(r, courseName, async (isDeleted) => {
      if (isDeleted && (await usesGit(r))) {
        await gitOperator.removeDeletedNewFiles(r, courseName);
      }
      await resolveDir(r, courseName);
    });
  };

  const handleLoadCourse = async (
    coursePath: string,
    slide?: SlidePlace,
    canLeaveFields?: () => boolean,
  ) => {
    const r = getRepoAccess(repoAccessObject);
    // A slide is only wanted until the author chooses something else.
    const id = slide && nanoid();
    dispatch(setOpeningSlide(id));
    if (!slide) {
      showNotice(
        await openChosenCourse(
          coursePath,
          r,
          undefined,
          undefined,
          canLeaveFields,
        ),
      );
      return;
    }
    const isWaiting = () => store.getState().courseBuilder.openingSlide === id;
    const isWanted = () =>
      isWaiting() && currentRepoAccessObjectSel(store.getState()) === r;
    try {
      showNotice(
        await openChosenCourse(coursePath, r, slide, isWanted, canLeaveFields),
      );
    } catch (error) {
      if (isWanted()) throw error;
      debugLogError(`Could not open a slide that is not wanted: ${error}`);
    } finally {
      if (isWaiting()) dispatch(setOpeningSlide(undefined));
    }
  };

  const handleDiscardChanges = async (canClose: boolean) => {
    const r = getRepoAccess(repoAccessObject);
    showNotice(await discardChanges(r, canClose));
  };

  /** Holds what a dialog signs in with until its action has worked. */
  const holdAccount = (req: TypedSignIn) =>
    holdTypedAccount(req, rapidCmi5Opts.userAuth?.gitAccounts);

  const cloneProject: CloneProject = async (project, onProgress) => {
    const { name, url, author, signIn } = project;
    const keepAccount = holdAccount({
      repoUsername: signIn?.user,
      repoPassword: signIn?.password,
    });
    dispatch(setLoadingState(LoadingState.cloningRepo));

    try {
      const r = await gitFs.createRepoInDir(
        slugifyPath(name),
        ({ folderKey }) => {
          onProgress({ step: 'receiving' });
          return cloneRemoteRepo(project, folderKey);
        },
      );
      keepAccount(url);
      onProgress({ step: 'opening' });

      const clonedAt = Date.now();
      await resetRepoStatus();

      await handleChangeRepo(r);

      try {
        await configureNewCourse(r, {
          authorEmail: author.email,
          authorName: author.name,
          remoteRepoUrl: url,
        });
      } catch {
        throw new AuthorError(
          `The project was cloned into "${r.repoName}", but its settings were not saved.`,
        );
      }
      dispatch(setCurrentFileSystemType(fsType.localFileSystem));

      await resetRepoStatus();
      dispatch(setCurrentRepo(r));
      setIsGitLoaded(false);

      setLocalFileSystemLoaded(true);
      setBrowserFileSystemLoaded(true);
      try {
        await resolveCurrentRepo(r, clonedAt);
      } catch (error) {
        debugLogError(`Cloned ${r.repoName} without opening it: ${error}`);
        throw new AuthorError(
          `The project was cloned into "${r.repoName}", but it could not be opened. Open it from Recent projects.`,
        );
      }
    } catch (error) {
      closeListedProject();
      throw error;
    } finally {
      dispatch(setLoadingState(LoadingState.loaded));
    }
  };

  const usesGit = async (r: RepoAccessObject) => {
    const folder = getGitDirectory(getRepoPath(r), gitFs.isElectron);
    if (!(await statIfExists(gitFs.fs, folder))) return false;
    if (!(await statIfExists(gitFs.fs, join(folder, 'HEAD')))) {
      throw new Error('Missing Git HEAD.');
    }
    return true;
  };

  const warnNotStaged = (error: unknown) =>
    displayToaster({
      message:
        error instanceof StagingNotConfirmedError
          ? `The course was created. ${error.message}`
          : courseCreatedNotStagedMessage,
      severity: 'warning',
      autoHideDuration: 8000,
    });

  const handleCreateCourse = async (
    req: CreateCourseType,
    canLeaveFields?: () => boolean,
  ) => {
    const r = getRepoAccess(repoAccessObject);

    const course = await createCourse(req, canLeaveFields);
    // The course exists from here on, so a failure must not read as if it does
    // not. A second attempt would be refused because the name is in use.
    try {
      if (!(await usesGit(r))) {
        displayToaster({
          message:
            'The course was saved in this folder. This folder does not use Git.',
          severity: 'info',
        });
        return;
      }
      const modifiedFiles: ModifiedFile[] = await gitOperator.gitRepoStatus(r, [
        course.basePath,
      ]);
      await handleStageAll(
        false,
        modifiedFiles.map((f) => f.name),
      );
    } catch (error) {
      debugLogError(`Created ${course.basePath} without staging it: ${error}`);
      warnNotStaged(error);
    }
  };
  /*
    This function will get the course data object associated with the course name in your current 
    repo and file system.
  */
  const handleGetCourseData = async (
    courseName: string,
    getContents?: boolean,
  ): Promise<CourseData> => {
    const r = getRepoAccess(repoAccessObject);

    const res = await getCourseData(r, courseName, getContents);
    if (!res) throw Error('No course data retrieved');
    return res;
  };

  const handleChangeRepo = async (repo: RepoAccessObject | string) => {
    debugLog('change repo', repo);
    // need to reset scroll immediately before async part...
    dispatch(setRepoViewScrollTop(0));
    await changeRepo(repo);
    await resetRepoStatus();
    setIsGitLoaded(false);
  };

  const getLocalFolders = useCallback(async () => {
    return await gitFs.getRecentProjects();
  }, [gitFs]);

  const openSandbox = async () => {
    await handleBrowserFileSystemAccess();
    await handleChangeFileSystem(fsType.inBrowser);
    setIsGitLoaded(false);
    const repo = { fileSystemType: fsType.inBrowser, repoName: sandBoxName };
    if (await gitOperator.checkSandBox()) {
      dispatch(setCurrentRepo(sandBoxName));
    } else {
      await handleCreateSandBox(repo);
    }
    await resolveCurrentRepo(repo);
  };

  const pickingFolder = (active: boolean) => {
    dispatch(
      setLoadingState(
        active ? LoadingState.choosingFolder : LoadingState.openingRepo,
      ),
    );
  };

  const openLocalRepo = (
    id?: string,
    onCompatibilityWarning?: RepositoryCompatibilityWarning,
  ) =>
    openFolder(!id, () =>
      gitFs.openLocalRepo(
        id,
        onCompatibilityWarning,
        openProject,
        pickingFolder,
      ),
    );

  const locateLocalRepo = (
    id: string,
    confirm: (folder: ChosenFolder) => Promise<boolean>,
    onCompatibilityWarning?: RepositoryCompatibilityWarning,
  ) =>
    openFolder(true, () =>
      gitFs.locateLocalRepo(
        id,
        async (r) => {
          const courses = await findAllCourses({ r, fsInstance: gitFs });
          return confirm({
            name: r.repoName,
            courses: courses.map(({ basePath }) => basePath),
          });
        },
        onCompatibilityWarning,
        openProject,
        pickingFolder,
      ),
    );

  const openProject = async (r: RepoAccessObject, warnings: string[]) => {
    dispatch(setCurrentFileSystemType(fsType.localFileSystem));
    await resetRepoStatus();
    dispatch(setCurrentRepo(r));
    setIsGitLoaded(false);
    setLocalFileSystemLoaded(true);
    setBrowserFileSystemLoaded(true);
    await resolveCurrentRepo(r);
    if (warnings.length)
      dispatch(
        setModal({
          type: warningModalId,
          id: null,
          name: null,
          meta: { title: 'Unfinished rename', message: warnings.join('\n') },
        }),
      );
  };

  const openFolder = async (
    needsPicker: boolean,
    open: () => Promise<OpenedRepo>,
  ) => {
    // Taking the storage lock can take time before the picker itself opens.
    pickingFolder(needsPicker);
    try {
      const r = await open();

      // Picked folders finish opening before their Recent link changes.
      if (!r.folderKey) await openProject(r, []);
      if (r.recentWarning)
        displayToaster({
          message: r.recentWarning,
          severity: 'warning',
          autoHideDuration: 10000,
        });
    } catch (error) {
      closeListedProject();
      throw error;
    } finally {
      dispatch(setLoadingState(LoadingState.loaded));
    }
  };

  // Takes the project off the recent project list and leaves its folder.
  const deleteRecentProject = async (id: string) => {
    await gitFs.forgetRecentProject(id);
  };

  const getDirHandle = async () => {
    const dirHandle = await window.showDirectoryPicker({
      // id: id,
      mode: 'readwrite',
      startIn: 'documents',
    });
    if (!dirHandle) return null;
    return dirHandle;
  };

  /*
    This function switches to the projects that are stored in the browser (IndexedDB). A picked folder
    is only ever opened by openLocalRepo, which first makes this tab the one that writes it.
  */
  const handleChangeFileSystem = async (newFsType: fsType) => {
    try {
      if (newFsType === fsType.inBrowser) {
        dispatch(setCurrentFileSystemType(newFsType));

        await resetRepoStatus();
        dispatch(setCurrentRepo(null));

        setLocalFileSystemLoaded(true);
        return;
      }
    } catch (error) {
      debugLog('Error changing file system:', error);
    }
  };

  const handleBrowserFileSystemAccess = async () => {
    // A failure has to reach the caller. Without the mount, a new project would
    // be written to memory and lost on reload.
    if (!gitFs.isBrowserFsLoaded) {
      await gitFs.init();
    }

    setBrowserFileSystemLoaded(true);
  };

  // Deleting only logs a failure, so the caller checks that the path is gone.
  const assertDeleted = async (r: RepoAccessObject, path: string) => {
    if (await statIfExists(gitFs.fs, join(getRepoPath(r), path))) {
      throw new Error(`${path} could not be deleted.`);
    }
  };

  const handleRemoveFile = async (filepath: string) => {
    const r = getRepoAccess(repoAccessObject);

    await changeFiles(r, () => gitFs.deleteFile(r, filepath));
    await resolveFile(r, filepath);
    await assertDeleted(r, filepath);
  };

  const handleRenameCourse = async (
    newCourseName: string,
    storeSlide?: () => boolean,
  ) => {
    if (!currentCourse) throw Error('No course is currently selected.');
    const r = getRepoAccess(repoAccessObject);
    const cleanedCourseNewName = slugifyPath(newCourseName);
    await renameCourse(r, newCourseName, storeSlide);
    try {
      if (!(await usesGit(r))) return;
      await handleStageAll(false, [
        cleanedCourseNewName,
        currentCourse.basePath,
      ]);
    } catch (error) {
      debugLogError(`Renamed the course without staging it: ${error}`);
      throw new AuthorError(
        error instanceof StagingNotConfirmedError
          ? `The course was renamed. ${error.message}`
          : courseRenamedNotStagedMessage,
      );
    }
  };

  const handleChangeRepoName = async (name: string) => {
    const cleanedName = slugifyPath(name);
    const r = getRepoAccess(repoAccessObject);
    await handleRenameCurrentRepo({ ...r, repoName: cleanedName });
  };
  const handlePull = async (req: PullType) => {
    const r = getRepoAccess(repoAccessObject);
    const keepAccount = holdAccount(req);

    assertNothingUnsaved();
    const target = await confirmDestination('pull', req);
    let contact: { at: number; fetched: string } | undefined;
    let outcome: PullOutcome | undefined;
    const readAfterPull = async () => {
      await resolveGitRepoStatus(r);
      await resolvePushStatus(r, contact);
    };
    try {
      outcome = await pullRepo(
        req,
        target,
        (change) => changeFiles(r, change, runPull),
        (fetched) => {
          contact = { at: Date.now(), fetched };
        },
      );
      if (!target.proxy) keepAccount(target.url);
    } catch (error) {
      // The author has to read why the pull failed, also when this fails too.
      await readAfterPull().catch((statusError: unknown) =>
        debugLogError(`Could not read the project again: ${statusError}`),
      );
      throw error;
    }
    await readAfterPull();
    if (outcome?.status === 'review')
      dispatch(changeViewMode(ViewModeEnum.Changes));
    else
      displayToaster({
        message:
          outcome?.status === 'upToDate'
            ? 'Already up to date'
            : 'Changes pulled',
        severity: 'success',
      });
  };

  // The effect that reads the review again gets the same function each time.
  const handleReadReview = useCallback(
    async (decisions: readonly Decision[]) =>
      gitOperator.readPullReview(getRepoAccess(repoAccessObject), decisions),
    [gitOperator, repoAccessObject],
  );

  const changeInReview = async <T,>(
    r: RepoAccessObject,
    change: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await change();
    } finally {
      // What the change did has to reach the author also when this fails.
      try {
        await resolveGitRepoStatus(r);
        await resolvePushStatus(r);
      } catch (error) {
        debugLogError(`Could not read the project again: ${error}`);
      }
    }
  };

  /** Shows a warning until the author closes it, also on another screen. */
  const warnUntilClosed = (message: string) =>
    displayToaster({
      message,
      severity: 'warning',
      autoHideDuration: 2 ** 31 - 1,
    });

  const handleApplyReview = async (request: Required<ApplyRequest>) => {
    const r = getRepoAccess(repoAccessObject);
    const outcome = await changeInReview(r, () =>
      changeFiles(r, () => gitOperator.applyReview(r, request), runReviewStep),
    );
    const failure = applyFailure(outcome, isElectron, developerTools);
    if (failure) throw new AuthorError(failure);
    const notStaged = 'notStaged' in outcome && outcome.notStaged;
    if (notStaged)
      return warnUntilClosed(notStagedMessage(notStaged, developerTools));
    displayToaster({
      message: 'Your decisions are applied and committed. Push to share them.',
      severity: 'success',
    });
  };

  const handlePutBackReview = async () => {
    const r = getRepoAccess(repoAccessObject);
    const files = await changeInReview(r, () =>
      changeFiles(r, () => gitOperator.putBackReview(r), runReviewStep),
    );
    if (files.length) warnUntilClosed(notPutBackMessage(files, developerTools));
  };

  // This changes no file, so text that is not saved can stay in the editor.
  const handleEndReview = async () => {
    const r = getRepoAccess(repoAccessObject);
    await changeInReview(r, () =>
      runReviewStep(() => gitOperator.endReview(r)),
    );
  };

  const handlePushRepo = async (
    req: PushType,
    onStatusUnread = () =>
      displayToaster({
        message: `Pushed to the remote. ${statusNotReadAfterSaveMessage}`,
        severity: 'warning',
      }),
  ) => {
    const r = getRepoAccess(repoAccessObject);
    const keepAccount = holdAccount(req);

    const target = await confirmDestination('push', req);
    const receipt = await pushRepo(req, target);
    const at = Date.now();
    if (!target.proxy) keepAccount(target.url);
    const checked = await resolvePushStatus(r, { at, receipt });
    let statusRead = true;
    try {
      await resolveGitRepoStatus(r);
    } catch {
      statusRead = false;
    }
    if (!statusRead || checked === false) onStatusUnread();
  };

  const getRemoteTarget = async (
    action: RemoteAction,
  ): Promise<RemoteTarget | undefined> =>
    repoAccessObject
      ? findRemoteTarget(gitFs, repoAccessObject, action, currentBranch)
      : undefined;

  /**
   * Finds where an action goes, before a sign-in is sent there. The action
   * stops when the author entered that sign-in for another destination or
   * before the destination was known, and when it cannot be read in time.
   */
  const confirmDestination = async (
    action: RemoteAction,
    { destination, repoUsername, repoPassword }: PullType | PushType,
  ): Promise<RemoteTarget> => {
    const target = await withTimeout(
      'reading the remote',
      getRemoteTarget(action),
      remoteReadTimeout,
    ).catch((error) => {
      debugLogError(`Could not read the remote: ${error}`);
      throw new AuthorError(
        'The remote of this project could not be read, so nothing was sent. Try again.',
      );
    });
    if (!target) {
      throw new AuthorError(
        'This project has no remote repository, so nothing was sent.',
      );
    }
    const current = describeTarget(target);
    const wasKnown = destination !== undefined;
    const isAgreed = wasKnown
      ? destination === current.id
      : !repoUsername && !repoPassword;
    if (!isAgreed) throw new DestinationChangeError(current, action, wasKnown);
    return target;
  };

  const handleNavToFile = async (filePath: string) => {
    const r = getRepoAccess(repoAccessObject);
    dispatch(setFileContent({ content: null, type: null }));
    dispatch(setSelectedFile(filePath));
    dispatch(changeViewMode(ViewModeEnum.CodeEditor));
    const fileContent = await gitFs
      .getFileContent(r, filePath, 'preview')
      .catch((error: unknown) => {
        displayToaster({
          message: errorMessage(error, 'Could not open the file.'),
          severity: 'error',
        });
      });
    const { repoManager, courseBuilder } = store.getState();
    if (
      courseBuilder.viewMode !== ViewModeEnum.CodeEditor ||
      repoManager.repoAccessObject !== r ||
      repoManager.fileState.selectedFile !== filePath ||
      repoManager.fileState.fileType
    )
      return;
    if (fileContent) {
      dispatch(setFileContent(fileContent));
      dispatch(setLastSelectedPath(filePath));
    }
  };

  const handleGetUniqueDirPath = async (
    r: RepoAccessObject,
    auDirPath: string,
    basePath: string,
  ) => {
    const repoPath = getRepoPath(r);

    return await createUniquePath({
      name: auDirPath,
      basePath,
      repoPath,
      isFile: false,
      fsInstance: gitFs,
    });
  };

  const handleGetUniqueFilePath = async (
    r: RepoAccessObject,
    slideTitle: string,
    currentAuDir: string,
    extension = '.md',
  ) => {
    const repoPath = getRepoPath(r);

    return await createUniquePath({
      name: slideTitle,
      basePath: currentAuDir,
      repoPath,
      isFile: true,
      extension,
      fsInstance: gitFs,
    });
  };

  const handleCreateFile = async (
    filePath: string,
    isDir: boolean,
    data?: string | Uint8Array,
  ) => {
    const r = getRepoAccess(repoAccessObject);

    if (isDir) {
      await gitFs.createDir(r, filePath);
    } else {
      await gitFs.createFile(r, filePath, data || '');
      await resolveFile(r, filePath);
    }

    await dispatch(recalculateFileTree(r));
  };

  const handleGetFileContents = async (filePath: string) => {
    const r = getRepoAccess(repoAccessObject);

    return await gitFs.getFileContent(r, filePath, 'preview');
  };

  const handleUpdateFile = async (filePath: string, data: string) => {
    const r = getRepoAccess(repoAccessObject);

    const notice = await updateFile(r, filePath, data);
    try {
      await resolveFile(r, filePath);
    } finally {
      await dispatch(recalculateFileTree(r));
      showNotice(notice);
    }
  };

  const assertCanMoveFile = (path: string) =>
    assertNoCourseNames(
      { r: getRepoAccess(repoAccessObject), fsInstance: gitFs },
      path,
    );

  const handleDeleteFile = async (filePath: string, isDir: boolean) => {
    const r = getRepoAccess(repoAccessObject);
    await assertCanMoveFile(filePath);

    if (isDir) {
      await gitFs.deleteDir(r, filePath);
      await resolveDir(r, filePath);
    } else {
      await gitFs.deleteFile(r, filePath);
      await resolveFile(r, filePath);
    }

    await dispatch(recalculateFileTree(r));
    await assertDeleted(r, filePath);
  };

  /**
   * Gives a notice if a paste or a rename changed a file that Git already has
   * under one of these names. The list of changes is all that shows it otherwise.
   */
  const earlierVersionNotice = async (r: RepoAccessObject, paths: string[]) => {
    const expected: FileStatus[] = [
      'untracked',
      'added',
      'staged',
      'deleted_unstaged',
      'deleted_staged',
    ];
    try {
      const files = await gitOperator.gitRepoStatus(r, paths);
      return files.some(({ status }) => !expected.includes(status))
        ? earlierVersionMessage
        : null;
    } catch (error) {
      debugLogError(`No status after the change: ${error}`);
      return null;
    }
  };

  const handleCopyFile = async (src: string, dest: string) => {
    const r = getRepoAccess(repoAccessObject);

    const refresh = async () => {
      try {
        // The destination is always a folder, and git has no status for a folder.
        await resolveDir(r, dest);
      } finally {
        await dispatch(recalculateFileTree(r));
        await listCoursesAgain(r);
      }
    };

    let kept: KeptInCopy;
    try {
      kept = await gitFs.copyToDir(r, src, dest);
    } catch (error) {
      // A copy that stopped can leave files that must be shown. Its error says
      // what is left, so it is the one to show.
      await refresh().catch((refreshError) =>
        debugLogError(`Could not refresh after the paste: ${refreshError}`),
      );
      throw error;
    }
    const versionNotice = await earlierVersionNotice(r, [
      join(dest, basename(src)),
    ]);
    try {
      await refresh();
    } finally {
      const notices = [
        ...(kept.ids.length ? [courseIdKeptMessage(kept.ids)] : []),
        ...(kept.paths.length ? [slidePathsKeptMessage(kept.paths)] : []),
      ];
      if (notices.length)
        showNotice(['The folder was pasted.', ...notices].join(' '));
      showNotice(versionNotice);
    }
  };

  const renamePaths = (oldPath: string, newName: string) => [
    join(dirname(oldPath), newName),
    oldPath,
  ];

  const handleRenameFile = async (
    oldPath: string,
    newName: string,
    isDir: boolean,
  ) => {
    const r = getRepoAccess(repoAccessObject);
    await assertCanMoveFile(oldPath);
    const paths = renamePaths(oldPath, newName);

    // A rename that stopped halfway can leave files under each of the names.
    const refresh = async () => {
      try {
        // Git has no status for a folder, only for the files in it.
        const resolve = isDir ? resolveDir : resolveFile;
        for (const path of paths) await resolve(r, path);
      } finally {
        await dispatch(recalculateFileTree(r));
      }
    };

    try {
      await gitFs.renameFileOrFolder(r, oldPath, newName);
    } catch (error) {
      if (error instanceof FileRenameError) {
        paths.push(join(dirname(oldPath), error.temporaryName));
      }
      // The rename error says where the files are, so it is the one to show.
      await refresh().catch((refreshError) =>
        debugLogError(`Could not refresh after the rename: ${refreshError}`),
      );
      throw error;
    }
    const notice = await earlierVersionNotice(r, paths);
    try {
      await refresh();
    } finally {
      showNotice(notice);
    }
  };

  const handleResolveMerge = async () => {
    const r = getRepoAccess(repoAccessObject);

    if (!currentBranch) return;

    await changeFiles(r, () =>
      gitOperator.completeMerge(
        r,
        currentGitConfig.authorName,
        currentGitConfig.authorEmail,
        currentBranch,
      ),
    );
    await resolveGitRepoStatus(r);
    await resolvePushStatus(r);
  };

  const handleStageFile = useCallback(
    async (filepath: string) => {
      const r = getRepoAccess(repoAccessObject);

      await runProjectWork(r, async () => {
        await stageFile(filepath);
        await resolveFile(r, filepath);
      });
    },
    [repoAccessObject, resolveFile, stageFile],
  );

  const readFileStatus = useCallback(
    async (filepath: string) => {
      const r = getRepoAccess(repoAccessObject);
      const file = await gitOperator.gitResolveFile(r, filepath);
      return file.status;
    },
    [gitOperator, repoAccessObject],
  );

  const handleUnStageFile = async (filepath: string) => {
    const r = getRepoAccess(repoAccessObject);

    dispatch(forgetSavedSlides([filepath]));
    await unStageFile(filepath);
    await resolveFile(r, filepath);
  };

  const handleGitCommitReset = async (filepath: string) => {
    const r = getRepoAccess(repoAccessObject);

    await changeFiles(r, () => gitCommitReset(filepath));
    await resolveGitRepoStatus(r);
    await resolvePushStatus(r);
  };

  const handleCommit = async (
    req: CreateCommitType,
    from?: CommitPlace | Reviewed,
    onStatusUnread = () =>
      displayToaster({
        message: statusNotReadAfterCommitMessage,
        severity: 'warning',
      }),
  ) => {
    const r = getRepoAccess(repoAccessObject);
    let outcome: CommitOutcome;
    try {
      outcome = await commit(req, from);
      showNotice(commitWarning(outcome, developerTools));
      // The author chose what this commit holds, so what it left out stays out.
      if (from !== 'save') dispatch(forgetSavedSlides());
    } catch (error) {
      if (error instanceof CommitRefusedError) await readStatusAfterRefusal(r);
      throw error;
    }
    // The commit is made, so a status that cannot be read only warns. The
    // list stays out of date, and its actions stay off, until a read succeeds.
    try {
      await resolveGitRepoStatus(r);
    } catch {
      onStatusUnread();
    }
    await resolvePushStatus(r);
    return outcome;
  };

  const readChanges = (onCompared?: (count: number) => void) =>
    runProjectWork(repoAccessObject, async () =>
      gitOperator.readChanges(getRepoAccess(repoAccessObject), onCompared),
    );

  // A comparison reads its pictures again when it gets another function.
  const readVersion = useCallback(
    async (version: string, path: string) =>
      gitOperator.readVersion(getRepoAccess(repoAccessObject), version, path),
    [gitOperator, repoAccessObject],
  );

  const handleReadStatus = async () => {
    const r = getRepoAccess(repoAccessObject);
    await resolvePushStatus(r);
    await resolveGitRepoStatus(r);
  };

  const handleGitStashChanges = async () => {
    const r = getRepoAccess(repoAccessObject);

    assertNoOpenReview();
    await stashChanges();
    await resolveGitRepoStatus(r);
    void dispatch(recalculateFileTree(r));
  };

  const handleGitStashPopChanges = async () => {
    const r = getRepoAccess(repoAccessObject);

    await changeFiles(r, stashPopChanges);
    await resolveGitRepoStatus(r);
  };

  const handleGitSetConfig = async (req: GitConfigType) => {
    const r = getRepoAccess(repoAccessObject);

    await setConfig(r, req);
    await resolvePushStatus(r);
  };

  const handlePathExists = async (path: string) => {
    return await gitFs.dirExists(path);
  };

  const handleBlobImageFile = useCallback(
    async (r: RepoAccessObject, filePath: string, fileType: string) => {
      return await gitFs.blobImageFile(r, filePath, fileType);
    },
    [gitFs],
  );

  // The previous project may still be selected while this one is created.
  const handleCreateSandBox = async (r: RepoAccessObject) => {
    // One save stores all of it or nothing, so checkSandBox never finds a part.
    await gitOperator.inOneSave(r, async (git, files) => {
      const names = await files.fs.promises.readdir('/' + fsType.inBrowser);
      const blocking = nameInUse(names, sandBoxName);
      if (blocking !== undefined)
        throw new AuthorError(sandboxBlockedMessage(blocking));
      await files.fs.promises.mkdir(getRepoPath(r));
      await git.initGitRepo(r);

      await writeSampleCourses({ r, fsInstance: files });

      // The sandbox files wait in the index for the author's first commit.
      await git.gitAddAllModified(r, await git.gitRepoStatus(r));
    });
    await configureNewCourse(r);
  };

  const configureNewCourse = async (
    r: RepoAccessObject,
    config?: GitConfigType,
  ) => {
    // Set the initial config for a user so they can make git operations in the sandbox such as stash
    const defaultConfig: GitConfigType = {
      authorEmail: currentGitConfig.authorEmail,
      authorName: currentGitConfig.authorName,
      remoteRepoUrl: '',
    };
    try {
      await setConfig(r, config || defaultConfig);
    } catch (error) {
      throw new UnfinishedProjectError(r.repoName, error);
    }

    // if (!gitFs.isElectron) {
    //   await gitFs.writeModifiedFiles(r, []);
    // }

    dispatch(addRepo(r.repoName));
    dispatch(setCurrentRepo(r));
  };

  const createProject: IGitContext['createProject'] = async (
    project,
    onStep,
  ) => {
    // A rename that the author left behind would put its course in the editor
    // of the new project, so nothing is made until that work has ended.
    assertNoExclusiveWork();
    assertNoCourseRead();
    dispatch(setLoadingState(LoadingState.creatingRepo));
    try {
      let stagingError: unknown;
      const r = await gitFs.createRepoInDir(project.name, async (place) => {
        ({ stagingError } = await writeNewProject(place, project, {
          fsInstance: gitFs,
          git: gitOperator,
          onStep,
        }));
      });
      onStep('opening');
      try {
        dispatch(addRepo(r.repoName));
        dispatch(setCurrentFileSystemType(fsType.localFileSystem));
        await resetRepoStatus();
        dispatch(setCurrentRepo(r));
        setIsGitLoaded(false);
        setLocalFileSystemLoaded(true);
        setBrowserFileSystemLoaded(true);
        await resolveCurrentRepo(r);
      } catch (error) {
        throw new ProjectNotOpenedError(r.repoName, error);
      }
      if (stagingError) warnNotStaged(stagingError);
    } catch (error) {
      closeListedProject();
      throw error;
    } finally {
      dispatch(setLoadingState(LoadingState.loaded));
    }
  };

  const handleCheckoutBranch = async (branch: string) => {
    const r = getRepoAccess(repoAccessObject);

    if (!allBranches.includes(branch)) {
      return;
    }
    try {
      await gitOperator.gitCheckout(r, branch);
      dispatch(setCurrentBranch(branch));
      await resolvePushStatus(r);
    } catch (error) {
      console.error('Could not checkout branch ', branch);
      throw error;
    }
  };

  const resolveCurrentRepo = async (r: RepoAccessObject, clonedAt?: number) => {
    // Bounded so a stalled storage call surfaces as a named error instead of
    // an endless "Opening repository" overlay. Generous: these do real git work.
    const step = <T,>(label: string, p: Promise<T>) =>
      withTimeout(label, p, RESOLVE_STEP_TIMEOUT_MS);

    await step('reading git config', resolveGitConfig(r));

    void dispatch(recalculateFileTree(r));

    await step('loading course', handleAutoSelectCourse(r));

    const branch = await step(
      'reading current branch',
      gitOperator.getCurrentGitBranch(r),
    );
    if (branch) {
      dispatch(setCurrentBranch(branch));
    } else {
      dispatch(setCurrentBranch(null));
    }
    const allBranches = await step(
      'listing branches',
      gitOperator.getAllGitBranches(r),
    );
    if (allBranches) {
      dispatch(setAllBranches(allBranches));
    }
    // The next commit tries it again, so a failure does not stop the opening.
    const behind = await step(
      'finishing the last commit',
      gitOperator.finishCommit(r).catch((error): string[] => {
        debugLogError(`Could not finish a commit in ${r.repoName}: ${error}`);
        return [];
      }),
    );
    if (behind.length)
      warnUntilClosed(indexBehindMessage(behind, developerTools));
    // The course can be edited without the status, so a failure only warns. A
    // call that never answers still stops the opening, because storage stalled.
    await step(
      'computing git status',
      resolveGitRepoStatus(r).catch((error) => {
        debugLogError(`Opened ${r.repoName} without a git status: ${error}`);
        dispatch(
          setModal({
            type: warningModalId,
            id: null,
            name: null,
            meta: {
              title: gitStatusNotReadTitle,
              message: gitStatusNotReadMessage,
            },
          }),
        );
      }),
    );

    setIsGitLoaded(true);

    await step(
      'checking push status',
      resolvePushStatus(r, clonedAt ? { at: clonedAt } : undefined),
    );
    await handleNavToDesigner();
  };

  return (
    <GitContext.Provider
      value={{
        gettingRepoStatus: gettingRepoStatus || isPerformingOperation,
        isStatusStale,
        handleReadStatus,
        isElectron,
        isFsLoaded,
        isGitLoaded,
        isInMerge,
        pullReview,
        handleReadReview,
        handleApplyReview: onOpenProject(handleApplyReview),
        handlePutBackReview: onOpenProject(handlePutBackReview),
        handleEndReview: onOpenProject(handleEndReview),
        hasOlderMerge,
        isRepoConnectedToRemote,
        noPushConfirmed,
        canStage,
        currentGitConfig,
        canCommit,
        canStash,
        canPop,
        canPush,
        pushBranch,
        unpushedCommits,
        readProjectFacts,
        readChanges,
        readVersion,
        checkError,
        gitRepoCommits,
        handleGetUniqueFilePath,
        handleGetUniqueDirPath,
        handlePathExists,
        handleBlobImageFile,
        handleGitSetConfig: onOpenProject(handleGitSetConfig),
        handleGitStashChanges: onOpenProject(handleGitStashChanges),
        handleGitStashPopChanges: onOpenProject(handleGitStashPopChanges),
        handleStageFile,
        readFileStatus,
        handleCheckoutBranch: onOpenProject(handleCheckoutBranch),
        handleUnStageFile: onOpenProject(handleUnStageFile),
        handleRevertFile: onOpenProject(handleRevertFile),
        handleCreateFile: onOpenProject(
          inCourseFiles(handleCreateFile, (path) => [path]),
        ),
        handleUpdateFile: onOpenProject(
          inCourseFiles(handleUpdateFile, (path) => [path]),
        ),
        assertCanMoveFile,
        handleDeleteFile: onOpenProject(
          inCourseFiles(handleDeleteFile, (path) => [path]),
        ),
        handleGetFileContents,
        handleCopyFile: onOpenProject(
          inCourseFiles(handleCopyFile, (src, dest) => [
            src,
            join(dest, basename(src)),
          ]),
        ),
        handleRenameFile: onOpenProject(
          inCourseFiles(handleRenameFile, renamePaths),
        ),
        handleGitCommitReset: onOpenProject(handleGitCommitReset),
        handlePushRepo: onOpenProject(handlePushRepo),
        getRemoteTarget,
        syncCurrentCourseWithGit: onOpenProject(
          (course: CourseData, hasTypedText?: () => boolean) =>
            recordSave(getRepoAccess(repoAccessObject), () =>
              syncCurrentCourseWithGit(course, hasTypedText),
            ),
        ),
        handleLoadCourse: onOpenProject(handleLoadCourse),
        handleDiscardChanges: onOpenProject(handleDiscardChanges),
        currentRepo,
        availableRepos,
        handleChangeFileSystem,
        handleChangeRepo: onOpenProject(handleChangeRepo),
        handleChangeRepoName: onOpenProject(handleChangeRepoName),
        handleDeleteCurrentRepo: onOpenProject(handleDeleteCurrentRepo),
        handleDeleteCourse: onOpenProject(handleDeleteCourse),
        deletingCourse,
        cloneProject: asOneStep(trackOpening(cloneProject)),
        handlePull: onOpenProject(handlePull),
        handleDownloadCmi5Zip,
        clearExport,
        readSavedCourse,
        measurePackage,
        handleCommit: onOpenProject(handleCommit),
        handleResolveMerge: onOpenProject(handleResolveMerge),
        handleStageAll: onOpenProject(handleStageAll),
        handleUnstageAll: onOpenProject(handleUnstageAll),
        availableCourses,
        currentCourse,
        handleCreateCourse: onOpenProject(handleCreateCourse),
        handleNavToDesigner,
        handleNavToGitView,
        modifiedFiles,
        stashFiles,
        handleGetCourseData,
        directoryTree,
        handleRenameCourse: onOpenProject(handleRenameCourse),
        createProject: asOneStep(trackOpening(createProject)),
        handleRemoveFile: onOpenProject(handleRemoveFile),
        handleGetDiff,
        numStaged,
        handleNavToFile,
        getLocalFolders,
        openSandbox: asOneStep(trackOpening(openSandbox)),
        openLocalRepo: asOneStep(trackOpening(openLocalRepo)),
        locateLocalRepo: asOneStep(trackOpening(locateLocalRepo)),
        deleteRecentProject: asOneStep(deleteRecentProject),
        getDirHandle,
        downloadCmi5Player: rapidCmi5Opts.downloadCmi5Player,
        heldStore,
        dismissHeldStore,
        storageEnd,
        acquireStore,
        takeOverStore,
        folderTrouble,
        folderAccess,
        restoreAccess,
      }}
    >
      {children}
      {slideQuestion}
    </GitContext.Provider>
  );
};
