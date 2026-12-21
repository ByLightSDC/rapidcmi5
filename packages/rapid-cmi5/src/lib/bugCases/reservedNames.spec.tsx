import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';
import { fsType } from '../redux/repoManagerReducer';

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

const project = { fileSystemType: fsType.inBrowser, repoName: 'course' };

function unmountStorage() {
  for (const point of ['/gitfs', '/inBrowser']) {
    if (zenFs.mounts.has(point)) zenFs.umount(point);
  }
}

beforeEach(() => {
  // Each case gets its own browser storage.
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  unmountStorage();
  Reflect.deleteProperty(nodeGlobal, 'indexedDB');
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
