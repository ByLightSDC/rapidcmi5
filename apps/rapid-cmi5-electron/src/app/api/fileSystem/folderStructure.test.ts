import fs from 'fs';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-folders-'));

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData, isPackaged: true },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  RC5_FILENAME: 'RC5.yaml',
  ...jest.requireActual(
    '../../../../../../packages/common/src/lib/courseBuilders/slideFiles',
  ),
}));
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

test('the names of files are not given in part when all of them are needed', async () => {
  const readNames = () =>
    handler.getFolderStructure(course, 'course', false, false, true);
  const names = await readCourse(false);
  expect(await readNames()).toEqual(names);

  failReadsOf(lesson, 'readdir', 'EIO');

  await expect(readNames()).rejects.toThrow('The disk failed.');
});

test('all names of files can be given when a folder is removed meanwhile', async () => {
  failReadsOf(lesson, 'readdir', 'ENOENT');

  const nodes = await handler.getFolderStructure(
    course,
    'course',
    false,
    false,
    true,
  );
  expect(nodes.map(({ name }) => name)).toEqual(['lesson', 'RC5.yaml']);
});

test('the names of files are given also when a folder cannot be read', async () => {
  failReadsOf(lesson, 'readdir', 'EIO');

  expect((await readCourse(false)).map(({ name }) => name)).toEqual([
    'lesson',
    'RC5.yaml',
  ]);
});

