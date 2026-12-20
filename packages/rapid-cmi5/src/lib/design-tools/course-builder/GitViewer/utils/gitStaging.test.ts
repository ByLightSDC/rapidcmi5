import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import type { fsApi } from '../../../../window';
import { fsType } from '../../../../redux/repoManagerReducer';
import { GitFS } from './fileSystem';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath, GitOperations } from './gitOperations';

const repo = { repoName: 'repo', fileSystemType: fsType.localFileSystem };
const dir = getRepoPath(repo);
const filepath = 'lesson/slide.md';
const originalApi = window.fsApi;

afterEach(() => {
  window.fsApi = originalApi;
  jest.restoreAllMocks();
});

describe.each(['browser', 'desktop'])('Staging in the %s', (platform) => {
  const desktop = platform === 'desktop';
  const gitdir = getGitDirectory(dir, desktop);
  let fs: ReturnType<typeof createFsFromVolume>;
  let operations: GitOperations;

  beforeEach(async () => {
    fs = createFsFromVolume(new Volume());
    const storage = new GitFS(desktop);
    storage.fs = fs;
    operations = new GitOperations(storage);
    if (desktop) {
      window.fsApi = {
        getStatus: (dir: string) => git.statusMatrix({ fs, dir }),
        gitResolveFile: (dir: string, filepath: string) =>
          git.status({ fs, dir, filepath }),
        gitRemove: (dir: string, filepath: string) =>
          git.remove({ fs, dir, filepath }),
        gitAdd: (dir: string, filepath: string) =>
          git.add({ fs, dir, filepath }),
      } as fsApi;
    }
    fs.mkdirSync(dir + '/lesson', { recursive: true });
    await git.init({ fs, dir, gitdir, defaultBranch: 'main' });
  });

  it('removes a tracked slide from the index after a staged edit and deletion', async () => {
    const project = { fs, dir, gitdir };
    const slide = dir + '/' + filepath;
    fs.writeFileSync(slide, 'original');
    fs.writeFileSync(dir + '/keep.md', 'keep');
    await git.add({ ...project, filepath: [filepath, 'keep.md'] });
    await git.commit({
      ...project,
      author: { name: 'Author', email: 'author@example.com' },
      message: 'Add slides',
    });
    fs.writeFileSync(slide, 'new content');
    await git.add({ ...project, filepath });
    fs.unlinkSync(slide);
    expect(
      await git.statusMatrix({ ...project, filepaths: [filepath] }),
    ).toEqual([[filepath, 1, 0, 3]]);

    const changes = await operations.gitRepoStatus(repo, [filepath]);
    await operations.gitAddAllModified(repo, changes);
    expect(await git.listFiles(project)).toEqual(['keep.md']);
  });

  it('rejects an unreadable status instead of reporting a clean tree', async () => {
    fs.writeFileSync(gitdir + '/index', 'invalid');
    await expect(operations.gitRepoStatus(repo)).rejects.toThrow();
  });

  it('allows a status refresh with no paths to inspect', async () => {
    await expect(operations.gitRepoStatus(repo, [])).resolves.toEqual([]);
  });

  it('rejects when single-file status fails', async () => {
    fs.writeFileSync(gitdir + '/index', 'invalid');
    await expect(operations.gitResolveFile(repo, filepath)).rejects.toThrow();
  });

  it.each(['modified', 'deleted_unstaged'] as const)(
    'reports a failed index update for a %s file',
    async (status) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest.spyOn(operations, 'gitRepoStatus').mockResolvedValue([]);
      fs.writeFileSync(dir + '/' + filepath, 'slide');
      fs.writeFileSync(gitdir + '/index', 'invalid');
      await expect(
        operations.gitAddAllModified(repo, [{ name: filepath, status }]),
      ).rejects.toThrow();
    },
  );
});
