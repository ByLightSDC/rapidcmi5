import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-save-commit-')),
);

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  sortProjectMetas: (metas: unknown[]) => metas,
}));
jest.mock('../cmi5Builder/build', () => ({ getAssetPath: jest.fn() }));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
  addRecentProject: jest.fn(),
  removeRecentProject: jest.fn(),
}));

// The files are on a real disk, and the other program is a real Git. Git also
// tells what the commit holds and what is staged after it.

const project = '/localFileSystem/course-project';
const base = path.join(mockUserData, 'RapidCMI5');
const dir = path.join(base, 'localFileSystem', 'course-project');
const note = path.join(dir, '.git', 'rapid-staged.json');
const slide = 'course/one.md';
let handler: ElectronFsHandler;

const git = (...args: string[]) =>
  execFileSync(
    'git',
    [
      ...['-C', dir, '-c', 'core.quotePath=false'],
      ...['-c', 'user.name=Other', '-c', 'user.email=other@example.com'],
      ...args,
    ],
    { encoding: 'utf8' },
  ).trimEnd();
const lines = (text: string) => text.split('\n').filter(Boolean).sort();
/** Writes a file as another program does. */
const write = (file: string, text: string) => {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
};
/** Writes files with the app and stages them, as a save does. */
const saveFiles = async (
  files: Record<string, string>,
  removed: string[] = [],
) => {
  for (const [file, text] of Object.entries(files))
    await handler.writeFile(`${project}/${file}`, text);
  for (const file of removed) fs.unlinkSync(path.join(dir, file));
  await handler.gitStage(project, Object.keys(files), removed);
};
const commit = (from: 'save' | 'sourceControl' = 'save') =>
  handler.gitCommit(project, 'Save', 'Author', 'author@example.com', from);
/** The files of the last commit that differ from the one before it. */
const committed = () =>
  lines(git('show', '--name-status', '--no-renames', '--format=', 'HEAD'));
const status = () => lines(git('status', '--porcelain', '-uall'));
const tip = () => git('rev-parse', 'HEAD');
const restart = () => {
  handler = new ElectronFsHandler(false);
};

const others = ['whole.md', 'part.md', 'kept.md', 'plain.md'];

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fs.rmSync(base, { recursive: true, force: true });
  restart();
  await handler.makeProjectsFolder();
  await handler.gitInitRepo(project, 'work');
  await handler.setGitConfig(project, 'user.name', 'Author');
  await handler.setGitConfig(project, 'user.email', 'author@example.com');
  const files = [slide, 'course/two.md', 'course/RC5.yaml', ...others];
  await saveFiles(Object.fromEntries(files.map((file) => [file, 'First'])));
  await commit('sourceControl');
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

