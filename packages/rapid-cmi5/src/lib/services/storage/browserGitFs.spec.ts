import * as git from 'isomorphic-git';
import { wrapBrowserGitFs } from './browserGitFs';
import { getGitDirectory } from '../git/gitMetadata';

// Load the real ESM package outside Jest's browser mocks.
const { fs, configure, InMemory }: typeof import('@zenfs/core') = process
  .getBuiltinModule('node:module')
  .createRequire(__filename)('@zenfs/core');

const dir = '/inBrowser/course';
const gitdir = getGitDirectory(dir);
const filepath = 'lesson.md';
const path = `${dir}/${filepath}`;

beforeEach(async () => {
  await configure({ mounts: { '/inBrowser': InMemory } });
  await fs.promises.mkdir(dir);
  await git.init({ fs, dir, gitdir });
  await fs.promises.writeFile(path, 'one');
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.umount('/inBrowser');
});

it('reuses tracked contents and the index on a second ZenFS scan', async () => {
  const promises = { ...fs.promises };
  const readFile = jest.spyOn(promises, 'readFile');
  const browserFs = wrapBrowserGitFs({ ...fs, promises });
  const repo = { fs: browserFs, dir, gitdir, cache: {} };
  await fs.promises.utimes(path, 1, 1);
  await git.add({ ...repo, filepath });
  await git.commit({
    ...repo,
    author: { name: 'Author', email: 'author@example.com' },
    message: 'Initial lesson',
  });

  // Let the clock advance before a read changes the access time.
  await new Promise((resolve) => setTimeout(resolve, 10));
  await fs.promises.readFile(path);
  await fs.promises.readFile(`${gitdir}/index`);
  const scan = () => git.statusMatrix({ ...repo, filepaths: [filepath] });
  await scan();
  readFile.mockClear();
  expect(await scan()).toEqual([[filepath, 1, 1, 1]]);
  const reads = readFile.mock.calls.map(([file]) => file);
  expect(reads).not.toContain(path);
  expect(reads).not.toContain(`${gitdir}/index`);

  await fs.promises.writeFile(path, 'two');
  expect(await scan()).toEqual([[filepath, 1, 2, 1]]);
});

it('detects a same-size rewrite in the millisecond the file was staged', async () => {
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now);
  // Simulate a clock that has not advanced between the two writes.
  const lstat = new Proxy(fs.promises.lstat, {
    async apply(_target, _context, [file]) {
      const stats = await fs.promises.lstat(file);
      if (file === path) stats.mtimeMs = stats.ctimeMs = now;
      return stats;
    },
  });
  const browserFs = wrapBrowserGitFs({
    ...fs,
    promises: { ...fs.promises, lstat },
  });
  const repo = { fs: browserFs, dir, gitdir, cache: {} };
  await git.add({ ...repo, filepath });
  await fs.promises.writeFile(path, 'two');
  expect(await git.statusMatrix({ ...repo, filepaths: [filepath] })).toEqual([
    [filepath, 0, 2, 3],
  ]);
});

it('finds no change in a link that was written in the millisecond it was staged', async () => {
  const link = 'link.md';
  await fs.promises.symlink(filepath, `${dir}/${link}`);
  // The link always looks just written, so Git compares its text each time.
  const lstat = new Proxy(fs.promises.lstat, {
    async apply(_target, _context, [file]) {
      const stats = await fs.promises.lstat(file);
      if (file === `${dir}/${link}`) stats.mtimeMs = stats.ctimeMs = Date.now();
      return stats;
    },
  });
  const promises = { ...fs.promises, lstat };
  const readlink = jest.spyOn(promises, 'readlink');
  const browserFs = wrapBrowserGitFs({ ...fs, promises });
  const repo = { fs: browserFs, dir, gitdir, cache: {} };
  await git.add({ ...repo, filepath: link });
  readlink.mockClear();

  expect(await git.statusMatrix({ ...repo, filepaths: [link] })).toEqual([
    [link, 0, 2, 2],
  ]);
  expect(readlink).toHaveBeenCalled();
});
