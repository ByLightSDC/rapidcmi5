import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import { basename, dirname } from 'path-browserify';
import YAML from 'yaml';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';

import { GitOperations } from '../git/gitOperations';
import { GitFS } from '../storage/fileSystem';
import { fsType } from '../storage/repository';
import { COMPILED_COURSE_PREFIX } from './courseImport';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  findAllCourses,
  flattenSlides,
  getCourseDataInFs,
  renameCourseInFs,
} from './useCourseOperationsUtils';

const r = { repoName: 'library', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/library/';

let volume: InstanceType<typeof Volume>;
let fsInstance: GitFS;

/** The slides of each lesson folder, by their file name without the extension. */
type Lessons = Record<string, string[]>;

const toName = (path: string) => path[0].toUpperCase() + path.slice(1);

const describeCourse = (lessons: Lessons): CourseData => ({
  courseTitle: 'Harbor guide',
  courseId: 'https://example.com/harbor',
  courseDescription: '',
  rc5Version: '0.0.1',
  blocks: [
    {
      blockName: 'Harbor guide',
      aus: Object.entries(lessons).map(([folder, names]) => ({
        auName: toName(basename(folder)),
        dirPath: folder,
        slides: names.map((name) => ({
          slideTitle: toName(name),
          filepath: `${folder}/${name}.md`,
          content: '',
        })),
      })),
    },
  ],
});

/**
 * Builds a package like the command line builder does for MkDocs. RC5.yaml and the
 * lesson folders are directly under the prefix, without a folder for the course.
 *
 * @param moreFiles - Files that come first in the package, by their path in it.
 */
const buildPackage = (
  lessons: Lessons,
  rc5Paths: string[],
  moreFiles: Record<string, string>,
) => {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(moreFiles)) {
    zip.file(path, content);
  }
  const put = (path: string, content: string) =>
    zip.file(`${COMPILED_COURSE_PREFIX}/${path}`, content);
  const course = describeCourse(lessons);
  for (const path of rc5Paths) put(path, YAML.stringify(course));
  put('_assets/plan.svg', '<svg />');
  for (const { dirPath, slides } of course.blocks[0].aus) {
    put(`${dirPath}/config.json`, '{}');
    put(`${dirPath}/index.html`, '<html></html>');
    for (const { filepath } of slides) put(filepath, `text of ${filepath}`);
  }
  return zip;
};

const importZip = async (zip: JSZip) => {
  const content = await zip.generateAsync({ type: 'arraybuffer' });
  await createCourseInFs({
    availableCourses: [],
    courseTitle: 'imported',
    // The File of the test environment cannot be read as an array buffer.
    zipFile: { arrayBuffer: async () => content } as File,
    fsInstance,
    r,
    courseAu: '',
    courseId: 'https://example.com/imported',
    courseDescription: '',
  });
};

const importPackage = (
  lessons: Lessons,
  rc5Paths = ['RC5.yaml'],
  moreFiles: Record<string, string> = {},
) => importZip(buildPackage(lessons, rc5Paths, moreFiles));

/** Imports a package with exactly these files, by their path in the blocks folder. */
const importFiles = (blockFiles: Record<string, string>) => {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(blockFiles)) {
    zip.file(`${COMPILED_COURSE_PREFIX}/${path}`, content);
  }
  return importZip(zip);
};

/**
 * Writes an RC5.yaml with one lesson for each folder and its slide paths.
 *
 * @param texts - The texts that RC5.yaml holds itself, by "lesson: slide path".
 */
const courseFile = (
  lessons: Record<string, string[]>,
  texts: Record<string, string> = {},
) => {
  const course = describeCourse(lessons);
  for (const { dirPath, slides } of course.blocks[0].aus) {
    slides.forEach((slide, index) => {
      slide.filepath = lessons[dirPath][index];
      slide.slideTitle = toName(basename(slide.filepath, '.md'));
      slide.content = texts[`${dirPath}: ${slide.filepath}`] ?? '';
    });
  }
  return YAML.stringify(course);
};

/**
 * Expects an import that is refused with this text, and a project that keeps its other
 * work and gets nothing new.
 */
const expectRefusal = async (importIt: () => Promise<void>, text: string) => {
  volume.fromJSON({ [`${disk}notes/plan.md`]: 'other work' });

  await expect(importIt()).rejects.toThrow(text);
  expect(files()).toEqual({ 'notes/plan.md': 'other work' });
};

