import type { CloneRefusal } from '../git/cloneFailure';
import type { GitFacts, PushReceipt } from '../git/projectFacts';
import {
  AssistantApi,
  CourseData,
  FolderStruct,
  GitAccount,
  GitUserConfig,
  SavedGitAccounts,
  SaveSSOResult,
  SSOConfig,
  TokenResponse,
  CertIdentity,
  CertInfo,
  DirMeta,
} from '@rapid-cmi5/cmi5-build-common';
import type { CommitOutcome, CommitPlace, Reviewed } from '../git/commitRules';
import type {
  ApplyOutcome,
  ApplyRequest,
  Decision,
  ReviewState,
} from '../git/pullReview';
import type {
  Incoming,
  MergeOutcome,
  PullOutcome,
  RemoteAction,
  RemoteTarget,
} from '../git/pullRules';
import type { ModifiedFile } from '../git/types';
import { DirEntry } from '../storage/ElectronFsApi';
import { ReadCommitResult, StatusRow } from 'isomorphic-git';

export interface ipc {
  /** Loads a saved lesson with its course. All but the address are folder paths. */
  testInPlayer: (
    project: string,
    course: string,
    lesson: string,
    playerUrl: string,
  ) => Promise<{ success: boolean; error?: string }>;
  cmi5Build: (
    projectPath: string,
    courseFolder: string,
    projectName: string,
  ) => Promise<
    | { success: false; canceled: boolean }
    | {
        success: true;
        canceled: false;
        filePath: string;
        courseData: CourseData;
        warnings: string[];
      }
  >;
}

export interface UserSettingsApi {
  /** A refused field leaves everything as it was. A change ends the sign-in. */
  setSSOConfig: (data: SSOConfig) => Promise<SaveSSOResult>;
  getSSOConfig: () => Promise<SSOConfig | null>;
  /**
   * Returns null when nothing changed, because the author cancelled. A start by
   * the app itself also returns null after the author has signed out.
   */
  loginSSO: (byItself?: boolean) => Promise<TokenResponse | null>;
  /** Renews the sign-in without a window. Returns null when it has ended. */
  renewSSO: () => Promise<TokenResponse | null>;
  logoutSSO: () => Promise<void>;
  getGitAccounts: () => Promise<SavedGitAccounts>;
  saveGitAccount: (account: GitAccount) => Promise<SavedGitAccounts>;
  /** Gives the sign-in of an earlier version to a server. */
  bindGitAccount: (server: string) => Promise<SavedGitAccounts>;
  /** With null, removes the sign-in of an earlier version. */
  removeGitAccount: (origin: string | null) => Promise<SavedGitAccounts>;
  getGitUserConfig: () => Promise<GitUserConfig | null>;
  setGitUserConfig: (config: GitUserConfig) => Promise<GitUserConfig>;
  listCerts: () => Promise<CertInfo[]>;
  /** Tells what a file holds, or fails with the reason why it cannot be added. */
  readCert: (filename: string, contents: string) => Promise<CertIdentity[]>;
  addCert: (filename: string, contents: string) => Promise<CertInfo>;
  removeCert: (id: string) => Promise<void>;
}

export interface PtyStartOptions {
  cols?: number;
  rows?: number;
}

export interface PtyStarted {
  sessionId: string;
  /** Whether an assistant has the tools of the app. A plain terminal has none to report. */
  tools?: 'ready' | 'unavailable';
  /** Why an assistant has no tools, in sentences for the author. */
  problem?: string;
}

export interface PtyDataPayload {
  sessionId: string;
  data: string;
  stream: 'stdout' | 'stderr';
}

export interface PtyExitPayload {
  sessionId: string;
  code: number | null;
  signal: string | null;
  /** The program was looked for and is not on this computer. */
  isMissing?: boolean;
}

export interface PtyErrorPayload {
  sessionId: string;
  message: string;
}

