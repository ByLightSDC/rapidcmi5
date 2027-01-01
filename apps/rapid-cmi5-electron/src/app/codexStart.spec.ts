import type { WebContents } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ownerChannel } from './constants';
import type { setOwnWindow as SetOwnWindow } from './rendererOwner';

// The handler is the one main.ts registers, with the real folder and a real
// program in place of Codex. The tools have a spec of their own.

const mockUserData = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-codex-')),
);
interface Sender {
  sender: WebContents;
  senderFrame: { url: string; parent: null };
}
type Handler = (event: Sender, number: unknown) => Promise<unknown>;
type Listener = (event: Sender & { returnValue?: unknown }) => void;
const mockHandlers = new Map<string, Handler>();
const mockListeners = new Map<string, Listener>();

jest.mock('electron', () => ({
  app: {
    getPath: () => mockUserData,
    isPackaged: false,
    on: jest.fn(),
    quit: jest.fn(),
    requestSingleInstanceLock: () => false,
    whenReady: () => new Promise(() => undefined),
  },
  dialog: {},
  shell: {},
  ipcMain: {
    handle: (channel: string, run: Handler) => mockHandlers.set(channel, run),
    on: (channel: string, run: Listener) => mockListeners.set(channel, run),
  },
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('isomorphic-git/http/web', () => ({}));
// Every wait is a hundred times shorter here.
jest.mock('timers/promises', () => ({
  setTimeout: (ms: number, ...rest: unknown[]) =>
    jest.requireActual('timers/promises').setTimeout(ms / 100, ...rest),
}));
jest.mock('../environments/environment', () => ({
  environment: { production: false, version: '0.0.0' },
}));
jest.mock('./api/assistant/chat', () => ({ createChat: jest.fn() }));
jest.mock('./api/mcp/toolService', () => ({
  createToolService: () => ({
    access: async () => ({ tools: 'unavailable', problem: 'No tools.' }),
  }),
}));
jest.mock('./api/cmi5Builder/build', () => ({
  cmi5Builder: jest.fn(),
  getAssetPath: () => mockUserData,
}));
jest.mock('./api/userSettings/certManager', () => ({
  applyCustomCerts: jest.fn(),
}));
jest.mock('./api/userSettings/sso', () => ({}));
jest.mock('./api/userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
}));
jest.mock('./events/electron.events', () => ({
  __esModule: true,
  default: { bootstrapElectronEvents: jest.fn() },
}));
jest.mock('./events/update.events', () => ({
  __esModule: true,
  default: { initAutoUpdateService: jest.fn() },
}));

const projects = path.join(mockUserData, 'RapidCMI5', 'localFileSystem');
const notStarted = 'Codex did not start';
const savedEnv = { ...process.env };
const { mkdir, writeFile } = fs.promises;
let setOwnWindow: typeof SetOwnWindow;

/** Opens the panel, and gives what the program printed once it has ended. */
function openPanel() {
  return new Promise<string>((resolve, reject) => {
    let text = '';
    const page = {
      isDestroyed: () => false,
      on: jest.fn(),
      send(channel: string, payload: { data: string }) {
        if (channel === 'codex:data') text += payload.data;
        if (channel === 'codex:exit') resolve(text.trim());
      },
    };
    const start = mockHandlers.get('codex:start');
    if (!start) throw new Error('Nothing handles codex:start.');
    // The app's window and a session use only these three members of the page.
    const sender = page as unknown as WebContents;
    const senderFrame = { url: 'http://localhost:4200/', parent: null };
    setOwnWindow(sender, () => true);
    const asked: Parameters<Listener>[0] = { sender, senderFrame };
    mockListeners.get(ownerChannel)?.(asked);
    start({ sender, senderFrame }, asked.returnValue).catch(reject);
  });
}

beforeAll(async () => {
  // The stand-in is a script of a shell, which the login profile puts first.
  const programs = path.join(mockUserData, 'programs');
  fs.mkdirSync(programs);
  fs.writeFileSync(path.join(programs, 'codex'), '#!/bin/sh\npwd\n', {
    mode: 0o755,
  });
  fs.writeFileSync(
    path.join(mockUserData, '.profile'),
    `PATH="${programs}:$PATH"\n`,
  );
  Object.assign(process.env, { HOME: mockUserData, SHELL: '/bin/bash' });
  ({ setOwnWindow } = await import('./rendererOwner'));
  await import('../main');
});

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fs.rmSync(projects, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(projects), { recursive: true });
});

afterEach(() => {
  Object.assign(fs.promises, { mkdir, writeFile });
  jest.restoreAllMocks();
});

afterAll(() => {
  process.env = savedEnv;
  fs.rmSync(mockUserData, { recursive: true, force: true });
});

// Windows starts Codex without a login shell, so the stand-in is not found.
const describeWithShell =
  process.platform === 'win32' ? describe.skip : describe;

describeWithShell('opening the Codex panel', () => {
  // This one goes first, because notes that are written are not written again.
  test('works when the notes cannot be written', async () => {
    fs.promises.writeFile = async () => {
      throw new Error('The disk is full.');
    };

    expect(await openPanel()).toBe(projects);
    expect(fs.readdirSync(projects)).toEqual([]);
  });

  test('fails while the folder of the projects cannot be made, and works after that', async () => {
    fs.writeFileSync(projects, 'A file is in the way');

    await expect(openPanel()).rejects.toThrow(notStarted);
    await expect(openPanel()).rejects.toThrow(projects);

    fs.rmSync(projects);
    expect(await openPanel()).toBe(projects);
  });

  test('fails while the disk does not answer, and works after that', async () => {
    fs.promises.mkdir = () => new Promise<undefined>(() => undefined);

    await expect(openPanel()).rejects.toThrow(notStarted);

    fs.promises.mkdir = mkdir;
    expect(await openPanel()).toBe(projects);
  });

  test('works when the folder was deleted after an earlier start', async () => {
    await openPanel();
    fs.rmSync(projects, { recursive: true });

    expect(await openPanel()).toBe(projects);
  });
});
