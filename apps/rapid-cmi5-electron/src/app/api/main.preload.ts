import type {
  AssistantApi,
  AssistantEvent,
  GitAccount,
  GitUserConfig,
  SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';
import { contextBridge, ipcRenderer } from 'electron';
import { ownerChannel, pageTasks } from '../constants';
import type {
  ApplyRequest,
  Decision,
} from '@rapid-cmi5/react-editor/pull-review';
import {
  isRefusedCall,
  type Incoming,
  type RemoteAction,
  type RemoteTarget,
} from '@rapid-cmi5/react-editor/pull-rules';

// This page calls the main process with the number it gets here, before its own
// code runs. The page that asks next retires this one, as a reload does.
const owner: number | null = ipcRenderer.sendSync(ownerChannel);

/**
 * Calls the main process as the page in use. A refused call is rejected with
 * plain data, because the fields of an error do not reach the page.
 */
const invokeOwned = async (channel: string, ...args: unknown[]) => {
  const result = await ipcRenderer.invoke(channel, owner, ...args);
  if (
    isRefusedCall(result) ||
    (channel.startsWith('fs:') &&
      result?.status === 'fileError' &&
      typeof result.code === 'string' &&
      typeof result.message === 'string')
  )
    return Promise.reject(result);
  return result;
};

contextBridge.exposeInMainWorld('electron', {
  getAppVersion: () => invokeOwned('get-app-version'),
  platform: process.platform,
});

// Allows us to use api calls to other servers getting a round CORS
contextBridge.exposeInMainWorld('electronAPI', {
  fetch: (opts: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }) => invokeOwned('api:request', opts),
});

export const ipc = {
  cmi5Build: (
    projectPath: string,
    courseFolder: string,
    projectName: string,
    createAuMappings: boolean,
  ) =>
    invokeOwned(
      'cmi5Build',
      projectPath,
      courseFolder,
      projectName,
      createAuMappings,
    ),
  testInPlayer: (
    project: string,
    course: string,
    lesson: string,
    playerUrl: string,
  ) => invokeOwned('cmi5:testInPlayer', project, course, lesson, playerUrl),
};

contextBridge.exposeInMainWorld('ipc', ipc);

// Tells the comparisons of this window apart.
let reviews = 0;

