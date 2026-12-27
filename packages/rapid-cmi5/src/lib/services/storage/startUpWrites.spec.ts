import { WRITER_RECORD } from './browserStore';
import { GitFS } from './fileSystem';
import { fsType } from './repository';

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

const project = { fileSystemType: fsType.inBrowser, repoName: 'course' };
const gitFolder = '/inBrowser/course/.rapid-git';

/**
 * Counts the records of the projects that the page changes. Every start also
 * raises the writer number, which is not a part of any project.
 */
function countWrites() {
  const { prototype } = fakeIndexedDb.IDBObjectStore;
  const put = jest.spyOn(prototype, 'put');
  const remove = jest.spyOn(prototype, 'delete');
  return () =>
    put.mock.calls.filter(([, key]) => key !== WRITER_RECORD).length +
    remove.mock.calls.length;
}

/** Opens the browser storage as a page does that was just loaded. */
async function start() {
  const instance = new GitFS(false);
  await instance.init();
  return instance;
}

beforeEach(() => {
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  window.indexedDB = nodeGlobal.indexedDB;
  // The build cache is kept in the page's memory when it is refused.
  navigator.storage.getDirectory = jest
    .fn()
    .mockRejectedValue(new DOMException('No private file system', 'NotFound'));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  navigator.storage.getDirectory = originalGetDirectory;
  window.indexedDB = pageIndexedDb;
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
});

it('changes no record when the stored projects are up to date', async () => {
  const first = await start();
  await first.createFile(project, 'RC5.yaml', 'courseTitle: Course');
  await first.createDirRecursive(gitFolder);
  await first.closeStore('browser-store');
  // The first start after that adds the ignore file.
  await (await start()).closeStore('browser-store');

  const writes = countWrites();
  const next = await start();

  expect(writes()).toBe(0);
  expect(
    await next.fs.promises.readFile(`${gitFolder}/.gitignore`, 'utf8'),
  ).toBe('*\n');
  await next.closeStore('browser-store');
});

it('restores an ignore file that was changed', async () => {
  const first = await start();
  await first.createDirRecursive(gitFolder);
  await first.fs.promises.writeFile(`${gitFolder}/.gitignore`, 'notes\n');
  await first.closeStore('browser-store');

  const next = await start();

  expect(
    await next.fs.promises.readFile(`${gitFolder}/.gitignore`, 'utf8'),
  ).toBe('*\n');
  await next.closeStore('browser-store');
});