const open = async (coursePath: string) => {
  const courseData = await getCourseDataInFs({ r, fsInstance, coursePath });
  if (!courseData) throw new Error(`Could not open ${coursePath}.`);
  return courseData;
};

const openTexts = async (coursePath: string) =>
  flattenSlides(await open(coursePath)).map(({ content }) => content);

const renameToJourney = () =>
  renameCourseInFs({
    r,
    fsInstance,
    oldCoursePath: 'imported',
    newCourseTitle: 'Journey',
  });

/** Lists the files of the project with their text, without the Git data. */
const files = () =>
  Object.fromEntries(
    Object.entries(volume.toJSON())
      .filter(([path]) => !path.startsWith(`${disk}.rapid-git/`))
      .map(([path, text]) => [path.slice(disk.length), text]),
  );

/** Reads the slide paths that RC5.yaml names, with the text of their files. */
const namedSlides = (coursePath: string) => {
  const course: CourseData = YAML.parse(
    files()[`${coursePath}/RC5.yaml`] ?? '',
  );
  return Object.fromEntries(
    flattenSlides(course).map(({ filepath }) => [filepath, files()[filepath]]),
  );
};

/** Exports the course and lists the slides in the package with their text. */
const exportedSlides = async (coursePath: string) => {
  const blob = await fsInstance.withBuildFolder(async (folder) => {
    // The export copies these files of the player into each lesson folder.
    for (const name of ['index.html', 'cfg.json', 'favicon.ico']) {
      await fsInstance.fs.promises.writeFile(`${folder}/${name}`, '');
    }
    return fsInstance.buildCmi5CourseBlob(r, coursePath, folder);
  });
  const slides = (await JSZip.loadAsync(blob)).file(/\.md$/);
  return Object.fromEntries(
    await Promise.all(
      slides.map(async (slide) => [
        slide.name.slice(COMPILED_COURSE_PREFIX.length + 1),
        await slide.async('string'),
      ]),
    ),
  );
};

/** Saves the course after a new text for its first slide, if there is one. */
const save = async (courseData: CourseData, text?: string) => {
  const [slide] = flattenSlides(courseData);
  if (text) slide.content = text;
  const saved = await computeCourseFromJsonFs({
    r,
    fsInstance,
    course: { basePath: 'imported', courseData },
    courseOperationsSet: text ? { [slide.filepath]: Operation.Edit } : {},
  });
  return saved.courseData;
};

beforeEach(async () => {
  for (const method of ['error', 'log', 'warn'] as const) {
    jest.spyOn(console, method).mockImplementation(() => undefined);
  }
  // The encoder of the test environment returns an array of another realm.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });
  volume = new Volume();
  fsInstance = new GitFS();
  fsInstance.fs = createFsFromVolume(volume);
  await new GitOperations(fsInstance).initGitRepo(r);
});

afterEach(() => jest.restoreAllMocks());

