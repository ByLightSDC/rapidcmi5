import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import { tmpdir } from 'os';
import YAML from 'yaml';
import {
  ContentWidthEnum,
  parseAuConfigJson,
  parseCourseDataYaml,
} from '@rapid-cmi5/cmi5-build-common';
import { buildCmi5 } from './buildCmi5';
import { CourseMeta } from './courseOverrides';

const COURSE_FILE = `# Kept by the training team.
courseTitle: Old title # Shown in the catalog.
courseId: &courseId https://example.test/old
courseDescription: Old description
sourceCourse: *courseId # Where the lessons come from.
courseTheme: &theme # Agreed with the design team.
  contentWidth: small
  blockPadding: small
# Used until last year.
previousTheme: *theme
catalogNote: A key that the builder does not know, with a sentence long enough to be folded over two lines.
catalogId: 1234567890123456789
blocks:
  - blockName: Old block
    aus:
      # The only lesson.
      - auName: Lesson
        dirPath: course/lesson
        slides:
          - slideTitle: Welcome
            filepath: course/lesson/welcome.md
`;

const COURSE_META: CourseMeta = {
  // A YAML 1.1 reader takes this title for a number when it has no quotes.
  courseName: '2026_12',
  courseBaseId: 'https://example.test/new',
  courseDescription: 'New description',
  courseTheme: {
    contentWidth: ContentWidthEnum.Large,
    light: { palette: { primary: { main: '#315A96' } } },
  },
  completionExam: true,
  scenarioOverride: { uuid: 'lab-one', name: 'Lab one', promptClassId: true },
};

/** Returns the content of every file below a folder by its relative path. */
async function readTree(folder: string): Promise<Record<string, string>> {
  const entries = await fs.readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [
        path.relative(folder, file),
        await fs.readFile(file, 'utf8'),
      ]),
    ),
  );
}

