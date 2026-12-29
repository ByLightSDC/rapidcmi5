import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { configureStore } from '@reduxjs/toolkit';
import { bindContext, fs as zenFs } from '@zenfs/core';
import { IndexedDB } from '@zenfs/dom';
import { renderHook, waitFor } from '@testing-library/react';
import * as git from 'isomorphic-git';
import JSZip from 'jszip';
import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import {
  CourseData,
  Operation,
  parseCourseDataYamlForEditor,
} from '@rapid-cmi5/cmi5-build-common';

import { writerLease, writerLockName } from '../services/storage/writerLock';
import { GitFS } from '../services/storage/fileSystem';
import { fsType } from '../services/storage/repository';
import {
  PROJECT_DATABASE,
  SaveNotConfirmedError,
  StorageChangedError,
  WRITER_RECORD,
} from '../services/storage/browserStore';
import { GitOperations } from '../services/git/gitOperations';
import { serveRepository } from '../services/git/test/gitServer';
import {
  createCourseInFs,
  renameCourseInFs,
} from '../services/course/useCourseOperationsUtils';
import {
  courseNameInUseMessage,
  repoNameInUseMessage,
} from '../services/course/messages';
import { useCourseOperations } from '../state/session/useCourseOperations';
import { initFileState } from '../state/store/repoManagerReducer';
import courseBuilder, {
  addCourseOperation,
  hasRefusedSave,
  hasUnfinishedSave,
  openCourse,
  updateCourseData,
} from '../state/store/courseBuilderReducer';
import type { RootState } from '../state/store/store';

// The package's test setup replaces the storage libraries with stand-ins, so
// this spec loads the real ones through Node, outside Jest's module registry.
jest.mock('@zenfs/core', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/core',
  ),
);
jest.mock('@zenfs/dom', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/dom',
  ),
);
jest.mock('isomorphic-git', () => {
  const original = jest.requireActual('isomorphic-git');
  return { ...original, fetch: jest.fn(original.fetch) };
});
jest.mock('../state/session/GitContext', () => ({
  getRepoAccess: (repo: unknown) => repo,
}));
jest.mock('../state/store/repoManagerReducer', () => ({
  ...jest.requireActual('../state/store/repoManagerReducer'),
  recalculateFileTree: () => ({ type: 'recalculateFileTree' }),
}));

const nodeRequire = process
  .getBuiltinModule('node:module')
  .createRequire(__filename);
const fakeIndexedDb: typeof import('fake-indexeddb') =
  nodeRequire('fake-indexeddb');
// The real storage libraries run in Node's own realm and use its IndexedDB.
const nodeGlobal: typeof globalThis = process
  .getBuiltinModule('node:vm')
  .runInThisContext('globalThis');
const nodeIndexedDb = Object.getOwnPropertyDescriptor(nodeGlobal, 'indexedDB');
const pageIndexedDb = window.indexedDB;
const originalGetDirectory = navigator.storage.getDirectory;
const { prototype: records } = fakeIndexedDb.IDBObjectStore;
const { prototype: databases } = fakeIndexedDb.IDBDatabase;
const originalPut = records.put;

const repo = { repoName: 'project', fileSystemType: fsType.inBrowser };
const dir = '/inBrowser/project';
const author = { name: 'Author', email: 'author@example.com' };

let storage: GitFS;
let operations: GitOperations;

/** Refuses every write of project files, as a browser without space does. */
function refuseWrites() {
  return jest.spyOn(records, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value,
    key,
  ) {
    if (key === WRITER_RECORD) return originalPut.call(this, value, key);
    throw Object.assign(new Error('The quota has been exceeded.'), {
      name: 'QuotaExceededError',
    });
  });
}

/** Counts the transactions that change the projects. */
function countSaves() {
  const start = jest.spyOn(databases, 'transaction');
  return () =>
    start.mock.calls.filter(([, mode]) => mode === 'readwrite').length;
}

/** Opens the browser storage as a page does that was just loaded. */
async function start() {
  storage = new GitFS(false);
  await storage.init();
  operations = new GitOperations(storage);
}

/** Loads the page again, so that only what was stored is left. */
async function reload() {
  await storage.closeStore('browser-store');
  await start();
}

/** Every file of the browser projects with its bytes. */
async function allFiles(folder = '/inBrowser') {
  const files: Record<string, string> = {};
  const entries = await zenFs.promises.readdir(folder, { withFileTypes: true });
  for (const entry of entries) {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(files, { [path]: 'folder' }, await allFiles(path));
    } else {
      files[path] = Buffer.from(
        await storage.fs.promises.readFile(path),
      ).toString('latin1');
    }
  }
  return files;
}

