import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runExclusiveSave } from '../services/course/exclusiveSave';
import { pullRunningMessage } from '../services/course/messages';
import { GitOperations } from '../services/git/gitOperations';
import { serveRepository } from '../services/git/test/gitServer';
import { GitFS } from '../services/storage/fileSystem';
import type { RepoAccessObject } from '../services/storage/repository';
import { TestFolder } from '../services/storage/test/folderHandle';
import { createWebLocks, setWebLocks } from '../services/storage/test/webLocks';

// The author works in a picked folder whose browser is slow for some files and
// refuses another one. The remote is a real Git repository.

// Git needs a file system that has promises, also when it only uses folders.
jest.mock('@zenfs/core', () => {
  const { createFsFromVolume, Volume } =
    jest.requireActual<typeof import('memfs')>('memfs');
  return {
    fs: createFsFromVolume(new Volume()),
    StoreFS: class {},
    SyncTransaction: class {},
    Sync: (FileSystem: unknown) => FileSystem,
  };
});

// IndexedDB in Jest cannot store a directory handle.
const mockSaved = new Map<string, unknown>();
jest.mock('idb-keyval', () => ({
  get: async (key: string) => mockSaved.get(key),
  getMany: async (keys: string[]) => keys.map((key) => mockSaved.get(key)),
  keys: async () => [...mockSaved.keys()],
  set: async (key: string, value: unknown) => {
    mockSaved.set(key, value);
  },
  del: async (key: string) => {
    mockSaved.delete(key);
  },
}));

const author = { name: 'Author', email: 'author@example.com' };
const slide = 'slide.md';
const slow = ['late-1.md', 'late-2.md', 'late-3.md'];
const refused = 'refused.md';
const files = [
  ...slow,
  refused,
  ...Array.from({ length: 30 }, (_, at) => `many-${at}.md`),
];
const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const pause = (time: number) =>
  new Promise((resolve) => setTimeout(resolve, time));

let remote: string;
let folder: TestFolder;
let instance: GitFS;
let operations: GitOperations;
let r: RepoAccessObject;

const remoteGit = (...args: string[]) =>
  execFileSync('git', ['-C', remote, ...args], { stdio: 'pipe' });
/** Makes a commit of the remote, where null removes a file. */
const commitRemote = (changes: Record<string, string | null>) => {
  for (const [file, text] of Object.entries(changes))
    if (text === null) rmSync(join(remote, file));
    else writeFileSync(join(remote, file), text);
  remoteGit('add', '-A');
  remoteGit('commit', '-m', 'Remote change');
};
const commitOwn = async (file: string, text: string) => {
  await instance.createFile(r, file, text);
  await operations.gitStageFile(r, file);
  await operations.gitCommit(r, 'Own', author.email, author.name);
};
const target = { url: 'https://fixture.test/course.git' };
const pull = () => operations.gitPull(r, 'work', '', '', true, target);
const failureOf = (run: () => Promise<unknown>) =>
  run().then(
    () => null,
    (error: unknown) => error,
  );
/** Every file outside the Git data, with its text. */
const everything = () =>
  Object.fromEntries(
    folder
      .files()
      .filter((file) => !file.startsWith('.rapid-git/'))
      .map((file) => [file, folder.text(file)]),
  );

/**
 * Holds the first change of some files until the test lets it go on, and
 * refuses the change of another one once all of them have started.
 */
const holdCalls = (
  name: 'createWritable' | 'removeEntry',
  held: string[],
  refusedFile: string,
  /** Whether the held calls fail in the end, after which Git tries again. */
  { failsLater = false } = {},
) => {
  const missing = new Set(held);
  let release = () => undefined as void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let reach = () => undefined as void;
  const reached = new Promise<void>((resolve) => (reach = resolve));
  folder.before = async (call, file) => {
    if (call !== name) return;
    if (file === refusedFile) {
      await reached;
      throw new DOMException('Full', 'QuotaExceededError');
    }
    if (!missing.delete(file)) return;
    if (!missing.size) reach();
    await released;
    if (failsLater)
      throw new DOMException('In use', 'NoModificationAllowedError');
  };
  return {
    reached,
    release,
    /** Ends when nothing that the pull has asked for can change the folder. */
    landed: async () => {
      await released;
      await pause(300);
    },
  };
};

/** Pulls, and lets the held calls go on when a failure had time to show. */
const failPull = async (held: ReturnType<typeof holdCalls>) => {
  const pulling = failureOf(pull);
  await held.reached;
  setTimeout(held.release, 300);
  return pulling;
};
const firstFailure = {
  name: 'FolderFileError',
  code: 'ENOSPC',
  message: expect.stringContaining(refused),
};

