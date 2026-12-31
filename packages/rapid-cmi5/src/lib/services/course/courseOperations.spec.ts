import { vol } from 'memfs';
import { createFsFromVolume } from 'memfs';
import { GitOperations } from '../git/gitOperations';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';
import JSZip from 'jszip';
import YAML from 'yaml';
import { COMPILED_COURSE_PREFIX } from './courseImport';
import { runExclusiveSave } from './exclusiveSave';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  createLesson,
  createNewCourseFS,
  findAllCourses,
  getCourseDataInFs,
  renameCourseInFs,
  slugifyPath,
} from './useCourseOperationsUtils';

import { checkMerge } from '../git/mergeCheck';
import { review } from '../git/mergeReview';
import { GitFS } from '../storage/fileSystem';
import { createNewFsInstance } from '../storage/gitFsInstance';
import {
  FileState,
  fsType,
  initFileState,
  RepoAccessObject,
} from '../storage/repository';

// ============================================================================
// Test Fixtures and Types
// ============================================================================

export interface TestContext {
  instance: GitFS;
  r: RepoAccessObject;
  fileState: FileState;
  gitOps: GitOperations;
}

const memfs = createFsFromVolume(vol);

const DEFAULT_REPO: RepoAccessObject = {
  fileSystemType: fsType.inBrowser,
  repoName: 'repo',
};

// ============================================================================
// Setup and Teardown
// ============================================================================

async function setupTestContext(): Promise<TestContext> {
  vol.reset();

  const instance = createNewFsInstance(false);
  instance.fs = memfs;

  const r = { ...DEFAULT_REPO };

  const gitOps = new GitOperations(instance);
  await gitOps.initGitRepo(r, 'main');

  return {
    instance,
    r,
    fileState: { ...initFileState },
    gitOps,
  };
}

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Creates a basic test course with default values
 */
export async function createTestCourse(
  ctx: TestContext,
  overrides?: {
    courseTitle?: string;
    courseId?: string;
    courseDescription?: string;
    courseAu?: string;
  },
) {
  const defaults = {
    courseTitle: 'test',
    courseId: 'https://test',
    courseDescription: 'test',
    courseAu: 'test',
  };

  const params = { ...defaults, ...overrides };

  return await createCourseInFs({
    availableCourses: ctx.fileState.availableCourses,
    courseTitle: params.courseTitle,
    fsInstance: ctx.instance,
    r: ctx.r,
    courseAu: params.courseAu,
    courseId: params.courseId,
    courseDescription: params.courseDescription,
  });
}

/**
 * Verifies basic course structure and metadata
 */
export async function verifyCourseStructure(
  ctx: TestContext,
  coursePath: string,
  expectedTitle: string,
) {
  const courseData = await getCourseDataInFs({
    r: ctx.r,
    fsInstance: ctx.instance,
    coursePath,
    getContents: true,
  });

  if (!courseData) throw new Error('Failed to read the course.');
  expect(courseData.courseTitle).toBe(expectedTitle);
  expect(courseData.blocks).toBeDefined();
  expect(Array.isArray(courseData.blocks)).toBe(true);

  return courseData;
}

/**
 * Creates a lesson and verifies it was added correctly
 */
export async function createAndVerifyLesson(
  ctx: TestContext,
  coursePath: string,
  courseData: CourseData,
  lessonName: string,
  blockIndex = 0,
) {
  const updatedCourseData = await createLesson({
    auName: lessonName,
    blockIndex,
    courseData,
    coursePath,
    fsInstance: ctx.instance,
    r: ctx.r,
  });

  expect(updatedCourseData).toBeTruthy();
  expect(updatedCourseData.blocks[blockIndex].aus).toBeDefined();

  return updatedCourseData;
}

/**
 * Syncs course changes to filesystem
 */
export async function syncCourseToFs(
  ctx: TestContext,
  coursePath: string,
  courseData: CourseData,
  operations: Record<string, Operation>,
) {
  await computeCourseFromJsonFs({
    course: { basePath: coursePath, courseData },
    courseOperationsSet: operations,
    fsInstance: ctx.instance,
    r: ctx.r,
  });

  const syncedCourse = await getCourseDataInFs({
    r: ctx.r,
    fsInstance: ctx.instance,
    coursePath,
    getContents: true,
  });
  if (!syncedCourse) throw new Error('Failed to read the synced course.');
  return syncedCourse;
}

// ============================================================================
// Tests
// ============================================================================