describe.each<[string, Lessons]>([
  ['one lesson', { harbor: ['start', 'tides'] }],
  ['several lessons', { harbor: ['start', 'tides'], valley: ['trail'] }],
  [
    'lessons with the same slide names',
    { harbor: ['index'], valley: ['index', 'trail'] },
  ],
  ['one lesson with the name of the course', { imported: ['start', 'tides'] }],
  [
    'all lessons below one shared folder',
    { 'docs/harbor': ['start', 'tides'], 'docs/valley': ['start'] },
  ],
  [
    'a lesson folder inside another one',
    { harbor: ['index'], 'harbor/deep': ['index'] },
  ],
])('an MkDocs package with %s', (_name, lessons) => {
  const paths = Object.entries(lessons).flatMap(([folder, names]) =>
    names.map((name) => `${folder}/${name}.md`),
  );
  const slidesIn = (coursePath: string, firstText = `text of ${paths[0]}`) =>
    Object.fromEntries(
      paths.map((path, index) => [
        `${coursePath}/${path}`,
        index === 0 ? firstText : `text of ${path}`,
      ]),
    );
  const filesIn = (coursePath: string, firstText?: string) => ({
    ...slidesIn(coursePath, firstText),
    [`${coursePath}/RC5.yaml`]: expect.any(String),
    [`${coursePath}/_assets/plan.svg`]: '<svg />',
  });

  it('is imported with its folders', async () => {
    await importPackage(lessons);

    expect(files()).toEqual(filesIn('imported'));
    expect(namedSlides('imported')).toEqual(slidesIn('imported'));
    const { blocks } = await open('imported');
    expect(blocks[0].aus.map(({ dirPath }) => dirPath)).toEqual(
      Object.keys(lessons).map((folder) => `imported/${folder}`),
    );
  });

  it('keeps every file in each save, a rename and an export', async () => {
    await importPackage(lessons);

    const saved = await save(await open('imported'), 'first edit');
    expect(files()).toEqual(filesIn('imported', 'first edit'));
    await save(saved, 'second edit');
    expect(files()).toEqual(filesIn('imported', 'second edit'));

    await save(await open('imported'), 'third edit');
    expect(files()).toEqual(filesIn('imported', 'third edit'));
    expect(namedSlides('imported')).toEqual(slidesIn('imported', 'third edit'));

    await renameCourseInFs({
      r,
      fsInstance,
      oldCoursePath: 'imported',
      newCourseTitle: 'Journey',
    });
    const renamed = slidesIn('journey', 'third edit');
    expect(files()).toEqual(filesIn('journey', 'third edit'));
    expect(namedSlides('journey')).toEqual(renamed);
    expect(
      flattenSlides(await open('journey')).map(({ content }) => content),
    ).toEqual(Object.values(renamed));
    expect(await exportedSlides('journey')).toEqual(renamed);
  });
});

it('refuses files in a lesson folder that starts with ../', () =>
  expectRefusal(
    () => importPackage({ '../harbor': ['start'] }),
    `"${COMPILED_COURSE_PREFIX}/../harbor/config.json" in the ZIP file`,
  ));

it('finds the lesson folder when only RC5.yaml starts it with ../', async () => {
  await importFiles({
    'RC5.yaml': courseFile({ '../harbor': ['../harbor/start.md'] }),
    'harbor/start.md': 'text of the lesson',
  });

  const { blocks } = await open('imported');
  expect(blocks[0].aus[0].dirPath).toBe('imported/harbor');
  expect(namedSlides('imported')).toEqual({
    'imported/harbor/start.md': 'text of the lesson',
  });
});

it('keeps the texts of all blocks', async () => {
  const course = describeCourse({ harbor: ['index'], valley: ['index'] });
  const [{ aus }] = course.blocks;
  course.blocks = aus.map((au) => ({ blockName: au.auName, aus: [au] }));
  await importFiles({
    'RC5.yaml': YAML.stringify(course),
    'harbor/index.md': 'text of the harbor',
    'valley/index.md': 'text of the valley',
  });

  await save(await open('imported'), 'new text');
  expect(namedSlides('imported')).toEqual({
    'imported/harbor/index.md': 'new text',
    'imported/valley/index.md': 'text of the valley',
  });
});

it('keeps every text when a save renames the folder of a lesson', async () => {
  const course = describeCourse({ harbor: ['index'], valley: ['index'] });
  course.blocks[0].aus[0].auName = 'Harbor & Tides';
  await importFiles({
    'RC5.yaml': YAML.stringify(course),
    'harbor/index.md': 'text of the harbor',
    'harbor/map.svg': '<svg />',
    'valley/index.md': 'text of the valley',
  });

  await save(await open('imported'), 'new text');
  expect(files()).toEqual({
    'imported/RC5.yaml': expect.any(String),
    'imported/harbor-tides/index.md': 'new text',
    'imported/harbor-tides/map.svg': '<svg />',
    'imported/valley/index.md': 'text of the valley',
  });
  expect(namedSlides('imported')).toEqual({
    'imported/harbor-tides/index.md': 'new text',
    'imported/valley/index.md': 'text of the valley',
  });
});

it.each([
  ['files', 'Notes.md', 'notes.md'],
  ['lesson folders', 'Harbor/index.md', 'harbor/index.md'],
])('refuses %s that differ only in case', (_name, first, second) =>
  expectRefusal(
    () =>
      importFiles({
        'RC5.yaml': courseFile({ valley: ['valley/start.md'] }),
        [first]: 'first',
        [second]: 'second',
      }),
    'has the same name as another entry',
  ),
);

