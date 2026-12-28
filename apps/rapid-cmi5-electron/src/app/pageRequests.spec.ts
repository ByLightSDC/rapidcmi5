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
interface Sent {
  url: string;
  method?: string;
  headers?: Record<string, string>;
}
/** Sends a request over the network, and asks about a redirect as Electron does. */
class MockRequest extends EventEmitter {
  private next?: string;
  private sent?: http.ClientRequest;
  constructor(private options: Sent) {
    super();
  }
  followRedirect() {
    if (!this.next) throw new Error('There is no redirect to follow.');
    this.options = { ...this.options, url: this.next };
    this.next = undefined;
    this.end();
  }
  abort() {
    this.sent?.destroy();
  }
  end(body?: string) {
    const { url, method, headers } = this.options;
    this.sent = http.request(url, { method, headers }, (response) => {
      const { statusCode = 0, headers: answered } = response;
      if (!answered.location) return this.emit('response', response);
      this.next = new URL(answered.location, url).href;
      return this.emit('redirect', statusCode, method, this.next, {});
    });
    this.sent.on('error', (error) => this.emit('error', error));
    // Node counts the bytes itself only for some of the methods.
    if (body) this.sent.setHeader('content-length', Buffer.byteLength(body));
    this.sent.end(body);
  }
}
/** The addresses of the services in the settings. */
let mockSaved: {
  rangeRestApiUrl?: string | null;
  quizBankApiUrl?: string;
} | null;

jest.mock('electron', () => ({
  app: mockApp,
  dialog: {},
  shell: {},
  net: { request: (options: Sent) => new MockRequest(options) },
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
jest.mock('./api/userSettings/sso', () => ({
  store: { get: () => mockSaved },
}));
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
  interface Asked {
    path?: string;
    method?: string;
    key?: string;
    body: string;
  }
  /** The addresses that a server passes a request on to, by their place here. */
  const passedOn: string[] = [];
  /** A server that passes a request for "/to/" and a place on to that address. */
  async function startServer() {
    const asked: Asked[] = [];
    const server = http.createServer(async (request, response) => {
      let body = '';
      for await (const part of request) body += part;
      const { url: path = '', method, headers } = request;
      asked.push({ path, method, key: String(headers['x-key']), body });
      const next = passedOn[Number(path.split('/to/')[1])];
      if (next) response.writeHead(302, { location: next }).end();
      else
        response
          .setHeader('x-answer', ['yes', 'again'])
          .writeHead(201)
          .end(`done é`);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve()),
    );
    const bound = server.address();
    if (!bound || typeof bound === 'string')
      throw new Error('The server has no port.');
    return { server, asked, site: `http://127.0.0.1:${bound.port}` };
  }
  let service: Awaited<ReturnType<typeof startServer>>;
  let quizBank: typeof service;
  let other: typeof service;
  const send = (url: string) => call('api:request', { url });
  const refusal = (site: string) =>
    `The app sends requests only to the service addresses in Settings, and ${site} is not one of them.`;

  beforeAll(async () => {
    [service, quizBank, other] = await Promise.all([
      startServer(),
      startServer(),
      startServer(),
    ]);
  });

  beforeEach(() => {
    for (const { asked } of [service, quizBank, other]) asked.length = 0;
    mockSaved = {
      rangeRestApiUrl: `${service.site}/api/`,
      quizBankApiUrl: quizBank.site,
    };
  });

  afterAll(() => {
    for (const { server } of [service, quizBank, other]) server.close();
  });

  test.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])(
    'to a service in the settings is sent and answered with %s',
    async (method) => {
      const body = method === 'GET' ? undefined : '{"a":"é"}';

      await expect(
        call('api:request', {
          url: `${service.site}/api/v1/course?x=1`,
          method,
          headers: { 'x-key': 'k' },
          body,
        }),
      ).resolves.toMatchObject({
        status: 201,
        headers: { 'x-answer': 'yes, again' },
        body: 'done é',
      });
      expect(service.asked).toEqual([
        { path: '/api/v1/course?x=1', method, key: 'k', body: body ?? '' },
      ]);
    },
  );

  test('goes to each of the services', async () => {
    await expect(send(`${quizBank.site}/v1`)).resolves.toMatchObject({
      status: 201,
    });
  });

  test('to another address is refused by its name and not sent', async () => {
    await expect(send(`${other.site}/v1?key=k`)).rejects.toThrow(
      refusal(other.site),
    );
    expect(other.asked).toEqual([]);
  });

  test.each([
    [
      'follows a longer name',
      (site: string) => `${site.replace('0.1', '0.1.example.com')}/v1`,
    ],
    ['is in the name of a user', (site: string) => `${site}@127.0.0.2/v1`],
    [
      'is asked with HTTPS',
      (site: string) => `${site.replace('http', 'https')}/v1`,
    ],
  ])('is refused when the saved port %s', async (_name, address) => {
    await expect(send(address(service.site))).rejects.toThrow(
      'is not one of them.',
    );
    expect(service.asked).toEqual([]);
  });

  test.each([
    ['no settings', null],
    ['no addresses', { rangeRestApiUrl: null, quizBankApiUrl: '' }],
    ['no address that can be read', { rangeRestApiUrl: 'service' }],
  ])('is refused with %s', async (_name, saved) => {
    mockSaved = saved;

    await expect(send(service.site)).rejects.toThrow(refusal(service.site));
    expect(service.asked).toEqual([]);
  });

  const passOn = (...sites: string[]) =>
    sites.reduceRight((next, site) => `${site}/to/${passedOn.push(next) - 1}`);

  test('is passed on between the services', async () => {
    const last = `${service.site}/v1`;

    await expect(
      send(passOn(service.site, quizBank.site, last)),
    ).resolves.toMatchObject({ status: 201, body: 'done é' });
    expect(service.asked).toHaveLength(2);
    expect(quizBank.asked).toHaveLength(1);
  });

  test('is not passed on to another address, also not by the second service', async () => {
    const last = `${other.site}/v1`;

    await expect(send(passOn(service.site, last))).rejects.toThrow(
      refusal(other.site),
    );
    await expect(
      send(passOn(service.site, quizBank.site, last)),
    ).rejects.toThrow(refusal(other.site));
    expect(other.asked).toEqual([]);
  });

  test('says when the service does not answer', async () => {
    const gone = await startServer();
    await new Promise((resolve) => gone.server.close(resolve));
    mockSaved = { rangeRestApiUrl: gone.site };

    await expect(send(gone.site)).rejects.toThrow('ECONNREFUSED');
  });

  test.each([
    ['a file', 'file://'],
    ['a file in capitals', 'FILE://'],
    ['data', 'data:text/plain,'],
    ['another protocol', 'ftp://example.com'],
  ])('to %s is refused', async (_name, start) => {
    await expect(send(`${start}/note.txt`)).rejects.toThrow(
      'The app sends requests only to HTTP and HTTPS addresses.',
    );
  });
});