export const fsApi = {
  writeFile: async (
    path: string,
    data: string | ArrayBuffer | Uint8Array | Blob,
    isNew = false,
  ) => invokeOwned('fs:writeFile', path, await normalizeData(data), isNew),
  readFile: (path: string) => invokeOwned('fs:readFile', path),
  stat: (path: string) => invokeOwned('fs:stat', path),
  exists: (path: string) => invokeOwned('fs:exists', path),
  copyFile: (src: string, dest: string, isOrdinary = false, isNew = false) =>
    invokeOwned('fs:copyFile', src, dest, isOrdinary, isNew),
  rm: (path: string, recursive = false) =>
    invokeOwned('fs:rm', path, recursive),
  removeEmptyFolder: (path: string) =>
    invokeOwned('fs:removeEmptyFolder', path),
  rename: (oldpath: string, newpath: string) =>
    invokeOwned('fs:rename', oldpath, newpath),
  mkdir: (path: string, recursive = false) =>
    invokeOwned('fs:mkdir', path, recursive),
  readdir: (path: string) => invokeOwned('fs:readdir', path),
  gitInitRepo: (path: string, defaultBranch: string) =>
    invokeOwned('fs:gitInitRepo', path, defaultBranch),
  gitLog: (path: string) => invokeOwned('fs:gitLog', path),
  gitStash: (path: string, op: 'list' | 'pop' | 'push') =>
    invokeOwned('fs:gitStash', path, op),
  gitResetIndex: (path: string, relFilePath: string) =>
    invokeOwned('fs:gitResetIndex', path, relFilePath),
  gitFacts: (path: string) => invokeOwned('fs:gitFacts', path),
  getCurrentBranch: (path: string) => invokeOwned('fs:getCurrentBranch', path),
  getGitConfig: (path: string, configPath: string) =>
    invokeOwned('fs:getGitConfig', path, configPath),
  setGitConfig: (path: string, configPath: string, value: string) =>
    invokeOwned('fs:setGitConfig', path, configPath, value),
  gitCheckout: (path: string, branch: string) =>
    invokeOwned('fs:gitCheckout', path, branch),
  gitAdd: (path: string, filePath: string) =>
    invokeOwned('fs:gitAdd', path, filePath),
  gitWriteRef: (path: string, branch: string, commitHash: string) =>
    invokeOwned('fs:gitWriteRef', path, branch, commitHash),
  revertFileToHEAD: (path: string, filePath: string) =>
    invokeOwned('fs:revertFileToHEAD', path, filePath),
  gitRemove: (path: string, filePath: string) =>
    invokeOwned('fs:gitRemove', path, filePath),
  gitStage: (
    path: string,
    added: string[],
    removed: string[],
    texts: Record<string, string>,
  ) => invokeOwned('fs:gitStage', path, added, removed, texts),
  gitAddRemote: (path: string, remoteUrl: string) =>
    invokeOwned('fs:gitAddRemote', path, remoteUrl),
  getAllGitBranches: (path: string) =>
    invokeOwned('fs:getAllGitBranches', path),
  listRepoRemotes: (path: string) => invokeOwned('fs:listRepoRemotes', path),
  gitResolveFile: (path: string, relFilePath: string) =>
    invokeOwned('fs:gitResolveFile', path, relFilePath),
  getFolderStructure: (
    dir: string,
    repoPath: string,
    getContents: boolean,
    mustBeComplete?: boolean,
  ) =>
    invokeOwned(
      'fs:getFolderStructure',
      dir,
      repoPath,
      getContents,
      mustBeComplete,
    ),
  cloneRepo: (
    dir: string,
    url: string,
    branch: string,
    shallowClone: boolean,
    username: string,
    password: string,
  ) =>
    invokeOwned(
      'fs:cloneRepo',
      dir,
      url,
      branch,
      shallowClone,
      username,
      password,
    ),
  gitCommit: (
    dir: string,
    message: string,
    committerName: string,
    committerEmail: string,
    from: unknown,
    branch?: string,
  ) =>
    invokeOwned(
      'fs:gitCommit',
      dir,
      message,
      committerName,
      committerEmail,
      from,
      branch,
    ),
  finishCommit: (dir: string) => invokeOwned('fs:finishCommit', dir),
  readReview: async (dir: string, onCompared?: (count: number) => void) => {
    const id = ++reviews;
    const listener = (_e: unknown, of: number, count: number) => {
      // A comparison that was dropped can still wait here for its end.
      if (of !== id) return;
      try {
        onCompared?.(count);
      } catch {
        invokeOwned('fs:stopReview', id).catch((error: unknown) =>
          console.error('Could not stop the comparison:', error),
        );
      }
    };
    ipcRenderer.on('fs:reviewCount', listener);
    try {
      return await invokeOwned('fs:readReview', dir, id);
    } finally {
      ipcRenderer.removeListener('fs:reviewCount', listener);
    }
  },
  pushRepo: (
    dir: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ) => invokeOwned('fs:pushRepo', dir, username, password, target),
  getRemoteTarget: (dir: string, action: RemoteAction, branch: string) =>
    invokeOwned('fs:getRemoteTarget', dir, action, branch),
  fetchIncoming: (
    dir: string,
    branch: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ) => invokeOwned('fs:fetchIncoming', dir, branch, username, password, target),
  applyIncoming: (
    dir: string,
    incoming: Incoming,
    branch: string,
    attemptMerge: boolean,
  ) => invokeOwned('fs:applyIncoming', dir, incoming, branch, attemptMerge),
  readPullReview: (dir: string, decisions: readonly Decision[]) =>
    invokeOwned('fs:readPullReview', dir, decisions),
  applyReview: (
    dir: string,
    commits: ApplyRequest['commits'],
    decisions: readonly Decision[],
    name: string,
    email: string,
  ) => invokeOwned('fs:applyReview', dir, commits, decisions, name, email),
  putBackReview: (dir: string) => invokeOwned('fs:putBackReview', dir),
  endReview: (dir: string) => invokeOwned('fs:endReview', dir),
  isInMerge: (dir: string) => invokeOwned('fs:isInMerge', dir),
  findUnresolved: (dir: string) => invokeOwned('fs:findUnresolved', dir),
  completeMerge: (
    dir: string,
    branch: string,
    authorName: string,
    authorEmail: string,
  ) => invokeOwned('fs:completeMerge', dir, branch, authorName, authorEmail),
  getStatus: (path: string, written?: string[]) =>
    invokeOwned('fs:getStatus', path, written),
  getStashStatus: (path: string) => invokeOwned('fs:getStashStatus', path),
  chooseProject: () => invokeOwned('fs:chooseProject'),
  getRecentProjects: () => invokeOwned('fs:getRecentProjects'),
  removeRecentProject: (id: string) =>
    invokeOwned('fs:removeRecentProject', id),
  addRecentProject: (id: string) => invokeOwned('fs:addRecentProject', id),
  makeProjectsFolder: () => invokeOwned('fs:makeProjectsFolder'),
  openProject: (id: string) => invokeOwned('fs:openProject', id),
  closeProject: () => invokeOwned('fs:closeProject'),
  projectLocation: (id: string) => invokeOwned('fs:projectLocation', id),
  showProjectInFolder: (id: string) =>
    invokeOwned('fs:showProjectInFolder', id),
  readPlayerConfig: () => invokeOwned('fs:readPlayerConfig'),
  writePlayerConfig: (content: string) =>
    invokeOwned('fs:writePlayerConfig', content),
};
contextBridge.exposeInMainWorld('fsApi', fsApi);

