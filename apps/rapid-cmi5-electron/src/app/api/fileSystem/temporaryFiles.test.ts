import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import { cmi5Builder } from '../cmi5Builder/build';
import { ElectronFsHandler } from './fileSystem';
import { temporaryPath } from './temporaryFiles';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-leftovers-'));

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData, isPackaged: true },
  dialog: {},
}));
// The export copies the course folder and packs it. What it adds to the copy is
// of no interest here.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  readCourseForExport: () => ({ courseData: {}, folder: 'course' }),
  generateCmi5Xml: () => '',
  generateCourseDist: (
    course: string,
    output: string,
    _data: unknown,
    files: { copy: (from: string, to: string, options: object) => unknown },
  ) => files.copy(course, path.join(output, 'course'), { recursive: true }),
}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
}));

// A process that is killed while it saves leaves a temporary file. The cases
// put such files on a real disk, as one before this process left them.

const id = 'course-project';
const project = `/localFileSystem/${id}`;
const dir = path.join(mockUserData, 'RapidCMI5', project);
const slide = path.join(dir, 'course', 'slide.md');
const authors = 'course/.rc5-tmp-notes-0123456789abcdef';
let leftovers: string[];

/** Leaves the temporary file of a save, by default as a process before this one did. */
async function leave(target: string, before = 60_000) {
  const now = jest.spyOn(performance, 'now').mockReturnValue(-before);
  const file = await temporaryPath(target);
  now.mockRestore();
  fs.writeFileSync(file, 'half of a sli');
  fs.utimesSync(file, 1, 1);
  return file;
}
const inProject = (file: string) => path.relative(dir, file);
const handler = new ElectronFsHandler(false);

beforeAll(async () => {
  fs.mkdirSync(path.join(dir, 'course'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'course', 'slide.md'), 'text');
  await git.init({ fs, dir, defaultBranch: 'main' });
  await git.add({ fs, dir, filepath: 'course/slide.md' });
  await git.commit({
    fs,
    dir,
    message: 'First',
    author: { name: 'Author', email: 'author@example.com' },
  });
});

beforeEach(async () => {
  leftovers = [
    await leave(slide),
    await leave(path.join(dir, '.git', 'index')),
    await leave(path.join(dir, '.git', 'refs', 'heads', 'main')),
  ];
});

afterEach(() => {
  for (const file of [...leftovers, path.join(dir, authors)])
    fs.rmSync(file, { recursive: true, force: true });
});

afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

test('a temporary file is not listed', async () => {
  const names = (await handler.readdir(`${project}/course`)).map(
    ({ name }) => name,
  );

  expect(names).toEqual(['slide.md']);
});

test('a temporary file is not in the tree of the project', async () => {
  const [course] = await handler.getFolderStructure(project, '', true, true);

  expect(course.children?.map(({ name }) => name)).toEqual(['slide.md']);
});

test('a temporary file is neither a change nor a branch in Git', async () => {
  expect(await handler.getStatus(project)).toEqual([
    ['course/slide.md', 1, 1, 1],
  ]);
  expect(await handler.getAllGitBranches(project)).toEqual(['main']);
});

test('a temporary file is not packed into an exported course', async () => {
  const resources = path.join(mockUserData, 'resources');
  fs.mkdirSync(path.join(resources, 'assets', 'cc-cmi5-player-dist'), {
    recursive: true,
  });
  Object.defineProperty(process, 'resourcesPath', {
    value: resources,
    configurable: true,
  });

  const { tempPath } = await new cmi5Builder().buildZip(
    path.join(dir, 'course'),
    () => handler.getExportTree(`${project}/course`),
    'course',
    'course',
    dir,
  );

  const packed = fs.readFileSync(tempPath);
  expect(packed.includes('course/slide.md')).toBe(true);
  expect(packed.includes('.rc5-tmp-')).toBe(false);
});

test('opening the project removes what an earlier process left', async () => {
  await handler.openProject(id, async () => false);

  expect(leftovers.filter((file) => fs.existsSync(file))).toEqual([]);
  expect(fs.readFileSync(path.join(dir, 'course', 'slide.md'), 'utf8')).toBe(
    'text',
  );
});

test('a temporary file is not staged by its name', async () => {
  await expect(
    handler.gitAdd(project, inProject(leftovers[0])),
  ).rejects.toThrow('This is a temporary file of a save');

  expect(await git.listFiles({ fs, dir })).toEqual(['course/slide.md']);
});

test('a file of the author with a similar name is one like any other', async () => {
  const file = path.join(dir, authors);
  const name = path.basename(authors);
  fs.writeFileSync(file, 'notes');
  fs.utimesSync(file, 1, 1);

  await handler.openProject(id, async () => false);

  expect(fs.readFileSync(file, 'utf8')).toBe('notes');
  expect(
    (await handler.readdir(`${project}/course`)).map((entry) => entry.name),
  ).toContain(name);
  const [course] = await handler.getFolderStructure(project, '');
  expect(course.children?.map((entry) => entry.name)).toContain(name);
  expect(await handler.getStatus(project)).toContainEqual([authors, 0, 2, 0]);
  await handler.gitAdd(project, authors);
  expect(await handler.getStatus(project)).toContainEqual([authors, 0, 2, 2]);
  await handler.gitRemove(project, authors);
});

test('a folder with the name of a temporary file is shown and stays', async () => {
  fs.rmSync(leftovers[0]);
  fs.mkdirSync(leftovers[0]);

  await handler.openProject(id, async () => false);

  expect(await handler.readdir(`${project}/course`)).toContainEqual({
    name: path.basename(leftovers[0]),
    isFile: false,
    isDirectory: true,
  });
});

test('a temporary file that was staged outside the app is shown and stays', async () => {
  const filepath = inProject(leftovers[0]);
  await git.add({ fs, dir, filepath });
  try {
    await handler.openProject(id, async () => false);

    expect(fs.existsSync(leftovers[0])).toBe(true);
    expect(await handler.getStatus(project)).toContainEqual([
      filepath,
      0,
      2,
      2,
    ]);
  } finally {
    await git.remove({ fs, dir, filepath });
  }
});

test('opening the project keeps the temporary file of this process', async () => {
  const own = await leave(slide, 0);
  try {
    await handler.openProject(id, async () => false);
    expect(fs.existsSync(own)).toBe(true);
  } finally {
    fs.rmSync(own);
  }
});

test('the key that proves whose file it is can be read by nobody else', () => {
  const key = path.join(mockUserData, 'temporary-files-key');

  expect(fs.statSync(key).mode & 0o777).toBe(0o600);
});

test('a project that is a link is not opened, and nothing behind it is removed', async () => {
  const link = path.join(path.dirname(dir), 'linked');
  fs.symlinkSync(dir, link);

  await expect(handler.openProject('linked', async () => true)).rejects.toThrow(
    'is a link',
  );

  expect(leftovers.every((file) => fs.existsSync(file))).toBe(true);
  fs.unlinkSync(link);
});
