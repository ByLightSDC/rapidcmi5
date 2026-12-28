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

  /** Gives Git one time for every edit, as a disk that stores whole seconds. */
  const hideTimes = () => {
    const { lstat } = fs.promises;
    jest.spyOn(fs.promises, 'lstat').mockImplementation(async (...args) => {
      const stats = await lstat(...args);
      const time = { mtime: later, ctime: later };
      const milliseconds = { mtimeMs: +later, ctimeMs: +later };
      return Object.assign(stats, time, milliseconds);
    });
  };

  describe('after an edit that kept the size and the time', () => {
    beforeEach(hideTimes);

    it('shows the staged text as changed', async () => {
      write('notes.txt', 'text 1');
      await handler.gitAdd(project, 'notes.txt');
      expect(await readStatus()).toEqual([['notes.txt', 1, 2, 2]]);

      write('notes.txt', 'text 2');
      expect(await readStatus()).toEqual([['notes.txt', 1, 2, 3]]);
      expect(await handler.gitResolveFile(project, 'notes.txt')).toBe(
        '*modified',
      );
    });

    it('finds a written file only when it is asked for it', async () => {
      write('notes.txt', 'notes');
      await handler.gitAdd(project, 'notes.txt');
      write('notes.txt', 'NOTES');

      expect(await readStatus()).toEqual([]);
      expect(await handler.getStatus(project, ['notes.txt'])).toContainEqual([
        'notes.txt',
        1,
        2,
        1,
      ]);
    });
  });

  describe('of a staged file that was compared before', () => {
    const notes = path.join(dir, 'notes.txt');
    /** Counts how often the text of the file is read from the disk. */
    const countReads = () => {
      const read = jest.spyOn(fs.promises, 'readFile');
      return () => read.mock.calls.filter(([file]) => file === notes).length;
    };
    /** Lets the clock pass the moment in which two edits can look the same. */
    const wait = async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      jest.spyOn(Date, 'now').mockReturnValue(+later + 60_000);
    };
    const status = () => handler.getStatus(project);

    beforeEach(async () => {
      hideTimes();
      write('notes.txt', 'text 1');
      fs.utimesSync(notes, later, later);
      await handler.gitAdd(project, 'notes.txt');
    });

    it('does not read its text again while it is as it was', async () => {
      await wait();
      const reads = countReads();
      expect(await status()).toContainEqual(['notes.txt', 1, 2, 2]);
      expect(reads()).toBe(1);

      expect(await status()).toContainEqual(['notes.txt', 1, 2, 2]);
      expect(reads()).toBe(1);
    });

    it.each([
      ['an edit in place', () => fs.writeFileSync(notes, 'text 2')],
      [
        'another file in its place',
        () => {
          fs.writeFileSync(`${notes}.new`, 'text 2');
          fs.renameSync(`${notes}.new`, notes);
        },
      ],
    ])(
      'finds %s that kept the size and the time of the text',
      async (_name, edit) => {
        await wait();
        await status();
        edit();
        fs.utimesSync(notes, later, later);

        expect(await status()).toContainEqual(['notes.txt', 1, 2, 3]);
        expect(await handler.gitResolveFile(project, 'notes.txt')).toBe(
          '*modified',
        );
      },
    );

    it('reads its text again right after an edit', async () => {
      const reads = countReads();
      await status();
      await status();
      expect(reads()).toBe(2);
    });

    it('reads its text again after the line ends of the project changed', async () => {
      await wait();
      await status();
      const reads = countReads();
      await git.setConfig({ fs, dir, path: 'core.autocrlf', value: 'true' });
      await status();
      expect(reads()).toBe(1);
    });

    it('is read again by a commit', async () => {
      await wait();
      await status();
      const reads = countReads();
      await handler.gitCommit(project, 'Next', 'Author', 'author@example.com');
      expect(reads()).toBe(1);
    });
  });

  it('reads the status when the index cannot be written', async () => {
    remove('notes.txt');
    fs.utimesSync(path.join(dir, 'kept.txt'), later, later);
    fs.chmodSync(index, 0o444);

    expect(await readStatus()).toEqual([['notes.txt', 1, 0, 1]]);
  });
});
