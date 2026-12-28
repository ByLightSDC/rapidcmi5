import fs from 'fs';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-folders-'));

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData, isPackaged: true },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
}));

const course = '/localFileSystem/project/course';
const dir = path.join(mockUserData, 'RapidCMI5', course);
const lesson = path.join(dir, 'lesson');
const slide = path.join(lesson, 'one.md');
const handler = new ElectronFsHandler(false);

const readCourse = (getContents: boolean) =>
  handler.getFolderStructure(course, 'course', getContents);

/** Fails the reads of one file or folder, as a disk with an error does. */
const failReadsOf = (
  target: string,
  method: 'readFile' | 'readdir',
  code: string,
) => {
  const read = fs.promises[method] as (...args: unknown[]) => Promise<unknown>;
  jest
    .spyOn(fs.promises, method)
    .mockImplementation(((...args: unknown[]) =>
      String(args[0]) === target
        ? Promise.reject(Object.assign(new Error('The disk failed.'), { code }))
        : Reflect.apply(read, fs.promises, args)) as never);
};

beforeAll(() => {
  fs.mkdirSync(lesson, { recursive: true });
  fs.writeFileSync(path.join(dir, 'RC5.yaml'), 'courseTitle: Course');
  fs.writeFileSync(slide, 'The first text');
  fs.writeFileSync(path.join(lesson, 'two.md'), 'The second text');
});
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

test.each([
  ['a file', slide, 'readFile', 'EIO'],
  ['a file that is removed meanwhile', slide, 'readFile', 'ENOENT'],
  ['a folder', lesson, 'readdir', 'EIO'],
] as const)(
  'the contents of a course are not given when %s cannot be read',
  async (_part, target, method, code) => {
    failReadsOf(target, method, code);

    await expect(readCourse(true)).rejects.toThrow('The disk failed.');
  },
);

test('the names of files are given also when a folder cannot be read', async () => {
  failReadsOf(lesson, 'readdir', 'EIO');

  expect((await readCourse(false)).map(({ name }) => name)).toEqual([
    'lesson',
    'RC5.yaml',
  ]);
});