const readText = (path: string) =>
  storage.fs.promises.readFile(`${dir}/${path}`, 'utf8');

let remote: string;

/** Makes the project that the clones of this spec read from a server. */
function createRemote() {
  remote = mkdtempSync(`${tmpdir()}/rapidcmi5-clone-`);
  const run = (...args: string[]) =>
    execFileSync('git', ['-C', remote, ...args], { stdio: 'pipe' });
  run('init', '-b', 'work');
  writeFileSync(`${remote}/lesson.md`, 'The cloned lesson');
  run('add', '.');
  run(
    '-c',
    `user.name=${author.name}`,
    '-c',
    `user.email=${author.email}`,
    'commit',
    '-m',
    'First',
  );
}

/** Commits a text to the project that the clones are read from. */
function commitRemote(text: string) {
  writeFileSync(`${remote}/lesson.md`, text);
  const identity = [
    `user.name=${author.name}`,
    `user.email=${author.email}`,
  ].flatMap((setting) => ['-c', setting]);
  execFileSync(
    'git',
    ['-C', remote, ...identity, 'commit', '-a', '-m', 'Change'],
    { stdio: 'pipe' },
  );
}

const cloneProject = (request = serveRepository(remote)) =>
  new GitOperations(storage, { request }).cloneRepo(
    'cloned',
    fsType.inBrowser,
    'https://example.com/cloned.git',
    'work',
    '',
    '',
    false,
  );

const createCourse = (courseTitle: string, zipFile?: File) =>
  createCourseInFs({
    availableCourses: [],
    courseTitle,
    zipFile,
    fsInstance: storage,
    r: repo,
    courseAu: 'lesson',
    courseId: 'https://example.com/course',
    courseDescription: 'A course',
  });

beforeEach(createRemote);
afterEach(() => rmSync(remote, { recursive: true, force: true }));

beforeEach(async () => {
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  window.indexedDB = nodeGlobal.indexedDB;
  // The build cache is kept in the page's memory when it is refused.
  navigator.storage.getDirectory = jest
    .fn()
    .mockRejectedValue(new DOMException('No private file system', 'NotFound'));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await start();
  await operations.initGitRepo(repo);
});

afterEach(async () => {
  jest.restoreAllMocks();
  if (!writerLease('browser-store'))
    await storage.acquireStore('browser-store');
  await storage.closeStore('browser-store');
  navigator.storage.getDirectory = originalGetDirectory;
  window.indexedDB = pageIndexedDb;
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
});

