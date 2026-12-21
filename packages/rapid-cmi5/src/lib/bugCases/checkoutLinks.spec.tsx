import * as git from 'isomorphic-git';

import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';
import { getGitDirectory } from '../design-tools/course-builder/GitViewer/utils/gitMetadata';
import { GitOperations } from '../design-tools/course-builder/GitViewer/utils/gitOperations';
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
const dir = '/inBrowser/course';
const author = { name: 'Author', email: 'author@example.com' };

beforeEach(() => {
  // Each case gets its own browser storage.
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  for (const point of ['/gitfs', '/inBrowser']) {
    if (zenFs.mounts.has(point)) zenFs.umount(point);
  }
  Reflect.deleteProperty(nodeGlobal, 'indexedDB');
});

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

  expect(await operations.getCurrentGitBranch(project)).toBe('main');
  expect(await operations.gitRepoStatus(project)).toEqual([]);
  return { operations, files, link };
}

describe('switching to another branch', () => {
  it('switches when both branches have the same broken link', async () => {
    const { operations, files, link } = await projectOnMain('missing-main');

    await expect(
      operations.gitCheckout(project, 'feature'),
    ).resolves.toBeUndefined();

    expect(await operations.getCurrentGitBranch(project)).toBe('feature');
    expect(await files.readFile(`${dir}/README.md`, 'utf8')).toBe(
      'Feature course',
    );
    expect(await files.readlink(link)).toBe('missing-main');
  });

  // Switching to a branch whose broken link points elsewhere is refused, so
  // the author stays on the old branch.
  it.failing(
    'switches when the branches have different broken links',
    async () => {
      const { operations } = await projectOnMain('missing-feature');

      await expect(
        operations.gitCheckout(project, 'feature'),
      ).resolves.toBeUndefined();
    },
  );
});