describe('buildCmi5 with an existing RC5 course', () => {
  let temporaryDirectory: string;
  let coursePath: string;
  let playerPath: string;

  const outputCourse = () =>
    path.join(playerPath, 'compiled_course', 'blocks', 'course');
  const readCourseFile = () =>
    fs.readFile(path.join(outputCourse(), 'RC5.yaml'), 'utf8');
  const readLesson = async () =>
    parseAuConfigJson(
      JSON.parse(
        await fs.readFile(
          path.join(outputCourse(), 'lesson', 'config.json'),
          'utf8',
        ),
      ),
    );

  beforeEach(async () => {
    vi.spyOn(console, 'log').mockReturnValue(undefined);
    temporaryDirectory = await fs.mkdtemp(
      path.join(tmpdir(), 'cmi5-build-test-'),
    );
    coursePath = path.join(temporaryDirectory, 'course');
    playerPath = path.join(temporaryDirectory, 'player');
    await fs.mkdir(path.join(coursePath, 'lesson'), { recursive: true });
    await fs.writeFile(path.join(coursePath, 'RC5.yaml'), COURSE_FILE);
    await fs.writeFile(
      path.join(coursePath, 'lesson', 'welcome.md'),
      '# Welcome',
    );
    await fs.mkdir(playerPath);
    await fs.writeFile(path.join(playerPath, 'index.html'), '<base href="/">');
    await fs.writeFile(path.join(playerPath, 'cfg.json'), '{}');
    await fs.writeFile(path.join(playerPath, 'favicon.ico'), 'icon');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    // Files cannot be removed from a folder that a test made read only.
    for (const folder of [coursePath, outputCourse()]) {
      await fs.chmod(folder, 0o755).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
    }
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  });

  it.each([
    ['courseTitle', COURSE_META.courseName],
    ['courseId', COURSE_META.courseBaseId],
    ['courseDescription', COURSE_META.courseDescription],
    ['courseTheme', COURSE_META.courseTheme],
  ] as const)(
    'gives the player the overridden %s from RC5.yaml',
    async (key, expected) => {
      await buildCmi5(coursePath, playerPath, COURSE_META);

      const course = parseCourseDataYaml(await readCourseFile());
      expect(course[key]).toEqual(expected);
    },
  );

  it('gives the player an unquoted number as the text of the course id', async () => {
    await buildCmi5(coursePath, playerPath, YAML.parse('courseBaseId: 1234\n'));

    expect(parseCourseDataYaml(await readCourseFile()).courseId).toBe('1234');
  });

  it('gives the player text that looks like a number as text', async () => {
    await buildCmi5(coursePath, playerPath, {
      courseName: '0o1_0',
      courseTheme: { playerTitle: '0o1_0' },
    });

    const course = parseCourseDataYaml(await readCourseFile());
    expect(course.courseTitle).toBe('0o1_0');
    expect(course.courseTheme?.playerTitle).toBe('0o1_0');
  });

  it('gives the player the overridden lesson from config.json', async () => {
    await buildCmi5(coursePath, playerPath, COURSE_META);

    const lesson = await readLesson();
    expect(lesson.rangeosScenarioUUID).toBe('lab-one');
    expect(lesson.rangeosScenarioName).toBe('Lab one');
    expect(lesson.promptClassId).toBe(true);
    expect(lesson.slides.map((slide) => slide.slideTitle)).toEqual([
      'Lab',
      'Welcome',
      'Course Completion Acknowledgement',
    ]);
  });

  it('keeps the team lab of a lesson when a later slide has no readable text', async () => {
    vi.spyOn(console, 'warn').mockReturnValue(undefined);
    await fs.writeFile(
      path.join(coursePath, 'lesson', 'welcome.md'),
      ':::consoles\n```json\n{"uuid":"lab-one","name":"Lab one"}\n```\n:::',
    );
    await fs.writeFile(
      path.join(coursePath, 'RC5.yaml'),
      `${COURSE_FILE}          - slideTitle: Missing
            filepath: course/lesson/missing.md
            content:
`,
    );

    await buildCmi5(coursePath, playerPath);

    // The shared reader refuses the empty text of the second slide.
    const lesson = JSON.parse(
      await fs.readFile(
        path.join(outputCourse(), 'lesson', 'config.json'),
        'utf8',
      ),
    );
    expect(lesson.slides).toHaveLength(2);
    expect(lesson.teamSSOEnabled).toBe(true);
  });

  it('keeps every other value, unknown key and comment of RC5.yaml', async () => {
    await buildCmi5(coursePath, playerPath, COURSE_META);

    const text = await readCourseFile();
    const parseExactly = (file: string) =>
      YAML.parse(file, { intAsBigInt: true });
    expect(parseExactly(text)).toEqual({
      ...parseExactly(COURSE_FILE),
      courseTitle: COURSE_META.courseName,
      courseId: COURSE_META.courseBaseId,
      courseDescription: COURSE_META.courseDescription,
      courseTheme: COURSE_META.courseTheme,
    });
    expect(text.match(/# .*/g)).toEqual([
      '# Kept by the training team.',
      '# Shown in the catalog.',
      '# Where the lessons come from.',
      '# Agreed with the design team.',
      '# Used until last year.',
      '# The only lesson.',
    ]);
  });

  it('keeps the numbers of RC5.yaml as they are written', async () => {
    const numbers = [
      'edition: 0012',
      'ratio: 0.12345678901234567890',
      'catalogId: 1234567890123456789',
      'mask: 0xFF',
      'limit: 1E3',
    ];
    await fs.writeFile(
      path.join(coursePath, 'RC5.yaml'),
      `${numbers.join('\n')}\ncourseTitle: Old title\nblocks: []\n`,
    );

    await buildCmi5(coursePath, playerPath, { courseName: 'New title' });

    expect((await readCourseFile()).split('\n')).toEqual([
      ...numbers,
      'courseTitle: "New title"',
      'blocks: []',
      '',
    ]);
  });

  it.each([
    ['no course metadata', undefined],
    ['metadata for the lessons only', { completionExam: true }],
  ])('copies RC5.yaml unchanged with %s', async (_name, metadata) => {
    await buildCmi5(coursePath, playerPath, metadata);

    expect(await readCourseFile()).toBe(COURSE_FILE);
  });

  describe('with a slide that shows an image', () => {
    const packLesson = async (...filepaths: string[]) => {
      const slides = filepaths
        .map((filepath) => `          - filepath: ${filepath}\n`)
        .join('');
      const files = {
        'RC5.yaml': COURSE_FILE + slides,
        'lesson/first.md': '![Harbour](harbour.png)',
        'lesson/harbour.png': 'image',
        'lesson/notes.txt': 'Notes',
        'archive/first.md': 'Old text',
      };
      await fs.mkdir(path.join(coursePath, 'archive'));
      for (const [name, text] of Object.entries(files))
        await fs.writeFile(path.join(coursePath, name), text);

      await buildCmi5(coursePath, playerPath);
      return readTree(path.join(outputCourse(), 'lesson'));
    };

    it.each([
      'course/lesson/first.md',
      'course/lesson/./first.md',
      'course//lesson/first.md',
      'course/.//lesson/././first.md',
    ])('packs the image for the path %s', async (filepath) => {
      const files = await packLesson(filepath);

      expect(files['config.json']).toContain('![Harbour](harbour.png)');
      expect(files).toHaveProperty(['harbour.png'], 'image');
      expect(files).not.toHaveProperty(['notes.txt']);
    });

    it.each([
      'course/lesson/./welcome.md',
      'course//lesson/welcome.md',
      './course/lesson/welcome.md',
    ])('packs a course with the single path %s', async (filepath) => {
      const files = {
        'RC5.yaml': COURSE_FILE.replace('course/lesson/welcome.md', filepath),
        'lesson/welcome.md': '![Harbour](harbour.png)',
        'lesson/harbour.png': 'image',
        'lesson/notes.txt': 'Notes',
      };
      for (const [name, text] of Object.entries(files))
        await fs.writeFile(path.join(coursePath, name), text);

      await buildCmi5(coursePath, playerPath);

      const lesson = await readTree(path.join(outputCourse(), 'lesson'));
      expect(lesson['config.json']).toContain('![Harbour](harbour.png)');
      expect(lesson).toHaveProperty(['harbour.png'], 'image');
      expect(lesson).not.toHaveProperty(['notes.txt']);
    });

    it.each(['course/lesson/first.md', 'course/lesson/./first.md'])(
      'packs no unused file when a short path ends like %s',
      async (filepath) => {
        const files = await packLesson(filepath, 'first.md');

        expect(files).toHaveProperty(['harbour.png'], 'image');
        expect(files).not.toHaveProperty(['notes.txt']);
      },
    );
  });

  it('leaves the course folder as it was', async () => {
    const before = await readTree(coursePath);

    await buildCmi5(coursePath, playerPath, COURSE_META);

    expect(await readTree(coursePath)).toEqual(before);
  });

  it('leaves a course folder that is reached through a link as it was', async () => {
    const realPath = path.join(temporaryDirectory, 'real');
    await fs.rename(coursePath, realPath);
    await fs.symlink(realPath, coursePath, 'junction');
    const before = await readTree(realPath);

    await buildCmi5(coursePath, playerPath, COURSE_META);

    expect(await readTree(realPath)).toEqual(before);
    expect(parseCourseDataYaml(await readCourseFile()).courseTitle).toBe(
      COURSE_META.courseName,
    );
  });

  it('leaves a lesson folder that is a link as it was', async () => {
    const sharedLesson = path.join(temporaryDirectory, 'shared-lesson');
    await fs.rename(path.join(coursePath, 'lesson'), sharedLesson);
    await fs.symlink(sharedLesson, path.join(coursePath, 'lesson'), 'junction');
    const before = await readTree(sharedLesson);

    await buildCmi5(coursePath, playerPath, COURSE_META);

    expect(await readTree(sharedLesson)).toEqual(before);
    expect((await readLesson()).rangeosScenarioUUID).toBe('lab-one');
  });

  it('leaves an RC5.yaml that is a link as it was', async () => {
    const sharedFile = path.join(temporaryDirectory, 'shared.yaml');
    await fs.rename(path.join(coursePath, 'RC5.yaml'), sharedFile);
    await fs.symlink(sharedFile, path.join(coursePath, 'RC5.yaml'));

    await buildCmi5(coursePath, playerPath, COURSE_META);

    expect(await fs.readFile(sharedFile, 'utf8')).toBe(COURSE_FILE);
    expect(parseCourseDataYaml(await readCourseFile()).courseTitle).toBe(
      COURSE_META.courseName,
    );
  });

  it.each([
    ['private', 0o600, COURSE_META],
    ['private and has no override', 0o600, { completionExam: true }],
    ['read only', 0o444, COURSE_META],
    ['writable by everyone', 0o666, COURSE_META],
  ])(
    'keeps the permissions of an RC5.yaml that is %s',
    async (_name, mode, metadata) => {
      await fs.chmod(path.join(coursePath, 'RC5.yaml'), mode);

      await buildCmi5(coursePath, playerPath, metadata);

      const output = await fs.stat(path.join(outputCourse(), 'RC5.yaml'));
      expect(output.mode & 0o777).toBe(mode);
      expect(parseCourseDataYaml(await readCourseFile()).courseTitle).toBe(
        metadata.courseName ?? 'Old title',
      );
    },
  );

  it('overrides a course whose folder is read only', async () => {
    await fs.chmod(coursePath, 0o555);

    await buildCmi5(coursePath, playerPath, COURSE_META);

    expect((await fs.stat(outputCourse())).mode & 0o777).toBe(0o555);
    expect(parseCourseDataYaml(await readCourseFile()).courseTitle).toBe(
      COURSE_META.courseName,
    );
  });

  it('refuses a link that replaces the copied RC5.yaml', async () => {
    const target = path.join(temporaryDirectory, 'target.yaml');
    await fs.writeFile(target, 'Not part of the course');
    const copy = path.join(outputCourse(), 'RC5.yaml');
    const remove = fs.rm;
    vi.spyOn(fs, 'rm').mockImplementation(async (removed, options) => {
      await remove(removed, options);
      if (removed === copy) await fs.symlink(target, copy);
    });

    await expect(
      buildCmi5(coursePath, playerPath, COURSE_META),
    ).rejects.toMatchObject({ code: 'EEXIST', path: copy });
    expect(await fs.readFile(target, 'utf8')).toBe('Not part of the course');
  });

  it.each([
    [
      'courseName: [Draft]',
      'courseName: Invalid input: expected text, received array',
    ],
    [
      'courseBaseId: { id: test }',
      'courseBaseId: Invalid input: expected text, received object',
    ],
    [
      'courseDescription: [Draft]',
      'courseDescription: Invalid input: expected text, received array',
    ],
    [
      'courseTheme: { playerTitle: 5 }',
      'courseTheme.playerTitle: Invalid input: expected string, received number',
    ],
    [
      "courseTheme: { light: { palette: { primary: { main: '315A96' } } } }",
      'courseTheme.light.palette.primary.main: Invalid color: use #rgb, #rrggbb, rgb(), rgba(), hsl(), hsla() or color()',
    ],
    [
      "courseTheme: { dark: { palette: { divider: 'white' } } }",
      'courseTheme.dark.palette.divider: Invalid color: use #rgb, #rrggbb, rgb(), rgba(), hsl(), hsla() or color()',
    ],
    [
      // Without quotes the color is a YAML comment, which leaves no value.
      'courseTheme:\n  light:\n    palette:\n      primary:\n        main: #315A96',
      'courseTheme.light.palette.primary.main: Invalid input: expected string, received null',
    ],
    [
      "courseTheme: { light: { palette: { primary: '#315A96' } } }",
      'courseTheme.light.palette.primary: Invalid input: expected record, received string',
    ],
  ])('refuses %j and leaves the last build', async (metadata, problem) => {
    await buildCmi5(coursePath, playerPath);
    const before = await readTree(playerPath);

    await expect(
      buildCmi5(coursePath, playerPath, YAML.parse(metadata)),
    ).rejects.toThrow(`The course metadata is not valid:\n  • ${problem}`);
    expect(await readTree(playerPath)).toEqual(before);
  });

  it('refuses a link to a missing file and leaves the last build', async () => {
    await buildCmi5(coursePath, playerPath);
    const before = await readTree(playerPath);
    const link = path.join(coursePath, 'lesson', 'unused.txt');
    await fs.symlink(path.join(temporaryDirectory, 'missing.txt'), link);

    await expect(
      buildCmi5(coursePath, playerPath, COURSE_META),
    ).rejects.toThrow(`ENOENT: no such file or directory, stat '${link}'`);
    expect(await readTree(playerPath)).toEqual(before);
  });
});
