import { dialog } from 'electron';
import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';
import {
  assertNotProjectsFolder,
  createGitFs,
  resolveRoots,
} from './projectPath';

const mockUserData = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-paths-')),
);
const mockAddRecentProject = jest.fn();

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
  dialog: { showOpenDialog: jest.fn() },
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  sortProjectMetas: (metas: unknown[]) => metas,
}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../cmi5Builder/build', () => ({ getAssetPath: jest.fn() }));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
  addRecentProject: (id: string) => mockAddRecentProject(id),
  removeRecentProject: jest.fn(),
}));

// Every case works on a real folder with real links, and compares everything
// the project must not reach, byte for byte.

const author = { name: 'Author', email: 'author@example.com' };
const base = path.join(mockUserData, 'RapidCMI5');
const projects = path.join(base, 'localFileSystem');
const outside = path.join(mockUserData, 'outside');
const id = 'course-project';
const dir = path.join(projects, id);
const project = `/localFileSystem/${id}`;
let handler: ElectronFsHandler;

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const read = (file: string) => fs.readFileSync(file, 'utf8');

/** Every file, folder and link under a folder, with what it holds. */
const contents = (folder: string) =>
  Object.fromEntries(
    fs
      .readdirSync(folder, { recursive: true, withFileTypes: true })
      .map((entry) => {
        const full = path.join(entry.parentPath, entry.name);
        const held = entry.isSymbolicLink()
          ? `link to ${fs.readlinkSync(full)}`
          : entry.isDirectory()
            ? 'folder'
            : read(full);
        return [path.relative(folder, full), held];
      }),
  );

/** The reason a call was refused with, once it left a folder as it was and named no path of the computer. */
async function refusal(run: () => Promise<unknown>, unchanged = outside) {
  const before = contents(unchanged);
  const error: unknown = await run().then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(contents(unchanged)).toEqual(before);
  if (!(error instanceof Error)) throw new Error('The call was not refused.');
  expect(error.message).not.toContain(mockUserData);
  return error.message;
}

const isLink = 'is a link to another place';
const isElsewhere = 'outside the RapidCMI5 folder';
const isLinkedProject = `The project folder "${id}" ${isLink}. Nothing was changed. Move the project into the RapidCMI5 folder, or link the whole RapidCMI5 folder instead.`;
const hasOtherGitData = `The project folder "${id}" keeps its Git data in another place, as a linked worktree or a submodule does. Nothing was changed. Open a normal clone of the repository instead.`;
const hasLinkInside = (part: string) =>
  `The project folder "${id}" has a link inside its ".git" folder, at "${part}". Nothing was changed. Open a normal clone of the repository instead.`;

async function commitProject(at = dir) {
  await git.init({ fs, dir: at, defaultBranch: 'work' });
  write(path.join(at, 'course', 'RC5.yaml'), 'title: course');
  await git.add({ fs, dir: at, filepath: 'course/RC5.yaml' });
  await git.commit({ fs, dir: at, message: 'First', author });
}

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockAddRecentProject.mockClear();
  for (const folder of [base, outside])
    fs.rmSync(folder, { recursive: true, force: true });
  write(path.join(outside, 'kept.md'), 'kept');
  write(path.join(outside, 'sub', 'deep.md'), 'deep');
  write(path.join(dir, 'a.md'), 'a');
  handler = new ElectronFsHandler(false);
  // The handler makes its own folder first, which has to be over before a case
  // moves that folder.
  await handler.exists('/');
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