export const userSettingsApi = {
  setSSOConfig: (data: SSOConfig) =>
    invokeOwned('userSettingsApi:setSSOConfig', data),
  getSSOConfig: () => invokeOwned('userSettingsApi:getSSOConfig'),
  setGitUserConfig: (data: GitUserConfig) =>
    invokeOwned('userSettingsApi:setGitUserConfig', data),
  getGitUserConfig: () => invokeOwned('userSettingsApi:getGitUserConfig'),
  loginSSO: (byItself?: boolean) =>
    invokeOwned('userSettingsApi:loginSSO', byItself),
  renewSSO: () => invokeOwned('userSettingsApi:renewSSO'),
  logoutSSO: () => invokeOwned('userSettingsApi:logoutSSO'),
  getGitAccounts: () => invokeOwned('userSettingsApi:getGitAccounts'),
  saveGitAccount: (account: GitAccount) =>
    invokeOwned('userSettingsApi:saveGitAccount', account),
  bindGitAccount: (server: string) =>
    invokeOwned('userSettingsApi:bindGitAccount', server),
  removeGitAccount: (origin: string | null) =>
    invokeOwned('userSettingsApi:removeGitAccount', origin),
  listCerts: () => invokeOwned('userSettingsApi:listCerts'),
  readCert: (filename: string, contents: string) =>
    invokeOwned('userSettingsApi:readCert', filename, contents),
  addCert: (filename: string, contents: string) =>
    invokeOwned('userSettingsApi:addCert', filename, contents),
  removeCert: (id: string) => invokeOwned('userSettingsApi:removeCert', id),
};

contextBridge.exposeInMainWorld('userSettingsApi', userSettingsApi);

/** The page chooses only the size of a program, and never which one starts. */
export interface PanelSize {
  cols?: number;
  rows?: number;
}

export interface ClaudeDataPayload {
  sessionId: string;
  data: string;
  stream: 'stdout' | 'stderr';
}

export interface ClaudeExitPayload {
  sessionId: string;
  code: number | null;
  signal: NodeJS.Signals | null;
  /** The program was looked for and is not on this computer. */
  isMissing?: boolean;
}

export interface ClaudeErrorPayload {
  sessionId: string;
  message: string;
}

export interface CodexStarted {
  sessionId: string;
  /** Whether Codex has the tools of the app. */
  tools: 'ready' | 'unavailable';
  /** Why it has none, in sentences for the author. */
  problem?: string;
}
export type CodexDataPayload = ClaudeDataPayload;
export type CodexExitPayload = ClaudeExitPayload;
export type CodexErrorPayload = ClaudeErrorPayload;

export const claudeApi = {
  start: (opts: PanelSize = {}): Promise<{ sessionId: string }> =>
    invokeOwned('claude:start', opts),
  input: (sessionId: string, data: string): Promise<void> =>
    invokeOwned('claude:input', sessionId, data),
  resize: (sessionId: string, cols: number, rows: number): Promise<void> =>
    invokeOwned('claude:resize', sessionId, cols, rows),
  stop: (sessionId: string): Promise<void> =>
    invokeOwned('claude:stop', sessionId),
  onData: (handler: (payload: ClaudeDataPayload) => void) => {
    const listener = (_e: unknown, payload: ClaudeDataPayload) =>
      handler(payload);
    ipcRenderer.on('claude:data', listener);
    return () => ipcRenderer.removeListener('claude:data', listener);
  },
  onExit: (handler: (payload: ClaudeExitPayload) => void) => {
    const listener = (_e: unknown, payload: ClaudeExitPayload) =>
      handler(payload);
    ipcRenderer.on('claude:exit', listener);
    return () => ipcRenderer.removeListener('claude:exit', listener);
  },
  onError: (handler: (payload: ClaudeErrorPayload) => void) => {
    const listener = (_e: unknown, payload: ClaudeErrorPayload) =>
      handler(payload);
    ipcRenderer.on('claude:error', listener);
    return () => ipcRenderer.removeListener('claude:error', listener);
  },
};

contextBridge.exposeInMainWorld('claudeApi', claudeApi);

