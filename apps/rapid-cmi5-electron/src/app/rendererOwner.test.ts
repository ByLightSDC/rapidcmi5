import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ownerChannel } from './constants';
import type { setOwnWindow as SetOwnWindow } from './rendererOwner';

// The channels are the ones main.ts registers, with the real file handler on a
// real folder. Only the events they get are made here.

const mockUserData = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-owner-')),
);
const mockHandlers = new Map<
  string,
  (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
>();
const mockListeners = new Map<string, (event: IpcMainEvent) => void>();
const mockRemoveRecentProject = jest.fn();
const mockShow = jest.fn();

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
  shell: { showItemInFolder: (folder: string) => mockShow(folder) },
  ipcMain: {
    handle: (
      channel: string,
      run: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
    ) => mockHandlers.set(channel, run),
    on: (channel: string, run: (event: IpcMainEvent) => void) =>
      mockListeners.set(channel, run),
  },
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  sortProjectMetas: (metas: unknown[]) => metas,
}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../environments/environment', () => ({
  environment: { production: false, version: '0.0.0' },
}));
jest.mock('./api/claude/cli', () => ({}));
jest.mock('./api/codex/cli', () => ({}));
jest.mock('./api/mcp/toolService', () => ({}));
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
  addRecentProject: jest.fn(),
  removeRecentProject: (id: string) => mockRemoveRecentProject(id),
}));
jest.mock('./events/update.events', () => ({
  __esModule: true,
  default: { initAutoUpdateService: jest.fn() },
}));

const appPage = 'http://localhost:4200/';
const file = path.join(mockUserData, 'RapidCMI5', 'repo', 'a.md');
const notInUse = 'no longer in use';

interface Sender {
  sender: WebContents;
  senderFrame: { url: string; parent: object | null } | null;
}

const createContents = () => new EventEmitter() as unknown as WebContents;
const page = (sender: WebContents, url = appPage): Sender => ({
  sender,
  senderFrame: { url, parent: null },
});

/** What a page gets when it asks for its number, as its preload does. */
function ask(from: Sender): unknown {
  const event = { ...from, returnValue: undefined };
  mockListeners.get(ownerChannel)?.(event as unknown as IpcMainEvent);
  return event.returnValue;
}

/** Calls a channel as the preload does, with the page's number first. */
async function call(
  from: Sender,
  channel: string,
  number: unknown,
  ...args: unknown[]
) {
  const run = mockHandlers.get(channel);
  if (!run) throw new Error(`Nothing handles ${channel}.`);
  return run(from as unknown as IpcMainInvokeEvent, number, ...args);
}

let setOwnWindow: typeof SetOwnWindow;
let contents: WebContents;
const openWindow = () => {
  contents = createContents();
  setOwnWindow(contents, (url) => url === appPage);
};
const save = (from: Sender, number: unknown, text = 'new') =>
  call(from, 'fs:writeFile', number, 'repo/a.md', text);

beforeAll(async () => {
  // Loading these registers the channels, which needs the maps above.
  ({ setOwnWindow } = await import('./rendererOwner'));
  await import('../main');
});

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'old');
  openWindow();
});

afterEach(() => {
  jest.restoreAllMocks();
  mockShow.mockClear();
});

afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

test('the page in use saves', async () => {
  await save(page(contents), ask(page(contents)));

  expect(fs.readFileSync(file, 'utf8')).toBe('new');
});

test('the channels cover the files, settings, requests and programs', () => {
  expect([...mockHandlers.keys()]).toEqual(
    expect.arrayContaining([
      'fs:writeFile',
      'get-app-version',
      'userSettingsApi:getGitAccounts',
      'userSettingsApi:setSSOConfig',
      'userSettingsApi:addCert',
      'api:request',
      'cmi5Build',
      'cmi5:testInPlayer',
      'claude:start',
      'codex:start',
      'terminal:start',
      'terminal:input',
      'terminal:resize',
      'terminal:stop',
    ]),
  );
});

test('every channel is closed to the page before a reload', async () => {
  const before = ask(page(contents));
  ask(page(contents));

  for (const channel of mockHandlers.keys())
    await expect(
      call(page(contents), channel, before, 'repo/a.md', 'new'),
    ).rejects.toThrow(notInUse);
  expect(fs.readFileSync(file, 'utf8')).toBe('old');
  expect(mockRemoveRecentProject).not.toHaveBeenCalled();
});