/** Opens a new course in the editor, with one slide that was changed. */
async function editSlide(lessonName?: string) {
  const course = await createCourse('course');
  const courseData = course.courseData as CourseData;
  const slide = courseData.blocks[0].aus[0].slides[0];
  const store = configureStore({ reducer: { courseBuilder } });
  store.dispatch(
    openCourse({
      courseData,
      source: { repoPath: dir, basePath: course.basePath },
    }),
  );
  const edited = structuredClone(courseData);
  if (lessonName) edited.blocks[0].aus[0].auName = lessonName;
  edited.blocks[0].aus[0].slides[0].content = 'The new text';
  store.dispatch(updateCourseData(edited));
  store.dispatch(
    addCourseOperation({ filepath: slide.filepath, operation: Operation.Edit }),
  );
  const { result } = renderHook(
    () =>
      useCourseOperations(storage, repo, {
        ...initFileState,
        selectedCourse: course,
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    },
  );
  return {
    slide: slide.filepath,
    save: () => result.current.syncCurrentCourseWithGit(edited),
    state: () => store.getState() as RootState,
  };
}

it.each(['lost', 'released', 'lost during release'])(
  'finishes drafts according to whether the lock was %s',
  async (end) => {
    await storage.createFile(repo, 'slide.md', 'old');
    const path = `${dir}/slide.md`;
    const lease = writerLease('browser-store');
    if (!lease) throw new Error('Expected a writer.');
    let finish: () => void = () => undefined;
    const paused = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let ready: () => void = () => undefined;
    const written = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const draft = storage.inOneSave(dir, async (files) => {
      await files.fs.promises.writeFile(path, 'late');
      ready();
      await paused;
    });
    await written;
    const queued = storage.inOneSave(dir, (files) =>
      files.fs.promises.writeFile(path, 'queued'),
    );
    const results = Promise.allSettled([draft, queued]);
    const closing =
      end === 'lost' ? undefined : storage.closeStore('browser-store');
    if (end !== 'released') {
      await navigator.locks.request(
        writerLockName('browser-store'),
        { steal: true },
        () => undefined,
      );
    }
    finish();
    const settled = await results;
    await closing;
    await lease.closed;
    const cold = await openOlderTab();
    expect(await cold.readFile(path, 'utf8')).toBe(
      end === 'released' ? 'queued' : 'old',
    );
    for (const result of settled) {
      if (end !== 'released')
        expect(result).toMatchObject({
          status: 'rejected',
          reason: { message: expect.stringContaining('another tab') },
        });
      else expect(result.status).toBe('fulfilled');
    }
  },
);

it('aborts the transaction if the lock is taken during a write', async () => {
  await storage.createFile(repo, 'slide.md', 'old');
  const lease = writerLease('browser-store');
  if (!lease) throw new Error('Expected a writer.');
  jest.spyOn(records, 'put').mockImplementationOnce(function (
    this: IDBObjectStore,
    value,
    key,
  ) {
    const request = originalPut.call(this, value, key);
    lease.lose();
    return request;
  });
  await expect(storage.updateFile(repo, 'slide.md', 'late')).rejects.toThrow(
    /another tab/,
  );
  await lease.closed;
  expect(await (await openOlderTab()).readFile(`${dir}/slide.md`, 'utf8')).toBe(
    'old',
  );
});

function interruptConfirmation() {
  const get = records.get;
  return jest.spyOn(records, 'get').mockImplementation(function (
    this: IDBObjectStore,
    key,
  ) {
    if (this.transaction.mode === 'readonly') throw new Error('Read error');
    return get.call(this, key);
  });
}

it('keeps the move, media and changed paths after a cold confirmation', async () => {
  const { slide, save, state } = await editSlide('Renamed');
  await storage.createFile(repo, 'course/lesson/image.png', 'picture');
  const moved = slide.replace('/lesson/', '/renamed/');
  const interrupted = interruptConfirmation();
  const changed = await save();
  interrupted.mockRestore();
  expect(changed).toEqual(
    expect.arrayContaining([
      slide,
      'course/lesson',
      'course/renamed',
      'course/RC5.yaml',
    ]),
  );
  expect(hasRefusedSave(state())).toBe(false);
  expect(
    state().courseBuilder.courseData.blocks[0].aus[0].slides[0].filepath,
  ).toBe(moved);
  await save();
  await reload();
  expect(await readText('course/renamed/image.png')).toBe('picture');
  expect(await readText(moved)).toContain('The new text');
  expect(await readText('course/RC5.yaml')).toContain(moved);
  expect(await storage.dirExists(`${dir}/course/renamed-1`)).toBe(false);
});

it('does not replay a move when the cold read also fails', async () => {
  const { slide, save, state } = await editSlide('Renamed');
  await storage.createFile(repo, 'course/lesson/image.png', 'picture');
  const interrupted = interruptConfirmation();
  const cold = jest.spyOn(records, 'getAll').mockImplementation(() => {
    throw new Error('Unavailable');
  });
  await expect(save()).rejects.toThrow(/could not confirm/);
  interrupted.mockRestore();
  cold.mockRestore();
  expect(hasRefusedSave(state())).toBe(false);
  expect(state().courseBuilder.courseOperations[slide]).toBe(Operation.Edit);
  await expect(save()).rejects.toThrow(/could not confirm/);
  await reload();
  expect(await readText('course/renamed/image.png')).toBe('picture');
  expect(await readText(slide.replace('/lesson/', '/renamed/'))).toContain(
    'The new text',
  );
  expect(await storage.dirExists(`${dir}/course/renamed-1`)).toBe(false);
});

const settings = {
  authorName: author.name,
  authorEmail: author.email,
  remoteRepoUrl: 'https://example.com/course.git',
};

it('keeps all old project settings when the remote write is refused', async () => {
  const before = await operations.getGitConfig(repo);
  const refused = jest.spyOn(records, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value,
    key,
  ) {
    if (Buffer.from(value).toString().includes(settings.remoteRepoUrl)) {
      throw new DOMException('Full', 'QuotaExceededError');
    }
    return originalPut.call(this, value, key);
  });
  await expect(operations.setGitConfig(repo, settings)).rejects.toThrow(
    /no space left/,
  );
  refused.mockRestore();
  await reload();
  expect(await operations.getGitConfig(repo)).toEqual(before);
});