export const codexApi = {
  start: (opts: PanelSize = {}): Promise<CodexStarted> =>
    invokeOwned('codex:start', opts),
  input: (sessionId: string, data: string): Promise<void> =>
    invokeOwned('codex:input', sessionId, data),
  resize: (sessionId: string, cols: number, rows: number): Promise<void> =>
    invokeOwned('codex:resize', sessionId, cols, rows),
  stop: (sessionId: string): Promise<void> =>
    invokeOwned('codex:stop', sessionId),
  onData: (handler: (payload: CodexDataPayload) => void) => {
    const listener = (_e: unknown, payload: CodexDataPayload) =>
      handler(payload);
    ipcRenderer.on('codex:data', listener);
    return () => ipcRenderer.removeListener('codex:data', listener);
  },
  onExit: (handler: (payload: CodexExitPayload) => void) => {
    const listener = (_e: unknown, payload: CodexExitPayload) =>
      handler(payload);
    ipcRenderer.on('codex:exit', listener);
    return () => ipcRenderer.removeListener('codex:exit', listener);
  },
  onError: (handler: (payload: CodexErrorPayload) => void) => {
    const listener = (_e: unknown, payload: CodexErrorPayload) =>
      handler(payload);
    ipcRenderer.on('codex:error', listener);
    return () => ipcRenderer.removeListener('codex:error', listener);
  },
};

contextBridge.exposeInMainWorld('codexApi', codexApi);

export const assistantApi: AssistantApi = {
  pendingLesson: (title) => invokeOwned('assistant:pendingLesson', title),
  list: () => invokeOwned('assistant:list'),
  start: (assistant) => invokeOwned('assistant:start', assistant),
  send: (conversation, message) =>
    invokeOwned('assistant:send', conversation, message),
  stop: (conversation) => invokeOwned('assistant:stop', conversation),
  end: (conversation) => invokeOwned('assistant:end', conversation),
  onEvent: (handler) => {
    const listener = (_e: unknown, event: AssistantEvent) => handler(event);
    ipcRenderer.on('assistant:event', listener);
    return () => ipcRenderer.removeListener('assistant:event', listener);
  },
};

contextBridge.exposeInMainWorld('assistantApi', assistantApi);

export const terminalApi = {
  start: (opts: PanelSize = {}): Promise<{ sessionId: string }> =>
    invokeOwned('terminal:start', opts),
  input: (sessionId: string, data: string): Promise<void> =>
    invokeOwned('terminal:input', sessionId, data),
  resize: (sessionId: string, cols: number, rows: number): Promise<void> =>
    invokeOwned('terminal:resize', sessionId, cols, rows),
  stop: (sessionId: string): Promise<void> =>
    invokeOwned('terminal:stop', sessionId),
  onData: (handler: (payload: ClaudeDataPayload) => void) => {
    const listener = (_e: unknown, payload: ClaudeDataPayload) =>
      handler(payload);
    ipcRenderer.on('terminal:data', listener);
    return () => ipcRenderer.removeListener('terminal:data', listener);
  },
  onExit: (handler: (payload: ClaudeExitPayload) => void) => {
    const listener = (_e: unknown, payload: ClaudeExitPayload) =>
      handler(payload);
    ipcRenderer.on('terminal:exit', listener);
    return () => ipcRenderer.removeListener('terminal:exit', listener);
  },
  onError: (handler: (payload: ClaudeErrorPayload) => void) => {
    const listener = (_e: unknown, payload: ClaudeErrorPayload) =>
      handler(payload);
    ipcRenderer.on('terminal:error', listener);
    return () => ipcRenderer.removeListener('terminal:error', listener);
  },
};

contextBridge.exposeInMainWorld('terminalApi', terminalApi);

const heardEvents = new Set<string>(pageTasks);
const sentEvents = new Set<string>(pageTasks.map((task) => `${task}:done`));

/** Refuses an event that the page does not use. */
const checkEvent = (events: Set<string>, channel: string) => {
  if (!events.has(channel))
    throw new Error(`The app has no event "${channel}".`);
};

export const electronEvents = {
  on: <T>(channel: string, handler: (data: T) => void) => {
    checkEvent(heardEvents, channel);
    const listener = (_e: unknown, data: T) => handler(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  send: <T>(channel: string, data: T) => {
    checkEvent(sentEvents, channel);
    ipcRenderer.send(channel, owner, data);
  },
};

contextBridge.exposeInMainWorld('electronEvents', electronEvents);

async function normalizeData(data: any): Promise<string | Uint8Array> {
  if (typeof data === 'string') return data;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (data instanceof Blob) {
    const ab = await data.arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error('Unsupported data type for writeFile');
}
