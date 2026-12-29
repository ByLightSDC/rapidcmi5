import fs from 'fs';
import os from 'os';
import git from 'isomorphic-git';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-fs-'));
const mockRemoveRecentProject = jest.fn();

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  sortProjectMetas: (metas: unknown[]) => metas,
}));
jest.mock('isomorphic-git', () => ({
  statusMatrix: jest.fn(),
  listRemotes: jest.fn(),
}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../cmi5Builder/build', () => ({ getAssetPath: jest.fn() }));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: {
    get: () => [{ id: 'project', lastAccessed: '2026-01-01' }],
  },
  addRecentProject: jest.fn(),
  removeRecentProject: (id: string) => mockRemoveRecentProject(id),
}));

describe('ElectronFsHandler.stat', () => {
  const handler = new ElectronFsHandler(false);

  const failStat = (code: string) =>
    jest
      .spyOn(fs.promises, 'stat')
      .mockRejectedValue(Object.assign(new Error(code), { code }));

  const project = '/localFileSystem/course-project';
  const manifest = project + '/course/RC5.yaml';
  const hostError = Object.assign(
    new Error('Access denied at /home/author/projects/course/RC5.yaml'),
    { code: 'EACCES' },
  );

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

  it('describes a file that exists', async () => {
    await handler.writeFile('repo/a.md', 'text');

    await expect(handler.stat('repo/a.md')).resolves.toMatchObject({
      isFile: true,
      size: 4,
    });
  });

  it('returns null only when nothing exists at the path', async () => {
    await handler.writeFile('repo/a.md', 'text');

    await expect(handler.stat('repo/missing.md')).resolves.toBeNull();
    await expect(handler.stat('repo/a.md/child.md')).resolves.toBeNull();
  });

  it('rejects when the path cannot be checked', async () => {
    failStat('EACCES');

    await expect(handler.stat('repo/a.md')).rejects.toThrow('EACCES');
  });

  it.each([
    ['cannot be checked', () => failStat('EACCES')],
    ['has lost its folder', () => undefined],
  ])('lists a recent project that %s', async (_, prepare) => {
    prepare();

    await expect(handler.getRecentProjects()).resolves.toEqual([
      {
        id: 'project',
        name: 'project',
        isValid: true,
        lastAccessed: '2026-01-01',
      },
    ]);
    expect(mockRemoveRecentProject).not.toHaveBeenCalled();
  });

  it('lists a link as neither a file nor a folder', async () => {
    await handler.writeFile('links/sub/a.md', 'text');
    const base = path.dirname(
      fs.realpathSync(path.join(mockUserData, 'RapidCMI5/links/sub')),
    );
    const link = (target: string, name: string) =>
      fs.symlinkSync(path.join(base, target), path.join(base, name));
    link('sub/a.md', 'file-link.md');
    link('sub', 'folder-link');
    link('missing', 'broken-link');
    link('.', 'parent-link');

    const entries = await handler.readdir('links');

    expect(entries).toHaveLength(5);
    for (const entry of entries) {
      expect(entry).toEqual({
        name: entry.name,
        isFile: false,
        isDirectory: entry.name === 'sub',
      });
    }
  });

  it('copies a file byte for byte', async () => {
    const bytes = Uint8Array.of(0x89, 0x50, 0xff, 0x00, 0xfe);
    await handler.writeFile('copy/a.png', bytes);

    await handler.copyFile('copy/a.png', 'copy/new/a.png');

    expect(await handler.readFile('copy/new/a.png')).toEqual(
      Buffer.from(bytes),
    );
  });

  it('replaces no file with a copy that has to be new', async () => {
    await handler.writeFile('taken/a.md', 'text');
    await handler.writeFile('taken/b.md', 'of another program');

    await expect(
      handler.copyFile('taken/a.md', 'taken/b.md', false, true),
    ).rejects.toThrow('A file with this name was created at the same moment');

    expect(String(await handler.readFile('taken/b.md'))).toBe(
      'of another program',
    );
    await handler.copyFile('taken/a.md', 'taken/c.md', false, true);
    expect(String(await handler.readFile('taken/c.md'))).toBe('text');
  });

  it('removes a folder only while nothing is in it', async () => {
    await handler.writeFile('full/sub/a.md', 'text');

    await expect(handler.removeEmptyFolder('full')).rejects.toThrow(
      'Could not remove',
    );
    expect(String(await handler.readFile('full/sub/a.md'))).toBe('text');

    await handler.rm('full/sub/a.md');
    await handler.removeEmptyFolder('full/sub');
    expect(await handler.readdir('full')).toEqual([]);
  });

  // Windows has no such permissions.
  const itWithModes = process.platform === 'win32' ? it.skip : it;
  const fullPath = (file: string) => path.join(mockUserData, 'RapidCMI5', file);
  const modeOf = (file: string) => fs.statSync(fullPath(file)).mode & 0o777;

  itWithModes('makes a new file from a file that is read only', async () => {
    await handler.writeFile('new/a.md', 'template');
    const ordinary = modeOf('new/a.md');
    fs.chmodSync(fullPath('new/a.md'), 0o444);

    await handler.copyFile('new/a.md', 'new/copy/a.md', true);
    await handler.writeFile('new/copy/a.md', 'draft');

    expect(String(await handler.readFile('new/copy/a.md'))).toBe('draft');
    expect(modeOf('new/copy/a.md')).toBe(ordinary);
    expect(String(await handler.readFile('new/a.md'))).toBe('template');
    expect(modeOf('new/a.md')).toBe(0o444);
  });

  itWithModes(
    'keeps the permissions of a file in a copied folder',
    async () => {
      await handler.writeFile('kept/a.md', 'template');
      fs.chmodSync(fullPath('kept/a.md'), 0o444);

      await handler.copyFile('kept/a.md', 'kept/copy/a.md');

      expect(modeOf('kept/copy/a.md')).toBe(0o444);
    },
  );

  itWithModes('keeps the permissions of a file that it replaces', async () => {
    await handler.writeFile('over/a.md', 'new');
    await handler.writeFile('over/b.md', 'old');
    fs.chmodSync(fullPath('over/b.md'), 0o600);

    await handler.copyFile('over/a.md', 'over/b.md', true);

    expect(String(await handler.readFile('over/b.md'))).toBe('new');
    expect(modeOf('over/b.md')).toBe(0o600);
  });

  it('keeps a file that is there when a new one is asked for', async () => {
    await handler.writeFile('fresh/a.md', 'first', true);

    await expect(
      handler.writeFile('fresh/a.md', 'second', true),
    ).rejects.toThrow(
      'A file with this name was created at the same moment, so it was left as it is.',
    );

    expect(String(await handler.readFile('fresh/a.md'))).toBe('first');
    await handler.writeFile('fresh/a.md', 'third');
    expect(String(await handler.readFile('fresh/a.md'))).toBe('third');
  });

  it('returns only a project-relative path in file metadata', async () => {
    await handler.writeFile(manifest, 'title: course');
    expect((await handler.stat(manifest))?.path).toBe('course/RC5.yaml');
  });

  it.each([
    ['stat', 'inspect', () => handler.stat(manifest)],
    ['readFile', 'read', () => handler.readFile(manifest)],
    // A save writes a temporary file and moves it over the old one.
    ['rename', 'write', () => handler.writeFile(manifest, 'title: course')],
    ['mkdir', 'create', () => handler.mkdir(manifest)],
    [
      'rename',
      'move',
      () => handler.rename(manifest, project + '/new/RC5.yaml'),
    ],
  ] as const)(
    'keeps the original %s error in the main process',
    async (method, action, run) => {
      await handler.writeFile(manifest, 'title: course');
      jest.spyOn(fs.promises, method).mockRejectedValue(hostError);
      await expect(run()).rejects.toMatchObject({
        message: `Could not ${action} course/RC5.yaml (EACCES).`,
      });
      const [, logged] = jest.mocked(console.error).mock.calls[0];
      expect([logged, logged.original]).toContain(hostError);
    },
  );

  it('says why a path is refused without a path of the computer', async () => {
    await expect(
      handler.rename(manifest, '../../outside'),
    ).rejects.toMatchObject({
      message:
        'Could not move course/RC5.yaml. A path with ".." cannot be changed here.',
    });
  });

  it('keeps repository metadata and status errors local', async () => {
    jest.mocked(git.listRemotes).mockRejectedValueOnce(hostError);
    jest.mocked(git.statusMatrix).mockRejectedValueOnce(hostError);
    await expect(handler.listRepoRemotes(project)).rejects.toMatchObject({
      message: 'Could not read remotes for project (EACCES).',
    });
    await expect(handler.getStatus(project)).rejects.toMatchObject({
      message: 'Could not read status for project (EACCES).',
    });
  });
});
