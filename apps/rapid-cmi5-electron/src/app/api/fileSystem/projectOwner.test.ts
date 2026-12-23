import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-owner-'));

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../cmi5Builder/build', () => ({}));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
}));

// Every case works on a real folder. A record of another RapidCMI5 is written
// there as that program writes it.

const id = 'course-project';
const project = `/localFileSystem/${id}`;
const dir = path.join(mockUserData, 'RapidCMI5', project);
const gitFolder = path.join(dir, '.git');
const file = path.join(gitFolder, 'rapidcmi5-owner');
const leftover = path.join(dir, '.rc5-tmp-a.md-0123456789abcdef');
const goOn = jest.fn<Promise<boolean>, [unknown]>();
let handler: ElectronFsHandler;

const ago = (seconds: number) =>
  new Date(Date.now() - seconds * 1000).toISOString();
const recordOf = (instance: string, changes: object = {}) =>
  JSON.stringify({
    version: 1,
    host: 'desktop',
    installation: 'another',
    instance,
    lastSeen: ago(20),
    ...changes,
  });
const held = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const open = () => handler.openProject(id, goOn);

/** Lets the calls to the disk that a timer has started come to an end. */
async function settle() {
  for (let turn = 0; turn < 50; turn++) await fs.promises.stat(mockUserData);
}

beforeEach(async () => {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'performance'],
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  goOn.mockReset().mockResolvedValue(true);
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  await git.init({ fs, dir, defaultBranch: 'main' });
  handler = new ElectronFsHandler(false);
});

afterEach(() => {
  handler.closeProject();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

test('an open project has a record until it is closed', async () => {
  expect(await open()).toBe(true);

  expect(goOn).not.toHaveBeenCalled();
  expect(held()).toMatchObject({ version: 1, host: 'desktop' });
  expect(JSON.stringify(held())).not.toContain(os.hostname());
  expect(await handler.getStatus(project)).toEqual([]);

  handler.closeProject();
  expect(fs.existsSync(file)).toBe(false);
});

test('opening another project closes the one before it', async () => {
  await open();
  const other = path.join(path.dirname(dir), 'other');
  await git.init({ fs, dir: other, defaultBranch: 'main' });

  await handler.openProject('other', goOn);

  expect(fs.existsSync(file)).toBe(false);
  expect(fs.existsSync(path.join(other, '.git', 'rapidcmi5-owner'))).toBe(true);
});

describe('a project that another RapidCMI5 has open', () => {
  beforeEach(() => {
    fs.writeFileSync(leftover, 'half');
    fs.utimesSync(leftover, 1, 1);
  });

  test('stays as it is when the author cancels', async () => {
    const record = recordOf('first');
    fs.writeFileSync(file, record);
    goOn.mockResolvedValue(false);

    expect(await open()).toBe(false);

    expect(goOn).toHaveBeenCalledWith({
      host: 'desktop',
      lastSeen: JSON.parse(record).lastSeen,
    });
    expect(fs.readFileSync(file, 'utf8')).toBe(record);
    expect(fs.existsSync(leftover)).toBe(true);
  });

  test('opens when the author goes on, and keeps the files the other can be using', async () => {
    fs.writeFileSync(file, recordOf('first'));

    expect(await open()).toBe(true);

    expect(held().installation).not.toBe('another');
    expect(fs.existsSync(leftover)).toBe(true);
  });

  test('is asked about once for each one that takes it', async () => {
    const browser = path.join(dir, '.rapid-git', 'rapidcmi5-owner');
    fs.mkdirSync(path.dirname(browser));
    fs.writeFileSync(browser, recordOf('first', { host: 'browser' }));

    await open();
    await open();
    expect(goOn).toHaveBeenCalledTimes(1);

    fs.writeFileSync(browser, recordOf('second', { host: 'browser' }));
    await open();
    expect(goOn).toHaveBeenCalledTimes(2);
  });
});

const silent: [string, () => void][] = [
  [
    'was not refreshed for two minutes',
    () => fs.writeFileSync(file, recordOf('first', { lastSeen: ago(121) })),
  ],
  [
    'this installation left when it was killed',
    () => {
      const installation = fs.readFileSync(
        path.join(mockUserData, 'installation-id'),
        'utf8',
      );
      fs.writeFileSync(file, recordOf('killed', { installation }));
    },
  ],
  ['is not one', () => fs.writeFileSync(file, '{"host":"desktop"}')],
  ['is not even JSON', () => fs.writeFileSync(file, 'text')],
];
for (const [what, write] of silent)
  test(`a record that ${what} asks nothing and is replaced`, async () => {
    // The installation has its id from its first project on.
    await open();
    handler = new ElectronFsHandler(false);
    write();

    expect(await open()).toBe(true);

    expect(goOn).not.toHaveBeenCalled();
    expect(held().lastSeen).toBe(new Date().toISOString());
  });

test('a record that is a link is not followed', async () => {
  const outside = path.join(mockUserData, 'outside');
  fs.writeFileSync(outside, recordOf('first'));
  fs.symlinkSync(outside, file);

  expect(await open()).toBe(true);
  handler.closeProject();

  expect(goOn).not.toHaveBeenCalled();
  expect(JSON.parse(fs.readFileSync(outside, 'utf8')).instance).toBe('first');
});

test('a folder without Git data gets no record', async () => {
  fs.rmSync(gitFolder, { recursive: true });

  expect(await open()).toBe(true);

  expect(fs.readdirSync(dir)).toEqual([]);
});

test('a project whose Git folder is read-only opens without a record', async () => {
  fs.chmodSync(gitFolder, 0o555);
  try {
    expect(await open()).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  } finally {
    fs.chmodSync(gitFolder, 0o755);
  }
});

test('closing leaves the record of another RapidCMI5 that has taken the project', async () => {
  await open();
  const record = recordOf('second');
  fs.writeFileSync(file, record);

  handler.closeProject();

  expect(fs.readFileSync(file, 'utf8')).toBe(record);
});

describe('after half a minute the record', () => {
  const wait = async () => {
    jest.advanceTimersByTime(30_000);
    await settle();
  };

  test('says that the project is still open', async () => {
    await open();
    const before = held();

    await wait();

    expect(held()).toEqual({ ...before, lastSeen: new Date().toISOString() });
    expect(held().lastSeen).not.toBe(before.lastSeen);
  });

  test('is not made again in a project that was deleted', async () => {
    await open();
    fs.rmSync(dir, { recursive: true });

    await wait();

    expect(fs.existsSync(dir)).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('stays that of another RapidCMI5 that has taken the project', async () => {
    await open();
    const record = recordOf('second');
    fs.writeFileSync(file, record);

    await wait();
    handler.closeProject();

    expect(fs.readFileSync(file, 'utf8')).toBe(record);
    expect(jest.getTimerCount()).toBe(0);
  });
});