describe('a link inside a project', () => {
  beforeEach(() => fs.symlinkSync(outside, path.join(dir, 'out')));

  const cases: [string, () => Promise<unknown>][] = [
    ['write', () => handler.writeFile(`${project}/out/kept.md`, 'new')],
    ['create', () => handler.writeFile(`${project}/out/new.md`, 'new')],
    [
      'copy from',
      () => handler.copyFile(`${project}/out/kept.md`, `${project}/b.md`),
    ],
    [
      'copy to',
      () => handler.copyFile(`${project}/a.md`, `${project}/out/kept.md`),
    ],
    ['make a folder', () => handler.mkdir(`${project}/out/new`, true)],
    [
      'move from',
      () => handler.rename(`${project}/out/kept.md`, `${project}/b.md`),
    ],
    [
      'move to',
      () => handler.rename(`${project}/a.md`, `${project}/out/kept.md`),
    ],
    ['remove', () => handler.rm(`${project}/out/kept.md`)],
    ['remove a folder', () => handler.rm(`${project}/out/sub`, true)],
  ];
  for (const [action, run] of cases)
    test(`is not followed to ${action}`, async () => {
      const before = contents(dir);

      expect(await refusal(run)).toContain(`"out" ${isLink}`);

      expect(contents(dir)).toEqual(before);
    });

  test('is not written through when it leads nowhere', async () => {
    fs.symlinkSync(path.join(outside, 'new.md'), path.join(dir, 'new.md'));

    expect(
      await refusal(() => handler.writeFile(`${project}/new.md`, 'new')),
    ).toContain(`"new.md" ${isLink}`);
  });

  test('is removed itself, and what it leads to stays', async () => {
    const before = contents(outside);

    await handler.rm(`${project}/out`);

    expect(fs.existsSync(path.join(dir, 'out'))).toBe(false);
    expect(contents(outside)).toEqual(before);
  });

  test('is removed with the folder that holds it, and what it leads to stays', async () => {
    fs.symlinkSync(outside, path.join(dir, 'folder-link'));
    const before = contents(outside);

    await handler.rm(project, true);

    expect(fs.existsSync(dir)).toBe(false);
    expect(contents(outside)).toEqual(before);
  });

  test('is staged and unstaged as a link', async () => {
    await commitProject();

    await handler.gitAdd(project, 'out');
    expect(await git.listFiles({ fs, dir })).toContain('out');
    await handler.gitRemove(project, 'out');
    expect(await git.listFiles({ fs, dir })).not.toContain('out');
  });

  test('is not followed to stage a file', async () => {
    await commitProject();

    expect(
      await refusal(() => handler.gitAdd(project, 'out/kept.md')),
    ).toContain(isLink);

    expect(await git.listFiles({ fs, dir })).toEqual(['course/RC5.yaml']);
  });
});

describe('a path of the computer', () => {
  for (const target of [
    '/etc/x',
    '/x',
    'C:\\x',
    'C:/x',
    '\\\\host\\x',
    '//host/x',
  ])
    test(`${target} is refused`, async () => {
      expect(
        await refusal(() => handler.writeFile(target, 'new'), mockUserData),
      ).toContain(isElsewhere);
    });

  for (const target of [
    `${project}/../other/x.md`,
    '../../x',
    '../outside/kept.md',
    `${project}\\..\\other\\x.md`,
  ])
    test(`${target} is refused`, async () => {
      write(path.join(projects, 'other', 'x.md'), 'other');

      expect(
        await refusal(() => handler.writeFile(target, 'new'), base),
      ).toMatch(/"\.\."/);
    });

  test('is refused as the file to stage', async () => {
    await commitProject();

    expect(
      await refusal(
        () => handler.gitAdd(project, '../../../outside/kept.md'),
        mockUserData,
      ),
    ).toMatch(/"\.\."/);
  });
});

describe('the folders the window names from the root', () => {
  for (const target of [
    '/gitfs/cmi5-player/index.html',
    '/inBrowser/sandbox/a.md',
  ])
    test(`writes ${target}`, async () => {
      await handler.writeFile(target, 'new');

      expect(read(path.join(base, target))).toBe('new');
    });

  test('makes the projects folder', async () => {
    fs.rmSync(projects, { recursive: true });

    await handler.mkdir('/localFileSystem');

    expect(fs.statSync(projects).isDirectory()).toBe(true);
  });

  const cases: [string, () => Promise<unknown>][] = [
    ['remove /', () => handler.rm('/', true)],
    ['remove the projects', () => handler.rm('/localFileSystem', true)],
    ['move the projects', () => handler.rename('/localFileSystem', '/gitfs/x')],
    [
      'replace the projects',
      () => handler.rename(`${project}/a.md`, '/localFileSystem'),
    ],
  ];
  for (const [action, run] of cases)
    test(`does not ${action}`, async () => {
      expect(await refusal(run, base)).toContain('cannot be moved or deleted');
    });
});