it('stores all project settings together and accepts the same remote again', async () => {
  const saves = countSaves();
  await operations.setGitConfig(repo, settings);
  expect(saves()).toBe(1);
  await operations.setGitConfig(repo, settings);
  await reload();
  expect(await operations.getGitConfig(repo)).toEqual(settings);
});

it('releases the memory mount after cloning', async () => {
  const { caches }: { caches: ReadonlyMap<string, unknown> } = nodeRequire(
    '@zenfs/core/vfs/vcache',
  );
  const before = new Set(caches.keys());
  await cloneProject();
  expect([...caches.keys()].filter((key) => !before.has(key))).toEqual([]);
});

it('keeps the old files when a save is refused, and stores the retry', async () => {
  const { slide, save, state } = await editSlide();
  const before = await allFiles();
  const refused = refuseWrites();

  await expect(save()).rejects.toThrow(/^There is no space left/);

  refused.mockRestore();
  expect(await allFiles()).toEqual(before);
  expect(hasRefusedSave(state())).toBe(true);
  // The files are the ones of the last save, so the changes can be discarded.
  expect(hasUnfinishedSave(state())).toBe(false);
  expect(state().courseBuilder.courseOperations).toEqual({
    [slide]: Operation.Edit,
  });

  expect(await save()).toEqual(expect.arrayContaining([slide]));

  expect(hasRefusedSave(state())).toBe(false);
  await reload();
  expect(await readText(slide)).toContain('The new text');
});

it('keeps the saved slide when staging is refused, and stages the retry', async () => {
  const { slide, save } = await editSlide();
  const files = await operations.gitRepoStatus(repo, await save());
  const before = await allFiles();
  const refused = refuseWrites();

  await expect(operations.gitAddAllModified(repo, files)).rejects.toThrow(
    'Could not stage files',
  );

  refused.mockRestore();
  expect(await allFiles()).toEqual(before);
  expect(await readText(slide)).toContain('The new text');

  await operations.gitAddAllModified(repo, files);
  await operations.gitCommit(repo, 'Retry', author.email, author.name);
  await reload();
  const fs = storage.getFs();
  const gitdir = `${dir}/.rapid-git`;
  const oid = await git.resolveRef({ fs, gitdir, ref: 'HEAD' });
  const { blob } = await git.readBlob({ fs, gitdir, oid, filepath: slide });
  expect(Buffer.from(blob).toString()).toBe(await readText(slide));
});

const target = { url: 'https://example.com/cloned.git' };

/** The answer of a remote that has no commit. */
const nothingFetched: git.FetchResult = {
  defaultBranch: null,
  fetchHead: null,
  fetchHeadDescription: null,
};

it('stages a file while a pull is changing the same index', async () => {
  await storage.createFile(repo, 'pulled.md', 'pulled');
  await storage.createFile(repo, 'slide.md', 'slide');
  // A pull keeps the index locked in the Git library while it writes.
  jest.mocked(git.fetch).mockImplementationOnce(async ({ fs, dir, gitdir }) => {
    await git.add({ fs, dir: String(dir), gitdir, filepath: 'pulled.md' });
    return nothingFetched;
  });

  await Promise.all([
    operations.gitPull(repo, 'main', '', '', false, target),
    operations.gitStageFile(repo, 'slide.md'),
  ]);

  expect(
    await git.listFiles({ fs: storage.getFs(), gitdir: `${dir}/.rapid-git` }),
  ).toEqual(['pulled.md', 'slide.md']);
});

/** Opens the projects as an older editor does, which takes no lock. */
async function openOlderTab() {
  const mount = await IndexedDB.create({ storeName: PROJECT_DATABASE });
  mount.attributes.set('no_atime');
  await mount.ready();
  return bindContext({ mounts: { '/inBrowser': mount } }).fs.promises;
}

it.each([
  ['HEAD', 'ref: refs/heads/other\n'],
  ['config', '[remote "origin"]\n  url = https://example.com/other.git\n'],
])('refuses a manifest based on outdated Git %s', async (name, value) => {
  const { save, slide } = await editSlide();
  const old = [await readText('course/RC5.yaml'), await readText(slide)];
  const older = await openOlderTab();
  const path = `${dir}/.rapid-git/${name}`;
  await older.writeFile(path, value);
  await expect(save()).rejects.toThrow(/changed outside this tab/i);
  await reload();
  expect([await readText('course/RC5.yaml'), await readText(slide)]).toEqual(
    old,
  );
  expect(await readText('.rapid-git/' + name)).toBe(value);
});