beforeEach(async () => {
  setWebLocks(createWebLocks());
  mockSaved.clear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  remote = mkdtempSync(join(tmpdir(), 'rc5-remote-'));
  remoteGit('init', '-b', 'work');
  remoteGit('config', 'user.name', author.name);
  remoteGit('config', 'user.email', author.email);
  commitRemote({
    [slide]: 'The first text',
    ...Object.fromEntries(files.map((file) => [file, 'shared'])),
  });
  folder = new TestFolder();
  folder.put('.rapid-git/HEAD', 'ref: refs/heads/work\n');
  folder.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
  window.showDirectoryPicker = async () => folder.handle();
  instance = new GitFS(false);
  operations = new GitOperations(instance, {
    request: serveRepository(remote),
  });
  r = await instance.openLocalRepo();
  await operations.setGitConfig(r, {
    authorName: author.name,
    authorEmail: author.email,
    remoteRepoUrl: target.url,
  });
  expect(await pull()).toEqual({ status: 'pulled' });
});

afterEach(async () => {
  await instance.closeStore('picked-folders');
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  jest.restoreAllMocks();
  rmSync(remote, { recursive: true, force: true });
});

describe('a merge with a conflict in a picked folder that fails', () => {
  beforeEach(async () => {
    await commitOwn(slide, 'The text of the author');
    commitRemote({
      [slide]: 'The text of the remote',
      ...Object.fromEntries(files.map((file) => [file, 'changed'])),
    });
  });

  it('changes no file once it has reported the one that was refused', async () => {
    const held = holdCalls('createWritable', slow, refused);

    expect(await failPull(held)).toMatchObject(firstFailure);
    const reported = everything();
    await held.landed();

    expect(everything()).toEqual(reported);
  });

  // Git tries a write that failed once more, and that second try would come
  // after what the author has done in between.
  it('leaves a file deleted that the author deletes right after', async () => {
    const held = holdCalls('createWritable', slow, refused, {
      failsLater: true,
    });

    await failPull(held);
    await instance.deleteFile(r, slow[0]);
    await held.landed();

    expect(folder.files()).not.toContain(slow[0]);
  });

  it('leaves only the new name of a file that is renamed right after', async () => {
    const held = holdCalls('createWritable', slow, refused, {
      failsLater: true,
    });

    await failPull(held);
    await instance.renameFileOrFolder(r, slow[0], 'own.md');
    await held.landed();

    expect(folder.files()).not.toContain(slow[0]);
    expect(folder.files()).toContain('own.md');
  });

  it('refuses a save until its last write has ended', async () => {
    const save = () => runExclusiveSave(async () => 'saved');
    const held = holdCalls('createWritable', slow, refused);
    const pulling = failureOf(pull);

    await held.reached;
    await pause(300);
    const early = await save().catch((error: Error) => error.message);
    held.release();

    expect(await pulling).toMatchObject(firstFailure);
    expect(early).toBe(pullRunningMessage);
    expect(await save()).toBe('saved');
  });

  it('reports the first failure when a later write fails too', async () => {
    const held = holdCalls('createWritable', slow, refused, {
      failsLater: true,
    });

    expect(await failPull(held)).toMatchObject(firstFailure);
  });

  it('waits a minute at most for a write that never answers', async () => {
    const held = holdCalls('createWritable', slow.slice(0, 1), refused);
    const { setTimeout: startTimer } = globalThis;
    /** Gives the folder time for all that it does answer. */
    const settle = () => new Promise((resolve) => startTimer(resolve, 300));
    jest.useFakeTimers({
      doNotFake: ['Date', 'nextTick', 'setImmediate'],
    });
    try {
      let isOver = false;
      const pulling = failureOf(pull).finally(() => {
        isOver = true;
      });
      await held.reached;
      await settle();
      await jest.advanceTimersByTimeAsync(59_000);
      await settle();
      const wasOver = isOver;
      await jest.advanceTimersByTimeAsync(1_000);
      await settle();

      expect([wasOver, isOver]).toEqual([false, true]);
      expect(await pulling).toMatchObject(firstFailure);
    } finally {
      jest.useRealTimers();
      held.release();
    }
    await held.landed();
    expect(folder.text(slow[0])).toBe('shared');
  }, 20_000);
});

it('removes no file of a picked folder once a pull has reported a failure', async () => {
  commitRemote({ [slow[0]]: null, [refused]: null });
  const held = holdCalls('removeEntry', slow.slice(0, 1), refused);

  expect(await failPull(held)).toMatchObject(firstFailure);
  const reported = everything();
  await held.landed();

  expect(everything()).toEqual(reported);
});
