import * as git from 'isomorphic-git';

import { GitFS } from '../services/storage/fileSystem';
import { getGitDirectory } from '../services/git/gitMetadata';
import { GitOperations } from '../services/git/gitOperations';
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
const dir = '/inBrowser/course';
const author = { name: 'Author', email: 'author@example.com' };

// The test browser has no private file system, so the build cache is refused
// with this known error and the editor carries on without it.
const cacheRefusal = new DOMException('No private file system', 'NotFound');
const originalGetDirectory = navigator.storage.getDirectory;

let consoleErrors: unknown[][];
let expectedErrors: ((args: unknown[]) => boolean)[];

beforeEach(() => {
  // Each case gets its own browser storage.
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  window.indexedDB = nodeGlobal.indexedDB;
  navigator.storage.getDirectory = jest.fn().mockRejectedValue(cacheRefusal);
  consoleErrors = [];
  expectedErrors = [
    ([first, second]) =>
      first === 'Failed to open the build cache:' && second === cacheRefusal,
  ];
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    consoleErrors.push(args);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  navigator.storage.getDirectory = originalGetDirectory;
  for (const point of ['/gitfs', '/inBrowser']) {
    if (zenFs.mounts.has(point)) zenFs.umount(point);
  }
  window.indexedDB = pageIndexedDb;
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
  // Errors the case does not name fail it here, outside any expected failure.
  expect(
    consoleErrors.filter((args) => !expectedErrors.some((name) => name(args))),
  ).toEqual([]);
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Whether the storage refused a link because one already exists there. */
function isLinkRefusal(error: unknown) {
  return (
    isRecord(error) && error.code === 'EEXIST' && error.syscall === 'symlink'
  );
}

/** Whether Git was refused only because links already exist where it writes. */
function isLinkConflict(error: unknown) {
  return (
    isRecord(error) &&
    Array.isArray(error.errors) &&
    error.errors.length > 0 &&
    error.errors.every(isLinkRefusal)
  );
}

/**
 * Opens the browser storage on the main branch of a project. Both branches
 * have their own README and link `shortcut` to a file that does not exist:
 * main to `missing-main` and the feature branch to `featureLink`.
 */
async function projectOnMain(featureLink: string) {
  const gitFs = new GitFS(false);
  await gitFs.init();
  const operations = new GitOperations(gitFs);
  const files = gitFs.fs.promises;
  const repo = { fs: gitFs.getFs(), dir, gitdir: getGitDirectory(dir) };
  const link = `${dir}/shortcut`;
  const writeBranchFiles = async (readme: string, target: string) => {
    await files.writeFile(`${dir}/README.md`, readme);
    await files.rm(link, { force: true });
    await files.symlink(target, link);
    await git.add({ ...repo, filepath: ['README.md', 'shortcut'] });
  };

  await gitFs.createDirRecursive(dir);
  await operations.initGitRepo(project);
  await writeBranchFiles('Main course', 'missing-main');
  await git.commit({ ...repo, author, message: 'Start the course' });
  await git.branch({ ...repo, ref: 'feature' });
  await writeBranchFiles('Feature course', featureLink);
  await git.commit({
    ...repo,
    author,
    message: 'Start the feature',
    ref: 'refs/heads/feature',
  });
  await writeBranchFiles('Main course', 'missing-main');

  // The feature branch records its own link, and main is clean.
  const { blob } = await git.readBlob({
    ...repo,
    oid: await git.resolveRef({ ...repo, ref: 'feature' }),
    filepath: 'shortcut',
  });
  expect(new TextDecoder().decode(blob)).toBe(featureLink);
  expect(await files.readlink(link)).toBe('missing-main');
  expect(await operations.getCurrentGitBranch(project)).toBe('main');
  expect(await operations.gitRepoStatus(project)).toEqual([]);
  return { operations, files, link };
}

describe('switching between branches with the same broken link', () => {
  let prepared: Awaited<ReturnType<typeof projectOnMain>>;

  beforeEach(async () => {
    prepared = await projectOnMain('missing-main');
  });

  it('switches to the other branch', async () => {
    const { operations, files, link } = prepared;

    await expect(
      operations.gitCheckout(project, 'feature'),
    ).resolves.toBeUndefined();

    expect(await operations.getCurrentGitBranch(project)).toBe('feature');
    expect(await files.readFile(`${dir}/README.md`, 'utf8')).toBe(
      'Feature course',
    );
    expect(await files.readlink(link)).toBe('missing-main');
  });
});

describe('switching between branches with different broken links', () => {
  let refusal: unknown;
  let branch: string | void | null;
  let linkText: string;

  beforeEach(async () => {
    const { operations, files, link } = await projectOnMain('missing-feature');
    expectedErrors.push(
      ([first, second]) =>
        first === '[isomorphic-git checkout] task rejected:' &&
        // Git logs the stack of each refused write.
        typeof second === 'string' &&
        second.startsWith('Error: EEXIST: file already exists, symlink '),
    );

    // Only the known refusal is kept for the cases; anything else fails here.
    refusal = await operations.gitCheckout(project, 'feature').then(
      () => undefined,
      (error: unknown) => {
        if (isLinkConflict(error)) return error;
        throw error;
      },
    );
    branch = await operations.getCurrentGitBranch(project);
    linkText = String(await files.readlink(link));
  });

  // Switching to a branch whose broken link points elsewhere is refused, and
  // the author is told it failed.
  it.failing('accepts the switch', () => {
    expect(refusal).toBeUndefined();
  });

  // After the refused switch the author is still on the old branch.
  it.failing('ends on the other branch', () => {
    expect(branch).toBe('feature');
  });

  // After the refused switch the link still points where the old branch had it.
  it.failing('shows the link of the other branch', () => {
    expect(linkText).toBe('missing-feature');
  });
});