describe('a course that lists its slides', () => {
  const listed = path.join(mockUserData, 'RapidCMI5', 'localFileSystem/listed');
  const put = (name: string, text: string | Buffer) => {
    const file = path.join(listed, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const listSlides = (...filepaths: unknown[]) =>
    put(
      'RC5.yaml',
      JSON.stringify({
        blocks: [
          { aus: [{ slides: filepaths.map((filepath) => ({ filepath })) }] },
        ],
      }),
    );
  /** The files of the lesson folder, by name. */
  const readLesson = async () => {
    const tree = await handler.getFolderStructure(
      '/localFileSystem/listed',
      'listed',
      true,
    );
    const { children = [] } = tree.find(({ name }) => name === 'intro') ?? {};
    return Object.fromEntries(children.map((node) => [node.name, node]));
  };

  beforeEach(() => fs.mkdirSync(listed, { recursive: true }));
  afterEach(() => fs.rmSync(listed, { recursive: true, force: true }));

  test.each(['one.MD', 'one.mdx', 'one.markdown', 'one.txt', 'one'])(
    'gives the text of the slide %s',
    async (name) => {
      put(`intro/${name}`, 'The text of the slide é');
      listSlides(`listed/intro/${name}`);

      expect((await readLesson())[name].content).toBe(
        'The text of the slide é',
      );
    },
  );

  test('gives the text of a slide with a path from an earlier folder', async () => {
    put('intro/one.mdx', 'The text');
    listSlides('intro/one.mdx');

    expect((await readLesson())['one.mdx'].content).toBe('The text');
  });

  test.each([
    'listed/intro/./one.mdx',
    'listed/intro//one.mdx',
    './listed/intro/one.mdx',
  ])('gives the text of the slide with the path %s', async (filepath) => {
    put('intro/one.mdx', 'The text');
    listSlides(filepath);

    expect((await readLesson())['one.mdx'].content).toBe('The text');
  });

  test.each([
    ['listed/intro/one.mdx', 'archive/listed/intro/one.mdx'],
    ['intro/one.mdx', 'archive/intro/one.mdx'],
  ])(
    'gives the text of the slide %s when its copy %s cannot be read',
    async (filepath, copy) => {
      put('intro/one.mdx', 'The text');
      put(copy, 'The text of the copy');
      listSlides(filepath);
      failReadsOf(path.join(listed, copy), 'readFile', 'EACCES');

      expect((await readLesson())['one.mdx'].content).toBe('The text');
    },
  );

  test('fails when a slide cannot be read', async () => {
    put('intro/one.mdx', 'The text');
    listSlides('listed/intro/one.mdx');
    failReadsOf(path.join(listed, 'intro/one.mdx'), 'readFile', 'EACCES');

    await expect(readLesson()).rejects.toThrow('The disk failed.');
  });

  test('does not follow a link in place of the course file', async () => {
    const outside = path.join(mockUserData, 'outside.yaml');
    put('intro/one.mdx', 'The text');
    listSlides('listed/intro/one.mdx');
    fs.renameSync(path.join(listed, 'RC5.yaml'), outside);
    fs.symlinkSync(outside, path.join(listed, 'RC5.yaml'));

    expect((await readLesson())['one.mdx']).not.toHaveProperty('content');
  });

  test('gives an empty text for an empty slide', async () => {
    put('intro/one.mdx', '');
    listSlides('listed/intro/one.mdx');

    expect((await readLesson())['one.mdx'].content).toBe('');
  });

  test('keeps two slides whose endings differ only in case when a save renames one', async () => {
    put('intro/slide-1.MD', 'The first text');
    put('intro/slide-1.md', 'The second text');
    listSlides('listed/intro/slide-1.MD', 'listed/intro/slide-1.md');
    const before = await readLesson();
    expect(before['slide-1.MD'].content).toBe('The first text');
    expect(before['slide-1.md'].content).toBe('The second text');

    // A save gives the first slide the next free name.
    const lesson = '/localFileSystem/listed/intro';
    await handler.rename(`${lesson}/slide-1.MD`, `${lesson}/slide-1-1.md`);

    const after = await readLesson();
    expect(Object.keys(after).sort()).toEqual(['slide-1-1.md', 'slide-1.md']);
    expect(after['slide-1-1.md'].content).toBe('The first text');
    expect(after['slide-1.md'].content).toBe('The second text');
  });

  test('gives no contents of a file that is not a slide', async () => {
    put('intro/one.mdx', 'The text');
    put('intro/picture.png', Buffer.from([0x89, 0x50]));
    listSlides('listed/intro/one.mdx', '', ' ', 7, null);

    expect((await readLesson())['picture.png']).not.toHaveProperty('content');
  });

  test.each(['blocks: [', 'blocks: 1', '', 'blocks: [{ aus: [{}] }]'])(
    'gives the other files when the course file holds "%s"',
    async (text) => {
      put('intro/one.md', 'The text');
      put('RC5.yaml', text);

      expect((await readLesson())['one.md'].content).toBe('The text');
    },
  );

  describe('with a link in place of a slide', () => {
    const outside = path.join(mockUserData, 'outside.md');
    const link = path.join(listed, 'intro/one.md');
    const inApp = (name: string) => `/localFileSystem/listed/intro/${name}`;

    beforeEach(() => {
      fs.writeFileSync(outside, 'The text of another file');
      put('intro/two.md', 'The second text');
      listSlides('listed/intro/one.md', 'listed/intro/two.md');
      fs.symlinkSync(outside, link);
    });

    test('tells that it is a link and gives no text', async () => {
      const slide = (await readLesson())['one.md'];

      expect(slide).toMatchObject({ isBranch: false, isLink: true });
      expect(slide).not.toHaveProperty('content');
    });

    // A save writes an edited slide, moves a renamed one, and can move another
    // slide to a name that is taken.
    test.each([
      ['writes the slide', () => handler.writeFile(inApp('one.md'), '')],
      [
        'moves the slide',
        () => handler.rename(inApp('one.md'), inApp('new.md')),
      ],
      [
        'moves another slide there',
        () => handler.rename(inApp('two.md'), inApp('one.md')),
      ],
    ])('keeps the link and its target when a save %s', async (_step, save) => {
      await expect(save()).rejects.toThrow('is a link to another place');

      expect(fs.readlinkSync(link)).toBe(outside);
      expect(fs.readFileSync(outside, 'utf8')).toBe('The text of another file');
      expect(fs.readFileSync(path.join(listed, 'intro/two.md'), 'utf8')).toBe(
        'The second text',
      );
    });

    test('keeps the link and its target when the lesson moves', async () => {
      await handler.rename(
        '/localFileSystem/listed/intro',
        '/localFileSystem/listed/start',
      );

      expect(fs.readlinkSync(path.join(listed, 'start/one.md'))).toBe(outside);
      expect(fs.readFileSync(outside, 'utf8')).toBe('The text of another file');
    });
  });
});