describe('a folder that an older tab made under the same name', () => {
  const work = 'The work of the older tab';

  /** Stores the folder of the older tab, and gives a way to read it again. */
  async function writeFolder(folder: string, files: string[]) {
    const older = await openOlderTab();
    await older.mkdir(folder, { recursive: true });
    for (const file of files) await older.writeFile(`${folder}/${file}`, work);
    return async () => {
      const files: Record<string, string> = {};
      const reopened = await openOlderTab();
      for (const name of await reopened.readdir(folder)) {
        files[name] = await reopened.readFile(`${folder}/${name}`, 'utf8');
      }
      return files;
    };
  }

  const courseZip = async () => {
    const zip = new JSZip();
    zip.file(
      'compiled_course/blocks/original/RC5.yaml',
      'courseTitle: Original\ncourseId: id\nrc5Version: 0.0.1\nblocks: []\n',
    );
    const content = await zip.generateAsync({ type: 'arraybuffer' });
    // The File of the test environment cannot be read as an array buffer.
    return { arrayBuffer: async () => content } as File;
  };

  it.each([
    ['a created course', async () => undefined],
    ['an imported course', courseZip],
  ])('is kept when %s is refused', async (_name, zipFile) => {
    const read = await writeFolder(`${dir}/second`, ['RC5.yaml', 'work.md']);
    const file = await zipFile();

    await expect(createCourse('second', file)).rejects.toThrow(
      StorageChangedError,
    );
    expect(await read()).toEqual({ 'RC5.yaml': work, 'work.md': work });

    // The author is asked to try again, which must not replace it either.
    await expect(createCourse('second', file)).rejects.toThrow(
      courseNameInUseMessage,
    );
    expect(await read()).toEqual({ 'RC5.yaml': work, 'work.md': work });
  });

  it('is kept when a clone is refused', async () => {
    const read = await writeFolder('/inBrowser/cloned', ['work.md']);

    await expect(cloneProject()).rejects.toThrow(StorageChangedError);
    expect(await read()).toEqual({ 'work.md': work });

    await expect(cloneProject()).rejects.toThrow(repoNameInUseMessage);
    expect(await read()).toEqual({ 'work.md': work });
  });

  it('is kept when the server of a clone fails', async () => {
    let read: () => Promise<Record<string, string>> = async () => ({});
    const failing = async () => {
      read = await writeFolder('/inBrowser/cloned', ['work.md']);
      throw new Error('The server is gone.');
    };

    await expect(cloneProject(failing)).rejects.toThrow('The server is gone.');
    expect(await read()).toEqual({ 'work.md': work });
  });
});

it('declines a clone when browser storage cannot list the projects', async () => {
  const before = await allFiles();
  const listing = new Proxy(storage.fs.promises, {
    get(target, method) {
      if (method === 'readdir')
        return async () => {
          throw new Error('Could not read the project names.');
        };
      return Reflect.get(target, method);
    },
  });
  storage.fs = new Proxy(storage.fs, {
    get: (target, key) =>
      key === 'promises' ? listing : Reflect.get(target, key),
  });
  await expect(cloneProject()).rejects.toThrow(
    'Could not read the project names.',
  );
  expect(await allFiles()).toEqual(before);
});

it('keeps a browser project created while a clone is fetching', async () => {
  const serve = serveRepository(remote);
  let first = true;
  const other = { ...repo, repoName: 'Cloned' };
  await expect(
    cloneProject(async (request) => {
      if (first) {
        first = false;
        await operations.initGitRepo(other, 'work');
        await storage.createFile(other, 'lesson.md', 'Other text');
      }
      return serve(request);
    }),
  ).rejects.toThrow(repoNameInUseMessage);
  await reload();
  expect(
    await storage.fs.promises.readFile('/inBrowser/Cloned/lesson.md', 'utf8'),
  ).toBe('Other text');
  expect(await storage.dirExists('/inBrowser/cloned')).toBe(false);
});

it('keeps a browser folder when the new name has another Unicode form', async () => {
  await storage.fs.promises.mkdir('/inBrowser/Cafe\u0301');
  const before = await allFiles();
  await expect(
    operations.initGitRepo({ ...repo, repoName: 'Café' }, 'work'),
  ).rejects.toThrow(repoNameInUseMessage);
  expect(await allFiles()).toEqual(before);
});

it('keeps a project with a different spelling when cloning', async () => {
  const files = storage.fs.promises;
  await files.mkdir('/inBrowser/CLONED');
  await files.writeFile('/inBrowser/CLONED/lesson.md', 'Original');
  await expect(cloneProject()).rejects.toThrow(repoNameInUseMessage);
  await reload();
  expect(
    await storage.fs.promises.readFile('/inBrowser/CLONED/lesson.md', 'utf8'),
  ).toBe('Original');
  expect(await storage.dirExists('/inBrowser/cloned')).toBe(false);
});

