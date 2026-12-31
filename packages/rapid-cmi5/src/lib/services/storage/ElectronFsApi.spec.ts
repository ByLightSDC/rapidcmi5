import * as git from 'isomorphic-git';
import { electronFs } from './ElectronFsApi';
import { GitFS, statIfExists } from './fileSystem';
import { desktopProjects } from './test/desktopProjects';

describe('statIfExists on the desktop file system', () => {
  const stat = jest.fn();

  beforeEach(() => {
    stat.mockReset();
    (window as any).fsApi = { stat };
  });

  afterEach(() => {
    delete (window as any).fsApi;
  });

  it('returns null for a path that does not exist', async () => {
    stat.mockResolvedValue(null);

    await expect(statIfExists(electronFs, '/repo/a.md')).resolves.toBeNull();
  });

  it('rejects when the desktop app cannot check the path', async () => {
    stat.mockRejectedValue(
      new Error("Error invoking remote method 'fs:stat': Error: EACCES"),
    );

    await expect(statIfExists(electronFs, '/repo/a.md')).rejects.toThrow(
      'EACCES',
    );
  });
});

describe('the names of all files on the desktop file system', () => {
  const getFolderStructure = jest.fn();

  beforeEach(() => {
    getFolderStructure.mockReset();
    Object.assign(window, { fsApi: { getFolderStructure } });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'fsApi');
  });

  it('are asked for as a list that has to be complete', async () => {
    const nodes = [{ id: 'a.md', name: 'a.md', isBranch: false }];
    getFolderStructure.mockResolvedValue(nodes);

    expect(await new GitFS(true).getWholeFolderStructure('/repo', '')).toBe(
      nodes,
    );
    expect(getFolderStructure).toHaveBeenCalledWith('/repo', '', false, true);
  });
});

describe('writeFile on the desktop file system', () => {
  const originalApi = window.fsApi;

  afterEach(() => {
    window.fsApi = originalApi;
  });

  it('asks for a new file only when the caller does', async () => {
    const { calls, disk } = desktopProjects();
    Reflect.set(window, 'fsApi', calls);
    disk.mkdirSync('/repo');
    const { writeFile } = electronFs.promises;

    await writeFile('/repo/a.md', 'first', { flag: 'wx' });
    await expect(
      writeFile('/repo/a.md', 'second', { flag: 'wx' }),
    ).rejects.toThrow('EEXIST');
    expect(disk.readFileSync('/repo/a.md', 'utf8')).toBe('first');

    await writeFile('/repo/a.md', 'third');
    expect(disk.readFileSync('/repo/a.md', 'utf8')).toBe('third');
  });
});

it.each(['ENOSPC', 'EISDIR', 'EACCES', 'EPERM', 'EIO'])(
  'reports %s when Git cannot read an object',
  async (code) => {
    const original = window.fsApi;
    const { disk, calls } = desktopProjects();
    const dir = '/repo';
    await git.init({ fs: disk, dir });
    const oid = await git.writeBlob({
      fs: disk,
      dir,
      blob: Buffer.from('Text'),
    });
    const objectPath =
      dir + '/.git/objects/' + oid.slice(0, 2) + '/' + oid.slice(2);
    Reflect.set(window, 'fsApi', {
      ...calls,
      readFile: (path: string) => {
        if (path === objectPath)
          return Promise.reject({
            code,
            message: 'Read failed (' + code + ').',
          });
        return calls.readFile(path);
      },
    });
    try {
      await expect(
        git.readBlob({ fs: electronFs, dir, oid }),
      ).rejects.toMatchObject({
        message: 'Read failed (' + code + ').',
      });
    } finally {
      window.fsApi = original;
    }
  },
);

describe('desktop file failures in the editor', () => {
  const original = window.fsApi;
  afterEach(() => {
    window.fsApi = original;
  });

  it.each([
    [
      'move a lesson',
      () => electronFs.promises.rename('/repo/lesson', '/repo/new'),
    ],
    [
      'copy a slide',
      () => new GitFS(true).copyFile('/repo/slide.md', '/repo/new'),
    ],
    ['list a folder', () => new GitFS(true).listEntries('/repo/lesson')],
  ] as const)('keeps the reason and code when it cannot %s', async (_, run) => {
    const message = 'Could not change lesson (EACCES).';
    const reject = () =>
      Promise.reject({ status: 'fileError', message, code: 'EACCES' });
    Reflect.set(window, 'fsApi', {
      rename: reject,
      copyFile: reject,
      readdir: reject,
    });
    const result = run();
    await expect(result).rejects.toBeInstanceOf(Error);
    await expect(result).rejects.toMatchObject({ message, code: 'EACCES' });
    await expect(result.catch(String)).resolves.toContain(message);
  });

  it('preserves a separate Git refusal during a write', async () => {
    const refusal = {
      status: 'refused',
      reason: 'gitHeld',
      file: '.git/index.lock',
    };
    Reflect.set(window, 'fsApi', { writeFile: () => Promise.reject(refusal) });
    await expect(
      electronFs.promises.writeFile('/repo/a.md', 'new'),
    ).rejects.toBe(refusal);
  });
});
