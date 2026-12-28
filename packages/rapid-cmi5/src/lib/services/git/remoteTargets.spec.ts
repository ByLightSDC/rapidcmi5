import * as nodeFs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as git from 'isomorphic-git';
import { GitFS } from '../storage/fileSystem';
import { fsType, type RepoAccessObject } from '../storage/repository';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath, GitOperations } from './gitOperations';
import { RemoteChangeError } from './gitErrors';
import { readRemoteTargets } from './remoteTargets';

const testWindow: { fsApi?: Partial<Window['fsApi']> } = window;
const first = 'https://first.example.com/course.git';
const second = 'https://second.example.com/course.git';
const r: RepoAccessObject = {
  repoName: 'course',
  fileSystemType: fsType.localFileSystem,
};

describe.each([
  { host: 'desktop', isElectron: true },
  { host: 'web', isElectron: false },
])('where a pull and a push go on $host', ({ isElectron }) => {
  let folder: string;
  let gitdir: string;
  let gitFs: GitFS;

  beforeEach(async () => {
    folder = nodeFs.mkdtempSync(join(tmpdir(), 'remote-targets-'));
    const dir = join(folder, getRepoPath(r));
    gitdir = getGitDirectory(dir, isElectron);
    nodeFs.mkdirSync(dir, { recursive: true });
    const repo = { fs: nodeFs, dir, gitdir };
    await git.init({ ...repo, defaultBranch: 'main' });
    await git.commit({
      ...repo,
      message: 'Start',
      author: { name: 'Ada', email: 'ada@example.com' },
    });
    gitFs = new GitFS(isElectron);
    // The browser keeps projects under the root of its own store, which is the
    // temporary folder here.
    const inFolder = new Proxy(nodeFs.promises, {
      get: (target, method) => {
        const original = Reflect.get(target, method);
        return typeof original === 'function'
          ? async (path: string, ...rest: unknown[]) =>
              original.call(target, join(folder, path), ...rest)
          : original;
      },
    });
    jest
      .spyOn(gitFs, 'getFs')
      .mockReturnValue({ promises: inFolder } as unknown as ReturnType<
        GitFS['getFs']
      >);
    // These calls do what the desktop app does with the project's folder.
    testWindow.fsApi = {
      getGitConfig: (_dir, path) => git.getConfig({ ...repo, path }),
      setGitConfig: (_dir, path, value) =>
        git.setConfig({ ...repo, path, value }),
      gitAddRemote: (_dir, url) =>
        git.addRemote({ ...repo, remote: 'origin', url }),
      listRepoRemotes: () => git.listRemotes(repo),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete testWindow.fsApi;
    nodeFs.rmSync(folder, { recursive: true, force: true });
  });

  const set = (path: string, value: string) =>
    git.setConfig({ fs: nodeFs, gitdir, path, value });

  /** Lets the Git library make its first request and returns the address of it. */
  async function requested(run: 'fetch' | 'pull' | 'push') {
    const urls: string[] = [];
    const http = {
      request: async ({ url }: { url: string }) => {
        urls.push(url);
        throw new Error('No network in this test.');
      },
    };
    await expect(
      git[run]({
        fs: nodeFs,
        gitdir,
        http,
        dir: folder,
        author: { name: 'Ada', email: 'ada@example.com' },
        ...(run !== 'push' && { ref: 'main', singleBranch: true }),
      }),
    ).rejects.toThrow('No network in this test.');
    return urls[0].replace(/\/info\/refs\?.*$/, '');
  }

  const expectTargets = async (targets: { pull: string; push: string }) => {
    expect(await readRemoteTargets(gitFs, r, 'main')).toEqual(targets);
    expect(await requested('pull')).toBe(targets.pull);
    expect(await requested('fetch')).toBe(targets.pull);
    expect(await requested('push')).toBe(targets.push);
  };

  it('finds the only remote', async () => {
    await set('remote.origin.url', first);
    await expectTargets({ pull: first, push: first });
  });

  it('takes origin and not the first remote in the list', async () => {
    await set('remote.backup.url', second);
    await set('remote.origin.url', first);
    await expectTargets({ pull: first, push: first });
  });

  it('follows the address that origin has for a push only', async () => {
    await set('remote.origin.url', first);
    await set('remote.origin.pushurl', second);
    await expectTargets({ pull: first, push: second });
  });

  it.each(['branch.main.pushRemote', 'remote.pushDefault'])(
    'pushes to origin also when %s names another remote',
    async (path) => {
      await set('remote.origin.url', first);
      await set('remote.backup.url', second);
      await set(path, 'backup');
      await expectTargets({ pull: first, push: first });
    },
  );

  it('follows the remote of the branch for a pull only', async () => {
    await set('remote.origin.url', first);
    await set('remote.backup.url', second);
    await set('branch.main.remote', 'backup');
    await expectTargets({ pull: second, push: first });
  });

  it('names the remote that Git keeps when Project settings asks for another', async () => {
    await set('remote.origin.url', first);
    await expect(
      new GitOperations(gitFs).setGitConfig(r, {
        authorName: 'Ada',
        authorEmail: 'ada@example.com',
        remoteRepoUrl: second,
      }),
    ).rejects.toThrow(RemoteChangeError);
    await expectTargets({ pull: first, push: first });
  });

  it('names no address while requests go through a proxy', async () => {
    await set('remote.origin.url', first);
    await set('http.corsProxy', 'https://proxy.example.com');
    expect(await readRemoteTargets(gitFs, r, 'main')).toEqual({});
    expect(await requested('push')).toMatch(/^https:\/\/proxy\.example\.com/);
  });

  it('names no address without a remote', async () => {
    expect(await readRemoteTargets(gitFs, r, 'main')).toEqual({});
  });
});
