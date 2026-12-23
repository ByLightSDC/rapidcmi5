import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import { cmi5Builder } from '../cmi5Builder/build';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-leftovers-'));

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData, isPackaged: true },
  dialog: {},
}));
// The export copies the course folder and packs it. What it adds to the copy is
// of no interest here.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  generateCourseJson: () => ({}),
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
const temporary = (name: string) => `.rc5-tmp-${name}-0123456789abcdef`;
const leftovers = [
  ['course', temporary('slide.md')],
  ['.git', temporary('index')],
  ['.git', 'refs', 'heads', temporary('main')],
].map((parts) => path.join(dir, ...parts));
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

beforeEach(() => {
  for (const file of leftovers) {
    fs.writeFileSync(file, 'half of a sli');
    fs.utimesSync(file, 1, 1);
  }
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

  const zip = await new cmi5Builder().buildZip(
    path.join(dir, 'course'),
    [],
    'course',
    'course',
  );

  const packed = fs.readFileSync(zip ?? '');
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

test('a project that is a link is not opened, and nothing behind it is removed', async () => {
  const link = path.join(path.dirname(dir), 'linked');
  fs.symlinkSync(dir, link);

  await expect(handler.openProject('linked', async () => true)).rejects.toThrow(
    'is a link',
  );

  expect(leftovers.every((file) => fs.existsSync(file))).toBe(true);
  fs.unlinkSync(link);
});
