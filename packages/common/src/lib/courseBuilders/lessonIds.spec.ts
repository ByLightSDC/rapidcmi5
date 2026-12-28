import { readdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { CourseAU, CourseAuSchema, CourseData } from '../types';
import { parseAuConfigJson, parseCourseDataYaml } from '../utils/zod';
import { generateCourseJson } from './courseCreator';
import { FsOperations, generateCourseDist } from './generateAuConfigs';
import {
  generateAuId,
  generateBlockId,
  generateCmi5Xml,
  getLessonId,
} from './generateCmi5Xml';

const COURSE_ID = 'https://example.test/course';

type Lesson = Pick<CourseAU, 'auName' | 'keptId'>;

const makeCourse = (blocks: Record<string, Lesson[]>): CourseData => ({
  courseId: COURSE_ID,
  courseTitle: 'Networks',
  courseDescription: '',
  blocks: Object.entries(blocks).map(([blockName, lessons], block) => ({
    blockName,
    blockDescription: '',
    aus: lessons.map((lesson, index) => ({
      ...lesson,
      dirPath: `networks/${block}-${index}`,
      slides: [],
    })),
  })),
});

const listIds = (manifest: string) =>
  [...manifest.matchAll(/<au id="([^"]*)"/g)].map(([, id]) => id);
const listTitles = (manifest: string) =>
  [
    ...manifest.matchAll(
      /<au [^>]*>\s*<title>\s*<langstring lang="en-US">([^<]*)/g,
    ),
  ].map(([, title]) => title);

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

const folders: string[] = [];

/** Builds the course in the way of all three exporters, and returns the package. */
async function build(
  course: CourseData,
  courseFolder?: string,
  lastOutput?: string,
) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'lesson-ids-'));
  folders.push(folder);
  const output = lastOutput ?? path.join(folder, 'player');
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'index.html'), '<base href="/">');
  await fs.writeFile(path.join(output, 'cfg.json'), '{}');
  await fs.writeFile(path.join(output, 'favicon.ico'), 'icon');
  const source = courseFolder ?? path.join(folder, 'course');
  await fs.mkdir(source, { recursive: true });
  await generateCourseDist(
    source,
    output,
    course,
    fsOperations,
    path.join,
    path.relative,
    course.blocks[0].aus[0].dirPath.split('/')[0],
  );
  await fs.writeFile(path.join(output, 'cmi5.xml'), generateCmi5Xml(course));
  return output;
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const folder of folders.splice(0)) {
    await fs.rm(folder, { recursive: true, force: true });
  }
});

describe('the id of a lesson', () => {
  it('stays the same after a rename, and the title is the new name', () => {
    const before = generateCmi5Xml(makeCourse({ net: [{ auName: 'Intro' }] }));
    const after = generateCmi5Xml(
      makeCourse({ net: [{ auName: 'Start', keptId: 'net/intro' }] }),
    );

    expect(listIds(after)).toEqual(listIds(before));
    expect(listTitles(after)).toEqual(['Start']);
  });

  it('follows the course to another course id', () => {
    const course = makeCourse({
      net: [{ auName: 'Start', keptId: 'net/intro' }],
    });

    expect(
      listIds(generateCmi5Xml({ ...course, courseId: 'https://other.test/' })),
    ).toEqual(['https://other.test//net/intro']);
  });

  it('is kept by the line alone when the block is renamed by hand', () => {
    const manifest = generateCmi5Xml(
      makeCourse({
        Web: [{ auName: 'Intro', keptId: 'net/intro' }, { auName: 'Lab' }],
      }),
    );

    expect(listIds(manifest)).toEqual([
      `${COURSE_ID}/net/intro`,
      `${COURSE_ID}/web/lab`,
    ]);
  });

  it.each([
    ['https://example.test/course', 'Week 1', 'Intro'],
    ['', 'a/b', 'c/d'],
    ['https://example.test/?a=1/', 'Übung', '紹介 🚀'],
    ['id', '', ''],
  ])(
    'comes from the names without a line, for %j, %j and %j',
    (courseId, blockName, auName) => {
      const blockId = generateBlockId({ courseId, blockName });
      const id = generateAuId({ blockId, auName });
      const keptId = id.slice(courseId.length + 1);

      expect(getLessonId({ blockId, au: { auName } })).toBe(id);
      expect(getLessonId({ blockId, au: { auName: 'Other', keptId } })).toBe(
        id,
      );
    },
  );

  it('is the same in every file of the package', async () => {
    const course = makeCourse({
      net: [
        { auName: 'Start', keptId: 'net/intro' },
        { auName: 'Intro', keptId: 'net/intro_9c41e07b' },
      ],
      web: [{ auName: 'Lab' }],
    });
    const ids = ['net/intro', 'net/intro_9c41e07b', 'web/lab'].map(
      (id) => `${COURSE_ID}/${id}`,
    );

    const output = await build(course);

    const read = (file: string) => fs.readFile(path.join(output, file), 'utf8');
    const { aus } = JSON.parse(await read('UCC_Schema.json'));
    expect(listIds(await read('cmi5.xml'))).toEqual(ids);
    expect(aus.map(({ id }: { id: string }) => id)).toEqual(ids);
  });

  it('is read from a line anywhere in the lesson, which then stands after the name', () => {
    const course = parseCourseDataYaml(`courseTitle: Networks
courseId: ${COURSE_ID}
blocks:
  - blockName: net
    aus:
      - dirPath: networks/start
        auName: Start
        slides: []
        keptId: net/intro
`);

    expect(Object.keys(course.blocks[0].aus[0]).slice(0, 2)).toEqual([
      'auName',
      'keptId',
    ]);
  });
});

