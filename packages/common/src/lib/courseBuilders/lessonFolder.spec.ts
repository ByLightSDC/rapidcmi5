// @vitest-environment jsdom
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import browserPath from 'path-browserify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CourseData } from '../types';
import { FsOperations, generateCourseDist } from './generateAuConfigs';
import { generateCmi5Xml } from './generateCmi5Xml';
import { checkOutputFolders } from './lessonFolder';

/** The path functions that each builder hands over. */
const BUILDERS = [
  ['web', browserPath],
  ['desktop', path.posix],
  ...(path === path.posix ? [] : [['command line', path] as const]),
] as const;
type PathFunctions = (typeof BUILDERS)[number][1];

const fsOperations: FsOperations = {
  readFile: (file, encoding) =>
    encoding === 'utf-8' ? fs.readFile(file, 'utf8') : fs.readFile(file),
  writeFile: (file, content) => fs.writeFile(file, content),
  deleteFolder: (folder, options) => fs.rm(folder, options),
  copy: (source, target, options) => fs.cp(source, target, options),
  mkdir: async (folder, options) => {
    await fs.mkdir(folder, options);
  },
};

let temporaryDirectory: string;
let coursePath: string;
let playerPath: string;

beforeEach(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(tmpdir(), 'lesson-folder-'));
  coursePath = path.join(temporaryDirectory, 'project', 'lab');
  playerPath = path.join(temporaryDirectory, 'output', 'player');
  await writeFiles(coursePath, {
    'RC5.yaml': 'courseTitle: Lab',
    'intro/slide-1.md': '# Intro',
  });
  await writeFiles(playerPath, {
    'index.html': '<base href="/"><script src="main.js"></script>',
    'cfg.json': '{"assets":"./assets"}',
    'favicon.ico': 'icon',
    'compiled_course/blocks/earlier/config.json': 'the last build',
  });
});

afterEach(async () => {
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

async function writeFiles(folder: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(folder, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
}

/** Reads every folder and file below a folder, with the text of the files. */
async function readTree(folder: string): Promise<Record<string, string>> {
  const entries = await fs.readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  const tree = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(entry.parentPath, entry.name);
      const name = path.relative(folder, entryPath);
      return entry.isDirectory()
        ? [`${name}/`, '']
        : [name, await fs.readFile(entryPath, 'utf8')];
    }),
  );
  return Object.fromEntries(tree);
}

/** A course as it is read from RC5.yaml, where nothing checks the paths. */
function makeCourse(
  dirPath: unknown,
  names = { blockName: 'Week 1', auName: 'Intro' },
): CourseData {
  return JSON.parse(
    JSON.stringify({
      courseId: 'https://example.test/lab',
      courseTitle: 'Lab',
      blocks: [
        {
          blockName: names.blockName,
          aus: [
            { auName: 'First lesson', dirPath: 'lab/first', slides: [] },
            { auName: names.auName, dirPath, slides: [] },
          ],
        },
      ],
    }),
  );
}

interface Lesson {
  blockName: string;
  auName: string;
  dirPath?: string;
}
const makeLessons = (lessons: Lesson[]): CourseData => ({
  courseId: 'https://example.test/lab',
  courseTitle: 'Lab',
  blocks: lessons.map(({ blockName, auName, dirPath }) =>
    JSON.parse(
      JSON.stringify({ blockName, aus: [{ auName, dirPath, slides: [] }] }),
    ),
  ),
});

const build = (
  course: CourseData,
  { join, relative }: PathFunctions,
  courseFolder = 'lab',
) =>
  generateCourseDist(
    coursePath,
    playerPath,
    course,
    fsOperations,
    join,
    relative,
    courseFolder,
  );

/** Follows the link of a lesson in the manifest to its folder. */
function findLinkedFolder(course: CourseData, lesson = 1): string {
  const manifest = new DOMParser().parseFromString(
    generateCmi5Xml(course),
    'application/xml',
  );
  const link = manifest.querySelectorAll('au > url')[lesson].textContent ?? '';
  const { pathname } = new URL(link, 'https://example.test/');
  return path.join(playerPath, path.dirname(decodeURIComponent(pathname)));
}

