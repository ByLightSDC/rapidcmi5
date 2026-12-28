import type { WebContents } from 'electron';
import { EventEmitter } from 'events';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { ownerChannel } from './constants';

// The handlers are the ones main.ts registers, with real files, a real server
// and real programs. Only the page that asks is made here.

const mockUserData = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-requests-')),
);
interface Sender {
  sender: WebContents;
  senderFrame: { url: string; parent: null };
}
type Handler = (event: Sender, ...args: unknown[]) => Promise<unknown>;
type Listener = (event: Sender & { returnValue?: unknown }) => void;
const mockHandlers = new Map<string, Handler>();
const mockListeners = new Map<string, Listener>();
const mockApp = {
  getPath: () => mockUserData,
  isPackaged: false,
  on: jest.fn(),
  quit: jest.fn(),
  requestSingleInstanceLock: () => false,
  whenReady: () => new Promise(() => undefined),
};
/** Answers for a file as Electron does, and sends everything else over the network. */
const mockFetch = async (address: string, init?: RequestInit) =>
  address.startsWith('file:')
    ? new Response(fs.readFileSync(new URL(address), 'utf8'))
    : fetch(address, init);

jest.mock('electron', () => ({
  app: mockApp,
  dialog: {},
  shell: {},
  net: {
    fetch: (address: string, init?: RequestInit) => mockFetch(address, init),
  },
  ipcMain: {
    handle: (channel: string, run: Handler) => mockHandlers.set(channel, run),
    on: (channel: string, run: Listener) => mockListeners.set(channel, run),
  },
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../environments/environment', () => ({
  environment: { production: false, version: '0.0.0' },
}));
jest.mock('./api/mcp/toolService', () => ({
  createToolService: () => ({ access: jest.fn() }),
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

const appPage = 'http://localhost:4200/';
const projects = path.join(mockUserData, 'RapidCMI5', 'localFileSystem');
const programs = path.join(mockUserData, 'programs');
const elsewhere = path.join(mockUserData, 'elsewhere');
const savedEnv = { ...process.env };
const savedFolder = process.cwd();

/** The page in use. It keeps what the programs it started send to it. */
class Page extends EventEmitter {
  text = '';
  isDestroyed = () => false;
  send(channel: string, payload: { data: string }) {
    if (channel.endsWith(':data')) this.text += payload.data;
    if (channel.endsWith(':exit')) this.emit('program-ended');
  }
}
let page: Page;
let sender: WebContents;
let number: unknown;

const event = (): Sender => ({
  sender,
  senderFrame: { url: appPage, parent: null },
});

/** Calls a channel as the preload does, with the page's number first. */
async function call(channel: string, ...args: unknown[]) {
  const run = mockHandlers.get(channel);
  if (!run) throw new Error(`Nothing handles ${channel}.`);
  return run(event(), number, ...args);
}

beforeAll(async () => {
  fs.mkdirSync(projects, { recursive: true });
  fs.mkdirSync(programs);
  fs.mkdirSync(elsewhere);
  const { setOwnWindow } = await import('./rendererOwner');
  await import('../main');
  page = new Page();
  // The app's window and a program use only the members that Page has.
  sender = page as unknown as WebContents;
  setOwnWindow(sender, (address: string) => address === appPage);
  const asked: Parameters<Listener>[0] = event();
  mockListeners.get(ownerChannel)?.(asked);
  number = asked.returnValue;
});

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  process.env = { ...savedEnv };
  process.chdir(savedFolder);
  mockApp.isPackaged = false;
  jest.restoreAllMocks();
});

afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

// Windows starts its programs in another way, which needs no script of a shell.
const describeWithShell =
  process.platform === 'win32' ? describe.skip : describe;

describeWithShell('the program of a panel', () => {
  const report = '#!/bin/sh\necho "$0 [$*] in $PWD, $(stty size)"\n';
  const shell = path.join(programs, 'my-shell');

  beforeAll(() => {
    fs.writeFileSync(shell, report, { mode: 0o755 });
    fs.writeFileSync(path.join(programs, 'claude'), report, { mode: 0o755 });
    fs.writeFileSync(
      path.join(mockUserData, '.profile'),
      `PATH="${programs}:$PATH"\n`,
    );
  });

  test.each([
    ['terminal', shell, 'my-shell'],
    ['claude', '/bin/bash', 'claude'],
  ])(
    '%s is the usual one in the projects folder, at the size of the page',
    async (panel, SHELL, program) => {
      Object.assign(process.env, { HOME: mockUserData, SHELL });
      page.text = '';
      const ended = new Promise((resolve) =>
        page.once('program-ended', resolve),
      );

      await call(`${panel}:start`, {
        command: '/bin/echo',
        args: ['another program'],
        cwd: elsewhere,
        cols: 200,
        rows: 40,
      });
      await ended;

      expect(page.text.trim()).toBe(
        `${path.join(programs, program)} [] in ${projects}, 40 200`,
      );
    },
  );
});

describe('the lesson for the player', () => {
  const config = 'apps/cc-cmi5-player/src/test/au/config.json';
  const player = 'http://localhost:4201/index.html';
  const other = path.join(elsewhere, 'notes.json');
  let checkout: string;

  beforeEach(() => {
    checkout = fs.mkdtempSync(path.join(mockUserData, 'checkout-'));
    process.chdir(checkout);
    fs.writeFileSync(other, 'mine');
  });

  test('goes where the player reads it, and nowhere else', async () => {
    await expect(
      call('cmi5:testInPlayer', '{"auName":"Now"}', player, other),
    ).resolves.toEqual({ success: true });

    expect(fs.readFileSync(path.join(checkout, config), 'utf8')).toBe(
      '{"auName":"Now"}',
    );
    expect(fs.readFileSync(other, 'utf8')).toBe('mine');
  });

  test('is not written by an installed app', async () => {
    mockApp.isPackaged = true;

    await expect(
      call('cmi5:testInPlayer', '{}', player, other),
    ).resolves.toEqual({
      success: false,
      error: 'Test in Player is not available in the installed app.',
    });
    expect(fs.readdirSync(checkout)).toEqual([]);
    expect(fs.readFileSync(other, 'utf8')).toBe('mine');
  });
});

describe('a request of the page', () => {
  const asked: { method?: string; key?: string; body: string }[] = [];
  let server: http.Server;
  let address: string;

  beforeAll(async () => {
    server = http.createServer(async (request, response) => {
      let body = '';
      for await (const part of request) body += part;
      const key = request.headers['x-key'];
      asked.push({ method: request.method, key: String(key), body });
      response.setHeader('x-answer', 'yes').writeHead(201).end('done');
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve()),
    );
    const bound = server.address();
    if (!bound || typeof bound === 'string')
      throw new Error('The server has no port.');
    address = `http://127.0.0.1:${bound.port}/course`;
  });

  afterAll(() => {
    server.close();
  });

  test('to a web address is sent and answered', async () => {
    await expect(
      call('api:request', {
        url: address,
        method: 'PUT',
        headers: { 'x-key': 'k' },
        body: 'text',
      }),
    ).resolves.toMatchObject({
      status: 201,
      headers: { 'x-answer': 'yes' },
      body: 'done',
    });
    expect(asked).toEqual([{ method: 'PUT', key: 'k', body: 'text' }]);
  });

  test.each([
    ['a file', 'file://'],
    ['a file in capitals', 'FILE://'],
    ['data', 'data:text/plain,'],
    ['another protocol', 'ftp://example.com'],
  ])('to %s is refused', async (_name, start) => {
    const note = path.join(elsewhere, 'note.txt');
    fs.writeFileSync(note, 'a note');

    await expect(
      call('api:request', { url: `${start}${note}` }),
    ).rejects.toThrow(
      'The app sends requests only to HTTP and HTTPS addresses.',
    );
  });
});
