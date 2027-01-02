import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';
import { ProjectOwner } from './projectOwner';
import { temporaryPath } from './temporaryFiles';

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
const browserFile = path.join(dir, '.rapid-git', 'rapidcmi5-owner');
let leftover: string;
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

/** Waits until the calls to the disk that a timer has started, and those that follow them, have ended. */
async function settle() {
  const isBusy = () =>
    process
      .getActiveResourcesInfo()
      .some((name) => ['FSReqPromise', 'CloseReq'].includes(name));
  do await new Promise((resolve) => setImmediate(resolve));
  while (isBusy());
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
  beforeEach(async () => {
    const now = jest.spyOn(performance, 'now').mockReturnValue(-60_000);
    leftover = await temporaryPath(path.join(dir, 'a.md'));
    now.mockRestore();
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

  /** Has a browser take the project, whose record the desktop app leaves alone. */
  const takeFrom = (instance: string, at = browserFile) => {
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, recordOf(instance, { host: 'browser' }));
  };

  test('is asked about once while the same one has it', async () => {
    takeFrom('first');
    await open();
    takeFrom('first');
    await open();
    await open();

    expect(goOn).toHaveBeenCalledTimes(1);
  });

  test('is asked about each time that it changes hands', async () => {
    for (const instance of ['first', 'second', 'first']) {
      takeFrom(instance);
      expect(await open()).toBe(true);
    }
    expect(goOn).toHaveBeenCalledTimes(3);
  });

  test('is asked about again when the one that had it comes back', async () => {
    takeFrom('first');
    await open();
    fs.rmSync(browserFile);
    await open();
    takeFrom('first');
    await open();

    expect(goOn).toHaveBeenCalledTimes(2);
  });

  test('is asked about again after the author has left it to another one', async () => {
    takeFrom('first');
    await open();
    takeFrom('second');
    goOn.mockResolvedValueOnce(false);
    expect(await open()).toBe(false);
    takeFrom('first');
    await open();

    expect(goOn).toHaveBeenCalledTimes(3);
  });

  test('is asked about in each project', async () => {
    const other = path.join(path.dirname(dir), 'other');
    await git.init({ fs, dir: other, defaultBranch: 'main' });
    takeFrom('first');
    takeFrom('first', path.join(other, '.rapid-git', 'rapidcmi5-owner'));
    await open();
    goOn.mockResolvedValue(false);

    expect(await handler.openProject('other', goOn)).toBe(false);

    expect(goOn).toHaveBeenCalledTimes(2);
  });
});

/** The same calls from another RapidCMI5, which has settings of its own. */
async function openElsewhere(name: string) {
  const settings = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-owner-other-'));
  try {
    const other = new ProjectOwner(settings, () => undefined);
    const asked = jest.fn().mockResolvedValue(false);
    await other.ask(path.join(path.dirname(dir), name), asked);
    return asked.mock.calls.length;
  } finally {
    fs.rmSync(settings, { recursive: true });
  }
}

test('a project that was just made is known to another RapidCMI5 once it is open', async () => {
  const made = '/localFileSystem/made';
  // The window opens it before it is made, when it can be there already.
  expect(await handler.openProject('made', goOn)).toBe(true);
  expect(await openElsewhere('made')).toBe(0);
  await handler.gitInitRepo(made, 'main');
  await handler.openProject('made', goOn);

  expect(await openElsewhere('made')).toBe(1);

  handler.closeProject();
  expect(await openElsewhere('made')).toBe(0);
});

test('a project that is renamed keeps its record and its answer', async () => {
  fs.mkdirSync(path.dirname(browserFile));
  fs.writeFileSync(browserFile, recordOf('first', { host: 'browser' }));
  await open();

  await handler.rename(project, '/localFileSystem/renamed');

  const moved = path.join(path.dirname(dir), 'renamed', '.git');
  jest.advanceTimersByTime(30_000);
  await settle();
  const record = JSON.parse(
    fs.readFileSync(path.join(moved, 'rapidcmi5-owner'), 'utf8'),
  );
  expect(record.lastSeen).toBe(new Date().toISOString());
  await handler.openProject('renamed', goOn);
  expect(goOn).toHaveBeenCalledTimes(1);
  handler.closeProject();
  expect(fs.existsSync(path.join(moved, 'rapidcmi5-owner'))).toBe(false);
});

