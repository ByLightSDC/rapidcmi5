import type { MessageBoxSyncOptions } from 'electron';
import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import tls from 'tls';
import { targets } from '../project.json';

jest.mock('./environments/environment', () => ({ environment: {} }));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('./app/api/cmi5Builder/build', () => ({ cmi5Builder: jest.fn() }));
jest.mock('./app/api/assistant/chat', () => ({ createChat: jest.fn() }));
jest.mock('./app/api/mcp/toolService', () => ({}));
jest.mock('./app/api/userSettings/sso', () => ({}));
jest.mock('./app/api/userSettings/recentProjects', () => ({}));
jest.mock('./app/events/update.events', () => ({}));

const host = process.platform;
const originalContext = tls.createSecureContext;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'startup-'));
afterEach(() => {
  tls.createSecureContext = originalContext;
  Object.defineProperty(process, 'platform', { value: host });
  fs.rmSync(profile, { recursive: true, force: true });
});

function start(
  platform: NodeJS.Platform,
  packaged: boolean,
  hasSwitch: boolean,
  answer = 0,
) {
  Object.defineProperty(process, 'platform', { value: platform });
  fs.mkdirSync(profile, { recursive: true });
  const events: string[] = [];
  let question: MessageBoxSyncOptions | undefined;
  let ready = false;
  const app = Object.assign(new EventEmitter(), {
    isPackaged: packaged,
    commandLine: {
      hasSwitch: (name: string) => hasSwitch && name === 'no-sandbox',
    },
    getPath: () => profile,
    setName: jest.fn(),
    isReady: () => ready,
    whenReady: () => new Promise(() => undefined),
    requestSingleInstanceLock: () => {
      events.push('lock');
      return true;
    },
    quit: () => events.push('quit'),
  });
  jest.doMock('electron', () => ({
    app,
    dialog: {
      showMessageBoxSync(options: MessageBoxSyncOptions) {
        question = options;
        events.push('question');
        return answer;
      },
    },
    nativeImage: { createFromPath: jest.fn() },
    screen: { getPrimaryDisplay: () => ({ workAreaSize: {} }) },
    ipcMain: { handle: jest.fn(), on: jest.fn() },
    session: {
      defaultSession: {
        webRequest: {
          onHeadersReceived: jest.fn(),
          onBeforeRequest: jest.fn(),
        },
        setPermissionRequestHandler: jest.fn(),
      },
    },
    BrowserWindow: class extends EventEmitter {
      constructor() {
        super();
        events.push('window');
      }
      webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler: jest.fn(),
      });
      setMenu = jest.fn();
      center = jest.fn();
      loadURL = () => events.push('page');
    },
  }));
  jest.isolateModules(() => {
    require(path.resolve(__dirname, '../../..', targets.build.options.main));
    ready = true;
    app.emit('ready');
  });
  return { events, question };
}

it('offers Quit before opening the profile or a window on Linux', () => {
  const { events, question } = start('linux', true, true);
  expect(events).toEqual(['question', 'quit']);
  expect(fs.readdirSync(profile)).toEqual([]);
  expect(question).toMatchObject({
    title: 'RapidCMI5',
    message: 'RapidCMI5 cannot keep course pages apart from your computer',
    detail: expect.stringContaining(
      'Open anyway only if you trust the courses you work on.',
    ),
    buttons: ['Quit', 'Open anyway'],
    defaultId: 0,
    cancelId: 0,
  });
});

it('opens only after Open anyway and asks again on the next start', () => {
  expect(start('linux', true, true, 1).events).toEqual([
    'question',
    'lock',
    'window',
    'page',
  ]);
  expect(start('linux', true, true).events).toEqual(['question', 'quit']);
});

it.each([
  ['linux', true, false],
  ['linux', false, true],
  ['win32', true, true],
  ['darwin', true, true],
] as const)(
  'opens directly on %s with packaged %s and switch %s',
  (platform, packaged, switched) => {
    expect(start(platform, packaged, switched).events).toEqual([
      'lock',
      'window',
      'page',
    ]);
  },
);