describe('the Git data of a project', () => {
  const target = { url: 'https://host/x' };
  const changes: [string, () => Promise<unknown>][] = [
    ['stage', () => handler.gitAdd(project, 'a.md')],
    ['stage a deletion', () => handler.gitRemove(project, 'course/RC5.yaml')],
    ['unstage', () => handler.gitResetIndex(project, 'a.md')],
    ['commit', () => handler.gitCommit(project, 'New', 'A', 'a@example.com')],
    ['set a setting', () => handler.setGitConfig(project, 'user.name', 'A')],
    ['add a remote', () => handler.gitAddRemote(project, 'https://host/x')],
    ['write a branch', () => handler.gitWriteRef(project, 'x', 'a'.repeat(40))],
    ['check out', () => handler.gitCheckout(project, 'work')],
    ['stash', () => handler.gitStash(project, 'push')],
    ['restore a stash', () => handler.gitStash(project, 'pop')],
    ['start a repository', () => handler.gitInitRepo(project, 'work')],
    ['push', () => handler.pushRepo(project, 'a', 'b', target)],
    ['fetch', () => handler.fetchIncoming(project, 'work', 'a', 'b', target)],
    [
      'pull',
      () =>
        handler.applyIncoming(
          project,
          { commit: 'a'.repeat(40), description: '' },
          'work',
          false,
        ),
    ],
    [
      'finish a merge',
      () => handler.completeMerge(project, 'work', 'A', 'a@example.com'),
    ],
    [
      'clone',
      () => handler.cloneRepo(project, 'https://host/x', 'work', false, '', ''),
    ],
    ['revert a file', () => handler.revertFileToHEAD(project, 'a.md')],
  ];

  for (const [action, run] of changes)
    test(`is not changed through a linked .git to ${action}`, async () => {
      await commitProject(outside);
      fs.symlinkSync(path.join(outside, '.git'), path.join(dir, '.git'));

      expect(await refusal(run)).toContain(hasOtherGitData);
    });

  for (const [action, run] of changes.slice(0, 1))
    test(`is not changed where a .git file leads to ${action}`, async () => {
      await commitProject(outside);
      write(path.join(dir, '.git'), `gitdir: ${path.join(outside, '.git')}\n`);

      expect(await refusal(run)).toContain(hasOtherGitData);
    });

  for (const [action, run] of changes.slice(0, 1))
    test(`is not changed in a linked project folder to ${action}`, async () => {
      await commitProject(outside);
      fs.rmSync(dir, { recursive: true });
      fs.symlinkSync(outside, dir);

      expect(await refusal(run)).toContain(
        `The project folder "${id}" ${isLink}`,
      );
    });
});