describe.each(BUILDERS)('the lesson folders of the %s builder', (_, paths) => {
  const examples = <T>(rows: T[]) =>
    paths === browserPath ? rows.slice(0, 1) : rows;
  it.each(
    examples([
      ['a renamed folder', 'lab/renamed-intro', 'lab/renamed-intro'],
      [
        'an oddly named folder',
        "lab/..Intro (1) & it's 日本語...",
        "lab/..Intro (1) & it's 日本語...",
      ],
    ]),
  )('get the same files as before for %s', async (_case, dirPath, folder) => {
    const course = makeCourse(dirPath);

    await build(course, paths);

    const lessonFiles = (name: string, index: number) => ({
      [`${name}/`]: '',
      [`${name}/config.json`]: JSON.stringify(
        course.blocks[0].aus[index],
        null,
        2,
      ),
      [`${name}/index.html`]: '<script src="../../../../main.js"></script>',
      [`${name}/cfg.json`]: '{"assets":"../../../../assets"}',
      [`${name}/favicon.ico`]: 'icon',
    });
    expect(
      await readTree(path.join(playerPath, 'compiled_course/blocks')),
    ).toEqual({
      'lab/': '',
      'lab/RC5.yaml': 'courseTitle: Lab',
      'lab/intro/': '',
      'lab/intro/slide-1.md': '# Intro',
      ...lessonFiles('lab/first', 0),
      ...lessonFiles(folder, 1),
    });
    expect(generateCmi5Xml(course)).toContain(
      `<url>compiled_course/blocks/${dirPath.replaceAll('&', '&amp;')}/index.html</url>`,
    );
  });

  it.each(
    examples([
      ['lab/./intro', 'lab/intro'],
      ['./lab/intro/', 'lab/intro'],
      ['lab//intro', 'lab/intro'],
      ['/lab/intro', 'lab/intro'],
      ['lab/first/../intro', 'lab/intro'],
      ['../blocks/lab/intro', 'lab/intro'],
      ['C:/lab/intro', 'C:/lab/intro'],
      ['lab\\intro', 'lab\\intro'],
      ['lab/first\\..\\intro', 'lab/first\\..\\intro'],
      ['.', '.'],
      ['../beside', '../beside'],
      ['..', '..'],
      ['lab/../../beside', '../beside'],
      ['..\\beside', '..\\beside'],
      ['../../..\\player\\intro', '../../..\\player\\intro'],
    ]),
  )('stay where they were for the path %j', async (dirPath, folder) => {
    const course = makeCourse(dirPath);

    await build(course, paths);

    const config = path.join(
      playerPath,
      'compiled_course/blocks',
      folder,
      'config.json',
    );
    expect(JSON.parse(await fs.readFile(config, 'utf8')).auName).toBe('Intro');
    expect(generateCmi5Xml(course)).toContain(
      `<url>compiled_course/blocks/${dirPath}/index.html</url>`,
    );
  });

  it('are linked to their files beside the folder of the course', async () => {
    const course = makeCourse('../beside');

    await build(course, paths);

    const folder = findLinkedFolder(course);
    expect(folder).toBe(path.join(playerPath, 'compiled_course/beside'));
    expect(await readTree(folder)).toEqual({
      'config.json': JSON.stringify(course.blocks[0].aus[1], null, 2),
      'index.html': '<script src="../../main.js"></script>',
      'cfg.json': '{"assets":"../../assets"}',
      'favicon.ico': 'icon',
    });
  });

  it.each(
    examples([
      '../../..',
      '../../../outside',
      'lab/../../../../outside',
      '/../../../outside',
      'C:/../../../../outside',
      '..\\..\\..\\outside',
      'lab\\..\\..\\..\\..\\outside',
      'lab\\intro/../../../../outside',
    ]),
  )('are refused before the output changes for %j', async (dirPath) => {
    const before = await readTree(temporaryDirectory);

    await expect(build(makeCourse(dirPath), paths)).rejects.toThrow(
      `The path "${dirPath}" of the lesson "Intro" in RC5.yaml is not allowed, ` +
        'because it leads out of the course package. Remove the ".." from it.',
    );

    expect(await readTree(temporaryDirectory)).toEqual(before);
  });

  it.each(
    examples([
      '../..',
      '../.././',
      'lab/../../..',
      '/../..',
      'C:/../../..',
      '../../assets/..',
      '..\\..',
      'lab\\..\\..\\..',
    ]),
  )('are refused before they replace the player for %j', async (dirPath) => {
    const before = await readTree(temporaryDirectory);

    await expect(build(makeCourse(dirPath), paths)).rejects.toThrow(
      `The path "${dirPath}" of the lesson "Intro" in RC5.yaml is not allowed, ` +
        'because the lesson would replace files of the player. Give it a folder of its own.',
    );

    expect(await readTree(temporaryDirectory)).toEqual(before);
  });

  it('are refused before the output changes for a path that is a number', async () => {
    const before = await readTree(temporaryDirectory);

    await expect(build(makeCourse(2024), paths)).rejects.toThrow(
      'The folder path of the lesson "Intro" in RC5.yaml is not text. Put it in quotes.',
    );

    expect(await readTree(temporaryDirectory)).toEqual(before);
  });

  it.each(
    examples([
      '../../../outside',
      'lab/../../../../outside',
      '..\\..\\..\\outside',
    ]),
  )(
    'are refused before the output changes for the course folder %j',
    async (courseFolder) => {
      const before = await readTree(temporaryDirectory);

      await expect(
        build(makeCourse('lab/intro'), paths, courseFolder),
      ).rejects.toThrow(
        `The course folder "${courseFolder}" is not allowed, because it leads out of the course package. ` +
          'Remove the ".." from it.',
      );

      expect(await readTree(temporaryDirectory)).toEqual(before);
    },
  );
});

