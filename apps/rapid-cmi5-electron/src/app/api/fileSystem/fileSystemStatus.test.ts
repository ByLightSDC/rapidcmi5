import fs from 'fs';
import os from 'os';
import git from 'isomorphic-git';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-status-'));

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  sortProjectMetas: (metas: unknown[]) => metas,
}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../cmi5Builder/build', () => ({ getAssetPath: jest.fn() }));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
  addRecentProject: jest.fn(),
  removeRecentProject: jest.fn(),
}));

const project = 'status-project';
const dir = path.join(mockUserData, 'RapidCMI5', project);
const index = path.join(dir, '.git', 'index');
const handler = new ElectronFsHandler(false);
// A time well after the commit, so a changed file never looks unchanged.
const later = new Date(Date.now() + 60_000);

const write = (file: string, text: string) =>
  fs.writeFileSync(path.join(dir, file), text);
const remove = (file: string) => fs.rmSync(path.join(dir, file));
const stage = (filepath: string) => git.add({ fs, dir, filepath });

/** Reads the status of the project and of each file, as the editor does. */
const readStatus = async () => {
  const rows = await handler.getStatus(project);
  for (const filepath of ['notes.txt', 'new.txt', 'kept.txt']) {
    await handler.gitResolveFile(project, filepath);
  }
  return rows.filter(
    ([, head, workdir, stage]) => !(head === 1 && workdir === 1 && stage === 1),
  );
};

describe('reading the status on desktop', () => {
  beforeEach(async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await git.init({ fs, dir, defaultBranch: 'main' });
    write('notes.txt', 'notes');
    write('kept.txt', 'kept');
    await stage('notes.txt');
    await stage('kept.txt');
    await git.commit({
      fs,
      dir,
      message: 'First',
      author: { name: 'Author', email: 'author@example.com' },
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (fs.existsSync(index)) fs.chmodSync(index, 0o644);
  });

  afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

  const changes: [string, () => Promise<unknown> | void, unknown[]][] = [
    [
      'a staged edit',
      async () => {
        write('notes.txt', 'staged');
        await stage('notes.txt');
      },
      [['notes.txt', 1, 2, 2]],
    ],
    ['a deleted file', () => remove('notes.txt'), [['notes.txt', 1, 0, 1]]],
    [
      'an untracked file',
      () => write('new.txt', 'new'),
      [['new.txt', 0, 2, 0]],
    ],
    [
      'a new file that was staged and then deleted',
      async () => {
        write('new.txt', 'new');
        await stage('new.txt');
        remove('new.txt');
      },
      [['new.txt', 0, 0, 3]],
    ],
    [
      'an edit of equal size',
      () => {
        write('notes.txt', 'NOTES');
        fs.utimesSync(path.join(dir, 'notes.txt'), later, later);
      },
      [['notes.txt', 1, 2, 1]],
    ],
    [
      'a changed timestamp',
      () => fs.utimesSync(path.join(dir, 'notes.txt'), later, later),
      [],
    ],
  ];

  it.each(changes)(
    'leaves the index as it was after %s',
    async (_change, change, rows) => {
      await change();
      const before = fs.readFileSync(index);

      expect(await readStatus()).toEqual(rows);
      expect(fs.readFileSync(index)).toEqual(before);
    },
  );

  it('reads the status when the index cannot be written', async () => {
    remove('notes.txt');
    fs.utimesSync(path.join(dir, 'kept.txt'), later, later);
    fs.chmodSync(index, 0o444);

    expect(await readStatus()).toEqual([['notes.txt', 1, 0, 1]]);
  });
});