describe('a project whose Git data is kept elsewhere', () => {
  /** Moves a part of the project outside it and leaves a link in its place. */
  const moveOut = (part: string) => {
    const target = path.join(outside, path.basename(part));
    fs.renameSync(path.join(dir, part), target);
    fs.symlinkSync(target, path.join(dir, part));
  };
  const layouts: [string, () => void, string][] = [
    [
      'a .git file that leads outside',
      () => {
        fs.renameSync(path.join(dir, '.git'), path.join(outside, 'data'));
        write(path.join(dir, '.git'), `gitdir: ${path.join(outside, 'data')}`);
      },
      hasOtherGitData,
    ],
    [
      'a .git file that leads into the project',
      () => {
        fs.renameSync(path.join(dir, '.git'), path.join(dir, 'data'));
        write(path.join(dir, '.git'), 'gitdir: data');
      },
      hasOtherGitData,
    ],
    ['a linked .git', () => moveOut('.git'), hasOtherGitData],
    ...['.git/HEAD', '.git/index', '.git/objects', '.git/refs'].map(
      (part): [string, () => void, string] => [
        `a linked ${part}`,
        () => moveOut(part),
        hasLinkInside(part),
      ],
    ),
  ];

  /** What the editor does to save a slide, in its order. */
  const save = async () => {
    await handler.writeFile(`${project}/a.md`, 'new');
    await handler.gitAdd(project, 'a.md');
    await handler.gitCommit(project, 'New', author.name, author.email);
  };

  beforeEach(() => commitProject());

  test('is not what an ordinary repository is, which opens and saves', async () => {
    // Many authors share their hooks this way, and the app never writes one.
    fs.rmSync(path.join(dir, '.git', 'hooks'), { recursive: true });
    fs.symlinkSync(outside, path.join(dir, '.git', 'hooks'));

    await handler.addRecentProject(id);
    await save();

    const [{ oid }] = await git.log({ fs, dir });
    expect(await git.listFiles({ fs, dir, ref: oid })).toContain('a.md');
    expect(mockAddRecentProject).toHaveBeenCalledWith(id);
  });

  for (const [layout, arrange, reason] of layouts)
    test(`does not open with ${layout}, and no part of a save reaches it`, async () => {
      arrange();

      expect(
        await refusal(() => handler.addRecentProject(id), mockUserData),
      ).toBe(reason);
      expect(mockAddRecentProject).not.toHaveBeenCalled();
      expect(await refusal(save, mockUserData)).toContain(reason);
      const changes: (() => Promise<unknown>)[] = [
        () => handler.writeFile(`${project}/course/new/b.md`, 'new'),
        () => handler.mkdir(`${project}/new`),
        () => handler.copyFile(`${project}/a.md`, `${project}/b.md`),
        () => handler.rename(`${project}/a.md`, `${project}/b.md`),
        () => handler.rm(`${project}/a.md`),
      ];
      for (const change of changes)
        expect(await refusal(change, mockUserData)).toContain(reason);
    });

  test('can still be deleted, and its Git data stays', async () => {
    moveOut('.git');
    const before = contents(outside);

    await handler.rm(project, true);

    expect(fs.existsSync(dir)).toBe(false);
    expect(contents(outside)).toEqual(before);
  });
});

describe('Git choosing the files it changes', () => {
  /** Commits a second file, in a folder that a case then replaces by a link. */
  async function commitMedia() {
    await commitProject();
    write(path.join(dir, 'media', 'image.txt'), 'image');
    await git.add({ fs, dir, filepath: 'media/image.txt' });
    await git.commit({ fs, dir, message: 'Media', author });
  }

  /** Moves a folder of the project outside it and leaves a link in its place. */
  function linkOutside(folder: string) {
    const target = path.join(outside, path.basename(folder));
    fs.cpSync(path.join(dir, folder), target, {
      recursive: true,
      preserveTimestamps: true,
    });
    fs.rmSync(path.join(dir, folder), { recursive: true });
    fs.symlinkSync(target, path.join(dir, folder));
  }

  test('does not check out a file through a link', async () => {
    await commitMedia();
    await git.branch({ fs, dir, ref: 'other', checkout: true });
    write(path.join(dir, 'media', 'image.txt'), 'other image');
    await git.add({ fs, dir, filepath: 'media/image.txt' });
    await git.commit({ fs, dir, message: 'Other', author });
    await git.checkout({ fs, dir, ref: 'work' });
    // The same checkout works while the folder is the project's own.
    await handler.gitCheckout(project, 'other');
    expect(read(path.join(dir, 'media', 'image.txt'))).toBe('other image');
    await handler.gitCheckout(project, 'work');
    linkOutside('media');

    const before = contents(outside);

    // Git looks at the folders above a file itself before it writes the file.
    await expect(handler.gitCheckout(project, 'other')).rejects.toMatchObject({
      errors: [
        { code: 'UnsafeFilepathError', data: { filepath: 'media/image.txt' } },
      ],
    });

    expect(contents(outside)).toEqual(before);
    expect(await handler.getCurrentBranch(project)).toBe('work');
  });

  test('does not restore a stash through a link', async () => {
    await commitMedia();
    await git.setConfig({ fs, dir, path: 'user.name', value: author.name });
    await git.setConfig({ fs, dir, path: 'user.email', value: author.email });
    write(path.join(dir, 'media', 'image.txt'), 'stashed image');
    await git.add({ fs, dir, filepath: 'media/image.txt' });
    await handler.gitStash(project, 'push');
    linkOutside('media');

    expect(await refusal(() => handler.gitStash(project, 'pop'))).toContain(
      `"media" ${isLink}`,
    );
  });

  test('does not commit through a link deeper in the Git data', async () => {
    await commitProject();
    write(path.join(dir, 'course', 'RC5.yaml'), 'title: new');
    await git.add({ fs, dir, filepath: 'course/RC5.yaml' });
    linkOutside('.git/refs/heads');

    expect(
      await refusal(() =>
        handler.gitCommit(project, 'New', author.name, author.email),
      ),
    ).toContain(`".git/refs/heads" ${isLink}`);
  });

  test('writes and removes the links and files a repository holds', async () => {
    await commitProject();
    await git.branch({ fs, dir, ref: 'other', checkout: true });
    fs.symlinkSync('course/RC5.yaml', path.join(dir, 'manifest'));
    write(path.join(dir, 'deep', 'er', 'b.md'), 'b');
    await git.add({ fs, dir, filepath: 'manifest' });
    await git.add({ fs, dir, filepath: 'deep/er/b.md' });
    await git.commit({ fs, dir, message: 'Link', author });

    await handler.gitCheckout(project, 'work');
    expect(fs.existsSync(path.join(dir, 'deep', 'er', 'b.md'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'manifest'))).toBe(false);
    await handler.gitCheckout(project, 'other');

    expect(fs.readlinkSync(path.join(dir, 'manifest'))).toBe('course/RC5.yaml');
    expect(read(path.join(dir, 'deep', 'er', 'b.md'))).toBe('b');
  });
});

