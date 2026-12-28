import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { stageTogether } from './gitIndex';

const dir = '/course';
const gitdir = `${dir}/.git`;
const renaming = { added: ['new.md'], removed: ['old.md'] };

let fs: ReturnType<typeof createFsFromVolume>;
let repo: { fs: typeof fs; dir: string; gitdir: string };

const write = (file: string) => fs.writeFileSync(`${dir}/${file}`, file);

beforeEach(async () => {
  fs = createFsFromVolume(new Volume());
  repo = { fs, dir, gitdir };
  await git.init({ ...repo, defaultBranch: 'main' });
  ['old.md', 'new.md', 'other.md'].forEach(write);
  await git.add({ ...repo, filepath: 'old.md' });
});

/** Git, which stages a file of its own right after each of the first adds. */
const gitWithAnotherChange = (times: number) => {
  let left = times;
  return {
    ...git,
    add: async (args: Parameters<typeof git.add>[0]) => {
      await git.add(args);
      if (left-- > 0) {
        write(`other-${left}.md`);
        await git.add({ ...repo, filepath: `other-${left}.md` });
      }
    },
  };
};

it('keeps a change that another call makes to the index at the same moment', async () => {
  await stageTogether({ ...repo, git: gitWithAnotherChange(2) }, renaming);

  expect(await git.listFiles(repo)).toEqual([
    'new.md',
    'other-0.md',
    'other-1.md',
  ]);
});

it('stages nothing when the index does not stop changing', async () => {
  await expect(
    stageTogether({ ...repo, git: gitWithAnotherChange(99) }, renaming),
  ).rejects.toThrow('changed again and again');

  const staged = await git.listFiles(repo);
  expect(staged).toContain('old.md');
  expect(staged).not.toContain('new.md');
});

it('takes a file out also when the added one is ignored', async () => {
  write('.gitignore');
  fs.writeFileSync(`${dir}/.gitignore`, 'new.md');

  await stageTogether({ ...repo, git }, renaming);

  expect(await git.listFiles(repo)).toEqual([]);
});