describe('A save beside what another program changed', () => {
  const changes: [string, () => void, string[], string[]][] = [
    ['did not stage', () => write('plain.md', 'Theirs'), [' M plain.md'], []],
    [
      'staged as a whole',
      () => {
        write('whole.md', 'Theirs');
        git('add', 'whole.md');
      },
      ['M  whole.md'],
      ['whole.md'],
    ],
    [
      'staged in part',
      () => {
        write('part.md', 'Theirs');
        git('add', 'part.md');
        write('part.md', 'Theirs and more');
      },
      ['MM part.md'],
      ['part.md'],
    ],
    [
      'staged as deleted and left on the disk',
      () => git('rm', '--cached', '--quiet', 'kept.md'),
      ['?? kept.md', 'D  kept.md'],
      ['kept.md'],
    ],
    [
      'staged as a new file',
      () => {
        write('course/theirs.md', 'Theirs');
        git('add', 'course/theirs.md');
      },
      ['A  course/theirs.md'],
      ['course/theirs.md'],
    ],
    [
      'staged as a submodule',
      () =>
        git(
          'update-index',
          '--add',
          '--cacheinfo',
          `160000,${git('rev-parse', 'HEAD')},module`,
        ),
      ['AD module'],
      ['module'],
    ],
    [
      'staged as a submodule in place of a file',
      () => {
        git('rm', '--cached', '--quiet', 'kept.md');
        fs.unlinkSync(path.join(dir, 'kept.md'));
        git(
          'update-index',
          '--add',
          '--cacheinfo',
          `160000,${git('rev-parse', 'HEAD')},kept.md`,
        );
      },
      ['TD kept.md'],
      ['kept.md'],
    ],
  ];
  for (const [name, change, after, leftOut] of changes)
    test(`commits only its own file when that ${name}`, async () => {
      change();
      const staged = git('ls-files', '--stage', ...others, 'module');
      await saveFiles({ [slide]: 'Saved' });

      const outcome = await commit();

      expect(outcome).toMatchObject({
        status: 'committed',
        ...(leftOut.length ? { leftOut } : {}),
      });
      expect(outcome).toHaveProperty('commit', tip());
      expect('leftOut' in outcome).toBe(leftOut.length > 0);
      expect(committed()).toEqual([`M\t${slide}`]);
      expect(status()).toEqual(after);
      expect(git('ls-files', '--stage', ...others, 'module')).toBe(staged);
      expect(git('fsck')).toBe('');
    });

  test('commits the whole of a file that the save wrote over a part', async () => {
    write(slide, 'A part');
    git('add', slide);

    await saveFiles({ [slide]: 'Saved' });
    await commit();

    expect(git('show', `HEAD:${slide}`)).toBe('Saved');
    expect(status()).toEqual([]);
  });

  test('commits a file that another program had staged with the same text', async () => {
    write(slide, 'Saved');
    git('add', slide);

    await saveFiles({ [slide]: 'Saved' });

    expect(await commit()).not.toHaveProperty('leftOut');
    expect(committed()).toEqual([`M\t${slide}`]);
  });

  test('makes no commit when only the other program has staged files', async () => {
    const before = tip();
    write('whole.md', 'Theirs');
    git('add', 'whole.md');
    await saveFiles({ 'course/RC5.yaml': 'First' });

    expect(await commit()).toEqual({
      status: 'nothingToCommit',
      leftOut: ['whole.md'],
    });

    expect(tip()).toBe(before);
    expect(status()).toEqual(['M  whole.md']);
  });

  /** Another program stages a new file and then deletes it. */
  const stageGone = () => {
    write('gone.md', 'Theirs');
    git('add', 'gone.md');
    fs.unlinkSync(path.join(dir, 'gone.md'));
  };

  test('makes no commit when that program only staged a new file that is gone', async () => {
    const before = tip();
    stageGone();
    await saveFiles({ 'course/RC5.yaml': 'First' });

    expect(await commit()).toEqual({
      status: 'nothingToCommit',
      gone: ['gone.md'],
    });

    expect(tip()).toBe(before);
    expect(status()).toEqual(['AD gone.md']);
  });

  test('names a new file that is gone beside its own commit', async () => {
    stageGone();
    await saveFiles({ [slide]: 'Saved' });

    const outcome = await commit();

    expect(outcome).toMatchObject({ status: 'committed', gone: ['gone.md'] });
    expect(outcome).not.toHaveProperty('leftOut');
    expect(committed()).toEqual([`M\t${slide}`]);
    expect(status()).toEqual(['AD gone.md']);
  });

  test('leaves the commit of Source Control as it is', async () => {
    write('whole.md', 'Theirs');
    git('add', 'whole.md');
    await saveFiles({ [slide]: 'Saved' });

    await commit('sourceControl');

    expect(committed()).toEqual([`M\t${slide}`, 'M\twhole.md']);
  });
});