export interface PtyApi {
  start: (opts?: PtyStartOptions) => Promise<PtyStarted>;
  input: (sessionId: string, data: string) => Promise<void>;
  resize: (sessionId: string, cols: number, rows: number) => Promise<void>;
  stop: (sessionId: string) => Promise<void>;
  onData: (handler: (payload: PtyDataPayload) => void) => () => void;
  onExit: (handler: (payload: PtyExitPayload) => void) => () => void;
  onError: (handler: (payload: PtyErrorPayload) => void) => () => void;
}

export interface fsApi {
  /** With isNew, a file that is there already stays and the write fails. */
  writeFile: (
    path: string,
    data: string | ArrayBuffer | Uint8Array | Blob,
    isNew?: boolean,
  ) => Promise<void>;
  readFile: (path: string) => Promise<Uint8Array>;
  getCurrentBranch: (path: string) => Promise<string | void>;
  gitCheckout: (path: string, branch: string) => Promise<void>;
  gitAdd: (path: string, filePath: string) => Promise<void>;
  gitRemove: (path: string, filePath: string) => Promise<void>;
  /** Stages files and takes others out of the index with one write of it. */
  gitStage: (
    path: string,
    added: string[],
    removed: string[],
    texts: Record<string, string>,
  ) => Promise<void>;
  gitAddRemote: (path: string, remoteUrl: string) => Promise<void>;
  getGitConfig: (
    path: string,
    configPath: string,
  ) => Promise<string | undefined>;
  setGitConfig: (
    path: string,
    configPath: string,
    value: string,
  ) => Promise<void>;

  gitWriteRef: (
    path: string,
    branch: string,
    commitHash: string,
  ) => Promise<void>;

  getAllGitBranches: (path: string) => Promise<string[]>;
  stat: (path: string) => Promise<{
    isSymbolicLink: boolean;
    size: number;
    mtimeMs: number;
    isFile: boolean;
    isDirectory: boolean;
    path: string;
    ctimeMs: number;
    mode: number;
  }>;
  exists: (path: string) => Promise<boolean>;
  /**
   * The copy has the permissions of its source, or those of any new file when it is ordinary.
   * A copy that is new never replaces a file.
   */
  copyFile: (
    src: string,
    dest: string,
    isOrdinary?: boolean,
    isNew?: boolean,
  ) => Promise<void>;
  rm: (path: string, recursive?: boolean) => Promise<void>;
  /** Fails when anything is in the folder. */
  removeEmptyFolder: (path: string) => Promise<void>;
  rename: (oldpath: string, newpath: string) => Promise<void>;
  mkdir: (path: string, recursive?: boolean) => Promise<void>;
  readdir: (path: string) => Promise<DirEntry[]>;
  getStatus: (path: string, written?: string[]) => Promise<StatusRow[]>;
  getStashStatus: (path: string) => Promise<ModifiedFile[]>;
  gitInitRepo: (dir: string, defaultBranch: string) => Promise<void>;
  gitLog: (dir: string) => Promise<ReadCommitResult[]>;
  /** Leaves out what cannot be read, unless it has to be complete. */
  getFolderStructure: (
    dir: string,
    repoPath: string,
    getContents: boolean,
    mustBeComplete?: boolean,
  ) => Promise<FolderStruct[]>;
  gitStash: (
    dir: string,
    op: 'list' | 'pop' | 'push',
  ) => Promise<string | void>;
  gitCommit: (
    dir: string,
    message: string,
    committerName: string,
    committerEmail: string,
    from: CommitPlace | Reviewed,
    branch?: string,
  ) => Promise<CommitOutcome>;
  /** Stages the files of an interrupted commit, and names those it cannot. */
  finishCommit: (dir: string) => Promise<string[]>;
  /** Tells how many files are compared. The comparison ends when that throws. */
  readReview: (
    dir: string,
    onCompared?: (count: number) => void,
  ) => Promise<Reviewed>;
  gitResetIndex: (dir: string, relFilePath: string) => Promise<void>;
  gitResolveFile: (
    dir: string,
    relFilePath: string,
  ) => Promise<
    | 'ignored'
    | 'unmodified'
    | '*modified'
    | '*deleted'
    | '*added'
    | 'absent'
    | 'modified'
    | 'deleted'
    | 'added'
    | '*unmodified'
    | '*absent'
    | '*undeleted'
    | '*undeletemodified'
  >;