it.each(['network', 'sign-in'])(
  'can clone to the same name after a %s failure',
  async (reason) => {
    await expect(
      cloneProject(async ({ url }) => {
        if (reason === 'network') throw new Error('Offline');
        return {
          url,
          statusCode: 401,
          statusMessage: 'Unauthorized',
          headers: {},
        };
      }),
    ).rejects.toThrow();
    await cloneProject();
    await reload();
    expect(
      await storage.fs.promises.readFile('/inBrowser/cloned/lesson.md', 'utf8'),
    ).toBe('The cloned lesson');
  },
);

it('clones a project that has nothing to commit', async () => {
  const cloned = await cloneProject();
  await reload();

  expect(await storage.getFileContent(cloned, 'lesson.md')).toMatchObject({
    content: 'The cloned lesson',
  });
  expect(await operations.getCurrentGitBranch(cloned)).toBe('work');
  expect(await operations.gitCommits(cloned)).toHaveLength(1);
  expect(await operations.gitRepoStatus(cloned)).toEqual([]);
});

it('clones a project that has no commit yet', async () => {
  const empty = mkdtempSync(`${tmpdir()}/rapidcmi5-empty-`);
  try {
    execFileSync('git', ['-C', empty, 'init', '-b', 'work'], { stdio: 'pipe' });
    const cloned = await cloneProject(serveRepository(empty));
    await reload();

    expect(await operations.listRepoRemotes(cloned)).toHaveLength(1);
    expect(await operations.gitRepoStatus(cloned)).toEqual([]);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

it('stores a file while the server of a clone does not answer', async () => {
  let fail: (reason: Error) => void = () => undefined;
  const asked = jest.fn();
  const clone = cloneProject(() => {
    asked();
    return new Promise((_resolve, reject) => {
      fail = reject;
    });
  }).catch((error: unknown) => error);

  try {
    await waitFor(() => expect(asked).toHaveBeenCalled());
    const outcome = await Promise.race([
      storage.createFile(repo, 'note.md', 'text').then(() => 'stored'),
      new Promise((resolve) => setTimeout(resolve, 2_000, 'still waiting')),
    ]);
    expect(outcome).toBe('stored');
  } finally {
    fail(new Error('The server is gone.'));
    await clone;
  }
});

it('lets the page answer while it deletes a large project', async () => {
  jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const folders = 20;
  await storage.inOneSave(dir, async (files) => {
    for (let i = 0; i < folders; i++) {
      await files.createFile(repo, `media/${i}/note.md`, 'text');
    }
  });
  const before = await allFiles();
  const saves = countSaves();
  // Each turn stands for an input of the author that the page can handle.
  let turns = 0;
  const views: Promise<unknown>[] = [];
  const handle = () => {
    if (saves()) return;
    turns++;
    views.push(allFiles());
    turn = setTimeout(handle);
  };
  let turn = setTimeout(handle);

  await storage.deleteRepo(repo);

  clearTimeout(turn);
  expect(turns).toBeGreaterThanOrEqual(folders);
  // The project stays whole until the one save that removes it.
  expect(await Promise.all(views)).toEqual(views.map(() => before));
  expect(saves()).toBe(1);
  expect(await allFiles()).toEqual({});
});

describe('a pull that stops at a conflict', () => {
  const cloned = { repoName: 'cloned', fileSystemType: fsType.inBrowser };
  const lesson = async () =>
    (await storage.getFileContent(cloned, 'lesson.md'))?.content;
  const pull = () =>
    new GitOperations(storage, { request: serveRepository(remote) }).gitPull(
      cloned,
      'work',
      '',
      '',
      true,
      target,
    );

  beforeEach(async () => {
    await cloneProject();
    commitRemote('The text of the remote');
    await operations.setGitConfig(cloned, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: '',
    });
    await storage.createFile(cloned, 'lesson.md', 'The own text');
    await operations.gitStageFile(cloned, 'lesson.md');
    await operations.gitCommit(cloned, 'Own', author.email, author.name);
  });

  it('stores the conflict and the open merge', async () => {
    expect(await pull()).toEqual({
      status: 'conflicts',
      files: ['lesson.md'],
    });

    await reload();
    expect(await lesson()).toContain('<<<<<<<');
    expect(await operations.isInMerge(cloned)).toBe(true);
  });

  it('stores neither when the storage refuses them', async () => {
    let refused: jest.SpyInstance | undefined;
    // The history of the remote is stored before the merge starts.
    jest.mocked(git.fetch).mockImplementationOnce(async (options) => {
      const fetched = await jest
        .requireActual<typeof git>('isomorphic-git')
        .fetch(options);
      refused = refuseWrites();
      return fetched;
    });

    await expect(pull()).rejects.toThrow(/^There is no space left/);

    refused?.mockRestore();
    await reload();
    expect(await lesson()).toBe('The own text');
    expect(await operations.isInMerge(cloned)).toBe(false);
  });
});

it('creates courses while a pull does not answer', async () => {
  let answer: () => void = () => undefined;
  jest.mocked(git.fetch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => resolve(nothingFetched);
      }),
  );
  const pull = operations.gitPull(repo, 'main', '', '', false, target);

  try {
    const outcome = await Promise.race([
      createCourse('second').then(() => createCourse('third')),
      new Promise((resolve) => setTimeout(resolve, 2_000, 'still waiting')),
    ]);
    expect(outcome).toMatchObject({
      basePath: 'third',
      courseData: { gitBranch: 'main' },
    });
  } finally {
    answer();
    await pull;
  }
});