it('imports only the files of the blocks folder', async () => {
  await importPackage({ harbor: ['start'] }, ['RC5.yaml'], {
    [`${COMPILED_COURSE_PREFIX}-old/harbor/start.md`]: 'old text',
    [`${COMPILED_COURSE_PREFIX}.../notes.md`]: 'notes',
  });

  expect(files()).toEqual({
    'imported/RC5.yaml': expect.any(String),
    'imported/_assets/plan.svg': '<svg />',
    'imported/harbor/start.md': 'text of harbor/start.md',
  });
});

it('imports nothing when a file name does not work on every system', () => {
  const name = `${COMPILED_COURSE_PREFIX}/..\\notes.md`;
  return expectRefusal(
    () =>
      importPackage({ harbor: ['start'] }, ['RC5.yaml'], { [name]: 'notes' }),
    `"${name}" in the ZIP file`,
  );
});

it('keeps the text of a slide that a lesson uses twice', async () => {
  const lessons = { 'docs/harbor': ['start'] };
  const course = describeCourse(lessons);
  const [{ slides }] = course.blocks[0].aus;
  slides.push(slides[0]);
  // The second use of the slide is an alias of the first one in the YAML text.
  await importPackage(lessons, [], {
    [`${COMPILED_COURSE_PREFIX}/RC5.yaml`]: YAML.stringify(course),
  });

  const text = 'text of docs/harbor/start.md';
  const texts = async () =>
    flattenSlides(await open('imported')).map(({ content }) => content);
  expect(await texts()).toEqual([text, text]);
  await save(await open('imported'));
  expect(await texts()).toEqual([text, text]);
  expect(namedSlides('imported')).toEqual({
    'imported/docs/harbor/start.md': text,
  });
});

it('keeps the text of a slide that is used twice when only the name changes', async () => {
  const course = describeCourse({ 'docs/harbor': ['start'] });
  const [{ slides }] = course.blocks[0].aus;
  slides.push(slides[0]);
  await importFiles({
    'RC5.yaml': YAML.stringify(course),
    'docs/harbor/start.md': 'text of the harbor',
  });

  await renameToJourney();
  expect(await openTexts('journey')).toEqual([
    'text of the harbor',
    'text of the harbor',
  ]);
  expect(namedSlides('journey')).toEqual({
    'journey/docs/harbor/start.md': 'text of the harbor',
  });
});

it('renames a course whose file uses a block, a lesson and a slide twice', async () => {
  const course = describeCourse({ 'course/docs/harbor': ['start'] });
  const [block] = course.blocks;
  const [lesson] = block.aus;
  lesson.slides.push(lesson.slides[0]);
  block.aus.push(lesson);
  course.blocks.push(block);
  volume.fromJSON({
    [`${disk}course/RC5.yaml`]: YAML.stringify(course),
    [`${disk}course/docs/harbor/start.md`]: 'text of the harbor',
  });

  await renameCourseInFs({
    r,
    fsInstance,
    oldCoursePath: 'course',
    newCourseTitle: 'Journey',
  });
  const { blocks } = await open('journey');
  const lessons = blocks.flatMap(({ aus }) => aus);
  expect(lessons.map(({ dirPath }) => dirPath)).toEqual(
    Array(4).fill('journey/docs/harbor'),
  );
  expect(await openTexts('journey')).toEqual(
    Array(8).fill('text of the harbor'),
  );
});

it('keeps the texts of a block that is used twice', async () => {
  const course = describeCourse({ 'docs/harbor': ['start'] });
  // The second block is an alias of the first one in the YAML text.
  course.blocks.push(course.blocks[0]);
  await importFiles({
    'RC5.yaml': YAML.stringify(course),
    'docs/harbor/start.md': 'text of the harbor',
  });

  const filesIn = (coursePath: string, text: string) => ({
    [`${coursePath}/RC5.yaml`]: expect.any(String),
    [`${coursePath}/docs/harbor/start.md`]: text,
  });
  expect(files()).toEqual(filesIn('imported', 'text of the harbor'));
  expect(await openTexts('imported')).toEqual([
    'text of the harbor',
    'text of the harbor',
  ]);
  await save(await open('imported'));
  await renameToJourney();
  expect(files()).toEqual(filesIn('journey', 'text of the harbor'));
  expect(await openTexts('journey')).toEqual([
    'text of the harbor',
    'text of the harbor',
  ]);
});