  listRepoRemotes: (dir: string) => Promise<
    Array<{
      remote: string;
      url: string;
    }>
  >;
  gitFacts: (dir: string) => Promise<GitFacts>;
  revertFileToHEAD: (dir: string, filePath: string) => Promise<string>;
  cloneRepo: (
    dir: string,
    url: string,
    branch: string,
    shallowClone: boolean,
    username: string,
    password: string,
  ) => Promise<CloneRefusal | undefined>;

  /** Reads from the project where an action on a branch goes. */
  getRemoteTarget: (
    dir: string,
    action: RemoteAction,
    branch: string,
  ) => Promise<RemoteTarget | undefined>;
  /** Brings the commits of the remote in, and changes no project files. */
  fetchIncoming: (
    dir: string,
    branch: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ) => Promise<Incoming | PullOutcome>;
  /** Brings the project to a commit that was fetched before. */
  applyIncoming: (
    dir: string,
    incoming: Incoming,
    branch: string,
    attemptMerge: boolean,
  ) => Promise<PullOutcome>;
  /** Says what the author has to decide after a pull. */
  readPullReview: (
    dir: string,
    decisions: readonly Decision[],
  ) => Promise<ReviewState>;
  /** Writes and commits what the decisions make of both versions. */
  applyReview: (
    dir: string,
    commits: ApplyRequest['commits'],
    decisions: readonly Decision[],
    name: string,
    email: string,
  ) => Promise<ApplyOutcome>;
  /** Gives the files that hold neither version. They stay as they are. */
  putBackReview: (dir: string) => Promise<string[]>;
  endReview: (dir: string) => Promise<void>;
  /** Whether a merge waits for the author to finish it. */
  isInMerge: (dir: string) => Promise<boolean>;
  /** The files that have to be fixed and staged before a merge is finished. */
  findUnresolved: (dir: string) => Promise<string[]>;
  /** Commits the merge that a pull left open. */
  completeMerge: (
    dir: string,
    branch: string,
    authorName: string,
    authorEmail: string,
  ) => Promise<MergeOutcome>;

  pushRepo: (
    dir: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ) => Promise<PushReceipt>;
  chooseProject: () => Promise<string>;
  getRecentProjects: () => Promise<DirMeta[]>;
  removeRecentProject: (id: string) => Promise<void>;
  addRecentProject: (id: string) => Promise<void>;
  /** Makes the folder that holds the projects when nothing has its name, as in a new installation. */
  makeProjectsFolder: () => Promise<void>;
  /**
   * Gets a project, named by its folder, ready to be read and worked on. Returns
   * false when the author leaves it to another RapidCMI5 that has it open.
   */
  openProject: (id: string) => Promise<boolean>;
  /** Notes that the author has left the open project, so that another RapidCMI5 can open it. */
  closeProject: () => Promise<void>;
  /**
   * The folder name and full path of a project, named by its folder. It fails
   * when the app does not open the project, and changes nothing.
   */
  projectLocation: (id: string) => Promise<{ name: string; path: string }>;
  /** Shows a project's folder in the computer's file manager. */
  showProjectInFolder: (id: string) => Promise<void>;
  readPlayerConfig: () => Promise<Record<string, unknown>>;
  writePlayerConfig: (content: string) => Promise<void>;
}

declare global {
  interface Window {
    ipc: ipc;
    fsApi: fsApi;
    userSettingsApi: UserSettingsApi;
    claudeApi: PtyApi;
    codexApi: PtyApi;
    /** The AI chat, where the app that shows the editor has one. */
    assistantApi?: AssistantApi;
    terminalApi: PtyApi;
    electronEvents?: {
      on: <T>(channel: string, handler: (data: T) => void) => () => void;
      send: <T>(channel: string, data: T) => void;
    };
  }
}