const changes: [string, () => Promise<unknown>][] = [
  ['creating a course', () => createCourse('second')],
  [
    'renaming a course',
    () =>
      renameCourseInFs({
        r: repo,
        fsInstance: storage,
        oldCoursePath: 'course',
        newCourseTitle: 'renamed',
      }),
  ],
  [
    'copying a folder',
    () => storage.copyToDir(repo, 'course/lesson', 'course/copy'),
  ],
  ['copying a course', () => storage.copyToDir(repo, 'course', 'copies')],
  [
    'renaming a folder',
    () => storage.renameFileOrFolder(repo, 'course/lesson', 'unit'),
  ],
  ['cloning a project', () => cloneProject()],
  ['deleting a project', () => storage.deleteRepo(repo)],
  [
    'staging a change and a deletion',
    async () =>
      operations.gitAddAllModified(repo, await operations.gitRepoStatus(repo)),
  ],
  [
    'committing',
    () => operations.gitCommit(repo, 'Second', author.email, author.name),
  ],
  ['stashing', () => operations.gitStash(repo)],
];

describe.each(changes)('%s', (name, change) => {
  beforeEach(async () => {
    await createCourse('course');
    await storage.createFile(repo, 'gone.md', 'gone');
    await operations.gitAddAllModified(
      repo,
      await operations.gitRepoStatus(repo),
    );
    await operations.setGitConfig(repo, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: '',
    });
    await operations.gitCommit(repo, 'First', author.email, author.name);
    await storage.deleteFile(repo, 'gone.md');
    await storage.updateFile(
      repo,
      'course/RC5.yaml',
      (await readText('course/RC5.yaml')) + '# changed\n',
    );
    if (name === 'committing') {
      await operations.gitStageFile(repo, 'course/RC5.yaml');
    }
  });

  it('is stored in one save', async () => {
    const before = await allFiles();
    const saves = countSaves();
    await change();
    expect(saves()).toBe(1);
    const after = await allFiles();
    expect(after).not.toEqual(before);
    await reload();
    expect(await allFiles()).toEqual(after);
  });

  if (
    [
      'renaming a course',
      'staging a change and a deletion',
      'committing',
    ].includes(name)
  ) {
    it('returns the stored result when confirmation needs a cold read', async () => {
      const interrupted = interruptConfirmation();
      const result = await change();
      interrupted.mockRestore();
      await reload();
      if (name === 'renaming a course') {
        expect(result).toMatchObject({ basePath: 'renamed' });
        expect(await readText('renamed/RC5.yaml')).toContain('renamed/lesson');
      } else if (name === 'committing') {
        expect(await operations.gitCommits(repo)).toHaveLength(2);
      } else {
        expect(result).toEqual(await operations.gitRepoStatus(repo));
        expect(result).toEqual(
          expect.arrayContaining([
            { name: 'gone.md', status: 'deleted_staged' },
            { name: 'course/RC5.yaml', status: 'staged' },
          ]),
        );
      }
    });
  }

  it('changes no file when the storage refuses it', async () => {
    const before = await allFiles();
    const refused = refuseWrites();
    await expect(change()).rejects.toBeTruthy();
    refused.mockRestore();
    expect(await allFiles()).toEqual(before);
    await reload();
    expect(await allFiles()).toEqual(before);
  });
});

