import type {
  GitAccount,
  GitUserConfig,
  SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';
import { contextBridge, ipcRenderer } from 'electron';
import { ownerChannel } from '../constants';
import {
  isRefusedCall,
  type Incoming,
  type RemoteAction,
  type RemoteTarget,
} from '@rapid-cmi5/react-editor/pull-rules';

// This page works on the project files with the number it gets here, before its
// own code runs. The page that asks next retires this one, as a reload does.
const owner: number | null = ipcRenderer.sendSync(ownerChannel);

/**
 * Calls the main process to work on the project files. A refused call is
 * rejected with plain data, because the fields of an error do not reach the
 * page.
 */
const invokeOwned = async (channel: string, ...args: unknown[]) => {
  const result = await ipcRenderer.invoke(channel, owner, ...args);
  return isRefusedCall(result) ? Promise.reject(result) : result;
};

contextBridge.exposeInMainWorld('electron', {
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  platform: process.platform,
});

// Allows us to use api calls to other servers getting a round CORS
contextBridge.exposeInMainWorld('electronAPI', {
  fetch: (opts: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }) => ipcRenderer.invoke('api:request', opts),
});

export const ipc = {
  cmi5Build: (
    projectPath: string,
    courseFolder: string,
    projectName: string,
    createAuMappings: boolean,
  ) =>
    ipcRenderer.invoke(
      'cmi5Build',
      projectPath,
      courseFolder,
      projectName,
      createAuMappings,
    ),
  testInPlayer: (auJson: string, playerUrl: string, configDestPath: string) =>
    ipcRenderer.invoke('cmi5:testInPlayer', auJson, playerUrl, configDestPath),
};

contextBridge.exposeInMainWorld('ipc', ipc);

export const fsApi = {
  writeFile: async (
    path: string,
    data: string | ArrayBuffer | Uint8Array | Blob,
  ) => invokeOwned('fs:writeFile', path, await normalizeData(data)),
  readFile: (path: string) => invokeOwned('fs:readFile', path),
  stat: (path: string) => invokeOwned('fs:stat', path),
  exists: (path: string) => invokeOwned('fs:exists', path),
  copyFile: (src: string, dest: string) =>
    invokeOwned('fs:copyFile', src, dest),
  rm: (path: string, recursive = false) =>
    invokeOwned('fs:rm', path, recursive),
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
  gitResolveRef: (path: string, branch: string) =>
    invokeOwned('fs:gitResolveRef', path, branch),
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
  gitStage: (path: string, added: string[], removed: string[]) =>
    invokeOwned('fs:gitStage', path, added, removed),
  gitAddRemote: (path: string, remoteUrl: string) =>
    invokeOwned('fs:gitAddRemote', path, remoteUrl),
  getAllGitBranches: (path: string) =>
    invokeOwned('fs:getAllGitBranches', path),
  listRepoRemotes: (path: string) => invokeOwned('fs:listRepoRemotes', path),
  gitResolveFile: (path: string, relFilePath: string) =>
    invokeOwned('fs:gitResolveFile', path, relFilePath),
  getFolderStructure: (dir: string, repoPath: string, getContents: boolean) =>
    invokeOwned('fs:getFolderStructure', dir, repoPath, getContents),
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
  ) => invokeOwned('fs:gitCommit', dir, message, committerName, committerEmail),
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
  isInMerge: (dir: string) => invokeOwned('fs:isInMerge', dir),
  findUnresolved: (dir: string) => invokeOwned('fs:findUnresolved', dir),
  completeMerge: (
    dir: string,
    branch: string,
    authorName: string,
    authorEmail: string,
  ) => invokeOwned('fs:completeMerge', dir, branch, authorName, authorEmail),
  getStatus: (path: string) => invokeOwned('fs:getStatus', path),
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
    ipcRenderer.invoke('userSettingsApi:setSSOConfig', data),
  getSSOConfig: () => ipcRenderer.invoke('userSettingsApi:getSSOConfig'),
  setGitUserConfig: (data: GitUserConfig) =>
    ipcRenderer.invoke('userSettingsApi:setGitUserConfig', data),
  getGitUserConfig: () =>
    ipcRenderer.invoke('userSettingsApi:getGitUserConfig'),
  loginSSO: (byItself?: boolean) =>
    ipcRenderer.invoke('userSettingsApi:loginSSO', byItself),
  renewSSO: () => ipcRenderer.invoke('userSettingsApi:renewSSO'),
  logoutSSO: () => ipcRenderer.invoke('userSettingsApi:logoutSSO'),
  getGitAccounts: () => ipcRenderer.invoke('userSettingsApi:getGitAccounts'),
  saveGitAccount: (account: GitAccount) =>
    ipcRenderer.invoke('userSettingsApi:saveGitAccount', account),
  bindGitAccount: (server: string) =>
    ipcRenderer.invoke('userSettingsApi:bindGitAccount', server),
  removeGitAccount: (origin: string | null) =>
    ipcRenderer.invoke('userSettingsApi:removeGitAccount', origin),
  listCerts: () => ipcRenderer.invoke('userSettingsApi:listCerts'),
  addCert: (filename: string, contents: string) =>
    ipcRenderer.invoke('userSettingsApi:addCert', filename, contents),
  removeCert: (id: string) =>
    ipcRenderer.invoke('userSettingsApi:removeCert', id),
};

contextBridge.exposeInMainWorld('userSettingsApi', userSettingsApi);

export interface ClaudeStartOptions {
  cwd?: string;
  args?: string[];
  command?: string;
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
}

export interface ClaudeErrorPayload {
  sessionId: string;
  message: string;
}

/** The page chooses only the size, because Codex gets a password. */
export type CodexStartOptions = Pick<ClaudeStartOptions, 'cols' | 'rows'>;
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
  start: (opts: ClaudeStartOptions = {}): Promise<{ sessionId: string }> =>
    ipcRenderer.invoke('claude:start', opts),
  input: (sessionId: string, data: string): Promise<void> =>
    ipcRenderer.invoke('claude:input', sessionId, data),
  resize: (sessionId: string, cols: number, rows: number): Promise<void> =>
    ipcRenderer.invoke('claude:resize', sessionId, cols, rows),
  stop: (sessionId: string): Promise<void> =>
    ipcRenderer.invoke('claude:stop', sessionId),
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
  start: (opts: CodexStartOptions = {}): Promise<CodexStarted> =>
    ipcRenderer.invoke('codex:start', opts),
  input: (sessionId: string, data: string): Promise<void> =>
    ipcRenderer.invoke('codex:input', sessionId, data),
  resize: (sessionId: string, cols: number, rows: number): Promise<void> =>
    ipcRenderer.invoke('codex:resize', sessionId, cols, rows),
  stop: (sessionId: string): Promise<void> =>
    ipcRenderer.invoke('codex:stop', sessionId),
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

export const terminalApi = {
  start: (opts: ClaudeStartOptions = {}): Promise<{ sessionId: string }> =>
    ipcRenderer.invoke('terminal:start', opts),
  input: (sessionId: string, data: string): Promise<void> =>
    ipcRenderer.invoke('terminal:input', sessionId, data),
  resize: (sessionId: string, cols: number, rows: number): Promise<void> =>
    ipcRenderer.invoke('terminal:resize', sessionId, cols, rows),
  stop: (sessionId: string): Promise<void> =>
    ipcRenderer.invoke('terminal:stop', sessionId),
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

export const electronEvents = {
  on: <T>(channel: string, handler: (data: T) => void) => {
    const listener = (_e: unknown, data: T) => handler(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  send: <T>(channel: string, data: T) => ipcRenderer.send(channel, data),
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