test('every channel is closed to another window', async () => {
  const number = ask(page(contents));

  for (const channel of mockHandlers.keys())
    await expect(
      call(page(createContents()), channel, number, 'repo/a.md', 'new'),
    ).rejects.toThrow(notInUse);
  expect(fs.readFileSync(file, 'utf8')).toBe('old');
});

test('the page in use reads the version of the app', async () => {
  await expect(
    call(page(contents), 'get-app-version', ask(page(contents))),
  ).resolves.toBe('0.0.0');
});

test('only the question for the number of the page has a listener', () => {
  expect([...mockListeners.keys()]).toEqual([ownerChannel]);
});

test('the refusal does not name what the page asked for', async () => {
  await expect(call(page(contents), 'api:request', null, {})).rejects.toThrow(
    'This page of the app is no longer in use, so the app did not do what it asked for.',
  );
});

test('a page that asked for no number is refused', async () => {
  await expect(save(page(contents), null)).rejects.toThrow(notInUse);
  await expect(save(page(contents), undefined)).rejects.toThrow(notInUse);

  expect(fs.readFileSync(file, 'utf8')).toBe('old');
});

const strangers: [string, () => Sender][] = [
  ['another window', () => page(createContents())],
  [
    'a frame inside the page',
    () => ({ sender: contents, senderFrame: { url: appPage, parent: {} } }),
  ],
  ['a page that is gone', () => ({ sender: contents, senderFrame: null })],
];
for (const [name, stranger] of strangers)
  test(`${name} gets no number and does not retire the page in use`, async () => {
    const number = ask(page(contents));

    expect(ask(stranger())).toBeNull();
    await expect(save(stranger(), number)).rejects.toThrow(notInUse);
    expect(fs.readFileSync(file, 'utf8')).toBe('old');

    await save(page(contents), number);
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
  });

test('another site in the window gets no number, and the page before it is retired', async () => {
  const site = page(contents, 'https://example.com/');
  const number = ask(page(contents));

  expect(ask(site)).toBeNull();
  await expect(save(site, number)).rejects.toThrow(notInUse);
  await expect(save(site, null)).rejects.toThrow(notInUse);

  expect(fs.readFileSync(file, 'utf8')).toBe('old');
});

const endings: [string, 'render-process-gone' | 'destroyed', () => void][] = [
  ['a crash', 'render-process-gone', () => undefined],
  ['closing the window', 'destroyed', openWindow],
];
for (const [name, end, reopen] of endings)
  test(`${name} retires the page, and the next one saves`, async () => {
    const number = ask(page(contents));
    contents.emit(end as 'destroyed');

    await expect(save(page(contents), number)).rejects.toThrow(notInUse);
    expect(fs.readFileSync(file, 'utf8')).toBe('old');

    reopen();
    await save(page(contents), ask(page(contents)));
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
  });