it('gives only the copy of a course a new id and new paths', async () => {
  await createCourse('course');
  await storage.createFile(repo, 'course/broken/RC5.yaml', 'blocks: [');
  const original = await readText('course/RC5.yaml');
  const idIn = async (path: string) =>
    parseCourseDataYamlForEditor(await readText(path)).courseId;

  expect(await storage.copyToDir(repo, 'course', 'copies')).toEqual({
    ids: ['copies/course/broken/RC5.yaml'],
    paths: ['copies/course/broken/RC5.yaml'],
  });
  await storage.renameFileOrFolder(repo, 'course', 'moved');
  await reload();

  expect(await readText('moved/RC5.yaml')).toBe(original);
  expect(await readText('copies/course/broken/RC5.yaml')).toBe('blocks: [');
  const [before, after] = [
    await idIn('moved/RC5.yaml'),
    await idIn('copies/course/RC5.yaml'),
  ];
  expect(after).toMatch(/^https:\/\/example\.com\/course\/[0-9a-f-]{36}$/);
  expect(after).not.toBe(before);
  const { blocks } = parseCourseDataYamlForEditor(original);
  expect(
    parseCourseDataYamlForEditor(await readText('copies/course/RC5.yaml'))
      .blocks,
  ).toEqual(
    JSON.parse(
      JSON.stringify(blocks).replaceAll('"course/', '"copies/course/'),
    ),
  );
});

it('names no course of a copy that was not stored', async () => {
  await storage.createFile(repo, 'all/RC5.yaml', 'blocks: [');
  await storage.createFile(repo, 'all/start.md', 'text');
  // A folder with the name of the later file stops the copy at that file.
  await storage.createFile(repo, 'copies/start.md/notes.md', 'text');
  const before = await allFiles();

  // The failure comes as it is, without a list of courses in the copy.
  await expect(
    storage.copyToDir(repo, 'all', 'copies', false),
  ).rejects.toMatchObject({ code: 'EISDIR' });

  await reload();
  expect(await allFiles()).toEqual(before);
});

it('keeps the new author and the original remote when the URL cannot be changed', async () => {
  await operations.setGitConfig(repo, settings);
  const updated = { authorName: 'Editor', authorEmail: 'editor@example.com' };
  const change = operations.setGitConfig(repo, {
    ...updated,
    remoteRepoUrl: 'https://example.com/other.git',
  });
  await expect(change).rejects.toThrow(
    'The remote repository URL cannot be changed here.',
  );
  await reload();
  expect(await operations.getGitConfig(repo)).toEqual({
    ...updated,
    remoteRepoUrl: settings.remoteRepoUrl,
  });
});

it('asks for a reload before checking Git when staging cannot be confirmed', async () => {
  const { save } = await editSlide();
  const files = await operations.gitRepoStatus(repo, await save());
  const interrupted = interruptConfirmation();
  const cold = jest.spyOn(records, 'getAll').mockImplementation(() => {
    throw new Error('Unavailable');
  });
  await expect(operations.gitAddAllModified(repo, files)).rejects.toMatchObject(
    {
      message:
        'Could not confirm which files were staged in Git. Reload the page, then check the Git view before committing.',
    },
  );
  interrupted.mockRestore();
  cold.mockRestore();
});

describe('a commit that the browser cannot confirm at once', () => {
  const messages = async () =>
    (await operations.gitCommits(repo)).map(({ commit }) => commit.message);
  const commit = (message: string) =>
    operations.gitCommit(repo, message, author.email, author.name);

  beforeEach(async () => {
    await storage.createFile(repo, 'notes.md', 'one');
    await operations.gitStageFile(repo, 'notes.md');
    await commit('First');
    await storage.updateFile(repo, 'notes.md', 'second');
    await operations.gitStageFile(repo, 'notes.md');
  });

  it('counts as done when a second read finds it', async () => {
    const interrupted = interruptConfirmation();
    await commit('Second');
    interrupted.mockRestore();
    await reload();
    expect(await messages()).toEqual(['Second\n', 'First\n']);
  });

  it('is reported as not confirmed, and is there once after a reload', async () => {
    const interrupted = interruptConfirmation();
    const cold = jest.spyOn(records, 'getAll').mockImplementation(() => {
      throw new Error('Unavailable');
    });
    await expect(commit('Second')).rejects.toThrow(SaveNotConfirmedError);
    interrupted.mockRestore();
    cold.mockRestore();
    await reload();
    expect(await messages()).toEqual(['Second\n', 'First\n']);
  });
});
