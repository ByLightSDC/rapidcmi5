import { GitFS } from '../services/storage/fileSystem';
import { fsType } from '../state/store/repoManagerReducer';

// The package's test setup replaces the storage libraries with stand-ins, so
// this spec loads the real ones through Node, outside Jest's module registry.
// Their errors come from Node's realm, so `instanceof Error` is false for them
// here although it is true in a browser.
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

const nodeRequire = process
  .getBuiltinModule('node:module')
  .createRequire(__filename);
const zenFs: typeof import('@zenfs/core') = nodeRequire('@zenfs/core');
const fakeIndexedDb: typeof import('fake-indexeddb') =
  nodeRequire('fake-indexeddb');
// The real storage libraries run in Node's own realm and use its IndexedDB.
const nodeGlobal: typeof globalThis = process
  .getBuiltinModule('node:vm')
  .runInThisContext('globalThis');

const nodeIndexedDb = Object.getOwnPropertyDescriptor(nodeGlobal, 'indexedDB');
const pageIndexedDb = window.indexedDB;

const project = { fileSystemType: fsType.inBrowser, repoName: 'course' };

// The test browser has no private file system, so the build cache is refused
// with this known error and the editor carries on without it.
const cacheRefusal = new DOMException('No private file system', 'NotFound');
const originalGetDirectory = navigator.storage.getDirectory;

let consoleErrors: unknown[][];

function unmountStorage() {
  for (const point of ['/gitfs', '/inBrowser']) {
    if (zenFs.mounts.has(point)) zenFs.umount(point);
  }
}

beforeEach(() => {
  // Each case gets its own browser storage.
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  window.indexedDB = nodeGlobal.indexedDB;
  navigator.storage.getDirectory = jest.fn().mockRejectedValue(cacheRefusal);
  consoleErrors = [];
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    consoleErrors.push(args);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  navigator.storage.getDirectory = originalGetDirectory;
  unmountStorage();
  window.indexedDB = pageIndexedDb;
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
  // Errors the case does not name fail it here.
  expect(
    consoleErrors.filter(
      ([first, second]) =>
        first !== 'Failed to open the build cache:' || second !== cacheRefusal,
    ),
  ).toEqual([]);
});

it('keeps files named like built-in object properties after a reopen', async () => {
  const names = ['constructor', '__proto__'];
  const writer = new GitFS(false);
  await writer.init();
  for (const name of names) {
    await writer.createFile(project, `notes/${name}`, `Text of ${name}`);
  }

  // Opening the storage again reads the folder listing back from the browser.
  unmountStorage();
  const reader = new GitFS(false);
  await reader.init();

  expect((await reader.listDirectoryFiles(project, 'notes')).sort()).toEqual([
    '__proto__',
    'constructor',
  ]);
  for (const name of names) {
    expect(await reader.getFileContent(project, `notes/${name}`)).toEqual({
      content: `Text of ${name}`,
      type: 'plaintext',
    });
  }
});