describe('What an earlier action of the app staged', () => {
  test('is in the next commit of a save, also after a restart', async () => {
    await saveFiles({ [slide]: 'Saved without a commit' });
    await handler.writeFile(`${project}/course/picture.png`, 'Picture');
    await handler.gitAdd(project, 'course/picture.png');
    await handler.gitRemove(project, 'plain.md');
    fs.unlinkSync(path.join(dir, 'plain.md'));
    restart();
    await saveFiles({ 'course/two.md': 'Saved', 'course/RC5.yaml': 'Saved' });

    await commit();

    expect(committed()).toEqual(
      [
        'A\tcourse/picture.png',
        'D\tplain.md',
        'M\tcourse/RC5.yaml',
        `M\t${slide}`,
        'M\tcourse/two.md',
      ].sort(),
    );
    expect(status()).toEqual([]);
  });

  test('is there under both names after a folder was moved', async () => {
    await saveFiles(
      {
        'course/moved/one.md': 'First',
        'course/moved/two.md': 'First',
        'course/RC5.yaml': 'Moved',
      },
      [slide, 'course/two.md'],
    );

    await commit();

    expect(committed()).toEqual([
      'A\tcourse/moved/one.md',
      'A\tcourse/moved/two.md',
      'D\tcourse/one.md',
      'D\tcourse/two.md',
      'M\tcourse/RC5.yaml',
    ]);
    expect(status()).toEqual([]);
  });

  test('is there under both names when another program staged the move first', async () => {
    await handler.writeFile(`${project}/course/moved.md`, 'First');
    fs.unlinkSync(path.join(dir, slide));
    git('add', '--all');
    await handler.gitStage(project, ['course/moved.md'], [slide]);

    expect(await commit()).not.toHaveProperty('leftOut');

    expect(committed()).toEqual(['A\tcourse/moved.md', `D\t${slide}`]);
  });

  test('is there with all its files when a folder was staged by its name', async () => {
    fs.rmSync(path.join(dir, 'course'), { recursive: true });
    write('added/deep/one.md', 'Saved');
    await handler.gitStage(project, ['added'], ['course']);

    await commit();

    expect(committed()).toEqual([
      'A\tadded/deep/one.md',
      'D\tcourse/RC5.yaml',
      'D\tcourse/one.md',
      'D\tcourse/two.md',
    ]);
    expect(status()).toEqual([]);
  });

  // Windows has no such permission.
  if (process.platform !== 'win32')
    test('is there when only the permission of the file has changed', async () => {
      git('config', 'core.fileMode', 'true');
      fs.chmodSync(path.join(dir, 'plain.md'), 0o755);
      await handler.gitAdd(project, 'plain.md');

      expect(await commit()).not.toHaveProperty('leftOut');

      expect(git('ls-tree', 'HEAD', 'plain.md')).toMatch(/^100755 /);
      expect(status()).toEqual([]);
    });

  test('is still taken after a commit that was refused', async () => {
    await saveFiles({ [slide]: 'Saved' });
    const lock = path.join(dir, '.git', 'refs', 'heads', 'work.lock');
    fs.writeFileSync(lock, '');
    await expect(commit()).rejects.toThrow();
    fs.unlinkSync(lock);
    await saveFiles({ 'course/RC5.yaml': 'Saved' });

    await commit();

    expect(committed()).toEqual(['M\tcourse/RC5.yaml', `M\t${slide}`]);
  });

  test('is not taken any more once the app has unstaged it', async () => {
    await saveFiles({ [slide]: 'Saved' });
    await handler.gitResetIndex(project, slide);
    git('add', slide);
    await saveFiles({ 'course/two.md': 'Saved' });

    expect(await commit()).toMatchObject({ leftOut: [slide] });

    expect(committed()).toEqual(['M\tcourse/two.md']);
  });

  test('is not taken any more once the app has reverted it', async () => {
    await saveFiles({ [slide]: 'Saved' });
    await handler.revertFileToHEAD(project, slide);
    write(slide, 'Saved');
    git('add', slide);
    await saveFiles({ 'course/two.md': 'Saved' });

    expect(await commit()).toMatchObject({ leftOut: [slide] });

    expect(committed()).toEqual(['M\tcourse/two.md']);
  });

  test('stops the save when another program has staged another text of it', async () => {
    const before = tip();
    await saveFiles({ [slide]: 'Saved' });
    write(slide, 'Theirs');
    git('add', slide);
    await saveFiles({ 'course/two.md': 'Saved' });

    expect(await commit()).toEqual({
      status: 'refused',
      reason: 'stagedAgain',
      files: [slide],
    });

    expect(tip()).toBe(before);
    // A new tick in Source Control makes it the choice of the author.
    await handler.gitResetIndex(project, slide);
    await handler.gitAdd(project, slide);
    await commit();
    expect(git('show', `HEAD:${slide}`)).toBe('Theirs');
  });

  test('stops the save when another program has staged another permission of it', async () => {
    const before = tip();
    await saveFiles({ [slide]: 'Saved' });
    git('update-index', '--chmod=+x', slide);
    await saveFiles({ 'course/two.md': 'Saved' });

    expect(await commit()).toEqual({
      status: 'refused',
      reason: 'stagedAgain',
      files: [slide],
    });

    expect(tip()).toBe(before);
  });

  test('counts no more once another program has committed another permission of it', async () => {
    await saveFiles({ [slide]: 'Saved' });
    const first = git('rev-parse', `HEAD:${slide}`);
    git('update-index', '--cacheinfo', `100755,${first},${slide}`);
    git('commit', '--quiet', '-m', 'Theirs');
    git('add', slide);

    expect(await commit()).toMatchObject({ leftOut: [slide] });

    // Another action of the app does not bring the old note back.
    await saveFiles({ 'course/two.md': 'Saved' });
    expect(await commit()).toMatchObject({ leftOut: [slide] });
  });

  test('stops the save when the file on the disk is another one', async () => {
    await saveFiles({ [slide]: 'Saved' });
    write(slide, 'Theirs');
    await saveFiles({ 'course/two.md': 'Saved' });

    expect(await commit()).toMatchObject({
      reason: 'stagedDiffers',
      files: [slide],
    });
  });

  test('counts no more once another program has committed it', async () => {
    await saveFiles({ [slide]: 'Saved' });
    git('commit', '--quiet', '-m', 'Theirs');
    write(slide, 'Theirs');
    git('add', slide);
    await saveFiles({ 'course/two.md': 'Saved' });

    expect(await commit()).toMatchObject({
      status: 'committed',
      leftOut: [slide],
    });

    expect(committed()).toEqual(['M\tcourse/two.md']);
  });

  test('counts no more when another program undoes its own commit of it', async () => {
    await saveFiles({ [slide]: 'Saved' });
    git('commit', '--quiet', '-m', 'Theirs');
    await saveFiles({ 'course/two.md': 'Saved' });
    write(slide, 'First');
    git('commit', '--quiet', '-m', 'Undone', '--', slide);
    write(slide, 'Theirs');
    git('add', slide);

    expect(await commit()).toMatchObject({
      status: 'committed',
      leftOut: [slide],
    });
  });

  for (const from of ['save', 'sourceControl'] as const)
    for (const text of ['Saved', 'Theirs'])
      test(`counts no more once the commit (${from}) is made and another program undoes it and stages "${text}"`, async () => {
        await saveFiles({ [slide]: 'Saved' });
        await commit(from);
        git('revert', '--no-edit', '--no-gpg-sign', 'HEAD');
        write(slide, text);
        git('add', slide);
        const before = tip();

        expect(await commit()).toEqual({
          status: 'nothingToCommit',
          leftOut: [slide],
        });

        expect(tip()).toBe(before);
      });

  test('still counts when it is staged while a commit of another file ends', async () => {
    await saveFiles({ [slide]: 'Saved' });
    await handler.writeFile(`${project}/course/two.md`, 'Saved');
    const { readFile } = fs.promises;
    let reads = 0;
    let staging: Promise<void> | undefined;
    jest.spyOn(fs.promises, 'readFile').mockImplementation(async (...args) => {
      const read = await readFile(...args);
      // The commit reads the note first, and renews it at its end.
      if (args[0] === note && ++reads === 2) {
        staging = handler.gitStage(project, ['course/two.md'], []);
        await Promise.race([
          staging,
          new Promise((resolve) => setTimeout(resolve, 500)),
        ]);
      }
      return read;
    });
    await commit();
    expect(staging).toBeDefined();
    await staging;

    expect(await handler.readLeftOut(project)).toEqual({});
    await commit();
    expect(committed()).toEqual(['M\tcourse/two.md']);
  });

  test('is committed when the note of it cannot be renewed after that', async () => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    await saveFiles({ [slide]: 'Saved' });
    const { open } = fs.promises;
    jest.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
      if (!String(args[0]).includes('rapid-staged')) return open(...args);
      throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
    });

    expect(await commit()).toMatchObject({ status: 'committed' });

    expect(committed()).toEqual([`M\t${slide}`]);
    expect(warn).toHaveBeenCalled();
  });

  test('counts no more when later commits lead back to the same staged text', async () => {
    await saveFiles({ [slide]: 'Saved' });
    git('commit', '--quiet', '-m', 'Theirs');
    write(slide, 'Later');
    git('commit', '--quiet', '-am', 'Theirs');
    write(slide, 'Saved');
    git('add', slide);
    await saveFiles({ 'course/two.md': 'Saved' });

    expect(await commit()).toMatchObject({ leftOut: [slide] });
  });
});