describe.each([
  ['nothing', 'keptId:'],
  ['an empty text', "keptId: ''"],
])('a line that holds %s', (_name, line) => {
  const text = `courseTitle: Networks
courseId: ${COURSE_ID}
rc5Version: 0.0.1
blocks:
  - blockName: net
    aus:
      - auName: Start
        ${line}
        dirPath: networks/start
        slides: []
`;

  it('counts as no line when the course is opened, listed or exported', () => {
    const opened = generateCourseJson([
      { id: 'RC5.yaml', name: 'RC5.yaml', isBranch: false, content: text },
    ]);

    for (const course of [opened, parseCourseDataYaml(text)]) {
      expect(course?.blocks[0].aus[0].keptId).toBeUndefined();
      expect(listIds(generateCmi5Xml(course as CourseData))).toEqual([
        `${COURSE_ID}/net/start`,
      ]);
    }
  });
});

it.each([null, ''])(
  'the player opens a lesson of which the line holds %j',
  (keptId) => {
    const lesson = { auName: 'Start', dirPath: 'networks/start', slides: [] };

    expect(parseAuConfigJson({ ...lesson, keptId }).keptId).toBeUndefined();
  },
);

it('a tool that creates a course does not have to give the line', () => {
  const schema = z.toJSONSchema(CourseAuSchema, { io: 'input' });

  expect(schema.properties?.['keptId']).toMatchObject({ type: 'string' });
  expect(schema.required).not.toContain('keptId');
});

