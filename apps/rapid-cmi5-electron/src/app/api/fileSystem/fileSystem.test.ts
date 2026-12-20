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

  it('keeps a recent project that cannot be checked', async () => {
    failStat('EACCES');

    await expect(handler.getRecentProjects()).resolves.toEqual([]);
    expect(mockRemoveRecentProject).not.toHaveBeenCalled();
  });

  it('returns only a project-relative path in file metadata', async () => {
    await handler.writeFile(manifest, 'title: course');
    expect((await handler.stat(manifest))?.path).toBe('course/RC5.yaml');
  });

  it.each([
    ['stat', 'inspect', () => handler.stat(manifest)],
    ['readFile', 'read', () => handler.readFile(manifest)],
    ['writeFile', 'write', () => handler.writeFile(manifest, 'title: course')],
    ['mkdir', 'create', () => handler.mkdir(manifest)],
    [
      'rename',
      'move',
      () => handler.rename(manifest, project + '/new/RC5.yaml'),
    ],
  ] as const)(
    'keeps the original %s error in the main process',
    async (method, action, run) => {
      jest.spyOn(fs.promises, method).mockRejectedValue(hostError);
      await expect(run()).rejects.toMatchObject({
        message: `Could not ${action} course/RC5.yaml (EACCES).`,
      });
      expect(console.error).toHaveBeenCalledWith(expect.any(String), hostError);
    },
  );

  it('does not forward path resolution errors', async () => {
    await expect(
      handler.rename(manifest, '../../outside'),
    ).rejects.toMatchObject({
      message: 'Could not move course/RC5.yaml.',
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