describe('The staged files that a commit would leave out', () => {
  test('are none for what the app staged, also after a restart', async () => {
    await saveFiles({ [slide]: 'Saved', 'course/new.md': 'New' }, ['plain.md']);
    restart();

    expect(await handler.readLeftOut(project)).toEqual({});
  });

  test('are the same as those that the commit then leaves out', async () => {
    write('whole.md', 'Theirs');
    write('part.md', 'Theirs');
    write('course/extra.md', 'Theirs');
    write('gone.md', 'Theirs');
    git('add', 'whole.md', 'part.md', 'course/extra.md', 'gone.md');
    git('rm', '--quiet', '--cached', 'kept.md');
    git('update-index', '--add', '--cacheinfo', `160000,${tip()},module`);
    write('part.md', 'Theirs and more');
    write('plain.md', 'Not staged');
    fs.unlinkSync(path.join(dir, 'gone.md'));
    await saveFiles({ [slide]: 'Saved' });
    const staged = status();

    const files = await handler.readLeftOut(project);

    expect(files).toEqual({
      leftOut: ['course/extra.md', 'kept.md', 'module', 'part.md', 'whole.md'],
      gone: ['gone.md'],
    });
    expect(status()).toEqual(staged);
    expect(await commit()).toMatchObject(files);
  });

  const unknown: [string, () => void][] = [
    ['no note', () => fs.unlinkSync(note)],
    ['a damaged note', () => fs.writeFileSync(note, '{"version":1,')],
  ];
  for (const [name, change] of unknown)
    test(`are all staged files with ${name}`, async () => {
      await saveFiles({ [slide]: 'Saved', 'course/two.md': 'Saved' });
      change();
      restart();

      expect(await handler.readLeftOut(project)).toEqual({
        leftOut: [slide, 'course/two.md'],
      });
    });
});

