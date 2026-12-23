import { dialog } from 'electron';
import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-paths-'));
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

async function commitProject(at = dir) {
  await git.init({ fs, dir: at, defaultBranch: 'main' });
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
  const changes: [string, () => Promise<unknown>][] = [
    ['stage', () => handler.gitAdd(project, 'a.md')],
    ['stage a deletion', () => handler.gitRemove(project, 'course/RC5.yaml')],
    ['unstage', () => handler.gitResetIndex(project, 'a.md')],
    ['commit', () => handler.gitCommit(project, 'New', 'A', 'a@example.com')],
    ['set a setting', () => handler.setGitConfig(project, 'user.name', 'A')],
    ['add a remote', () => handler.gitAddRemote(project, 'https://host/x')],
    ['write a branch', () => handler.gitWriteRef(project, 'x', 'a'.repeat(40))],
    ['check out', () => handler.gitCheckout(project, 'main')],
    ['stash', () => handler.gitStash(project, 'push')],
    ['restore a stash', () => handler.gitStash(project, 'pop')],
    ['start a repository', () => handler.gitInitRepo(project, 'main')],
    ['push', () => handler.pushRepo(project, 'a', 'b')],
    ['pull', () => handler.pullRepo(project, 'main', 'a', 'b')],
    [
      'clone',
      () => handler.cloneRepo(project, 'https://host/x', 'main', false, '', ''),
    ],
    [
      'revert a file',
      () => handler.revertFileToHEAD(project, `${project}/a.md`),
    ],
  ];

  for (const [action, run] of changes)
    test(`is not changed through a linked .git to ${action}`, async () => {
      await commitProject(outside);
      fs.symlinkSync(path.join(outside, '.git'), path.join(dir, '.git'));

      expect(await refusal(run)).toContain(`".git" ${isLink}`);
    });

  for (const [action, run] of changes)
    test(`is not changed where a .git file leads to ${action}`, async () => {
      await commitProject(outside);
      write(path.join(dir, '.git'), `gitdir: ${path.join(outside, '.git')}\n`);

      expect(await refusal(run)).toContain('kept in another place');
    });

  for (const [action, run] of changes)
    test(`is not changed in a linked project folder to ${action}`, async () => {
      await commitProject(outside);
      fs.rmSync(dir, { recursive: true });
      fs.symlinkSync(outside, dir);

      expect(await refusal(run)).toContain(
        `The project folder "${id}" ${isLink}`,
      );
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
    await git.checkout({ fs, dir, ref: 'main' });
    linkOutside('media');
    const before = contents(outside);

    await expect(handler.gitCheckout(project, 'other')).rejects.toThrow();

    expect(contents(outside)).toEqual(before);
    expect(await handler.getCurrentBranch(project)).toBe('main');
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

  for (const folder of ['objects', 'refs'])
    test(`does not commit through a linked .git/${folder}`, async () => {
      await commitProject();
      write(path.join(dir, 'course', 'RC5.yaml'), 'title: new');
      await git.add({ fs, dir, filepath: 'course/RC5.yaml' });
      linkOutside(`.git/${folder}`);

      expect(
        await refusal(() =>
          handler.gitCommit(project, 'New', author.name, author.email),
        ),
      ).toContain(`".git/${folder}" ${isLink}`);
    });

  test('writes and removes the links and files a repository holds', async () => {
    await commitProject();
    await git.branch({ fs, dir, ref: 'other', checkout: true });
    fs.symlinkSync('course/RC5.yaml', path.join(dir, 'manifest'));
    write(path.join(dir, 'deep', 'er', 'b.md'), 'b');
    await git.add({ fs, dir, filepath: 'manifest' });
    await git.add({ fs, dir, filepath: 'deep/er/b.md' });
    await git.commit({ fs, dir, message: 'Link', author });

    await handler.gitCheckout(project, 'main');
    expect(fs.existsSync(path.join(dir, 'deep', 'er', 'b.md'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'manifest'))).toBe(false);
    await handler.gitCheckout(project, 'other');

    expect(fs.readlinkSync(path.join(dir, 'manifest'))).toBe('course/RC5.yaml');
    expect(read(path.join(dir, 'deep', 'er', 'b.md'))).toBe('b');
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

  for (const [from, open] of opened)
    test(`from ${from} notes it as recent`, async () => {
      await open();

      expect(mockAddRecentProject).toHaveBeenCalledWith(id);
    });

  for (const [from, open] of opened)
    test(`from ${from} is refused when its folder is a link`, async () => {
      fs.rmSync(dir, { recursive: true });
      fs.symlinkSync(outside, dir);

      expect(await refusal(open)).toContain(
        `The project folder "${id}" ${isLink}. Nothing was changed. Move the project into the RapidCMI5 folder, or link the whole RapidCMI5 folder instead.`,
      );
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
    await handler.gitInitRepo(project, 'main');
    await handler.writeFile(`${project}/course/a.md`, 'new');
    await handler.gitAdd(project, 'course/a.md');
    await handler.gitCommit(project, 'New', author.name, author.email);
    await handler.gitCheckout(project, 'main');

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

  test('the folder that holds the projects stays', async () => {
    expect(
      await refusal(() => handler.rm('/localFileSystem', true), elsewhere),
    ).toContain('cannot be moved or deleted');
  });
});