describe('the file system Git works on', () => {
  const gitFs = createGitFs(() => resolveRoots(base), jest.fn()).promises;
  const kept = path.join(outside, 'kept.md');
  const sub = path.join(outside, 'sub');

  const removals: [string, (target: string) => Promise<unknown>, string][] = [
    ['unlink', (target) => gitFs.unlink(target), 'kept.md'],
    ['rmdir', (target) => gitFs.rmdir(target), 'empty'],
    ['rm', (target) => gitFs.rm(target, { recursive: true }), 'sub'],
  ];
  for (const [name, remove, part] of removals) {
    test(`does not ${name} through a link`, async () => {
      fs.mkdirSync(path.join(outside, 'empty'));
      fs.symlinkSync(outside, path.join(dir, 'out'));

      expect(
        await refusal(() => remove(path.join(dir, 'out', part))),
      ).toContain(`"out" ${isLink}`);
    });

    test(`does not ${name} outside the RapidCMI5 folder`, async () => {
      fs.mkdirSync(path.join(outside, 'empty'));

      expect(await refusal(() => remove(path.join(outside, part)))).toContain(
        isElsewhere,
      );
    });
  }

  test('removes what the project holds', async () => {
    write(path.join(dir, 'sub', 'a.md'), 'a');
    fs.mkdirSync(path.join(dir, 'empty'));

    await gitFs.unlink(path.join(dir, 'a.md'));
    await gitFs.rmdir(path.join(dir, 'empty'));
    await gitFs.rm(path.join(dir, 'sub'), { recursive: true });

    expect(fs.readdirSync(dir)).toEqual([]);
  });

  test('makes nothing outside the RapidCMI5 folder', async () => {
    for (const change of [
      () => gitFs.writeFile(kept, 'new', {}),
      () => gitFs.mkdir(path.join(sub, 'new')),
      () => gitFs.symlink('kept.md', path.join(outside, 'link')),
    ])
      expect(await refusal(change)).toContain(isElsewhere);
  });
});