describe('Course Operations', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await setupTestContext();
  });

  afterEach(async () => {
    // Optional: additional cleanup
    vol.reset();
  });

  // --------------------------------------------------------------------------
  // Course Creation Tests
  // --------------------------------------------------------------------------

  describe('Course Creation', () => {
    it('should create a basic course with valid parameters', async () => {
      const course = await createTestCourse(ctx);

      expect(course).toBeTruthy();
      expect(course.basePath).toBe('test');

      const courseData = await verifyCourseStructure(ctx, 'test', 'test');
      expect(courseData.courseId).toBe('https://test');
      expect(courseData.courseDescription).toBe('test');
    });

    it('should sanitize course names with invalid characters', async () => {
      const courseTitle = '$test new repo $';
      const expectedPath = slugifyPath(courseTitle);

      const course = await createTestCourse(ctx, { courseTitle });

      expect(course.basePath).toBe(expectedPath);
      expect(course.basePath).not.toContain('$');
      expect(course.basePath).not.toContain(' ');

      const courseData = await verifyCourseStructure(
        ctx,
        expectedPath,
        courseTitle,
      );
      expect(courseData.courseTitle).toBe(courseTitle);
    });

    it('should handle course names with spaces', async () => {
      const courseTitle = 'My Test Course';
      const expectedPath = slugifyPath(courseTitle);

      const course = await createTestCourse(ctx, { courseTitle });

      expect(course.basePath).toBe(expectedPath);
      expect(course.basePath).toMatch(/^[a-z0-9-]+$/);
    });

    it('should handle very long course names', async () => {
      const courseTitle = 'A'.repeat(300);
      const course = await createTestCourse(ctx, { courseTitle });

      expect(course.basePath.length).toBeLessThanOrEqual(255);
      await verifyCourseStructure(ctx, course.basePath, courseTitle);
    });

    it('should handle unicode characters in course names', async () => {
      const courseTitle = 'Test Course 测试 🚀';
      const course = await createTestCourse(ctx, { courseTitle });

      expect(course.basePath).toBeTruthy();
      const courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        courseTitle,
      );
      expect(courseData.courseTitle).toBe(courseTitle);
    });
  });

  // --------------------------------------------------------------------------
  // Lesson Management Tests
  // --------------------------------------------------------------------------

  describe('Lesson Management', () => {
    it('should add a single lesson to a course', async () => {
      const course = await createTestCourse(ctx);
      const courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        'test',
      );

      const initialLessonCount = courseData.blocks[0].aus.length;

      const updatedCourseData = await createAndVerifyLesson(
        ctx,
        course.basePath,
        courseData,
        'New Lesson',
      );

      expect(updatedCourseData.blocks[0].aus.length).toBe(
        initialLessonCount + 1,
      );
      expect(updatedCourseData.blocks[0].aus[initialLessonCount].auName).toBe(
        'New Lesson',
      );
    });

    it('should add multiple lessons to a course', async () => {
      const course = await createTestCourse(ctx);
      let courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        'test',
      );

      const lessonsToAdd = ['Lesson 1', 'Lesson 2', 'Lesson 3'];

      for (const lessonName of lessonsToAdd) {
        courseData = await createAndVerifyLesson(
          ctx,
          course.basePath,
          courseData,
          lessonName,
        );
      }

      expect(courseData.blocks[0].aus.length).toBeGreaterThanOrEqual(
        lessonsToAdd.length,
      );

      const lessonNames = courseData.blocks[0].aus.map((au) => au.auName);
      lessonsToAdd.forEach((name) => {
        expect(lessonNames).toContain(name);
      });
    });

    it('should sync lesson changes to filesystem', async () => {
      const course = await createTestCourse(ctx);
      const courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        'test',
      );

      const newCourseData = await createAndVerifyLesson(
        ctx,
        course.basePath,
        courseData,
        'Synced Lesson',
      );

      const newLesson =
        newCourseData.blocks[0].aus[newCourseData.blocks[0].aus.length - 1];
      const filepath = newLesson.slides[0].filepath;

      const operations: Record<string, Operation> = {
        [filepath]: Operation.Add,
      };

      const syncedCourseData = await syncCourseToFs(
        ctx,
        course.basePath,
        newCourseData,
        operations,
      );

      expect(syncedCourseData).toBeTruthy();
      expect(syncedCourseData.blocks[0].aus.length).toBe(
        newCourseData.blocks[0].aus.length,
      );

      const syncedLesson = syncedCourseData.blocks[0].aus.find(
        (au) => au.auName === 'Synced Lesson',
      );
      expect(syncedLesson).toBeDefined();
    });
  });

  // --------------------------------------------------------------------------
  // Edge Cases
  // --------------------------------------------------------------------------

  describe('Edge Cases', () => {
    it('should handle getting non-existent course', async () => {
      const courseData = await getCourseDataInFs({
        r: ctx.r,
        fsInstance: ctx.instance,
        coursePath: 'non-existent-course',
        getContents: true,
      });

      expect(courseData).toBeNull();
    });

    it('should handle invalid block index when creating lesson', async () => {
      const course = await createTestCourse(ctx);
      const courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        'test',
      );

      await expect(async () => {
        await createLesson({
          auName: 'Invalid Lesson',
          blockIndex: 999,
          courseData,
          coursePath: course.basePath,
          fsInstance: ctx.instance,
          r: ctx.r,
        });
      }).rejects.toThrow();
    });
  });

  // --------------------------------------------------------------------------
  // Failed Save Tests
  // --------------------------------------------------------------------------

  describe('Failed Saves', () => {
    const setupSave = async () => {
      const course = await createTestCourse(ctx);
      const courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        'test',
      );
      const { filepath } = courseData.blocks[0].aus[0].slides[0];
      const save = (operation: Operation) => {
        if (operation === Operation.Delete) {
          courseData.blocks[0].aus[0].slides = [];
        }
        return computeCourseFromJsonFs({
          course: { basePath: course.basePath, courseData },
          courseOperationsSet: { [filepath]: operation },
          fsInstance: ctx.instance,
          r: ctx.r,
        });
      };
      return { filepath, save };
    };

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it.each([Operation.Add, Operation.Edit])(
      'should reject when a slide cannot be written (%s)',
      async (operation) => {
        const { filepath, save } = await setupSave();
        const { promises } = memfs;
        // An addition reserves a different name if the file already exists.
        if (operation === Operation.Add)
          await promises.unlink(`/inBrowser/repo/${filepath}`);
        const writeFile = promises.writeFile.bind(promises);
        jest
          .spyOn(promises, 'writeFile')
          .mockImplementation(async (...args) => {
            if (String(args[0]).endsWith(filepath)) {
              throw new Error('Quota exceeded');
            }
            return writeFile(...args);
          });

        await expect(save(operation)).rejects.toThrow('Quota exceeded');
      },
    );

    it('should reject when a slide cannot be deleted', async () => {
      const { filepath, save } = await setupSave();
      jest
        .spyOn(ctx.instance.fs.promises, 'unlink')
        .mockRejectedValue(new Error('Permission denied'));

      await expect(save(Operation.Delete)).rejects.toThrow(filepath);
    });

    it('should reject when updating a file that does not exist', async () => {
      await expect(
        ctx.instance.updateFile(ctx.r, 'missing.md', 'content'),
      ).rejects.toThrow();
    });
  });

  // --------------------------------------------------------------------------
  // Slides whose edit was undone
  // --------------------------------------------------------------------------

  describe('A slide that was edited and ends with its stored text', () => {
    const setupEdited = async () => {
      const course = await createTestCourse(ctx);
      const courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        'test',
      );
      const [lesson] = courseData.blocks[0].aus;
      const [slide] = lesson.slides;
      const disk = `/inBrowser/repo/${slide.filepath}`;
      const save = (editedSlides?: string[]) =>
        computeCourseFromJsonFs({
          course: { basePath: course.basePath, courseData },
          courseOperationsSet: {},
          editedSlides,
          fsInstance: ctx.instance,
          r: ctx.r,
        });
      return { course, courseData, disk, lesson, save, slide };
    };

    it('belongs to the save, which does not write it again', async () => {
      const { disk, save, slide } = await setupEdited();
      const text = await memfs.promises.readFile(disk, 'utf8');
      expect(slide.content).toBe(text);
      const write = jest.spyOn(memfs.promises, 'writeFile');

      const { changedFiles } = await save([slide.filepath]);

      expect(changedFiles).toContain(slide.filepath);
      expect(write.mock.calls.map(([path]) => String(path))).not.toContain(
        disk,
      );
      write.mockRestore();
    });

    it('stays out of the save when nobody edited it', async () => {
      const { save, slide } = await setupEdited();
      expect((await save()).changedFiles).not.toContain(slide.filepath);
      expect((await save([])).changedFiles).not.toContain(slide.filepath);
    });

    it('stays out of the save when its file was changed outside the app', async () => {
      const { disk, save, slide } = await setupEdited();
      await memfs.promises.writeFile(disk, 'Written by another program');

      const { changedFiles } = await save([slide.filepath]);

      expect(changedFiles).not.toContain(slide.filepath);
      expect(await memfs.promises.readFile(disk, 'utf8')).toBe(
        'Written by another program',
      );
    });

    it.each([
      ['belongs to the save', undefined, true],
      [
        'stays out when another program changed its file',
        'Written by another program',
        false,
      ],
    ])('%s in the desktop app', async (_name, outsideText, isSaved) => {
      const { course, courseData, disk, slide } = await setupEdited();
      if (outsideText) await memfs.promises.writeFile(disk, outsideText);
      const { promises } = memfs;
      // The desktop app reads and writes the files in its main process.
      Object.assign(window, {
        fsApi: {
          getCurrentBranch: async () => 'work',
          listRemotes: async () => [],
          mkdir: (path: string) => promises.mkdir(path, { recursive: true }),
          readFile: (path: string) => promises.readFile(path),
          stat: async (path: string) => {
            const stat = await promises.stat(path);
            return { isFile: stat.isFile(), isDirectory: stat.isDirectory() };
          },
          writeFile: (path: string, data: string) =>
            promises.writeFile(path, data),
        },
      });
      try {
        const { changedFiles } = await computeCourseFromJsonFs({
          course: { basePath: course.basePath, courseData },
          courseOperationsSet: {},
          editedSlides: [slide.filepath],
          fsInstance: createNewFsInstance(true),
          r: ctx.r,
        });
        expect(changedFiles.includes(slide.filepath)).toBe(isSaved);
      } finally {
        Reflect.deleteProperty(window, 'fsApi');
      }
    });

    it('stays out of the save when its file is gone', async () => {
      const { disk, save, slide } = await setupEdited();
      await memfs.promises.unlink(disk);

      const { changedFiles } = await save([slide.filepath]);

      expect(changedFiles).not.toContain(slide.filepath);
    });

    it('stays out of the save when its file cannot be read', async () => {
      const { disk, save, slide } = await setupEdited();
      const { promises } = memfs;
      const readFile = promises.readFile.bind(promises);
      const refusal = jest
        .spyOn(promises, 'readFile')
        .mockImplementation(async (...args) => {
          if (args[0] === disk) throw new Error('EACCES: permission denied');
          return readFile(...args);
        });
      try {
        const { changedFiles } = await save([slide.filepath]);
        expect(refusal.mock.calls.some(([path]) => path === disk)).toBe(true);
        expect(changedFiles).not.toContain(slide.filepath);
      } finally {
        refusal.mockRestore();
      }
    });

    it('stays out of the save when it is no longer in the course', async () => {
      const { lesson, save, slide } = await setupEdited();
      lesson.slides = [];

      const { changedFiles } = await save([slide.filepath]);

      expect(changedFiles).not.toContain(slide.filepath);
    });

    it('is saved under its new path when its lesson was renamed', async () => {
      const { lesson, save, slide } = await setupEdited();
      lesson.auName = 'harbour';

      const { changedFiles, courseData } = await save([slide.filepath]);

      const [moved] = courseData.blocks[0].aus[0].slides;
      expect(moved.filepath).not.toBe(slide.filepath);
      expect(changedFiles).toContain(moved.filepath);
    });
  });

  // --------------------------------------------------------------------------
  // Slides with invalid YAML
  // --------------------------------------------------------------------------

  describe('A slide with invalid YAML that the author did not change', () => {
    const text = '---\ntitle: one: two\nlist: [\n---\n\nThe text  \n';

    it.each([
      ['the author adds another slide', false],
      ['the author also renames its lesson', true],
    ])('is kept as it is by a save when %s', async (_name, isRenamed) => {
      const { basePath } = await createTestCourse(ctx);
      const created = await verifyCourseStructure(ctx, basePath, 'test');
      const { filepath } = created.blocks[0].aus[0].slides[0];
      await memfs.promises.writeFile(`/inBrowser/repo/${filepath}`, text);
      const course = await verifyCourseStructure(ctx, basePath, 'test');
      const [lesson] = course.blocks[0].aus;
      const added = `${lesson.dirPath}/added.md`;
      lesson.slides.push({
        slideTitle: 'Added',
        filepath: added,
        content: 'The added text',
      });
      if (isRenamed) lesson.auName = 'harbour';

      const saved = await syncCourseToFs(ctx, basePath, course, {
        [added]: Operation.Add,
      });

      const { slides } = saved.blocks[0].aus[0];
      expect(slides.map(({ content }) => content)).toEqual([
        text,
        'The added text',
      ]);
      expect(slides[0].filepath === filepath).toBe(!isRenamed);
      expect(
        await memfs.promises.readFile(
          `/inBrowser/repo/${slides[0].filepath}`,
          'utf8',
        ),
      ).toBe(text);
    });
  });

  // --------------------------------------------------------------------------
  // Slide paths with a longer spelling
  // --------------------------------------------------------------------------

  describe('A slide with a path that has parts without a meaning', () => {
    it.each([
      ['a dot between folders', (path: string) => path.replace('/', '/./')],
      ['two slashes', (path: string) => path.replace('/', '//')],
      ['a dot at the start', (path: string) => `./${path}`],
    ])('keeps its text when it is renamed, with %s', async (_name, spell) => {
      const { basePath } = await createTestCourse(ctx);
      const created = await verifyCourseStructure(ctx, basePath, 'test');
      const { filepath } = created.blocks[0].aus[0].slides[0];
      const spelled = spell(filepath);
      const courseFile = `/inBrowser/repo/${basePath}/RC5.yaml`;
      const text = await memfs.promises.readFile(courseFile, 'utf8');
      await memfs.promises.writeFile(
        courseFile,
        String(text).replace(filepath, spelled),
      );
      await memfs.promises.writeFile(
        `/inBrowser/repo/${filepath}`,
        'First slide',
      );
      const course = await verifyCourseStructure(ctx, basePath, 'test');
      const [slide] = course.blocks[0].aus[0].slides;
      expect(slide.filepath).toBe(spelled);
      slide.slideTitle = 'Renamed';

      const saved = await syncCourseToFs(ctx, basePath, course, {
        [spelled]: Operation.Edit,
      });

      const renamed = saved.blocks[0].aus[0].slides[0].filepath;
      expect(renamed).toMatch(/\/renamed\.md$/);
      expect(
        await memfs.promises.readFile(`/inBrowser/repo/${renamed}`, 'utf8'),
      ).toBe('First slide');
    });
  });

  // --------------------------------------------------------------------------
  // Failed Creation Tests
  // --------------------------------------------------------------------------

  describe('Failed Creations', () => {
    const rc5Entry = `${COMPILED_COURSE_PREFIX}/original/RC5.yaml`;
    const slideEntry = `${COMPILED_COURSE_PREFIX}/original/intro/slide-1.md`;

    const makeCourse = (courseTitle: string): CourseData => ({
      courseTitle,
      courseId: 'https://test',
      courseDescription: 'test',
      rc5Version: '0.0.1',
      blocks: [
        {
          blockName: 'original',
          blockDescription: '',
          aus: [
            {
              auName: 'Intro',
              dirPath: 'original/intro',
              slides: ['Slide 1', 'Slide 2'].map((slideTitle) => ({
                slideTitle,
                filepath: `original/intro/${slugifyPath(slideTitle)}.md`,
                content: slideTitle,
              })),
            },
          ],
        },
      ],
    });

    const importFile = (
      courseTitle: string,
      arrayBuffer: () => Promise<ArrayBuffer>,
    ) =>
      createCourseInFs({
        availableCourses: [],
        courseTitle,
        // The File of the test environment cannot be read as an array buffer.
        zipFile: { arrayBuffer } as File,
        fsInstance: ctx.instance,
        r: ctx.r,
        courseAu: '',
        courseId: 'https://test',
        courseDescription: 'test',
      });

    const importZip = async (
      courseTitle: string,
      entries = [rc5Entry, slideEntry],
    ) => {
      const zip = new JSZip();
      for (const entry of entries) {
        const isCourseFile = entry.endsWith('RC5.yaml');
        zip.file(
          entry,
          isCourseFile ? YAML.stringify(makeCourse('Original')) : '# Slide',
        );
      }
      const content = await zip.generateAsync({ type: 'arraybuffer' });
      return importFile(courseTitle, async () => content);
    };

    const createFromDesktop = (courseTitle: string) =>
      createNewCourseFS({
        course: makeCourse(courseTitle),
        fsInstance: ctx.instance,
        r: ctx.r,
      });

    /** Makes the write of one file fail, and lets the author try again later. */
    const failToWrite = (filePath: string) => {
      const { createFile } = ctx.instance;
      const spy = jest
        .spyOn(ctx.instance, 'createFile')
        .mockImplementation(async (r, path, content) => {
          if (path === filePath) throw new Error('Quota exceeded');
          return createFile(r, path, content);
        });
      return () => spy.mockRestore();
    };

    const listRepo = () =>
      (memfs.readdirSync('/inBrowser/repo') as string[]).filter(
        (name) => !name.includes('git'),
      );

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      // The encoder of the test environment returns an array of another realm,
      // which the file system in memory would write as a list of numbers.
      const { encode } = TextEncoder.prototype;
      jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
        this: TextEncoder,
        text,
      ) {
        return Uint8Array.from(encode.call(this, text));
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should keep a course that was imported completely', async () => {
      const course = await importZip('test');

      expect(course.courseData?.courseTitle).toBe('test');
      expect(memfs.readdirSync('/inBrowser/repo/test')).toEqual([
        'RC5.yaml',
        'intro',
      ]);
    });

    it('should leave no folder when the first slide cannot be written', async () => {
      const allowWrites = failToWrite('test/test/slide-1.md');

      await expect(createTestCourse(ctx)).rejects.toThrow('Quota exceeded');
      expect(listRepo()).toEqual([]);

      allowWrites();
      const course = await createTestCourse(ctx);
      expect(course.courseData?.blocks[0].aus[0].dirPath).toBe('test/test');
    });

    it.each(['test', 'My Course'])(
      'should leave no folder when an entry of the zip cannot be written (%s)',
      async (courseTitle) => {
        failToWrite(`${slugifyPath(courseTitle)}/intro/slide-1.md`);

        await expect(importZip(courseTitle)).rejects.toThrow(
          'Could not complete the course import process',
        );
        expect(listRepo()).toEqual([]);
      },
    );

    it.each(['test', 'My Course'])(
      'should leave no folder when the zip gives no readable course (%s)',
      async (courseTitle) => {
        await expect(
          importZip(courseTitle, ['original/RC5.yaml', slideEntry]),
        ).rejects.toThrow('Course Data Could Not Be Created');
        expect(listRepo()).toEqual([]);
      },
    );

    it('should import a title with spaces into the folder of its slug', async () => {
      const course = await importZip('My Course');
      expect(course).toMatchObject({
        basePath: 'my-course',
        courseData: { courseTitle: 'My Course' },
      });
      expect(
        await findAllCourses({ r: ctx.r, fsInstance: ctx.instance }),
      ).toEqual([{ basePath: 'my-course', courseTitle: 'My Course' }]);
    });

    it('should leave no folder when a slide of a desktop client cannot be written', async () => {
      const allowWrites = failToWrite('test/intro/slide-2.md');

      await expect(createFromDesktop('test')).rejects.toThrow('Quota exceeded');
      expect(listRepo()).toEqual([]);

      allowWrites();
      await createFromDesktop('test');
      expect(memfs.readdirSync('/inBrowser/repo/test')).toEqual([
        'RC5.yaml',
        'intro',
      ]);
    });

    it.each([
      ['a new course', 'test/test/slide-1.md', () => createTestCourse(ctx)],
      ['a zip', 'test/intro/slide-1.md', () => importZip('test')],
      [
        'a desktop client',
        'test/intro/slide-2.md',
        () => createFromDesktop('test'),
      ],
    ])(
      'should keep a folder that was there before (%s)',
      async (_source, filePath, create) => {
        await ctx.instance.createFile(ctx.r, 'test/notes.txt', 'My notes');
        failToWrite(filePath);

        await expect(create()).rejects.toThrow();

        expect(
          memfs.readFileSync('/inBrowser/repo/test/notes.txt', 'utf8'),
        ).toBe('My notes');
      },
    );

    it('should keep the folder when it is unknown whether it was there before', async () => {
      await ctx.instance.createFile(ctx.r, 'test/notes.txt', 'My notes');
      failToWrite('test/test/slide-1.md');
      jest
        .spyOn(memfs.promises, 'stat')
        .mockRejectedValueOnce(
          Object.assign(new Error('Denied'), { code: 'EACCES' }),
        );

      await expect(createTestCourse(ctx)).rejects.toThrow('Quota exceeded');

      expect(listRepo()).toEqual(['test']);
    });

    it('should report the first error when the folder cannot be removed', async () => {
      failToWrite('test/test/slide-1.md');
      jest
        .spyOn(memfs.promises, 'unlink')
        .mockRejectedValue(new Error('Permission denied'));

      await expect(createTestCourse(ctx)).rejects.toThrow('Quota exceeded');

      // A course that is still listed can be opened.
      const options = { r: ctx.r, fsInstance: ctx.instance };
      for (const { basePath } of await findAllCourses(options)) {
        expect(
          await getCourseDataInFs({ ...options, coursePath: basePath }),
        ).not.toBeNull();
      }
    });

    describe('while something else happens', () => {
      const exists = (path: string) =>
        memfs.existsSync(`/inBrowser/repo/${path}`);

      /** Waits for work to end, and returns its error or null. */
      const errorOf = (work: Promise<unknown>) =>
        work.then(
          () => null,
          (error: Error) => error,
        );

      /** Holds back work at one place until the test lets it go on. */
      const createPause = () => {
        let resume = () => undefined as void;
        let arrive = () => undefined as void;
        const resumed = new Promise<void>((resolve) => (resume = resolve));
        const reached = new Promise<void>((resolve) => (arrive = resolve));
        const wait = () => {
          arrive();
          return resumed;
        };
        return { wait, reached, resume };
      };

      /** Starts a desktop creation that stops before its first folder and fails later. */
      const startFailingDesktopCreation = async () => {
        failToWrite('test/intro/slide-2.md');
        const pause = createPause();
        const { createDir } = ctx.instance;
        jest
          .spyOn(ctx.instance, 'createDir')
          .mockImplementationOnce(async (...args) => {
            await pause.wait();
            return createDir(...args);
          });
        const error = errorOf(createFromDesktop('test'));
        await pause.reached;
        return { error, resume: pause.resume };
      };

      /** Starts an import of a file that cannot be read in the end. */
      const startFailingZipRead = async (courseTitle = 'test') => {
        const pause = createPause();
        const error = errorOf(
          importFile(courseTitle, async () => {
            await pause.wait();
            throw new Error('File is gone');
          }),
        );
        await pause.reached;
        return { error, resume: pause.resume };
      };

      const renamePrior = () =>
        runExclusiveSave(() =>
          renameCourseInFs({
            r: ctx.r,
            fsInstance: ctx.instance,
            oldCoursePath: 'prior',
            newCourseTitle: 'test',
          }),
        );

      it('should not remove a course that is renamed to the same name', async () => {
        await createTestCourse(ctx, { courseTitle: 'prior' });
        await ctx.instance.createFile(ctx.r, 'prior/notes.txt', 'My notes');
        const creation = await startFailingDesktopCreation();

        const refusal = await errorOf(renamePrior());
        creation.resume();
        expect((await creation.error)?.message).toBe('Quota exceeded');

        expect(refusal?.message).toContain('already being saved');
        expect(exists('prior/notes.txt')).toBe(true);
        expect(exists('prior/test/slide-1.md')).toBe(true);

        await renamePrior();
        expect(listRepo()).toEqual(['test']);
      });

      it.each([
        [
          'a desktop creation that fails',
          startFailingDesktopCreation,
          () => createTestCourse(ctx),
        ],
        [
          'a zip that cannot be read',
          startFailingZipRead,
          () => createFromDesktop('test'),
        ],
      ])(
        'should not remove a second course of the same title (%s)',
        async (_first, startFirst, createSecond) => {
          const first = await startFirst();

          const refusal = await errorOf(createSecond());
          first.resume();
          expect(await first.error).not.toBeNull();

          expect(refusal?.message).toContain('already being saved');
          expect(exists('test/RC5.yaml')).toBe(false);

          await createSecond();
          expect(exists('test/RC5.yaml')).toBe(true);
        },
      );

      it('should not remove a folder that appears while the zip is read', async () => {
        const first = await startFailingZipRead();
        await ctx.instance.createFile(ctx.r, 'test/notes.txt', 'My notes');
        first.resume();

        expect((await first.error)?.message).toBe('File is gone');
        expect(exists('test/notes.txt')).toBe(true);
      });

      it('should not remove a folder of the title that appears during an import', async () => {
        const pause = createPause();
        const { createFile } = ctx.instance;
        jest
          .spyOn(ctx.instance, 'createFile')
          .mockImplementationOnce(async () => {
            await pause.wait();
            throw new Error('Quota exceeded');
          });
        const error = errorOf(importZip('My Course'));
        await pause.reached;
        await createFile(ctx.r, 'My Course/notes.txt', 'My notes');
        pause.resume();

        expect((await error)?.message).toContain('Could not complete');
        expect(listRepo()).toEqual(['My Course']);
      });

      it.each([
        ['a new course', () => createTestCourse(ctx)],
        ['a zip', () => importZip('test')],
        ['a desktop client', () => createFromDesktop('test')],
      ])('should refuse to create a course (%s)', async (_source, create) => {
        const pause = createPause();
        const saving = runExclusiveSave(pause.wait);

        expect((await errorOf(create()))?.message).toContain(
          'already being saved',
        );
        expect(listRepo()).toEqual([]);

        pause.resume();
        await saving;
        await create();
        expect(listRepo()).toEqual(['test']);
      });
    });
  });

  // --------------------------------------------------------------------------
  // Integration Tests
  // --------------------------------------------------------------------------

  describe('Full Workflow Integration', () => {
    it('should handle complete course lifecycle', async () => {
      // 1. Create course
      const course = await createTestCourse(ctx, {
        courseTitle: 'Complete Course',
      });
      let courseData = await verifyCourseStructure(
        ctx,
        course.basePath,
        'Complete Course',
      );

      // 2. Add lessons
      const lessons = ['Intro', 'Chapter 1', 'Chapter 2', 'Conclusion'];
      for (const lessonName of lessons) {
        courseData = await createAndVerifyLesson(
          ctx,
          course.basePath,
          courseData,
          lessonName,
        );
      }

      // 3. Sync to filesystem
      const operations: Record<string, Operation> = {};
      courseData.blocks[0].aus.forEach((au) => {
        au.slides.forEach((slide) => {
          operations[slide.filepath] = Operation.Add;
        });
      });

      const syncedData = await syncCourseToFs(
        ctx,
        course.basePath,
        courseData,
        operations,
      );

      // 4. Verify final state
      expect(syncedData).toBeTruthy();
      expect(syncedData.blocks[0].aus.length).toBeGreaterThanOrEqual(
        lessons.length,
      );

      lessons.forEach((lessonName) => {
        const lesson = syncedData.blocks[0].aus.find(
          (au) => au.auName === lessonName,
        );
        expect(lesson).toBeDefined();
      });
    });
  });
});