describe('The note of what the app staged', () => {
  const stageBoth = async () => {
    write('whole.md', 'Theirs');
    git('add', 'whole.md');
    await saveFiles({ [slide]: 'Saved' });
  };

  /** What a note would hold that takes the file of the other program too. */
  const wide = () => ({
    version: 1,
    branch: 'work',
    files: [slide, 'whole.md'].map((file) => [
      file,
      [git('rev-parse', `:${file}`), 0o100644],
      [git('rev-parse', `HEAD:${file}`), 0o100644],
    ]),
  });

  test('would take a file that it names', async () => {
    await stageBoth();
    fs.writeFileSync(note, JSON.stringify(wide()));

    expect(await commit()).not.toHaveProperty('leftOut');
  });

  const put = (value: unknown) => fs.writeFileSync(note, JSON.stringify(value));
  const notes: [string, () => void][] = [
    ['is missing', () => fs.unlinkSync(note)],
    ['is empty', () => fs.writeFileSync(note, '')],
    [
      'is cut short',
      () => fs.writeFileSync(note, JSON.stringify(wide()).slice(0, -2)),
    ],
    ['is another kind of file', () => put(wide().files)],
    [
      'has other parts',
      () =>
        put({
          ...wide(),
          files: [...wide().files, ['plain.md', ['no ID', 0o100644], null]],
        }),
    ],
    [
      'tells no permissions',
      () =>
        put({
          ...wide(),
          files: wide().files.map(([file, ...entries]) => [
            file,
            ...entries.map(([id]) => id),
          ]),
        }),
    ],
    ['is of a later version', () => put({ ...wide(), version: 2 })],
    ['is of another branch', () => put({ ...wide(), branch: 'other' })],
  ];
  for (const [name, change] of notes)
    test(`never widens a commit when it ${name}`, async () => {
      const before = tip();
      await stageBoth();
      change();

      expect(await commit()).toEqual({
        status: 'nothingToCommit',
        leftOut: [slide, 'whole.md'],
      });

      expect(tip()).toBe(before);
      expect(status()).toEqual([`M  ${slide}`, 'M  whole.md']);
      // The next save writes the note again, so it commits its own files.
      await saveFiles({ [slide]: 'Saved again' });
      expect(await commit()).toMatchObject({ leftOut: ['whole.md'] });
      expect(committed()).toEqual([`M\t${slide}`]);
    });

  test('does not count on another branch', async () => {
    await stageBoth();
    git('switch', '--quiet', '--create', 'other');

    expect(await commit()).toEqual({
      status: 'nothingToCommit',
      leftOut: [slide, 'whole.md'],
    });
    await saveFiles({ 'course/two.md': 'Saved' });
    expect(await commit()).toMatchObject({ leftOut: [slide, 'whole.md'] });

    expect(committed()).toEqual(['M\tcourse/two.md']);
    git('switch', '--quiet', 'work');
    expect(await commit()).toMatchObject({ status: 'nothingToCommit' });
  });

  test('commits nothing while it cannot be read', async () => {
    const before = tip();
    await stageBoth();
    const { readFile } = fs.promises;
    jest.spyOn(fs.promises, 'readFile').mockImplementation(async (...args) => {
      if (args[0] !== note) return readFile(...args);
      throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
    });

    await expect(commit()).rejects.toThrow('EIO');

    expect(tip()).toBe(before);
  });

  test('is written before the index, which stays as it was when that fails', async () => {
    await handler.writeFile(`${project}/${slide}`, 'Saved');
    const { open } = fs.promises;
    const refuse = jest
      .spyOn(fs.promises, 'open')
      .mockImplementation(async (...args) => {
        if (!String(args[0]).includes('rapid-staged')) return open(...args);
        throw Object.assign(new Error('ENOSPC: no space left on device'), {
          code: 'ENOSPC',
        });
      });
    await expect(handler.gitStage(project, [slide], [])).rejects.toThrow(
      'ENOSPC',
    );
    refuse.mockRestore();

    expect(status()).toEqual([` M ${slide}`]);
    await handler.gitStage(project, [slide], []);
    await commit();
    expect(committed()).toEqual([`M\t${slide}`]);
  });

  test('that cannot be taken back is reported when the index stays as it was', async () => {
    await saveFiles({ [slide]: 'Saved' });
    await handler.writeFile(`${project}/course/two.md`, 'Saved');
    const refused = () =>
      Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
    const { open, rename } = fs.promises;
    let isIndexRefused = false;
    jest.spyOn(fs.promises, 'rename').mockImplementation(async (...args) => {
      if (path.basename(String(args[1])) !== 'index') return rename(...args);
      isIndexRefused = true;
      throw refused();
    });
    jest.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
      if (isIndexRefused && String(args[0]).includes('rapid-staged'))
        throw refused();
      return open(...args);
    });

    await expect(
      handler.gitStage(project, ['course/two.md'], []),
    ).rejects.toMatchObject({
      reason: 'noteKept',
      message: expect.stringMatching(/check .* staged in Source Control/i),
    });

    expect(status()).toEqual([' M course/two.md', `M  ${slide}`]);
  });

  test('holds no file that the commit has', async () => {
    await saveFiles({ [slide]: 'Saved' });
    await commit();

    expect(fs.readFileSync(note, 'utf8')).not.toContain(slide);
  });
});