describe('opening a project', () => {
  const choose = (folder: string) =>
    jest
      .mocked(dialog.showOpenDialog)
      .mockResolvedValue({ canceled: false, filePaths: [folder] });
  const opened = [
    ['Recent projects', () => handler.addRecentProject(id)],
    [
      'the folder picker',
      () => {
        choose(dir);
        return handler.chooseProject();
      },
    ],
  ] as const;

  test('notes it as recent when the window says that it is open', async () => {
    await handler.addRecentProject(id);

    expect(mockAddRecentProject).toHaveBeenCalledWith(id);
  });

  test('from the folder picker leaves Recent as it is, because the author can still cancel', async () => {
    choose(dir);

    await expect(handler.chooseProject()).resolves.toBe(id);

    expect(mockAddRecentProject).not.toHaveBeenCalled();
  });

  test('that was just made leaves Recent as it is, until the window opens it', async () => {
    await handler.gitInitRepo('/localFileSystem/new', 'work');

    expect(mockAddRecentProject).not.toHaveBeenCalled();
  });

  /** Refuses to open the project from every place, without a trace. */
  async function refusedFrom(open: () => Promise<unknown>) {
    const reason = await refusal(open, mockUserData);
    expect(mockAddRecentProject).not.toHaveBeenCalled();
    return reason;
  }

  const linked: [string, () => void][] = [
    ['leads to a folder', () => undefined],
    [
      'leads to a browser project',
      () => write(path.join(outside, '.rapid-git', 'HEAD'), 'ref: x'),
    ],
    ['leads nowhere', () => fs.rmSync(outside, { recursive: true })],
  ];
  for (const [from, open] of opened)
    for (const [where, change] of linked)
      test(`from ${from} is refused when its folder is a link that ${where}`, async () => {
        fs.rmSync(dir, { recursive: true });
        fs.symlinkSync(outside, dir);
        change();

        expect(await refusedFrom(open)).toBe(isLinkedProject);
      });

  test('from a picker that names a link by where it leads is refused by its own name', async () => {
    fs.symlinkSync(outside, path.join(projects, 'alias'));
    choose(outside);

    expect(await refusedFrom(() => handler.chooseProject())).toContain(
      `The project folder "alias" ${isLink}`,
    );
  });

  test('from the folder picker is refused by the name the window looks for', async () => {
    for (const folder of [outside, path.join(projects, 'gone')]) {
      choose(folder);

      await expect(handler.chooseProject()).rejects.toMatchObject({
        name: 'ProjectRefusedError',
      });
    }
  });

  test('from the folder picker is refused when the folder is gone', async () => {
    fs.rmSync(dir, { recursive: true });
    choose(dir);

    expect(await refusedFrom(() => handler.chooseProject())).toBe(
      `There is no project folder "${id}".`,
    );
  });

  test('is refused while the disk that holds all projects is gone', async () => {
    const disk = path.join(mockUserData, 'disk');
    fs.renameSync(projects, disk);
    fs.symlinkSync(disk, projects);
    // The disk goes while the folder picker is open.
    jest.mocked(dialog.showOpenDialog).mockImplementation(async () => {
      fs.rmSync(disk, { recursive: true });
      return { canceled: false, filePaths: [dir] };
    });

    for (const open of [
      () => handler.chooseProject(),
      () => handler.addRecentProject(id),
    ])
      await expect(open()).rejects.toMatchObject({
        name: 'ProjectRefusedError',
        message: expect.stringContaining('Connect the disk it is on'),
      });
    expect(mockAddRecentProject).not.toHaveBeenCalled();
  });

  for (const name of ['', '.', '..', 'a/b', 'a\\b'])
    test(`refuses "${name}" as the name of its folder`, async () => {
      expect(await refusal(() => handler.addRecentProject(name))).toContain(
        'not the name of a project folder',
      );
      expect(mockAddRecentProject).not.toHaveBeenCalled();
    });
});