describe('the link of a lesson in the manifest', () => {
  it.each([
    ['a missing path', undefined, 'Week 1', 'Intro'],
    ['an empty path', '', 'Week 1', 'Intro'],
    ['an empty value', null, 'Week 1', 'Intro'],
    ['a missing path and a block name without letters', undefined, '第1', '!'],
    ['a missing path and names without letters', undefined, '週', '紹介'],
    ['an invisible character', 'lab/in\u0001tro', 'Week 1', 'Intro'],
    ['a code that is no character', 'lab/in\uFFFEtro', 'Week 1', 'Intro'],
    ['half of a pair', 'lab/in\uD83Dtro', 'Week 1', 'Intro'],
    ['a percent sign', 'lab/100% intro', 'Week 1', 'Intro'],
    ['a percent sign before digits', 'lab/my%20intro', 'Week 1', 'Intro'],
    ['a number sign', 'lab/C# intro', 'Week 1', 'Intro'],
    ['a question mark', 'lab/why?/intro', 'Week 1', 'Intro'],
  ])('leads to the files for %s', async (_case, dirPath, blockName, auName) => {
    const course = makeCourse(dirPath, { blockName, auName });

    await build(course, path);

    const config = path.join(findLinkedFolder(course), 'config.json');
    expect(JSON.parse(await fs.readFile(config, 'utf8')).auName).toBe(auName);
  });
});