describe('a project named by its folder', () => {
  const projects = path.join(mockUserData, 'RapidCMI5', 'localFileSystem');
  const number = () => ask(page(contents));

  beforeEach(() => {
    fs.rmSync(projects, { recursive: true, force: true });
    fs.mkdirSync(projects, { recursive: true });
  });

  test('is located and shown', async () => {
    const folder = path.join(projects, 'course');
    fs.mkdirSync(folder);

    await expect(
      call(page(contents), 'fs:projectLocation', number(), 'course'),
    ).resolves.toEqual({ name: 'course', path: folder });
    await call(page(contents), 'fs:showProjectInFolder', number(), 'course');

    expect(mockShow).toHaveBeenCalledWith(folder);
  });

  // Electron passes only the text of an error to the page.
  test('that cannot be staged gives its page the reason as data', async () => {
    const project = '/localFileSystem/course';
    const index = path.join(projects, 'course', '.git', 'index');
    await call(page(contents), 'fs:gitInitRepo', number(), project, 'work');
    fs.writeFileSync(index, 'damaged');
    fs.writeFileSync(path.join(projects, 'course', 'a.md'), 'text');

    await expect(
      call(page(contents), 'fs:gitStage', number(), project, ['a.md'], []),
    ).resolves.toEqual({ status: 'refused', reason: 'indexDamaged' });
    expect(fs.readFileSync(index, 'utf8')).toBe('damaged');
  });

  test('with a slide changed by another program keeps what is staged', async () => {
    const project = '/localFileSystem/course';
    const slide = path.join(projects, 'course', 'a.md');
    const index = path.join(projects, 'course', '.git', 'index');
    const stage = (texts: unknown) =>
      call(
        page(contents),
        'fs:gitStage',
        number(),
        project,
        ['a.md'],
        [],
        texts,
      );
    await call(page(contents), 'fs:gitInitRepo', number(), project, 'work');
    fs.writeFileSync(slide, 'editor é');
    await expect(stage({ 'a.md': 'editor é' })).resolves.toBeUndefined();
    const staged = fs.readFileSync(index);

    const refused = { status: 'refused', reason: 'slideChanged', file: 'a.md' };
    fs.writeFileSync(slide, 'other');
    await expect(stage({ 'a.md': 'editor é' })).resolves.toEqual(refused);
    fs.rmSync(slide);
    await expect(stage({ 'a.md': 'editor é' })).resolves.toEqual(refused);
    for (const texts of [null, 'a.md', { 'a.md': 1 }])
      await expect(stage(texts)).rejects.toThrow('cannot be understood');
    expect(fs.readFileSync(index)).toEqual(staged);
  });

  test('that is locked gives its page the name of the lock', async () => {
    const project = '/localFileSystem/course';
    await call(page(contents), 'fs:gitInitRepo', number(), project, 'work');
    fs.writeFileSync(path.join(projects, 'course', 'a.md'), 'text');
    fs.writeFileSync(
      path.join(projects, 'course', '.git', 'index.lock'),
      'held',
    );

    await expect(
      call(page(contents), 'fs:gitStage', number(), project, ['a.md'], []),
    ).resolves.toEqual({
      status: 'refused',
      reason: 'gitHeld',
      file: '.git/index.lock',
    });
  });

  for (const [id, reason] of [
    ['..', 'not the name of a project folder'],
    ['a/b', 'not the name of a project folder'],
    ['', 'not the name of a project folder'],
    ['missing', 'There is no project folder "missing"'],
    ['file.md', 'There is no project folder "file.md"'],
    ['linked', 'is a link to another place'],
  ])
    test(`"${id}" is not shown`, async () => {
      fs.writeFileSync(path.join(projects, 'file.md'), 'text');
      fs.symlinkSync(path.dirname(file), path.join(projects, 'linked'));

      await expect(
        call(page(contents), 'fs:showProjectInFolder', number(), id),
      ).rejects.toThrow(reason);
      expect(mockShow).not.toHaveBeenCalled();
    });
});

test('a lesson for the player that is written only in part leaves the last one', async () => {
  const lesson = 'apps/cc-cmi5-player/src/test/au/config.json';
  const folder = fs.mkdtempSync(path.join(mockUserData, 'repository-'));
  const start = process.cwd();
  process.chdir(folder);
  try {
    const number = ask(page(contents));
    const test = (text: string) =>
      call(
        page(contents),
        'cmi5:testInPlayer',
        number,
        text,
        'http://localhost:4310/',
      );
    expect(await test('the last lesson')).toEqual({ success: true });

    // Both ways to write a file stop halfway, as they do on a full disk.
    const opened = await fs.promises.open(file);
    const handle: typeof opened = Object.getPrototypeOf(opened);
    await opened.close();
    const { writeFile } = fs.promises;
    jest.spyOn(fs.promises, 'writeFile').mockImplementation(async (target) => {
      await writeFile(target, 'the n');
      throw new Error('The disk is full.');
    });
    jest.spyOn(handle, 'writeFile').mockImplementation(async function (
      this: typeof opened,
    ) {
      await this.write('the n');
      throw new Error('The disk is full.');
    });
    expect(await test('the next lesson')).toEqual({
      success: false,
      error: 'Could not write "config.json".',
    });
    expect(fs.readFileSync(lesson, 'utf8')).toBe('the last lesson');
    expect(fs.readdirSync(path.dirname(lesson))).toEqual(['config.json']);
  } finally {
    process.chdir(start);
  }
});