describe('the build stops', () => {
  const getError = (blocks: Record<string, Lesson[]>) => {
    try {
      generateCmi5Xml(makeCourse(blocks));
    } catch (error) {
      return (error as Error).message;
    }
    return '';
  };

  const start = { auName: 'Start', keptId: 'net/intro' };
  const onlyAuthor =
    'Only the author knows which of them learners have taken. ' +
    'To keep the credit of that lesson, remove the line "keptId: net/intro" in RC5.yaml from every other one. ';
  const loss =
    'A lesson that is changed like this gets a new id and starts without credit.';

  it.each([
    ['first', [start, { auName: 'Intro' }], '"Start" and "Intro"'],
    ['last', [{ auName: 'Intro' }, start], '"Intro" and "Start"'],
  ])(
    'when another lesson has the kept id, with the line in the %s lesson',
    (_place, lessons, names) => {
      expect(getError({ net: lessons })).toBe(
        `The course cannot be built because the lessons ${names} have the same cmi5 id, "net/intro". ` +
          onlyAuthor +
          'Where there is no such line, as in "Intro", change the name in RC5.yaml instead. A rename in the editor keeps the id. ' +
          loss,
      );
    },
  );

  it('when a lesson with the line was copied by hand, and names both', () => {
    expect(getError({ net: [start, { ...start, auName: 'Copy' }] })).toBe(
      'The course cannot be built because the lessons "Start" and "Copy" have the same cmi5 id, "net/intro". ' +
        onlyAuthor +
        loss,
    );
  });

  it('when the name of a lesson with the line gives the id too, and says to change both', () => {
    const lessons = [{ auName: 'Intro' }, { ...start, auName: 'intro' }];

    expect(getError({ net: lessons })).toBe(
      'The course cannot be built because the lessons "Intro" and "intro" have the same cmi5 id, "net/intro". ' +
        onlyAuthor +
        'Where there is no such line, as in "Intro", change the name in RC5.yaml instead. A rename in the editor keeps the id. ' +
        'The name of "intro" gives the same id, so change it in RC5.yaml too when you remove its line. ' +
        loss,
    );
  });

  it('with the same message when YAML reads the name of a lesson as a number', () => {
    const number = { auName: 101 as unknown as string, keptId: 'net/intro' };

    expect(getError({ net: [number, { auName: 'Intro' }] })).toContain(
      'the lessons "101" and "Intro" have the same cmi5 id, "net/intro"',
    );
  });

  it('when the lessons are in two blocks, and names the blocks', () => {
    expect(getError({ web: [start], net: [{ auName: 'Intro' }] })).toContain(
      'the lessons "Start" in block "web" and "Intro" in block "net" have the same cmi5 id, "net/intro"',
    );
  });

  it('with the message of before when no lesson has a line', () => {
    expect(getError({ net: [{ auName: 'Intro' }, { auName: 'intro' }] })).toBe(
      'The course cannot be built because some names produce the same cmi5 id: lessons "Intro" and "intro". ' +
        'Rename one of them so that the names differ in the letters a-z or the digits 0-9. ' +
        'Capital letters, spaces and punctuation do not make a name different.',
    );
  });

  it.each([
    'https://example.test/y',
    'intro',
    'net/Intro',
    'a/b/c',
    'net/intro\n',
    7,
  ])('when the line holds %j, and names the lesson and the line', (keptId) => {
    expect(
      getError({ net: [{ auName: 'Start', keptId: keptId as string }] }),
    ).toBe(
      `The keptId "${keptId}" of the lesson "Start" in RC5.yaml is not allowed. ` +
        'It must be the last two parts of the old id, such as "net/intro". Correct it. ' +
        'If you remove the line, the lesson gets a new id and learners lose their credit for it.',
    );
  });

  it.each<[string, Lesson[], string]>([
    ['a line is wrong', [{ auName: 'Start', keptId: 'x' }], 'is not allowed'],
    ['two lessons share a kept id', [start, { auName: 'Intro' }], 'same cmi5'],
    [
      'two names give one id',
      [{ auName: 'Intro' }, { auName: 'intro' }],
      'Rename one of them',
    ],
  ])('before it removes the last output when %s', async (_name, net, text) => {
    const output = await build(makeCourse({ net: [{ auName: 'Intro' }] }));
    const readOutput = async () => {
      const entries = await fs.readdir(output, {
        recursive: true,
        withFileTypes: true,
      });
      const files = entries.filter((entry) => entry.isFile());
      return Promise.all(
        files.map(async ({ parentPath, name }) => {
          const file = path.join(parentPath, name);
          return [file, await fs.readFile(file, 'utf8')];
        }),
      );
    };
    const before = await readOutput();
    expect(before.map(([file]) => file)).toContain(
      path.join(output, 'compiled_course/blocks/networks/0-0/config.json'),
    );

    await expect(build(makeCourse({ net }), undefined, output)).rejects.toThrow(
      text,
    );

    expect(await readOutput()).toEqual(before);
  });
});

// The packages were built by an older release, so they show what an LMS has.
const oldCourses = path.resolve(__dirname, '../../../../../test/old-courses');
const releases = ['v0.28.0', 'v0.28.0-web'];

const oldCourseList = releases.flatMap((release) => {
  const projects = path.join(oldCourses, release, 'projects');
  return readdirSync(projects).flatMap((project) =>
    readdirSync(path.join(projects, project)).map((name) => ({
      name: `${release} ${name}`,
      source: path.join(projects, project, name),
      released: path.join(oldCourses, release, 'packages', name),
    })),
  );
});

describe.each(oldCourseList)(
  'the old course $name, in which nothing was renamed',
  ({ source, released }) => {
    it('has the ids of its released package', async () => {
      const course = parseCourseDataYaml(
        await fs.readFile(path.join(source, 'RC5.yaml'), 'utf8'),
      );
      const output = await build(course, source);

      for (const file of ['cmi5.xml', 'UCC_Schema.json']) {
        expect(await fs.readFile(path.join(output, file), 'utf8')).toBe(
          await fs.readFile(path.join(released, file), 'utf8'),
        );
      }
    });
  },
);