test.each(['with', 'without'])(
  'the folder of an open project %s Git data is known until it is closed',
  async (git) => {
    if (git === 'without')
      fs.rmSync(path.join(dir, '.git'), { recursive: true });
    const projects = fs.realpathSync(path.dirname(dir));
    expect(handler.getOpenProjectFolder()).toBeNull();
    await open();
    expect(handler.getOpenProjectFolder()).toBe(path.join(projects, id));

    await handler.rename(project, '/localFileSystem/renamed');
    expect(handler.getOpenProjectFolder()).toBe(path.join(projects, 'renamed'));

    handler.closeProject();
    expect(handler.getOpenProjectFolder()).toBeNull();
  },
);

test.each(['nothing', 'a link'])(
  'an open project with %s in the place of its folder has no folder to start in',
  async (left) => {
    await open();
    const moved = path.join(mockUserData, 'moved');
    fs.renameSync(dir, moved);
    if (left === 'a link') fs.symlinkSync(moved, dir, 'junction');

    expect(handler.getOpenProjectFolder()).toBeNull();

    fs.rmSync(dir, { force: true });
    fs.rmSync(moved, { recursive: true });
  },
);

test('closing a project while it is being opened leaves no record', async () => {
  const opening = open();
  await handler.getStatus(project);
  handler.closeProject();
  await opening;
  handler.closeProject();
  await settle();

  expect(fs.existsSync(file)).toBe(false);
  expect(jest.getTimerCount()).toBe(0);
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

const wait = async () => {
  jest.advanceTimersByTime(30_000);
  await settle();
};

describe('a record that another program has changed', () => {
  const outside = path.join(mockUserData, 'moved');
  const changes: [string, () => string][] = [
    [
      'is a link to where it was moved',
      () => {
        fs.renameSync(file, outside);
        fs.symlinkSync(outside, file);
        return outside;
      },
    ],
    [
      'is in a Git folder that was moved and linked',
      () => {
        fs.renameSync(gitFolder, outside);
        fs.symlinkSync(outside, gitFolder);
        return path.join(outside, path.basename(file));
      },
    ],
    [
      'is in a project that was moved and linked',
      () => {
        fs.renameSync(dir, outside);
        fs.symlinkSync(outside, dir);
        return path.join(outside, '.git', path.basename(file));
      },
    ],
    [
      'is too large',
      () => {
        fs.appendFileSync(file, ' '.repeat(5000));
        return file;
      },
    ],
  ];
  for (const [what, change] of changes)
    test(`and that ${what} is neither refreshed nor removed`, async () => {
      await open();
      const place = change();
      const before = fs.readFileSync(place, 'utf8');
      try {
        await wait();
        expect(fs.readFileSync(place, 'utf8')).toBe(before);
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        fs.rmSync(outside, { recursive: true, force: true });
      }
    });

  for (const [what, change] of changes)
    test(`and that ${what} stays when the project is closed`, async () => {
      await open();
      const place = change();
      const before = fs.readFileSync(place, 'utf8');
      try {
        handler.closeProject();
        expect(fs.readFileSync(place, 'utf8')).toBe(before);
        expect(fs.lstatSync(file, { throwIfNoEntry: false })).toBeDefined();
      } finally {
        fs.rmSync(outside, { recursive: true, force: true });
      }
    });

  test('and that is a folder is neither refreshed nor removed', async () => {
    await open();
    fs.rmSync(file);
    fs.mkdirSync(file);

    await wait();
    handler.closeProject();

    expect(fs.statSync(file).isDirectory()).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('after half a minute the record', () => {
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
