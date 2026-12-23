import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import { tmpdir } from 'os';
import YAML from 'yaml';
import { CourseData, SlideType } from '@rapid-cmi5/cmi5-build-common';
import { buildCmi5 } from './buildCmi5';

// The course has twelve slides and an Assets folder in one lesson.
const MEDIA_COURSE = path.resolve(
  __dirname,
  '../../../../test/old-courses/v0.28.0/projects/fixtures/media',
);

/** Returns the bytes of every file below a folder, in hex, by relative path. */
async function readTree(folder: string): Promise<Record<string, string>> {
  const entries = await fs.readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [
        path.relative(folder, file),
        await fs.readFile(file, 'hex'),
      ]),
    ),
  );
}

describe('buildCmi5 and the course folder recorded in RC5.yaml', () => {
  let temporaryDirectory: string;

  /** Copies the media course to a folder with the given name. */
  async function copyCourse(name: string): Promise<string> {
    const coursePath = path.join(temporaryDirectory, 'courses', name);
    await fs.cp(MEDIA_COURSE, coursePath, { recursive: true });
    return coursePath;
  }

  async function createPlayer(name: string): Promise<string> {
    const playerPath = path.join(temporaryDirectory, 'players', name);
    // The file of an earlier build shows whether a refused build cleans up.
    const earlierBuild = path.join(playerPath, 'compiled_course', 'blocks');
    await fs.mkdir(earlierBuild, { recursive: true });
    await fs.writeFile(path.join(earlierBuild, 'earlier.txt'), 'earlier');
    await fs.writeFile(path.join(playerPath, 'index.html'), '<base href="/">');
    await fs.writeFile(path.join(playerPath, 'cfg.json'), '{}');
    await fs.writeFile(path.join(playerPath, 'favicon.ico'), 'icon');
    return playerPath;
  }

  async function changeCourseFile(
    coursePath: string,
    change: (course: CourseData) => void,
  ) {
    const courseFile = path.join(coursePath, 'RC5.yaml');
    const course = YAML.parse(await fs.readFile(courseFile, 'utf8'));
    change(course);
    await fs.writeFile(courseFile, YAML.stringify(course));
  }

  /** Expects a refused build that leaves every file outside the course alone. */
  async function expectRefusal(coursePath: string, message: string) {
    const playerPath = await createPlayer('player');
    const before = await readTree(temporaryDirectory);

    await expect(buildCmi5(coursePath, playerPath)).rejects.toThrow(
      new Error(message),
    );

    expect(await readTree(temporaryDirectory)).toEqual(before);
  }

  beforeEach(async () => {
    vi.spyOn(console, 'log').mockReturnValue(undefined);
    temporaryDirectory = await fs.mkdtemp(
      path.join(tmpdir(), 'cmi5-folder-test-'),
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  });

  it('puts the whole course beside the lesson page under its own name', async () => {
    const playerPath = await createPlayer('player');

    await buildCmi5(await copyCourse('media'), playerPath);

    const blocks = path.join(playerPath, 'compiled_course', 'blocks');
    const output = await readTree(path.join(blocks, 'media'));
    const course = await readTree(MEDIA_COURSE);
    const page = ['config.json', 'index.html', 'cfg.json', 'favicon.ico'];
    expect(await fs.readdir(blocks)).toEqual(['media']);
    expect(output).toMatchObject(course);
    expect(Object.keys(output).sort()).toEqual(
      [...Object.keys(course), ...page.map((name) => `media/${name}`)].sort(),
    );
    const lesson = JSON.parse(
      Buffer.from(output['media/config.json'], 'hex').toString('utf8'),
    );
    const slides: { filepath: string; content: string }[] = lesson.slides;
    expect(slides).toHaveLength(12);
    for (const { filepath, content } of slides) {
      const file = path.relative('media', filepath);
      expect(Buffer.from(content).toString('hex')).toBe(course[file]);
    }
  });

  it.each(['odd', 'my-media'])(
    'builds the same files from a folder named %s',
    async (name) => {
      const expectedPlayer = await createPlayer('expected');
      const playerPath = await createPlayer('player');

      await buildCmi5(await copyCourse('media'), expectedPlayer);
      await buildCmi5(await copyCourse(name), playerPath);

      expect(await readTree(playerPath)).toEqual(
        await readTree(expectedPlayer),
      );
    },
  );

  it.each(['media', 'odd'])(
    'names a missing slide file and builds the rest from a folder named %s',
    async (name) => {
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
      const coursePath = await copyCourse(name);
      await fs.rm(path.join(coursePath, 'media', 'slide-3.md'));

      const course = await buildCmi5(coursePath, await createPlayer('player'));

      const slides = course?.blocks[0].aus[0].slides ?? [];
      expect(slides).toHaveLength(12);
      expect(
        slides.filter(({ content }) => !content).map((slide) => slide.filepath),
      ).toEqual(['media/media/slide-3.md']);
      expect(warn.mock.calls).toEqual([
        [
          'The slide file "media/media/slide-3.md" was not found in the course folder. ' +
            `The slide "${slides[2].slideTitle}" is empty.`,
        ],
      ]);
    },
  );

  it.each(['media', 'odd'])(
    'takes a slide moved out of its lesson as missing in a folder named %s',
    async (name) => {
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
      const coursePath = await copyCourse(name);
      await fs.rename(
        path.join(coursePath, 'media', 'slide-3.md'),
        path.join(coursePath, 'slide-3.md'),
      );
      const playerPath = await createPlayer('player');

      const course = await buildCmi5(coursePath, playerPath);

      const slides = course?.blocks[0].aus[0].slides ?? [];
      expect(slides).toHaveLength(12);
      expect(
        slides.filter(({ content }) => !content).map((slide) => slide.filepath),
      ).toEqual(['media/media/slide-3.md']);
      expect(warn.mock.calls).toEqual([
        [
          'The slide file "media/media/slide-3.md" was not found in the course folder. ' +
            `The slide "${slides[2].slideTitle}" is empty.`,
        ],
      ]);
      const blocks = path.join(playerPath, 'compiled_course', 'blocks');
      expect(await fs.readdir(blocks)).toEqual(['media']);
      expect(await readTree(path.join(blocks, 'media'))).toMatchObject(
        await readTree(coursePath),
      );
    },
  );

  it.each(['media', 'odd'])(
    'stops when every slide is moved out of its lesson in a folder named %s',
    async (name) => {
      const coursePath = await copyCourse(name);
      const lesson = path.join(coursePath, 'media');
      for (const file of await fs.readdir(lesson)) {
        await fs.rename(path.join(lesson, file), path.join(coursePath, file));
      }

      await expectRefusal(
        coursePath,
        `None of the slides named in RC5.yaml is in the course folder "${name}". ` +
          'The first one is "media/media/slide-1.md".',
      );
    },
  );

  it.each([
    ['an empty slide list', () => []],
    [
      'only empty slide paths',
      (slides: SlideType[]) =>
        slides.map((slide) => ({ ...slide, filepath: '' })),
    ],
    [
      'only slide paths of spaces',
      (slides: SlideType[]) =>
        slides.map((slide) => ({ ...slide, filepath: ' ' })),
    ],
  ])('stops before the output changes for %s', async (_case, changeSlides) => {
    const coursePath = await copyCourse('media');
    await changeCourseFile(coursePath, (course) => {
      const [lesson] = course.blocks[0].aus;
      lesson.slides = changeSlides(lesson.slides);
    });

    await expectRefusal(
      coursePath,
      'RC5.yaml names no slide file, so there is no lesson to build.',
    );
  });

  describe.each(['media', 'odd'])(
    'with a link in a folder named %s',
    (name) => {
      const messageFor = (link: string) =>
        `The course contains a link, "${link}", and the build could write through it. ` +
        'Replace the link with the file or folder that it points to.';

      it('refuses a linked config.json and leaves its target alone', async () => {
        const coursePath = await copyCourse(name);
        const target = path.join(temporaryDirectory, 'outside.json');
        await fs.writeFile(target, 'outside');
        await fs.symlink(target, path.join(coursePath, 'media', 'config.json'));

        await expectRefusal(coursePath, messageFor('media/config.json'));
      });

      it('refuses a linked lesson folder and leaves its target alone', async () => {
        const coursePath = await copyCourse(name);
        const lesson = path.join(coursePath, 'media');
        const target = path.join(temporaryDirectory, 'outside');
        await fs.rename(lesson, target);
        await fs.symlink(target, lesson, 'junction');

        await expectRefusal(coursePath, messageFor('media'));
      });
    },
  );

  it('gives each slide its own text when one path ends with another', async () => {
    const coursePath = path.join(temporaryDirectory, 'courses', 'lab');
    const lessons = ['a-lab/intro', 'intro'];
    for (const lesson of lessons) {
      await fs.mkdir(path.join(coursePath, lesson), { recursive: true });
      await fs.writeFile(
        path.join(coursePath, lesson, 'slide-1.md'),
        `# Text of ${lesson}`,
      );
    }
    const course: CourseData = {
      courseTitle: 'Lab',
      courseId: 'https://example.test/lab',
      blocks: [
        {
          blockName: 'Lab',
          aus: lessons.map((lesson) => ({
            auName: lesson,
            dirPath: `lab/${lesson}`,
            slides: [
              { slideTitle: lesson, filepath: `lab/${lesson}/slide-1.md` },
            ],
          })),
        },
      ],
    };
    await fs.writeFile(
      path.join(coursePath, 'RC5.yaml'),
      YAML.stringify(course),
    );
    const playerPath = await createPlayer('player');

    await buildCmi5(coursePath, playerPath);

    const texts = await Promise.all(
      lessons.map(async (lesson) => {
        const config = await fs.readFile(
          path.join(
            playerPath,
            'compiled_course/blocks/lab',
            lesson,
            'config.json',
          ),
          'utf8',
        );
        return JSON.parse(config).slides[0].content;
      }),
    );
    expect(texts).toEqual(['# Text of a-lab/intro', '# Text of intro']);
  });

  it('stops before the output changes when no slide is found', async () => {
    const coursePath = await copyCourse('odd');
    await fs.rename(
      path.join(coursePath, 'media'),
      path.join(coursePath, 'renamed'),
    );

    await expectRefusal(
      coursePath,
      'None of the slides named in RC5.yaml is in the course folder "odd". ' +
        'The first one is "media/media/slide-1.md".',
    );
  });

  it('stops before the output changes when the slides name two folders', async () => {
    const coursePath = await copyCourse('media');
    await changeCourseFile(coursePath, (course) => {
      course.blocks[0].aus[0].slides[4].filepath = 'other/media/slide-5.md';
    });

    await expectRefusal(
      coursePath,
      'The slide paths in RC5.yaml do not agree on the course folder: "media" and "other". ' +
        'All of them must start with the same folder.',
    );
  });

  describe.each([
    ['an absolute path', '/media/media/slide-1.md'],
    ['an absolute Windows path', '\\media\\media\\slide-1.md'],
    ['a drive letter', 'C:media/media/slide-1.md'],
    ['a parent folder', '../../media/media/slide-1.md'],
    ['a parent folder inside the path', 'media/../../media/slide-1.md'],
    ['a Windows parent folder', 'media\\..\\..\\media\\slide-1.md'],
  ])('with %s in RC5.yaml', (_case, unsafePath) => {
    const message =
      `The path "${unsafePath}" in RC5.yaml is not allowed. ` +
      'A path cannot start with a slash or a drive letter and cannot contain "..".';

    it('refuses it as a slide path', async () => {
      const coursePath = await copyCourse('media');
      await changeCourseFile(coursePath, (course) => {
        course.blocks[0].aus[0].slides[0].filepath = unsafePath;
      });

      await expectRefusal(coursePath, message);
    });

    it('refuses it as the folder of a lesson', async () => {
      const coursePath = await copyCourse('media');
      await changeCourseFile(coursePath, (course) => {
        course.blocks[0].aus[0].dirPath = unsafePath;
      });

      await expectRefusal(coursePath, message);
    });
  });
});