describe('a lesson without a path', () => {
  const noPath = { blockName: 'Week', auName: 'A-B' };
  it.each<[string, Lesson[]]>([
    ['another one', [noPath, { blockName: 'Week', auName: 'A--B' }]],
    [
      'an earlier one with that path',
      [{ blockName: 'Other', auName: 'Own', dirPath: 'week/a-b' }, noPath],
    ],
    [
      'a later one with another spelling of that path',
      [
        noPath,
        { blockName: 'Other', auName: 'Own', dirPath: './week//x/../a-b' },
      ],
    ],
    [
      'one with that path in the spelling of Windows',
      [noPath, { blockName: 'Other', auName: 'Own', dirPath: 'Week\\A-B' }],
    ],
  ])(
    'is refused before the output changes when it shares its folder with %s',
    async (_case, lessons) => {
      const before = await readTree(temporaryDirectory);
      const withoutPath = lessons.find(({ dirPath }) => !dirPath) ?? noPath;
      const other = lessons.find((lesson) => lesson !== withoutPath) ?? noPath;

      await expect(build(makeLessons(lessons), path)).rejects.toThrow(
        `The lesson "${withoutPath.auName}" of the block "${withoutPath.blockName}" has no path in RC5.yaml, ` +
          `and its name leads to the folder "week/a-b", which the lesson "${other.auName}" of the block "${other.blockName}" also uses. ` +
          `Give the lesson "${withoutPath.auName}" a path of its own.`,
      );

      expect(await readTree(temporaryDirectory)).toEqual(before);
    },
  );

  it('is built beside a lesson with a folder inside its own', async () => {
    const course = makeLessons([
      noPath,
      { blockName: 'Other', auName: 'Own', dirPath: 'week/a-b/more' },
    ]);

    await build(course, path);

    const config = path.join(findLinkedFolder(course, 0), 'config.json');
    expect(JSON.parse(await fs.readFile(config, 'utf8')).auName).toBe('A-B');
  });
});

describe('two lessons with paths', () => {
  it.each([
    ['the same path', 'lab/one'],
    ['another spelling of the path', './lab//x/../one/'],
    ['the path in the spelling of Windows', 'lab\\one'],
  ])(
    'are refused before the output changes when the second has %s',
    async (_case, dirPath) => {
      const course = makeLessons([
        { blockName: 'Week', auName: 'First', dirPath: 'lab/one' },
        { blockName: 'Week 2', auName: 'Second', dirPath },
      ]);
      const before = await readTree(temporaryDirectory);

      await expect(build(course, path)).rejects.toThrow(
        'The lesson "First" of the block "Week" and the lesson "Second" of the block "Week 2" ' +
          'have the same folder "lab/one" in RC5.yaml, so one would replace the other in the course package. ' +
          'Give one of them a path of its own.',
      );

      expect(await readTree(temporaryDirectory)).toEqual(before);
    },
  );

  it.each(['lab/one/more', 'lab/two', 'Lab/One'])(
    'are built for the folders "lab/one" and %j',
    async (dirPath) => {
      const course = makeLessons([
        { blockName: 'Week', auName: 'First', dirPath: 'lab/one' },
        { blockName: 'Week 2', auName: 'Second', dirPath },
      ]);

      await expect(build(course, path)).resolves.toBeUndefined();
    },
  );
});

describe('the check of the folders on Windows', () => {
  const check =
    (dirPath: string, { join, relative }: PathFunctions) =>
    () =>
      checkOutputFolders(makeCourse(dirPath), {
        packagePath: 'C:\\Temp\\build 1',
        outputPath: join('C:\\Temp\\build 1', 'compiled_course', 'blocks'),
        courseFolder: 'lab',
        pathJoin: join,
        pathRelative: relative,
      });

  // The desktop builder uses the functions with slashes on Windows too.
  describe.each([
    ['its own path functions', path.win32],
    ['the path functions of the desktop builder', path.posix],
  ])('with %s', (_case, paths) => {
    it.each([
      'lab\\intro',
      'lab/my intro',
      'lab\\first\\..\\intro',
      '\\lab\\intro',
      'D:\\lab\\intro',
      '..\\beside',
      '../../..\\build 1\\intro',
    ])('allows %j', (dirPath) => {
      expect(check(dirPath, paths)).not.toThrow();
    });

    it.each([
      '..\\..\\..\\outside',
      'lab\\..\\..\\..\\..\\outside',
      'lab/..\\../..\\../outside',
      '\\..\\..\\..\\outside',
      'D:\\..\\..\\..\\..\\outside',
    ])('refuses %j', (dirPath) => {
      expect(check(dirPath, paths)).toThrow('leads out of the course package');
    });

    it.each(['..\\..', 'lab/..\\..\\..', 'D:\\..\\..\\..'])(
      'refuses to replace the player for %j',
      (dirPath) => {
        expect(check(dirPath, paths)).toThrow('replace files of the player');
      },
    );
  });
});