describe('choosing a folder for a new project', () => {
  const create = (name: string) =>
    handler.gitInitRepo(`/localFileSystem/${name}`, 'work');
  const clone = (name: string) =>
    handler.cloneRepo(
      `/localFileSystem/${name}`,
      'https://example.com/course.git',
      'work',
      false,
      '',
      '',
    );

  for (const name of [id, id.toUpperCase(), 'Café'])
    test(`keeps the files already under ${name}`, async () => {
      write(path.join(projects, 'Cafe\u0301', 'old.md'), 'Original');
      for (const operation of [create, clone]) {
        expect(await refusal(() => operation(name), projects)).toContain(
          'already in use',
        );
      }
    });

  test('stops when the projects cannot be listed', async () => {
    const { readdir } = fs.promises;
    jest.spyOn(fs.promises, 'readdir').mockImplementation(async (...args) => {
      if (args[0] === projects) throw new Error('Listing failed');
      return readdir(...args);
    });
    for (const operation of [create, clone]) {
      await expect(operation('copy')).rejects.toThrow();
      expect(fs.existsSync(path.join(projects, 'copy'))).toBe(false);
    }
  });

  test('keeps a project that arrives after the listing', async () => {
    const folder = path.join(projects, 'copy');
    const { mkdir } = fs.promises;
    jest.spyOn(fs.promises, 'mkdir').mockImplementation(async (...args) => {
      if (args[0] === folder) write(path.join(folder, 'notes.md'), 'Original');
      return mkdir(...args);
    });
    await expect(clone('copy')).rejects.toThrow('EEXIST');
    expect(contents(folder)).toEqual({ 'notes.md': 'Original' });
  });

  test('gives a new name to one project at a time', async () => {
    const outcomes = await Promise.allSettled([
      create('first'),
      create('FIRST'),
    ]);
    expect(
      outcomes.filter(({ status }) => status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      fs.readdirSync(projects).filter((name) => name.toLowerCase() === 'first'),
    ).toHaveLength(1);
  });
});

describe('the first project of a new installation', () => {
  const goOn = async () => true;
  /** The calls of the window for a new project, up to its first Git data. */
  const make = async () => {
    await handler.makeProjectsFolder();
    await handler.gitInitRepo('/localFileSystem/first', 'work');
    await handler.openProject('first', goOn);
  };
  const isAway = {
    name: 'ProjectRefusedError',
    message: expect.stringContaining('Connect the disk it is on'),
  };

  test('is made while there is no projects folder', async () => {
    fs.rmSync(projects, { recursive: true });

    await make();

    expect(read(path.join(projects, 'first', '.git', 'HEAD'))).toContain(
      'work',
    );
  });

  test('leaves the projects that are there as they are', async () => {
    await handler.makeProjectsFolder();

    expect(contents(projects)).toEqual({ [id]: 'folder', [`${id}/a.md`]: 'a' });
  });

  test('makes no folder when an existing project is opened', async () => {
    fs.rmSync(projects, { recursive: true });

    await expect(handler.openProject(id, goOn)).rejects.toMatchObject(isAway);

    expect(contents(base)).toEqual({});
  });

  for (const [name, link] of [
    ['projects folder', projects],
    ['RapidCMI5 folder', base],
  ])
    test(`is refused while the ${name} is a link to a disk that is gone`, async () => {
      // The place where the disk was connected is still there.
      const place = path.join(mockUserData, 'place');
      fs.mkdirSync(place);
      fs.rmSync(link, { recursive: true });
      fs.symlinkSync(path.join(place, 'disk'), link);
      const before = contents(mockUserData);

      try {
        await expect(make()).rejects.toMatchObject(isAway);
        expect(contents(mockUserData)).toEqual(before);
      } finally {
        fs.rmSync(place, { recursive: true });
      }
    });

  test('is refused while a file has the name of the projects folder', async () => {
    fs.rmSync(projects, { recursive: true });
    write(projects, 'a file');

    await expect(make()).rejects.toMatchObject(isAway);

    expect(read(projects)).toBe('a file');
  });

  test('names no path of the computer when the folder cannot be made', async () => {
    fs.rmSync(projects, { recursive: true });
    jest.spyOn(fs.promises, 'mkdir').mockRejectedValue(
      Object.assign(new Error(`EACCES: mkdir '${projects}'`), {
        code: 'EACCES',
      }),
    );

    expect(await refusal(() => handler.makeProjectsFolder())).toBe(
      'Could not create the folder that holds the projects (EACCES).',
    );
  });
});

/** Why a folder that is no project is not opened, chosen by the path it has and by the real one. */
async function choiceRefusals(folder: string) {
  const reasons = [];
  for (const chosen of [folder, fs.realpathSync(folder)]) {
    jest
      .mocked(dialog.showOpenDialog)
      .mockResolvedValue({ canceled: false, filePaths: [chosen] });
    reasons.push(
      await refusal(() => handler.chooseProject(), fs.realpathSync(projects)),
    );
  }
  return reasons;
}
const notAProject =
  'Choose the folder of one project, directly inside the folder that holds the projects.';

const wrongChoices: [string, () => string][] = [
  [
    'a folder deeper down with the name of a project',
    () => path.join(projects, 'other', id),
  ],
  ['the folder that holds the projects', () => projects],
  ['the RapidCMI5 folder', () => base],
  ['a folder elsewhere', () => outside],
];
for (const [name, folder] of wrongChoices)
  test(`the folder picker does not open ${name}`, async () => {
    fs.mkdirSync(path.join(projects, 'other', id), { recursive: true });

    expect(await choiceRefusals(folder())).toEqual([notAProject, notAProject]);
    expect(mockAddRecentProject).not.toHaveBeenCalled();
  });

describe.each([
  ['the user data folder', () => mockUserData, 'userData'],
  ['the RapidCMI5 folder', () => base, 'RapidCMI5'],
  ['the projects folder', () => projects, 'localFileSystem'],
])('when %s is a link', (_name, linked, name) => {
  const elsewhere = `${mockUserData}-${name}`;

  beforeEach(() => {
    fs.rmSync(elsewhere, { recursive: true, force: true });
    fs.renameSync(linked(), elsewhere);
    fs.symlinkSync(elsewhere, linked());
  });

  afterEach(() => {
    fs.unlinkSync(linked());
    fs.renameSync(elsewhere, linked());
  });

  test('a project saves, stages, commits and checks out', async () => {
    fs.renameSync(dir, path.join(projects, 'other-project'));
    await handler.gitInitRepo(project, 'work');
    await handler.writeFile(`${project}/course/a.md`, 'new');
    await handler.gitAdd(project, 'course/a.md');
    await handler.gitCommit(project, 'New', author.name, author.email);
    await handler.gitCheckout(project, 'work');

    expect(read(path.join(dir, 'course', 'a.md'))).toBe('new');
    const [{ oid }] = await git.log({ fs, dir });
    expect(await git.listFiles({ fs, dir, ref: oid })).toEqual(['course/a.md']);
  });

  test('the folder picker opens a project named by where the link leads', async () => {
    jest.mocked(dialog.showOpenDialog).mockResolvedValue({
      canceled: false,
      filePaths: [fs.realpathSync(dir)],
    });

    await expect(handler.chooseProject()).resolves.toBe(id);
  });

  for (const [choice, folder] of wrongChoices)
    test(`the folder picker does not open ${choice}`, async () => {
      fs.mkdirSync(path.join(projects, 'other', id), { recursive: true });

      expect(await choiceRefusals(folder())).toEqual([
        notAProject,
        notAProject,
      ]);
      expect(mockAddRecentProject).not.toHaveBeenCalled();
    });

  test('a project is located and changed where the link leads', async () => {
    const real = path.join(fs.realpathSync(projects), id);

    await expect(handler.getProjectLocation(id)).resolves.toEqual({
      name: id,
      path: real,
    });
    // A save puts its file in place by one of these.
    const link = jest.spyOn(fs.promises, 'link');
    const rename = jest.spyOn(fs.promises, 'rename');
    fs.renameSync(dir, path.join(projects, 'other-project'));
    await handler.gitInitRepo(project, 'work');
    await handler.writeFile(`${project}/b.md`, 'b');
    await handler.gitAdd(project, 'b.md');
    await handler.writeFile('/gitfs/player/index.html', 'player');

    const written = [...link.mock.calls, ...rename.mock.calls].map(([, file]) =>
      String(file),
    );
    expect(written).toContain(path.join(real, 'b.md'));
    expect(written).toContain(path.join(real, '.git', 'index'));
    expect(written.filter((file) => !file.startsWith(real))).toEqual([
      path.join(fs.realpathSync(base), 'gitfs', 'player', 'index.html'),
    ]);
  });

  test('the folder that holds the projects stays', async () => {
    expect(
      await refusal(() => handler.rm('/localFileSystem', true), elsewhere),
    ).toContain('cannot be moved or deleted');
  });

  test('the entry of the projects folder stays, by whatever name a disk finds it', async () => {
    const entry = path.join(fs.realpathSync(base), 'localFileSystem');

    await expect(
      assertNotProjectsFolder(await resolveRoots(base), entry),
    ).rejects.toThrow('cannot be moved or deleted');
  });
});