it('finds the file of each lesson when two lessons share a slide entry', async () => {
  const course = describeCourse({ harbor: ['start'], valley: ['start'] });
  const [harbor, valley] = course.blocks[0].aus;
  harbor.slides[0].filepath = 'start.md';
  valley.slides = harbor.slides;
  await importFiles({
    'RC5.yaml': YAML.stringify(course),
    'harbor/start.md': 'text of the harbor',
    'valley/start.md': 'text of the valley',
  });

  expect(namedSlides('imported')).toEqual({
    'imported/harbor/start.md': 'text of the harbor',
    'imported/valley/start.md': 'text of the valley',
  });
});

describe('a package with the RC5.yaml of a copy', () => {
  const course = {
    'RC5.yaml': courseFile({ harbor: ['harbor/start.md'] }),
    '_assets/plan.svg': '<svg />',
    'harbor/start.md': 'text of the course',
  };
  const copyOf = (slide: string) => ({
    'copy/RC5.yaml': courseFile({ [dirname(slide)]: [slide] }),
    [`copy/${slide}`]: 'text of the copy',
  });
  const courseFolders = async () =>
    (await findAllCourses({ r, fsInstance })).map(({ basePath }) => basePath);

  describe.each([
    ['the same lessons', 'harbor/start.md'],
    ['other lessons', 'valley/trail.md'],
  ])('with %s', (_lessons, slide) => {
    it.each([
      ['before', { ...copyOf(slide), ...course }],
      ['after', { ...course, ...copyOf(slide) }],
    ])('is one course when the copy comes %s it', async (_order, all) => {
      await importFiles(all);
      const filesIn = (coursePath: string, text: string) => ({
        [`${coursePath}/RC5.yaml`]: expect.any(String),
        [`${coursePath}/_assets/plan.svg`]: '<svg />',
        [`${coursePath}/copy/${slide}`]: 'text of the copy',
        [`${coursePath}/harbor/start.md`]: text,
      });

      expect(files()).toEqual(filesIn('imported', 'text of the course'));
      expect(await courseFolders()).toEqual(['imported']);
      expect(namedSlides('imported')).toEqual({
        'imported/harbor/start.md': 'text of the course',
      });

      await save(await open('imported'), 'new text');
      await renameCourseInFs({
        r,
        fsInstance,
        oldCoursePath: 'imported',
        newCourseTitle: 'Journey',
      });
      expect(files()).toEqual(filesIn('journey', 'new text'));
      expect(await courseFolders()).toEqual(['journey']);
      expect(await exportedSlides('journey')).toEqual({
        [`journey/copy/${slide}`]: 'text of the copy',
        'journey/harbor/start.md': 'new text',
      });
    });
  });
});

describe('a package with files beside the folder of the course', () => {
  const course = {
    'guide/RC5.yaml': courseFile({
      'guide/second/harbor': ['guide/second/harbor/start.md'],
    }),
    'guide/second/harbor/start.md': 'text of the course',
    'guide/second/map.svg': 'picture of the course',
  };
  const copyIn = (folder: string) => ({
    [`${folder}/harbor/start.md`]: 'text of the copy',
    [`${folder}/map.svg`]: 'picture of the copy',
  });

  describe.each(['second', 'Second'])('in a copy named %s', (folder) => {
    const copyYaml = {
      [`${folder}/RC5.yaml`]: courseFile({
        [`${folder}/harbor`]: [`${folder}/harbor/start.md`],
      }),
    };

    // The course is the one whose RC5.yaml comes first.
    it.each([
      ['after', { ...course, ...copyYaml, ...copyIn(folder) }],
      ['before', { ...copyIn(folder), ...course, ...copyYaml }],
    ])('is refused when its files come %s those of the course', (_, all) =>
      expectRefusal(
        () => importFiles(all),
        'has the same name as another entry',
      ),
    );
  });

  it('is refused when several copies are beside it', () =>
    expectRefusal(
      () =>
        importFiles({
          ...course,
          'guide/second-1/notes.md': 'notes of the course',
          'second/RC5.yaml': '',
          ...copyIn('second'),
          'third/RC5.yaml': '',
          ...copyIn('third'),
        }),
      `"${COMPILED_COURSE_PREFIX}/second/RC5.yaml" in the ZIP file has the same name`,
    ));

  const others = {
    'assets/second/map.svg': 'other picture',
    'assets/plan.svg': 'plan',
    'more/logo.svg': 'logo',
    'notes.md': 'other notes',
  };
  const courseWithNotes = { ...course, 'guide/notes.md': 'notes' };
  it.each([
    ['after', { ...courseWithNotes, ...others }],
    ['before', { ...others, ...courseWithNotes }],
  ])('is refused when other files of the same name come %s it', (_, all) =>
    expectRefusal(() => importFiles(all), 'has the same name as another entry'),
  );
});

