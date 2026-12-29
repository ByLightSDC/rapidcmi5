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