// A pull takes a value that the app fills in for no change of the author. When this fails,
// the app fills in a new one. Add it to the lists in courseComparison.ts and mergeCheck.ts.
it('fills in no value that a pull would take for an edit', async () => {
  const { instance, r } = await setupTestContext();
  const slides = [{ slideTitle: 'Swan', filepath: 'birds/water/swan.md' }];
  const aus = [{ auName: 'Water', dirPath: 'birds/water', slides }];
  const old = {
    courseTitle: 'Birds',
    courseId: 'https://birds',
    blocks: [{ blockName: 'First', aus }],
  };
  const root = '/inBrowser/repo/';
  memfs.mkdirSync(root + 'birds/water', { recursive: true });
  memfs.writeFileSync(root + 'birds/RC5.yaml', YAML.stringify(old));
  memfs.writeFileSync(root + slides[0].filepath, '# Swan');

  const files = { r, fsInstance: instance };
  const courseData = await getCourseDataInFs({ ...files, coursePath: 'birds' });
  if (!courseData) throw new Error('Failed to read the course.');
  await computeCourseFromJsonFs({
    ...{ ...files, courseOperationsSet: {} },
    course: { basePath: 'birds', courseData },
  });
  const saved = String(memfs.readFileSync(root + 'birds/RC5.yaml', 'utf8'));
  expect(saved).toContain('ksats: []');

  // These four have real values, so they stay changes of the side that saved.
  const { buildTime, rc5Version, gitBranch, remoteGitUrl } = YAML.parse(saved);
  const origin = { buildTime, rc5Version, gitBranch, remoteGitUrl };
  const encode = (text: string) => new TextEncoder().encode(text);
  const version = (text: string) =>
    new Map([
      ['birds/RC5.yaml', encode(text)],
      [slides[0].filepath, encode('# Swan')],
    ]);
  const base = version(YAML.stringify({ ...old, ...origin }));
  const sources = { base, mine: version(saved), theirs: base };
  expect(checkMerge({ files: sources, result: base, choices: [] })).toEqual([]);
  const commits = { base: 'a', mine: 'b', theirs: 'c' };
  const { items, combined } = review({ commits, files: sources }, []);
  expect({ items, combined }).toEqual({ items: [], combined: [] });
});