describe('a package with slide paths that are not the path of the file', () => {
  it('opens a slide that is named from its lesson', async () => {
    await importFiles({
      'RC5.yaml': courseFile({ 'docs/harbor': ['start.md'] }),
      'docs/harbor/start.md': 'text of the lesson',
      'docs/valley/start.md': 'text of another folder',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/docs/harbor/start.md': 'text of the lesson',
    });
    expect(await openTexts('imported')).toEqual(['text of the lesson']);

    await save(await open('imported'), 'new text');
    await renameCourseInFs({
      r,
      fsInstance,
      oldCoursePath: 'imported',
      newCourseTitle: 'Journey',
    });
    expect(files()).toEqual({
      'journey/RC5.yaml': expect.any(String),
      'journey/docs/harbor/start.md': 'new text',
      'journey/docs/valley/start.md': 'text of another folder',
    });
    expect(await openTexts('journey')).toEqual(['new text']);
    expect(await exportedSlides('journey')).toEqual({
      'journey/docs/harbor/start.md': 'new text',
      'journey/docs/valley/start.md': 'text of another folder',
    });
  });

  it('opens a slide in a folder below its lesson', async () => {
    await importFiles({
      'RC5.yaml': courseFile({ 'docs/harbor': ['pages/start.md'] }),
      'docs/harbor/pages/start.md': 'text of the lesson',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/docs/harbor/pages/start.md': 'text of the lesson',
    });
  });

  it('uses the file with the exact path before one in the lesson', async () => {
    await importFiles({
      'RC5.yaml': courseFile({ 'docs/harbor': ['start.md'] }),
      'docs/harbor/start.md': 'text of the lesson',
      'start.md': 'text of the exact path',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/start.md': 'text of the exact path',
    });
  });

  it('refuses a course and the copy that it still names', () => {
    const yaml = courseFile({
      'origin/harbor': ['origin/harbor/start.md', 'origin/shared/plan.md'],
    });
    return expectRefusal(
      () =>
        importFiles({
          'guide/RC5.yaml': yaml,
          'guide/harbor/start.md': 'text of the course',
          'guide/harbor/old/start.md': 'old text',
          'guide/shared/plan.md': 'plan of the course',
          'origin/RC5.yaml': yaml,
          'origin/harbor/start.md': 'text of the copy',
          'origin/shared/plan.md': 'plan of the copy',
        }),
      `"${COMPILED_COURSE_PREFIX}/origin/RC5.yaml" in the ZIP file has the same name`,
    );
  });

  it('uses the file directly in the lesson before one deeper in it', async () => {
    await importFiles({
      'RC5.yaml': courseFile({ 'docs/harbor': ['start.md'] }),
      'docs/harbor/old/start.md': 'old text',
      'docs/harbor/start.md': 'text of the lesson',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/docs/harbor/start.md': 'text of the lesson',
    });
  });

  it('imports a course with a slide that has no file, as in the package', async () => {
    await importFiles({
      'RC5.yaml': courseFile({
        harbor: ['harbor/index.md'],
        valley: ['valley/index.md'],
      }),
      'harbor/index.md': 'text of the harbor',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/harbor/index.md': 'text of the harbor',
      'imported/valley/index.md': undefined,
    });
  });

  it('keeps a text that only RC5.yaml has in every save, a rename and an export', async () => {
    await importFiles({
      'RC5.yaml': courseFile(
        { harbor: ['harbor/first.md', 'harbor/next.md'] },
        { 'harbor: harbor/next.md': 'text of the course file' },
      ),
      'harbor/first.md': 'text of the file',
    });
    expect(await openTexts('imported')).toEqual([
      'text of the file',
      'text of the course file',
    ]);

    await save(await open('imported'), 'new text');
    expect(await openTexts('imported')).toEqual([
      'new text',
      'text of the course file',
    ]);
    await renameToJourney();
    expect(files()).toEqual({
      'journey/RC5.yaml': expect.any(String),
      'journey/harbor/first.md': 'new text',
      'journey/harbor/next.md': 'text of the course file',
    });
    expect(await exportedSlides('journey')).toEqual({
      'journey/harbor/first.md': 'new text',
      'journey/harbor/next.md': 'text of the course file',
    });
  });

  it('writes only the files of a package with a course folder', async () => {
    await importFiles({
      'guide/RC5.yaml': courseFile(
        { 'guide/harbor': ['guide/harbor/next.md'] },
        { 'guide/harbor: guide/harbor/next.md': 'text of the course file' },
      ),
    });

    expect(files()).toEqual({ 'imported/RC5.yaml': expect.any(String) });
    expect(await openTexts('imported')).toEqual(['text of the course file']);
  });

  it('uses the text of the file when RC5.yaml has another one', async () => {
    await importFiles({
      'RC5.yaml': courseFile(
        { harbor: ['harbor/start.md'] },
        { 'harbor: harbor/start.md': 'text of the course file' },
      ),
      'harbor/start.md': 'text of the file',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/harbor/start.md': 'text of the file',
    });
  });

  it('refuses two texts in RC5.yaml for one missing file', () =>
    expectRefusal(
      () =>
        importFiles({
          'RC5.yaml': courseFile(
            { harbor: ['harbor/start.md', 'start.md'] },
            { 'harbor: harbor/start.md': 'one', 'harbor: start.md': 'two' },
          ),
        }),
      'has two texts for the slide "harbor/start.md"',
    ));

  it('refuses a text in RC5.yaml whose file has the name of another one', () =>
    expectRefusal(
      () =>
        importFiles({
          'RC5.yaml': courseFile(
            { harbor: ['harbor/Start.md'] },
            { 'harbor: harbor/Start.md': 'text of the course file' },
          ),
          'harbor/start.md': 'text of the file',
        }),
      'has a text for the slide "harbor/Start.md", and another entry has the same name',
    ));

  it.each<[string, Record<string, string[]>, string, string]>([
    [
      'a file deeper in the lesson',
      { harbor: ['harbor/next.md'] },
      'harbor/next.md',
      'harbor/pages/next.md',
    ],
    [
      'a file directly in the lesson',
      { harbor: ['harbor/pages/next.md'] },
      'harbor/pages/next.md',
      'harbor/next.md',
    ],
    [
      'a file in the folder of an inner lesson',
      { harbor: ['next.md'], 'harbor/deep': ['start.md'] },
      'next.md',
      'harbor/deep/next.md',
    ],
  ])(
    'refuses a text in RC5.yaml that %s would replace',
    (_name, lessons, slidePath, file) =>
      expectRefusal(
        () =>
          importFiles({
            'RC5.yaml': courseFile(lessons, {
              [`harbor: ${slidePath}`]: 'text of the course file',
            }),
            [file]: 'text of the file',
          }),
        `names the slide "${slidePath}", and it is not clear which file that is`,
      ),
  );

  it('uses the file directly in the lesson when RC5.yaml has a text too', async () => {
    await importFiles({
      'RC5.yaml': courseFile(
        { 'docs/harbor': ['start.md'] },
        { 'docs/harbor: start.md': 'text of the course file' },
      ),
      'docs/harbor/start.md': 'text of the file',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/docs/harbor/start.md': 'text of the file',
    });
  });

  it.each(['harbor/.. /.. /next.md', 'harbor\\next.md', 'harbor/c:/next.md'])(
    'refuses a text in RC5.yaml for the path %s',
    (slidePath) =>
      expectRefusal(
        () =>
          importFiles({
            'RC5.yaml': courseFile(
              { harbor: [slidePath] },
              { [`harbor: ${slidePath}`]: 'text of the course file' },
            ),
          }),
        'which has no place in the course folder',
      ),
  );

  const outer = 'docs/harbor';
  const inner = 'docs/harbor/deep';
  describe.each([
    ['before', [outer, inner]],
    ['after', [inner, outer]],
  ])('with a lesson %s the one inside it', (_order, lessons) => {
    const importLessons = (innerFile: string) =>
      importFiles({
        'RC5.yaml': courseFile(
          Object.fromEntries(lessons.map((lesson) => [lesson, ['index.md']])),
          { [`${outer}: index.md`]: 'outer text' },
        ),
        [innerFile]: 'inner text',
      });

    it.each([
      ['directly in the inner one', `${inner}/index.md`],
      ['deeper in the inner one', `${inner}/pages/index.md`],
    ])('keeps both texts when the only file is %s', async (_name, file) => {
      await importLessons(file);

      expect(namedSlides('imported')).toEqual({
        [`imported/${outer}/index.md`]: 'outer text',
        [`imported/${file}`]: 'inner text',
      });
      const texts = await openTexts('imported');
      await save(await open('imported'));
      expect(await openTexts('imported')).toEqual(texts);
      expect([...texts].sort()).toEqual(['inner text', 'outer text']);
    });
  });

  it('keeps the text of a lesson around one that names its file in full', async () => {
    await importFiles({
      'RC5.yaml': courseFile(
        { harbor: ['index.md'], 'harbor/deep': ['harbor/deep/index.md'] },
        { 'harbor: index.md': 'outer text' },
      ),
      'harbor/deep/index.md': 'inner text',
    });

    expect(namedSlides('imported')).toEqual({
      'imported/harbor/index.md': 'outer text',
      'imported/harbor/deep/index.md': 'inner text',
    });
  });

  it.each([
    ['before', ['harbor', 'valley']],
    ['after', ['valley', 'harbor']],
  ])(
    'imports a lesson with a file %s the one whose file is missing',
    async (_order, lessons) => {
      await importFiles({
        'RC5.yaml': courseFile(
          Object.fromEntries(lessons.map((lesson) => [lesson, ['index.md']])),
        ),
        'harbor/index.md': 'text of the harbor',
      });

      const courseData = await open('imported');
      const slide = flattenSlides(courseData).find(({ content }) => content);
      if (!slide) throw new Error('No slide has a text.');
      expect(slide.filepath).toBe('imported/harbor/index.md');
      slide.content = 'new text';
      await computeCourseFromJsonFs({
        r,
        fsInstance,
        course: { basePath: 'imported', courseData },
        courseOperationsSet: { [slide.filepath]: Operation.Edit },
      });
      expect(namedSlides('imported')).toEqual({
        'imported/harbor/index.md': 'new text',
        'imported/valley/index.md': undefined,
      });
    },
  );

  it('gives a missing slide a place in its lesson unless it names another one', async () => {
    await importFiles({
      'RC5.yaml': courseFile({
        harbor: ['valley/trail.md', '../pages/plan.md'],
        valley: ['valley/trail.md', 'pages/map.md'],
      }),
    });

    expect(Object.keys(namedSlides('imported'))).toEqual([
      'imported/valley/trail.md',
      'imported/harbor/plan.md',
      'imported/valley/pages/map.md',
    ]);
  });

  it.each<[string, string[], string[]]>([
    [
      'two files deeper in the lesson have its name',
      ['start.md'],
      ['docs/harbor/new/start.md', 'docs/harbor/old/start.md'],
    ],
    [
      'only a file outside the lesson has its name',
      ['docs/harbor/start.md'],
      ['pages/harbor/start.md'],
    ],
    [
      'two slides with different paths mean one file',
      ['start.md', 'pages/start.md'],
      ['docs/harbor/start.md'],
    ],
    [
      'a slide means the file that another one names in full',
      ['docs/harbor/start.md', 'start.md'],
      ['docs/harbor/start.md'],
    ],
    [
      'a slide in a folder means the file that another one names in full',
      ['docs/harbor/pages/start.md', 'pages/start.md'],
      ['docs/harbor/pages/start.md'],
    ],
    [
      'a slide with ../ means the file that another one names in full',
      ['docs/harbor/start.md', '../harbor/start.md'],
      ['docs/harbor/start.md'],
    ],
  ])('imports nothing when %s', (_name, slides, slideFiles) =>
    expectRefusal(
      () =>
        importFiles({
          ...Object.fromEntries(slideFiles.map((path) => [path, 'text'])),
          'RC5.yaml': courseFile({ 'docs/harbor': slides }),
        }),
      `"${COMPILED_COURSE_PREFIX}/RC5.yaml" in the ZIP file names the slide "${slides[slides.length - 1]}"`,
    ),
  );
});
