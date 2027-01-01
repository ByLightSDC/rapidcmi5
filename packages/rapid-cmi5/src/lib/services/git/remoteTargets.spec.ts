import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { GitFS } from '../storage/fileSystem';
import { fsType, type RepoAccessObject } from '../storage/repository';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath, GitOperations } from './gitOperations';
import { RemoteChangeError } from './gitErrors';
import { withTimeout } from '../storage/withTimeout';
import { readRemoteTarget, type RemoteTarget } from './pullRules';
import { findRemoteTarget, remoteReadTimeout } from './remoteTargets';

const testWindow: { fsApi?: Partial<Window['fsApi']> } = window;
const first = 'https://first.example.com/course.git';
const second = 'https://second.example.com/course.git';
const third = 'https://third.example.com/course.git';
const r: RepoAccessObject = {
  repoName: 'course',
  fileSystemType: fsType.localFileSystem,
};

describe.each([
  { host: 'desktop', isElectron: true },
  { host: 'web', isElectron: false },
])('where a pull and a push go on $host', ({ isElectron }) => {
  const dir = getRepoPath(r);
  const gitdir = getGitDirectory(dir, isElectron);
  let fs: ReturnType<typeof createFsFromVolume>;
  let gitFs: GitFS;

  beforeEach(async () => {
    fs = createFsFromVolume(new Volume());
    fs.mkdirSync(dir, { recursive: true });
    const repo = { fs, dir, gitdir };
    await git.init({ ...repo, defaultBranch: 'main' });
    await git.commit({
      ...repo,
      message: 'Start',
      author: { name: 'Ada', email: 'ada@example.com' },
    });
    gitFs = new GitFS(isElectron);
    gitFs.fs = fs;
    // These calls do what the desktop app does with the project's folder.
    testWindow.fsApi = {
      getGitConfig: (_dir, path) => git.getConfig({ ...repo, path }),
      getRemoteTarget: (_dir, action, branch) =>
        readRemoteTarget({ git, ...repo }, action, branch),
      setGitConfig: (_dir, path, value) =>
        git.setConfig({ ...repo, path, value }),
      gitAddRemote: (_dir, url) =>
        git.addRemote({ ...repo, remote: 'origin', url }),
      listRepoRemotes: () => git.listRemotes(repo),
    };
  });

  afterEach(() => {
    delete testWindow.fsApi;
  });

  /** Finds where both actions go, each with a lookup of its own. */
  const findTargets = async (branch: string | null = 'main') => ({
    pull: await findRemoteTarget(gitFs, r, 'pull', branch),
    push: await findRemoteTarget(gitFs, r, 'push', branch),
  });

  const set = (path: string, value: string) =>
    git.setConfig({ fs, gitdir, path, value });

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
        fs,
        gitdir,
        http,
        dir,
        author: { name: 'Ada', email: 'ada@example.com' },
        ...(run !== 'push' && { ref: 'main', singleBranch: true }),
      }),
    ).rejects.toThrow('No network in this test.');
    return urls[0].replace(/\/info\/refs\?.*$/, '');
  }

  const expectTargets = async (targets: { pull: string; push: string }) => {
    expect(await findTargets()).toEqual({
      pull: { url: targets.pull },
      push: { url: targets.push },
    });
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

  it('names the proxy that requests go through', async () => {
    const proxy = 'https://proxy.example.com';
    await set('remote.origin.url', first);
    await set('remote.origin.pushurl', second);
    await set('http.corsProxy', proxy);
    expect(await findTargets()).toEqual({
      pull: { url: first, proxy },
      push: { url: second, proxy },
    });
    expect(await requested('fetch')).toMatch(`${proxy}/first.example.com`);
    expect(await requested('push')).toMatch(`${proxy}/second.example.com`);
  });

  it('finds where a push goes while no branch is checked out', async () => {
    await set('remote.origin.url', first);
    expect(await findTargets(null)).toEqual({
      pull: { url: first },
      push: { url: first },
    });
  });

  it('sends a pull and a push to what was read, also after a change', async () => {
    await set('remote.origin.url', first);
    const { pull, push } = await findTargets();
    if (!pull || !push) throw new Error('No remote was found.');
    await set('remote.origin.url', second);
    await set('remote.origin.pushurl', second);
    await set('http.corsProxy', 'https://proxy.example.com');

    const urls: string[] = [];
    const request = async ({ url }: { url: string }): Promise<never> => {
      urls.push(url);
      throw new Error('No network in this test.');
    };
    // The desktop app does the transfer in its other process, with what the
    // window hands over.
    const fromWindow: RemoteTarget[] = [];
    const handOver = async (target: RemoteTarget): Promise<never> => {
      fromWindow.push(target);
      return request({ url: target.url });
    };
    Object.assign(testWindow.fsApi ?? {}, {
      fetchIncoming: (
        _d: string,
        _b: string,
        _u: string,
        _p: string,
        to: RemoteTarget,
      ) => handOver(to),
      pushRepo: (_d: string, _u: string, _p: string, to: RemoteTarget) =>
        handOver(to),
    });
    const operations = new GitOperations(gitFs, { request });
    const pulled = operations.gitPull(r, 'main', 'ada', 'made-up', false, pull);
    if (isElectron)
      await expect(pulled).rejects.toThrow('No network in this test.');
    else await expect(pulled).resolves.toEqual({ status: 'unreachable' });
    await expect(
      operations.gitPush(r, 'ada', 'made-up', false, push),
    ).rejects.toThrow(
      isElectron ? 'No network in this test.' : "Couldn't confirm the push.",
    );

    expect(urls.map((url) => url.replace(/\/info\/refs\?.*$/, ''))).toEqual([
      first,
      first,
    ]);
    expect(fromWindow).toEqual(isElectron ? [pull, push] : []);
  });

  it.each([450, 2_100])(
    'reads the settings once when each read takes %i ms',
    async (delay) => {
      const proxy = 'https://proxy.example.com';
      await set('remote.origin.url', first);
      await set('remote.origin.pushurl', second);
      await set('remote.upstream.url', third);
      await set('branch.main.remote', 'upstream');
      await set('http.corsProxy', proxy);
      let reads = 0;
      const { readFile } = fs.promises;
      jest
        .spyOn(fs.promises, 'readFile')
        .mockImplementation(async (path, ...rest) => {
          if (String(path).endsWith('/config')) {
            reads++;
            await new Promise((resolve) => setTimeout(resolve, delay));
          }
          return readFile(path, ...rest);
        });

      for (const [action, url] of [
        ['pull', third],
        ['push', second],
      ] as const) {
        reads = 0;
        expect(
          await withTimeout(
            'reading the remote',
            findRemoteTarget(gitFs, r, action, 'main'),
            remoteReadTimeout,
          ),
        ).toEqual({ url, proxy });
        expect(reads).toBe(1);
      }
    },
    15_000,
  );

  it('names no address without a remote', async () => {
    expect(await findTargets()).toEqual({ pull: undefined, push: undefined });
  });
});
