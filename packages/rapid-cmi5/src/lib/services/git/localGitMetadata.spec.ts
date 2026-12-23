import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { File } from 'node:buffer';
import { Volume, createFsFromVolume } from 'memfs';
import JSZip from 'jszip';
import * as git from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import { fsType, RepoAccessObject } from '../storage/repository';
import { GitFS } from '../storage/fileSystem';
import { getRepoPath, GitOperations } from './gitOperations';
import { StepTimeoutError } from '../storage/withTimeout';
import { StorageHeldError, writerLockName } from '../storage/writerLock';
import {
  getGitDirectory,
  getFailedMergePath,
  getLocalGitDirectory,
  GIT_MIGRATION_MARKER,
  RAPID_GIT_CONFIG,
  prepareLocalGitDirectory,
} from './gitMetadata';

const testWindow: {
  fsApi?: Partial<Window['fsApi']>;
  showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
} = window;

describe('Local Git metadata', () => {
  const r: RepoAccessObject = {
    repoName: 'course',
    fileSystemType: fsType.localFileSystem,
  };
  const dir = getRepoPath(r);
  const gitdir = getGitDirectory(dir);
  const author = { name: 'Course Author', email: 'author@example.com' };
  let fs: ReturnType<typeof createFsFromVolume>;
  let volume: InstanceType<typeof Volume>;
  let instance: GitFS;
  let ops: GitOperations;
  let blockedWrites: string[];

  beforeEach(() => {
    volume = new Volume();
    fs = createFsFromVolume(volume);
    blockedWrites = [];
    const promises = new Proxy(fs.promises, {
      get(target, method) {
        const original = Reflect.get(target, method);
        if (typeof original !== 'function') return original;
        return (...args: unknown[]) => {
          if (
            ['writeFile', 'mkdir', 'unlink', 'rm', 'rmdir', 'rename'].includes(
              String(method),
            )
          ) {
            const paths =
              method === 'rename' ? args.slice(0, 2) : args.slice(0, 1);
            for (const path of paths) {
              if (typeof path === 'string') rejectProtectedWrite(path);
            }
          }
          return Reflect.apply(original, target, args);
        };
      },
    });
    instance = new GitFS();
    instance.fs = new Proxy(fs, {
      get(target, property) {
        return property === 'promises'
          ? promises
          : Reflect.get(target, property);
      },
    });
    ops = new GitOperations(instance);
  });

  afterEach(async () => {
    await instance.closeStore('picked-folders');
    expect(blockedWrites).toEqual([]);
  });

  function rejectProtectedWrite(path: string) {
    if (/\/localFileSystem\/.*\/\.git(\/|$)/.test(path)) {
      blockedWrites.push(path);
      throw Object.assign(new Error(`Chrome blocks writing ${path}`), {
        code: 'EACCES',
      });
    }
  }

  async function commitFile(content = 'Initial course', repo = r) {
    await instance.createFile(repo, 'lesson.md', content);
    await ops.gitStageFile(repo, 'lesson.md');
    await ops.gitCommit(repo, content, author.email, author.name);
  }

  // File System Access handles backed by a separate volume allow us to exercise
  // migration without granting browser permissions or touching a user's files.
  function handle(
    path: string,
    onFileClose?: (filepath: string) => Promise<void>,
  ): FileSystemDirectoryHandle {
    return {
      kind: 'directory',
      name: path.split('/').pop(),
      async getDirectoryHandle(name: string, options?: { create?: boolean }) {
        const child = `${path}/${name}`;
        if (options?.create) {
          rejectProtectedWrite(child);
          await fs.promises.mkdir(child, { recursive: true });
        }
        try {
          if (!(await fs.promises.stat(child)).isDirectory()) {
            throw new DOMException('Not a directory', 'TypeMismatchError');
          }
        } catch (error) {
          if ((error as { code?: string }).code === 'ENOENT') {
            throw new DOMException('Not found', 'NotFoundError');
          }
          throw error;
        }
        return handle(child, onFileClose);
      },
      async getFileHandle(name: string, options?: { create?: boolean }) {
        const child = `${path}/${name}`;
        if (options?.create) rejectProtectedWrite(child);
        if (!fs.existsSync(child)) {
          if (!options?.create)
            throw new DOMException('Not found', 'NotFoundError');
          await fs.promises.writeFile(child, '');
        }
        return {
          kind: 'file',
          name,
          getFile: async () =>
            new File([(await fs.promises.readFile(child)) as Buffer], name),
          createWritable: async () => {
            rejectProtectedWrite(child);
            return {
              write: async (file: File | string) =>
                fs.promises.writeFile(
                  child,
                  typeof file === 'string'
                    ? file
                    : Buffer.from(await file.arrayBuffer()),
                ),
              close: async () => onFileClose?.(child),
              abort: async () => undefined,
            };
          },
        };
      },
      async removeEntry(name: string, options?: { recursive?: boolean }) {
        await fs.promises.rm(`${path}/${name}`, options);
      },
      async *values() {
        for (const name of await fs.promises.readdir(path)) {
          const parent = handle(path, onFileClose);
          yield (await fs.promises.stat(`${path}/${name}`)).isDirectory()
            ? await parent.getDirectoryHandle(name.toString())
            : await parent.getFileHandle(name.toString());
        }
      },
    } as unknown as FileSystemDirectoryHandle;
  }

  it('persists browser metadata across reopening without creating .git', async () => {
    await ops.initGitRepo(r);
    await ops.setGitConfig(r, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: 'https://example.com/course.git',
    });
    await commitFile();
    await instance.updateFile(r, 'lesson.md', 'Staged edit');
    await ops.gitStageFile(r, 'lesson.md');

    const reopened = new GitOperations(instance);
    expect(await reopened.getCurrentGitBranch(r)).toBe('main');
    expect(await reopened.getGitConfig(r)).toEqual({
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: 'https://example.com/course.git',
    });
    expect(await reopened.gitCommits(r)).toHaveLength(1);
    expect(await reopened.gitRepoStatus(r)).toEqual([
      { name: 'lesson.md', status: 'staged' },
    ]);
    expect(await instance.dirExists(`${dir}/.rapid-git`)).toBe(true);
    expect(await instance.fileExists(r, '.rapid-git/index')).toBe(true);
    expect(await instance.fileExists(r, '.rapid-git/config')).toBe(true);
    expect(await instance.dirExists(`${dir}/.git`)).toBe(false);
    expect(getFailedMergePath()).toBe('.rapid-git/failedMerge.txt');
    expect((await git.log({ fs, dir, gitdir }))[0].oid).toBe(
      (await reopened.gitCommits(r))[0].oid,
    );
  });

  it('excludes metadata from status, recursive staging, trees and exports', async () => {
    await ops.initGitRepo(r);
    await instance.createFile(r, 'lesson.md', 'Lesson');
    await instance.createFile(r, '.gitignore', '!.*\n');
    await ops.gitStageFile(r, '.');
    expect(await git.listFiles({ fs, dir, gitdir })).toEqual([
      '.gitignore',
      'lesson.md',
    ]);
    await ops.gitStageFile(r, '.git/config');
    expect(await git.listFiles({ fs, dir, gitdir })).toEqual([
      '.gitignore',
      'lesson.md',
    ]);
    expect((await ops.gitRepoStatus(r)).map((file) => file.name)).toEqual([
      '.gitignore',
      'lesson.md',
    ]);
    expect(
      (await instance.getFolderStructure(dir, '')).map((node) => node.name),
    ).toEqual(['.gitignore', 'lesson.md']);
    expect(
      (await instance.getFolderStructureWithMtime(dir, '')).map(
        (node) => node.name,
      ),
    ).toEqual(['.gitignore', 'lesson.md']);
    const zip = await instance.generateRepoZip(r);
    expect(Object.keys(zip.files)).toEqual([
      'course/',
      'course/.gitignore',
      'course/lesson.md',
    ]);
  });

  it('uses browser metadata for stash, diff, unstage, revert and branch reset', async () => {
    await ops.initGitRepo(r);
    await ops.setGitConfig(r, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: '',
    });
    await commitFile();
    await instance.updateFile(r, 'lesson.md', 'Changed');
    expect(await ops.handleGetFileDiff(r, 'lesson.md')).toEqual({
      oldFile: 'Initial course',
      newFile: 'Changed',
    });
    await ops.gitStageFile(r, 'lesson.md');
    await ops.gitUnStageFile(r, 'lesson.md');
    await ops.gitStash(r);
    expect(await ops.gitListStash(r)).toHaveLength(1);
    await ops.gitStashPop(r);
    expect((await instance.getFileContent(r, 'lesson.md'))?.content).toBe(
      'Changed',
    );
    await ops.revertFileToHEAD(r, 'lesson.md');
    expect((await instance.getFileContent(r, 'lesson.md'))?.content).toBe(
      'Initial course',
    );
    const [initial] = await ops.gitCommits(r);
    await commitFile('Second commit');
    await ops.resetBranch(r, 'main', initial.oid);
    expect(await ops.getAllGitBranches(r)).toEqual(['main']);
    expect((await ops.gitCommits(r))[0].oid).toBe(initial.oid);
    expect((await instance.getFileContent(r, 'lesson.md'))?.content).toBe(
      'Initial course',
    );
  });

  it('copies desktop history and staging once without modifying desktop metadata', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    await git.addRemote({
      fs,
      dir,
      remote: 'origin',
      url: 'https://example.com/course.git',
    });
    await git.setConfig({
      fs,
      dir,
      path: 'http.corsProxy',
      value: 'https://proxy.example.com/git',
    });
    await instance.createFile(r, 'lesson.md', 'Legacy staged file');
    await git.add({ fs, dir, filepath: 'lesson.md' });
    await git.commit({ fs, dir, author, message: 'Desktop commit' });
    await instance.updateFile(r, 'lesson.md', 'Staged edit');
    await git.add({ fs, dir, filepath: 'lesson.md' });
    const originalIndex = await fs.promises.readFile(`${dir}/.git/index`);
    const originalConfig = await fs.promises.readFile(`${dir}/.git/config`);
    await prepareLocalGitDirectory(handle(dir));
    expect(await fs.promises.readFile(`${gitdir}/config`)).toEqual(
      originalConfig,
    );
    expect(
      await git.getConfig({
        fs: instance.getFs(),
        dir,
        gitdir,
        path: 'http.corsProxy',
      }),
    ).toBe('https://proxy.example.com/git');
    expect(await fs.promises.readFile(`${gitdir}/index`)).toEqual(
      originalIndex,
    );
    expect(await fs.promises.readFile(`${dir}/.git/index`)).toEqual(
      originalIndex,
    );
    await ops.gitCommit(r, 'Migrated commit', author.email, author.name);
    await prepareLocalGitDirectory(handle(dir));
    expect(await ops.gitCommits(r)).toHaveLength(2);
    expect(await git.log({ fs, dir })).toHaveLength(1);
    expect(await fs.promises.readFile(`${gitdir}/config`)).toEqual(
      originalConfig,
    );
  });

  it('keeps browser config on reopening and reads recent-project remotes from it', async () => {
    await git.init({ fs, dir });
    await git.addRemote({
      fs,
      dir,
      remote: 'origin',
      url: 'https://example.com/original.git',
    });
    expect(await instance.getGitRemoteUrl(handle(dir))).toBe(
      'https://example.com/original.git',
    );
    await prepareLocalGitDirectory(handle(dir));
    await git.setConfig({
      fs: instance.getFs(),
      dir,
      gitdir,
      path: 'remote.origin.url',
      value: 'https://example.com/current.git',
    });
    await prepareLocalGitDirectory(handle(dir));
    expect(await instance.getGitRemoteUrl(handle(dir))).toBe(
      'https://example.com/current.git',
    );
    expect(await git.getConfig({ fs, dir, path: 'remote.origin.url' })).toBe(
      'https://example.com/original.git',
    );
  });

  it('preserves local exclusions and keeps migrated metadata out of desktop staging', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    await fs.promises.mkdir(`${dir}/.git/info`, { recursive: true });
    await fs.promises.writeFile(`${dir}/.git/info/exclude`, 'private.env\n');
    await instance.createFile(r, 'private.env', 'TOKEN=example');
    await instance.createFile(r, 'lesson.md', 'Lesson');
    // Existing project ignore rules must remain unchanged.
    await instance.createFile(r, '.gitignore', '!.*\n');
    await prepareLocalGitDirectory(handle(dir));

    expect(await fs.promises.readFile(`${gitdir}/info/exclude`, 'utf8')).toBe(
      'private.env\n',
    );
    await ops.gitStageFile(r, '.');
    expect(await git.listFiles({ fs, dir, gitdir })).toEqual([
      '.gitignore',
      'lesson.md',
    ]);
    // Use the unwrapped filesystem, just like the desktop Git backend.
    await git.add({ fs, dir, filepath: '.' });
    expect(await git.listFiles({ fs, dir })).toEqual([
      '.gitignore',
      'lesson.md',
    ]);
    expect(await fs.promises.readFile(`${dir}/.gitignore`, 'utf8')).toBe(
      '!.*\n',
    );
  });

  it.each([fsType.localFileSystem, fsType.inBrowser])(
    'prefers rapid-config over a retained desktop config when importing into %s',
    async (fileSystemType) => {
      const repo = { ...r, fileSystemType };
      const zip = new JSZip();
      zip.file('course/.git/HEAD', 'ref: refs/heads/main\n');
      zip.file(
        'course/.git/config',
        '[remote "origin"]\nurl = https://example.com/stale.git\n',
      );
      zip.file(
        `course/.git/${RAPID_GIT_CONFIG}`,
        '[remote "origin"]\nurl = https://example.com/current.git\n',
      );
      await instance.importGitRepoZip(zip, repo);
      expect(await ops.listRepoRemotes(repo)).toEqual([
        { remote: 'origin', url: 'https://example.com/current.git' },
      ]);
    },
  );

  it.each([fsType.localFileSystem, fsType.inBrowser])(
    'imports conventional Git archives into %s',
    async (fileSystemType) => {
      const repo = { ...r, fileSystemType };
      const repoPath = getRepoPath(repo);
      const zip = new JSZip();
      zip.file('course/.git/HEAD', 'ref: refs/heads/main\n');
      zip.file('course/.git/config', '[core]\nrepositoryformatversion = 0\n');
      zip.file('course/.git/hooks/pre-commit', 'unused hook');
      zip.file('course/.git/modules/sub/config', 'unused submodule');
      zip.file('course/lesson.md', 'Imported lesson');
      await instance.importGitRepoZip(zip, repo);
      expect(fs.existsSync(`${repoPath}/.rapid-git/HEAD`)).toBe(true);
      expect(fs.existsSync(`${repoPath}/.rapid-git/config`)).toBe(true);
      expect(
        await fs.promises.readFile(`${repoPath}/.rapid-git/.gitignore`, 'utf8'),
      ).toBe('*\n');
      expect(fs.existsSync(`${repoPath}/.git`)).toBe(false);
      expect(await ops.getCurrentGitBranch(repo)).toBe('main');
    },
  );

  it('produces commits readable by native Git without a desktop config', async () => {
    await ops.initGitRepo(r);
    await commitFile();
    const fixture = mkdtempSync(`${tmpdir()}/rapidcmi5-native-`);
    try {
      const entries = volume.toJSON();
      for (const [filepath, content] of Object.entries(entries)) {
        if (!filepath.startsWith(`${dir}/`) || content === null) continue;
        const destination = `${fixture}/${filepath.slice(dir.length + 1)}`;
        mkdirSync(dirname(destination), { recursive: true });
        // Read binary Git objects from the volume rather than the JSON string.
        writeFileSync(destination, fs.readFileSync(filepath) as Buffer);
      }
      const native = (...args: string[]) =>
        execFileSync('git', ['-C', fixture, '--git-dir=.rapid-git', ...args], {
          encoding: 'utf8',
        }).trim();
      expect(native('log', '-1', '--format=%H')).toBe(
        (await ops.gitCommits(r))[0].oid,
      );
      expect(native('diff', '--name-only', 'HEAD')).toBe('');
      expect(native('show', 'HEAD:lesson.md')).toBe('Initial course');
      // A conventional desktop repo in the same folder must not stage the
      // browser's metadata, including its self-ignoring .gitignore file.
      execFileSync('git', ['-C', fixture, 'init'], { stdio: 'pipe' });
      execFileSync('git', ['-C', fixture, 'add', '--all']);
      expect(
        execFileSync('git', ['-C', fixture, 'ls-files'], {
          encoding: 'utf8',
        }).trim(),
      ).toBe('lesson.md');
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('keeps desktop initialization on the native .git flow', async () => {
    const gitInitRepo = jest.fn().mockResolvedValue(undefined);
    const previous = window.fsApi;
    testWindow.fsApi = { gitInitRepo };
    try {
      const desktop = new GitFS(true);
      await new GitOperations(desktop).initGitRepo(r);
      expect(gitInitRepo).toHaveBeenCalledWith(dir, 'main');
      expect(getGitDirectory(dir, true)).toBe(`${dir}/.git`);
      expect(getFailedMergePath(true)).toBe('.git/failedMerge.txt');
    } finally {
      testWindow.fsApi = previous;
    }
  });

  it.each([false, true])(
    'imports browser metadata for desktop=%s',
    async (isElectron) => {
      // Use the memory filesystem to inspect import paths without native IPC.
      instance.isElectron = isElectron;
      if (isElectron) instance.fs = fs;
      const zip = new JSZip();
      zip.file('course/.rapid-git/HEAD', 'ref: refs/heads/main\n');
      zip.file(
        'course/.rapid-git/config',
        '[core]\nrepositoryformatversion = 0\n',
      );
      zip.file('course/lesson.md', 'Lesson');
      await instance.importGitRepoZip(zip, r);
      expect(fs.existsSync(`${getGitDirectory(dir, isElectron)}/HEAD`)).toBe(
        true,
      );
      expect(fs.existsSync(`${getGitDirectory(dir, isElectron)}/config`)).toBe(
        true,
      );
      expect(fs.existsSync(getGitDirectory(dir, !isElectron))).toBe(false);
    },
  );

  it('cleans up failed migration and retries without modifying .git', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    const original = await fs.promises.readFile(`${dir}/.git/config`);
    const parent = handle(dir);
    const getDirectoryHandle = parent.getDirectoryHandle.bind(parent);
    jest
      .spyOn(parent, 'getDirectoryHandle')
      .mockImplementation(async (name, options) => {
        const result = await getDirectoryHandle(name, options);
        if (name === '.rapid-git') {
          jest
            .spyOn(result, 'getFileHandle')
            .mockRejectedValueOnce(new Error('Disk full'));
        }
        return result;
      });
    await expect(prepareLocalGitDirectory(parent)).rejects.toThrow('Disk full');
    expect(fs.existsSync(`${dir}/.rapid-git`)).toBe(false);
    expect(await fs.promises.readFile(`${dir}/.git/config`)).toEqual(original);
    await prepareLocalGitDirectory(handle(dir));
    expect(await ops.getCurrentGitBranch(r)).toBe('main');
  });

  it.each([false, true])(
    'restarts an interrupted migration with HEAD/config copied=%s',
    async (hasHeadAndConfig) => {
      await git.init({ fs, dir, defaultBranch: 'main' });
      await instance.createFile(r, 'lesson.md', 'Original lesson');
      await git.add({ fs, dir, filepath: 'lesson.md' });
      const oid = await git.commit({ fs, dir, author, message: 'Original' });
      const originalConfig = await fs.promises.readFile(`${dir}/.git/config`);
      await fs.promises.mkdir(`${gitdir}/objects`, { recursive: true });
      await fs.promises.writeFile(`${gitdir}/${GIT_MIGRATION_MARKER}`, '');
      await fs.promises.writeFile(
        `${gitdir}/objects/partial-copy`,
        'incomplete',
      );
      if (hasHeadAndConfig) {
        await fs.promises.writeFile(
          `${gitdir}/HEAD`,
          'ref: refs/heads/wrong\n',
        );
        await fs.promises.writeFile(`${gitdir}/config`, '[core]\n');
      }

      // Selecting the original source also keeps the migration warning visible.
      expect((await getLocalGitDirectory(handle(dir)))?.name).toBe('.git');
      await prepareLocalGitDirectory(handle(dir));

      expect((await ops.gitCommits(r))[0].oid).toBe(oid);
      expect(fs.existsSync(`${gitdir}/objects/partial-copy`)).toBe(false);
      expect(fs.existsSync(`${gitdir}/${GIT_MIGRATION_MARKER}`)).toBe(false);
      expect(await fs.promises.readFile(`${dir}/.git/config`)).toEqual(
        originalConfig,
      );
      expect((await getLocalGitDirectory(handle(dir)))?.name).toBe(
        '.rapid-git',
      );
    },
  );

  it('keeps the migration marker until the last file has finished copying', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    let finishClose!: () => void;
    const closeAllowed = new Promise<void>((resolve) => {
      finishClose = resolve;
    });
    let notifyClosing!: () => void;
    const headClosing = new Promise<void>((resolve) => {
      notifyClosing = resolve;
    });
    const parent = handle(dir, async (filepath) => {
      if (filepath === `${gitdir}/HEAD`) {
        notifyClosing();
        await closeAllowed;
      }
    });

    const migration = prepareLocalGitDirectory(parent);
    try {
      // Surface migration failures rather than waiting indefinitely for close().
      await Promise.race([headClosing, migration]);
      expect(fs.existsSync(`${gitdir}/${GIT_MIGRATION_MARKER}`)).toBe(true);
    } finally {
      finishClose();
      await migration;
    }
    expect(fs.existsSync(`${gitdir}/${GIT_MIGRATION_MARKER}`)).toBe(false);
  });

  it('preserves an incomplete migration when the original source is unavailable', async () => {
    await fs.promises.mkdir(gitdir, { recursive: true });
    await fs.promises.writeFile(`${gitdir}/${GIT_MIGRATION_MARKER}`, '');
    await fs.promises.writeFile(`${gitdir}/index`, 'partial index');

    await expect(prepareLocalGitDirectory(handle(dir))).rejects.toThrow(
      'Git migration is incomplete. Restore the original .git directory to retry the migration.',
    );
    expect(await fs.promises.readFile(`${gitdir}/index`, 'utf8')).toBe(
      'partial index',
    );
    expect(fs.existsSync(`${gitdir}/${GIT_MIGRATION_MARKER}`)).toBe(true);
  });

  it('lets a progressing migration run longer than the idle timeout', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'performance'],
    });
    let elapsed = 0;
    const parent = handle(dir, async () => {
      elapsed += 10_000;
      await jest.advanceTimersByTimeAsync(10_000);
    });
    try {
      await prepareLocalGitDirectory(parent);
      expect(elapsed).toBeGreaterThan(15_000);
      expect(fs.existsSync(`${gitdir}/${GIT_MIGRATION_MARKER}`)).toBe(false);
      expect(await ops.getCurrentGitBranch(r)).toBe('main');
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks for no folder and writes nothing while another tab has one open', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    let close!: () => void;
    const closed = new Promise<void>((resolve) => {
      close = resolve;
    });
    const otherTab = navigator.locks.request(
      writerLockName('picked-folders'),
      () => closed,
    );
    const originalPicker = testWindow.showDirectoryPicker;
    const picker = jest.fn().mockResolvedValue(handle(dir));
    testWindow.showDirectoryPicker = picker;
    jest.spyOn(instance, 'setDirHandle').mockResolvedValue(undefined);
    jest.spyOn(instance, 'openLocalDirectory').mockResolvedValue(undefined);
    const files = volume.toJSON();
    try {
      await expect(instance.openLocalRepo()).rejects.toBeInstanceOf(
        StorageHeldError,
      );
      await expect(
        instance.createRepoInDir('course', jest.fn()),
      ).rejects.toBeInstanceOf(StorageHeldError);
      expect(picker).not.toHaveBeenCalled();
      expect(instance.setDirHandle).not.toHaveBeenCalled();
      expect(volume.toJSON()).toEqual(files);

      close();
      await otherTab;
      await expect(instance.openLocalRepo()).resolves.toBe('course');
      expect(await ops.getCurrentGitBranch(r)).toBe('main');
    } finally {
      close();
      testWindow.showDirectoryPicker = originalPicker;
      await instance.closeStore('picked-folders');
    }
  });

  it('gives the folder lock back when the author cancels the picker', async () => {
    const originalPicker = testWindow.showDirectoryPicker;
    testWindow.showDirectoryPicker = jest
      .fn()
      .mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
    try {
      await expect(instance.openLocalRepo()).rejects.toMatchObject({
        name: 'AbortError',
      });
      await instance.closeStore('picked-folders');
      expect((await navigator.locks.query()).held).toEqual([]);
    } finally {
      testWindow.showDirectoryPicker = originalPicker;
    }
  });

  it('keeps the folder lock after an idle timeout until the copy settles', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    let finishClose!: () => void;
    const closeAllowed = new Promise<void>((resolve) => {
      finishClose = resolve;
    });
    let notifyClosing!: () => void;
    const headClosing = new Promise<void>((resolve) => {
      notifyClosing = resolve;
    });
    const originalPicker = testWindow.showDirectoryPicker;
    testWindow.showDirectoryPicker = jest.fn().mockResolvedValue(
      handle(dir, async (filepath) => {
        if (filepath !== `${gitdir}/HEAD`) return;
        notifyClosing();
        await closeAllowed;
      }),
    );
    const heldLocks = async () => (await navigator.locks.query()).held;
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'performance'],
    });
    try {
      const timedOut = expect(instance.openLocalRepo()).rejects.toBeInstanceOf(
        StepTimeoutError,
      );
      await headClosing;
      await jest.advanceTimersByTimeAsync(15_000);
      await timedOut;
      expect(await heldLocks()).toHaveLength(1);

      const closed = instance.closeStore('picked-folders');
      finishClose();
      await closed;
      expect(await heldLocks()).toEqual([]);
    } finally {
      finishClose();
      jest.useRealTimers();
      testWindow.showDirectoryPicker = originalPicker;
    }
  });

  it('queues retries after an idle timeout until the original copy settles', async () => {
    await git.init({ fs, dir, defaultBranch: 'main' });
    let finishClose!: () => void;
    const closeAllowed = new Promise<void>((resolve) => {
      finishClose = resolve;
    });
    let notifyClosing!: () => void;
    const headClosing = new Promise<void>((resolve) => {
      notifyClosing = resolve;
    });
    const parent = handle(dir, async (filepath) => {
      if (filepath === `${gitdir}/HEAD`) {
        notifyClosing();
        await closeAllowed;
      }
    });
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'performance'],
    });
    let retry: Promise<void> | undefined;
    try {
      const migration = prepareLocalGitDirectory(parent);
      const timedOut =
        expect(migration).rejects.toBeInstanceOf(StepTimeoutError);
      await headClosing;
      await jest.advanceTimersByTimeAsync(15_000);
      await timedOut;

      // Re-picking the same folder returns another handle object.
      const retryParent = handle(dir);
      const removeEntry = jest.spyOn(retryParent, 'removeEntry');
      retry = prepareLocalGitDirectory(retryParent);
      await Promise.resolve();
      expect(removeEntry).not.toHaveBeenCalled();
      expect(fs.existsSync(`${gitdir}/${GIT_MIGRATION_MARKER}`)).toBe(true);
      finishClose();
      await retry;
      expect(removeEntry).not.toHaveBeenCalled();
      expect(await ops.getCurrentGitBranch(r)).toBe('main');
      expect(fs.existsSync(`${gitdir}/${GIT_MIGRATION_MARKER}`)).toBe(false);
    } finally {
      finishClose();
      await retry;
      jest.useRealTimers();
    }
  });

  it('migrates existing internal browser repositories once', async () => {
    const repo = { ...r, fileSystemType: fsType.inBrowser };
    const repoPath = getRepoPath(repo);
    await git.init({ fs, dir: repoPath, defaultBranch: 'main' });
    await instance.createFile(repo, 'lesson.md', 'Stored lesson');
    await git.add({ fs, dir: repoPath, filepath: 'lesson.md' });
    await git.commit({ fs, dir: repoPath, author, message: 'Stored commit' });
    await instance.migrateBrowserStorage();
    expect(await ops.getCurrentGitBranch(repo)).toBe('main');
    expect(
      await fs.promises.readFile(`${repoPath}/.rapid-git/.gitignore`, 'utf8'),
    ).toBe('*\n');
    expect(await ops.gitCommits(repo)).toHaveLength(1);
    expect(fs.existsSync(`${repoPath}/.git`)).toBe(false);
    await instance.migrateBrowserStorage();
    expect(await ops.gitCommits(repo)).toHaveLength(1);
  });

  it.each([false, true])(
    'keeps archive histories separate for desktop=%s',
    async (isElectron) => {
      instance.isElectron = isElectron;
      if (isElectron) instance.fs = fs;
      const zip = new JSZip();
      zip.file('course/.rapid-git/HEAD', 'ref: refs/heads/browser\n');
      zip.file(
        'course/.rapid-git/config',
        '[core]\nrepositoryformatversion = 0\n',
      );
      zip.file('course/.git/HEAD', 'ref: refs/heads/desktop\n');
      zip.file('course/.git/config', '[core]\nrepositoryformatversion = 0\n');
      await instance.importGitRepoZip(zip, r);
      const head = await fs.promises.readFile(
        `${getGitDirectory(dir, isElectron)}/HEAD`,
        'utf8',
      );
      expect(head).toBe(
        `ref: refs/heads/${isElectron ? 'desktop' : 'browser'}\n`,
      );
    },
  );

  it.each([false, true])(
    'warns before browser migration, proceed=%s',
    async (proceed) => {
      await git.init({ fs, dir, defaultBranch: 'main' });
      const parent = handle(dir);
      const originalPicker = testWindow.showDirectoryPicker;
      testWindow.showDirectoryPicker = jest.fn().mockResolvedValue(parent);
      jest.spyOn(instance, 'setDirHandle').mockResolvedValue(undefined);
      jest.spyOn(instance, 'openLocalDirectory').mockResolvedValue(undefined);
      const warning = jest.fn(async () => {
        expect(fs.existsSync(`${dir}/.rapid-git`)).toBe(false);
        return proceed;
      });
      try {
        const result = instance.openLocalRepo(undefined, warning);
        if (proceed) {
          await expect(result).resolves.toBe('course');
          expect(fs.existsSync(`${dir}/.rapid-git/HEAD`)).toBe(true);
          expect(instance.openLocalDirectory).toHaveBeenCalledWith(parent);
        } else {
          await expect(result).rejects.toMatchObject({ name: 'AbortError' });
          expect(fs.existsSync(`${dir}/.rapid-git`)).toBe(false);
          expect(instance.setDirHandle).not.toHaveBeenCalled();
          expect(instance.openLocalDirectory).not.toHaveBeenCalled();
        }
        expect(warning).toHaveBeenCalledWith('browser');
        expect(fs.existsSync(`${dir}/.git/HEAD`)).toBe(true);
      } finally {
        testWindow.showDirectoryPicker = originalPicker;
      }
    },
  );

  it('reopens current browser projects without a migration warning', async () => {
    await ops.initGitRepo(r);
    // Reopening also protects projects created before the ignore fix.
    await fs.promises.unlink(`${gitdir}/.gitignore`);
    const originalPicker = testWindow.showDirectoryPicker;
    testWindow.showDirectoryPicker = jest.fn().mockResolvedValue(handle(dir));
    jest.spyOn(instance, 'setDirHandle').mockResolvedValue(undefined);
    jest.spyOn(instance, 'openLocalDirectory').mockResolvedValue(undefined);
    const warning = jest.fn();
    try {
      await instance.openLocalRepo(undefined, warning);
      expect(warning).not.toHaveBeenCalled();
      expect(await fs.promises.readFile(`${gitdir}/.gitignore`, 'utf8')).toBe(
        '*\n',
      );
    } finally {
      testWindow.showDirectoryPicker = originalPicker;
    }
  });

  it('writes nothing when it reopens a project that is up to date', async () => {
    await ops.initGitRepo(r);
    const parent = handle(dir);
    await prepareLocalGitDirectory(parent);
    const writes = ['writeFile', 'mkdir', 'rm', 'unlink'] as const;
    const spies = writes.map((method) => jest.spyOn(fs.promises, method));

    await prepareLocalGitDirectory(parent);

    expect(spies.flatMap((spy) => spy.mock.calls)).toEqual([]);
  });

  it.each([undefined, 'course'])(
    'blocks browser-only desktop opens from picker/recents: %s',
    async (id) => {
      await ops.initGitRepo(r);
      instance.isElectron = true;
      const previous = window.fsApi;
      const addRecentProject = jest.fn();
      testWindow.fsApi = {
        chooseProject: jest.fn().mockResolvedValue('course'),
        addRecentProject,
      };
      const warning = jest.fn().mockResolvedValue(false);
      try {
        await expect(instance.openLocalRepo(id, warning)).rejects.toMatchObject(
          { name: 'AbortError' },
        );
        expect(warning).toHaveBeenCalledWith('desktop');
        expect(addRecentProject).not.toHaveBeenCalled();
        expect(fs.existsSync(`${dir}/.git`)).toBe(false);
        expect(fs.existsSync(`${dir}/.rapid-git/HEAD`)).toBe(true);
      } finally {
        testWindow.fsApi = previous;
      }
    },
  );

  it('opens desktop .git projects without warning even when .rapid-git also exists', async () => {
    await ops.initGitRepo(r);
    await git.init({ fs, dir, defaultBranch: 'main' });
    instance.isElectron = true;
    const previous = window.fsApi;
    const addRecentProject = jest.fn();
    testWindow.fsApi = { addRecentProject };
    const warning = jest.fn();
    try {
      await expect(instance.openLocalRepo('course', warning)).resolves.toBe(
        'course',
      );
      expect(warning).not.toHaveBeenCalled();
      expect(addRecentProject).toHaveBeenCalledWith('course');
    } finally {
      testWindow.fsApi = previous;
    }
  });

  it('retains the original clone error if cleanup also fails', async () => {
    const error = new Error('Original clone failure');
    const request = jest.fn().mockRejectedValue(error);
    ops = new GitOperations(instance, { request });
    jest
      .spyOn(instance, 'deleteRepo')
      .mockRejectedValue(new Error('Cleanup failure'));
    await expect(
      ops.cloneRepo(
        'course',
        fsType.localFileSystem,
        'https://example.com/course.git',
        'main',
        '',
        '',
        false,
      ),
    ).rejects.toBe(error);
  });

  it.each([fsType.localFileSystem, fsType.inBrowser])(
    'authenticates clone, push and pull after a 401 challenge with %s metadata',
    async (fileSystemType) => {
      const repo = { ...r, fileSystemType };
      const repoPath = getRepoPath(repo);
      const credentials = {
        username: 'fixture-user',
        password: 'fixture-token',
      };
      const expectedAuthorization = `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`).toString('base64')}`;
      let challenges = 0;
      const fixture = mkdtempSync(`${tmpdir()}/rapidcmi5-git-`);
      const nativeGit = (...args: string[]) =>
        execFileSync('git', ['-C', fixture, ...args], {
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      const request: typeof http.request = async ({
        url,
        method,
        body,
        headers = {},
      }): Promise<Awaited<ReturnType<typeof http.request>>> => {
        if (
          (headers['Authorization'] ?? headers['authorization']) !==
          expectedAuthorization
        ) {
          challenges++;
          return {
            url,
            statusCode: 401,
            statusMessage: 'Unauthorized',
            headers: { 'www-authenticate': 'Basic realm="GitLab"' },
            body: (async function* () {
              yield new TextEncoder().encode('HTTP Basic: Access denied');
            })(),
          };
        }
        const parsed = new URL(url);
        const service =
          parsed.searchParams.get('service') ??
          parsed.pathname.split('/').pop();
        if (!service) throw new Error('Missing fixture Git service');
        const command = service.replace('git-', '');
        let input = Buffer.alloc(0);
        if (body) {
          const chunks = [];
          for await (const chunk of body) chunks.push(Buffer.from(chunk));
          input = Buffer.concat(chunks);
        }
        const output = execFileSync(
          'git',
          [
            command,
            '--stateless-rpc',
            ...(method === 'GET' ? ['--advertise-refs'] : []),
            fixture,
          ],
          { input, stdio: ['pipe', 'pipe', 'pipe'] },
        );
        const serviceLine = `# service=${service}\n`;
        const prefix =
          method === 'GET'
            ? Buffer.from(
                `${(serviceLine.length + 4).toString(16).padStart(4, '0')}${serviceLine}0000`,
              )
            : Buffer.alloc(0);
        return {
          url,
          method: method ?? 'GET',
          statusCode: 200,
          statusMessage: 'OK',
          headers: {
            'content-type': `application/x-${service}-${method === 'GET' ? 'advertisement' : 'result'}`,
          },
          body: (async function* () {
            yield new Uint8Array(Buffer.concat([prefix, output]));
          })(),
        };
      };
      try {
        nativeGit('init', '-b', 'main');
        writeFileSync(`${fixture}/lesson.md`, 'Remote lesson');
        nativeGit('add', '.');
        nativeGit(
          '-c',
          `user.name=${author.name}`,
          '-c',
          `user.email=${author.email}`,
          'commit',
          '-m',
          'Initial remote',
        );
        nativeGit('config', 'receive.denyCurrentBranch', 'ignore');
        ops = new GitOperations(instance, { request });
        await ops.cloneRepo(
          'course',
          fileSystemType,
          'https://fixture.test/course.git',
          'main',
          credentials.username,
          credentials.password,
          false,
        );
        expect(await instance.dirExists(getGitDirectory(repoPath))).toBe(true);
        expect(await instance.dirExists(`${repoPath}/.git`)).toBe(false);
        expect(await instance.fileExists(repo, '.rapid-git/config')).toBe(true);
        expect(
          await fs.promises.readFile(
            `${repoPath}/.rapid-git/.gitignore`,
            'utf8',
          ),
        ).toBe('*\n');
        await ops.setGitConfig(repo, {
          authorName: author.name,
          authorEmail: author.email,
          remoteRepoUrl: '',
        });
        await commitFile('Local change', repo);
        await ops.gitPush(
          repo,
          credentials.username,
          credentials.password,
          false,
        );
        expect(nativeGit('show', 'HEAD:lesson.md').toString()).toBe(
          'Local change',
        );
        nativeGit('reset', '--hard', 'HEAD');
        writeFileSync(`${fixture}/lesson.md`, 'New remote change');
        nativeGit('add', '.');
        nativeGit(
          '-c',
          `user.name=${author.name}`,
          '-c',
          `user.email=${author.email}`,
          'commit',
          '-m',
          'Remote update',
        );
        await ops.gitPull(
          repo,
          'main',
          credentials.username,
          credentials.password,
          false,
        );
        expect(
          (await instance.getFileContent(repo, 'lesson.md'))?.content,
        ).toBe('New remote change');
        expect(await new GitOperations(instance).gitCommits(repo)).toHaveLength(
          3,
        );
        expect(challenges).toBe(3);
      } finally {
        rmSync(fixture, { recursive: true, force: true });
      }
    },
  );
});
