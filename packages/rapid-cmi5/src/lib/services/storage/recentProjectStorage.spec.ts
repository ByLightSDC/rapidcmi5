import type { DirMeta } from '@rapid-cmi5/cmi5-build-common';
import { AuthorError } from '../course/authorError';
import { GitFS } from './fileSystem';
import { createWebLocks, setWebLocks } from './test/webLocks';

// The real library keeps the list, in an IndexedDB that follows the standard.
jest.mock('idb-keyval', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    'idb-keyval',
  ),
);

const nodeRequire = process
  .getBuiltinModule('node:module')
  .createRequire(__filename);
const fakeIndexedDb: typeof import('fake-indexeddb') =
  nodeRequire('fake-indexeddb');
const saved: typeof import('idb-keyval') = nodeRequire('idb-keyval');
// The library runs in Node's own realm and uses its IndexedDB.
const nodeGlobal: typeof globalThis = process
  .getBuiltinModule('node:vm')
  .runInThisContext('globalThis');
const nodeIndexedDb = Object.getOwnPropertyDescriptor(nodeGlobal, 'indexedDB');
const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;

const shortcut = 'courses/one';
const renames = 'temporary-names/one';
const meta: DirMeta = {
  id: 'one',
  name: 'Networks',
  isValid: true,
  lastAccessed: '2026-01-01T00:00:00.000Z',
};

/** Aborts the transaction that asks for this record, as a browser can do. */
function abortOn(method: 'get' | 'delete', stopped: string) {
  const { prototype } = fakeIndexedDb.IDBObjectStore;
  const original = prototype[method];
  jest.spyOn(prototype, method).mockImplementation(function (
    this: IDBObjectStore,
    key,
  ) {
    const request = original.call(this, key);
    // The browser stops it between two steps of the page, never inside one.
    if (key === stopped) queueMicrotask(() => this.transaction.abort());
    return request;
  });
}

beforeAll(() => {
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
});

beforeEach(async () => {
  setWebLocks(createWebLocks());
  await saved.setMany([
    [shortcut, meta],
    [renames, ['a rename']],
  ]);
});

afterEach(() => {
  jest.restoreAllMocks();
  setWebLocks(pageLocks);
  window.showDirectoryPicker = originalPicker;
});

afterAll(() => {
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
});

describe('removing a recent project in the browser', () => {
  it('takes away its shortcut and the renames that were kept for it', async () => {
    await new GitFS(false).removeRecentProject('one');
    expect(await saved.keys()).toEqual([]);
  });

  it.each([shortcut, renames])(
    'keeps both records when the removal of %s is aborted',
    async (stopped) => {
      abortOn('delete', stopped);
      const ending = await new GitFS(false).removeRecentProject('one').then(
        () => 'removed',
        (error: unknown) => error,
      );
      expect(await saved.keys()).toEqual([shortcut, renames]);
      expect(ending).toBeInstanceOf(AuthorError);
    },
  );
});

describe('opening a recent project in the browser', () => {
  it('fails with a reason for the author when the read of its shortcut is aborted', async () => {
    window.showDirectoryPicker = jest.fn();
    abortOn('get', shortcut);
    await expect(new GitFS(false).openLocalRepo('one')).rejects.toBeInstanceOf(
      AuthorError,
    );
    expect(window.showDirectoryPicker).not.toHaveBeenCalled();
  });

  it('is cancelled when the author closes the folder picker', async () => {
    window.showDirectoryPicker = () =>
      Promise.reject(new DOMException('No folder was chosen', 'AbortError'));
    await expect(new GitFS(false).openLocalRepo('one')).rejects.toHaveProperty(
      'name',
      'AbortError',
    );
  });
});
