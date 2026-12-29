import JSZip from 'jszip';
import YAML from 'yaml';
import { CourseData, RC5_FILENAME } from '@rapid-cmi5/cmi5-build-common';
import {
  resolveCourseZipPaths,
  isExcludedAuFile,
  getRc5Content,
  updateCourseData,
  COMPILED_COURSE_PREFIX,
} from './courseImport';

// ============================================================================
// Test Fixtures
// ============================================================================

function makeCourseData(overrides: Partial<CourseData> = {}): CourseData {
  return {
    courseTitle: 'Original Course',
    courseId: 'https://example.com/original',
    courseDescription: 'Original description',
    rc5Version: '0.0.1',
    blocks: [
      {
        blockName: 'Original Course',
        aus: [
          {
            auName: 'Lesson 1',
            dirPath: 'OriginalCourse/au1',
            slides: [
              {
                filepath: 'OriginalCourse/au1/lesson1.md',
                slideTitle: 'lesson1',
                content: '',
              },
            ],
          },
          {
            auName: 'Lesson 2',
            dirPath: 'OriginalCourse/au2',
            slides: [
              {
                filepath: 'OriginalCourse/au2/lesson2.md',
                slideTitle: 'lesson2',
                content: '',
              },
            ],
          },
        ],
      },
    ],
    ...overrides,
  };
}

async function makeZipWithRc5(courseData: CourseData): Promise<JSZip> {
  const zip = new JSZip();
  const yamlContent = YAML.stringify(courseData);
  zip.file(
    `${COMPILED_COURSE_PREFIX}/OriginalCourse/${RC5_FILENAME}`,
    yamlContent,
  );
  return zip;
}

// ============================================================================
// resolveCourseZipPaths
// ============================================================================

describe('resolveCourseZipPaths', () => {
  it('returns null for paths outside the compiled course prefix', () => {
    expect(resolveCourseZipPaths('other/path/file.md', 'NewCourse')).toBeNull();
    expect(
      resolveCourseZipPaths('compiled_course/other/file.md', 'NewCourse'),
    ).toBeNull();
    expect(resolveCourseZipPaths('', 'NewCourse')).toBeNull();
  });

  it.each(['blocks-old/au1/lesson.md', 'blocks.../lesson.md', 'blocks.md'])(
    'returns null for %s, which is beside the blocks folder',
    (path) => {
      for (const replacesFolder of [true, false]) {
        expect(
          resolveCourseZipPaths(
            `compiled_course/${path}`,
            'NewCourse',
            replacesFolder,
          ),
        ).toBeNull();
      }
    },
  );

  it('maps a nested file path to the new course name', () => {
    const result = resolveCourseZipPaths(
      'compiled_course/blocks/OrigCourse/au1/lesson.md',
      'NewCourse',
    );

    expect(result).toEqual({
      pathInZip: 'OrigCourse/au1/lesson.md',
      pathInRepo: 'NewCourse/au1/lesson.md',
    });
  });

  it('maps a directory entry to the new course name', () => {
    const result = resolveCourseZipPaths(
      'compiled_course/blocks/OrigCourse/au1/',
      'NewCourse',
    );

    expect(result).toEqual({
      pathInZip: 'OrigCourse/au1/',
      pathInRepo: 'NewCourse/au1/',
    });
  });

  it('preserves deeply nested paths', () => {
    const result = resolveCourseZipPaths(
      'compiled_course/blocks/OrigCourse/au1/assets/img/photo.png',
      'NewCourse',
    );

    expect(result).not.toBeNull();
    expect(result?.pathInRepo).toBe('NewCourse/au1/assets/img/photo.png');
  });

  it('uses the new course name exactly as provided', () => {
    const result = resolveCourseZipPaths(
      'compiled_course/blocks/OldName/au1/file.md',
      'my-renamed-course',
    );

    expect(result?.pathInRepo).toBe('my-renamed-course/au1/file.md');
  });

  it('preserves the original course name in pathInZip for AU dir matching', () => {
    const result = resolveCourseZipPaths(
      'compiled_course/blocks/OldName/au1/config.json',
      'NewName',
    );

    expect(result).toEqual({
      pathInZip: 'OldName/au1/config.json',
      pathInRepo: 'NewName/au1/config.json',
    });
  });
});

// ============================================================================
// isExcludedAuFile
// ============================================================================

describe('isExcludedAuFile', () => {
  const auDirPaths = ['OrigCourse/au1', 'OrigCourse/au2'];

  it('excludes config.json inside an AU directory', () => {
    expect(isExcludedAuFile('OrigCourse/au1/config.json', auDirPaths)).toBe(
      true,
    );
  });

  it('excludes cfg.json inside an AU directory', () => {
    expect(isExcludedAuFile('OrigCourse/au1/cfg.json', auDirPaths)).toBe(true);
  });

  it('excludes index.html inside an AU directory', () => {
    expect(isExcludedAuFile('OrigCourse/au2/index.html', auDirPaths)).toBe(
      true,
    );
  });

  it('excludes favicon.ico inside an AU directory', () => {
    expect(isExcludedAuFile('OrigCourse/au2/favicon.ico', auDirPaths)).toBe(
      true,
    );
  });

  it('does not exclude an excluded filename that is NOT in an AU directory', () => {
    expect(isExcludedAuFile('OrigCourse/config.json', auDirPaths)).toBe(false);
    expect(isExcludedAuFile('OrigCourse/au3/config.json', auDirPaths)).toBe(
      false,
    );
  });

  it('does not exclude regular course files inside an AU directory', () => {
    expect(isExcludedAuFile('OrigCourse/au1/lesson.md', auDirPaths)).toBe(
      false,
    );
    expect(isExcludedAuFile('OrigCourse/au1/RC5.yaml', auDirPaths)).toBe(false);
  });

  it('returns false when auDirPaths is empty', () => {
    expect(isExcludedAuFile('OrigCourse/au1/config.json', [])).toBe(false);
  });
});

// ============================================================================
// getRc5Content
// ============================================================================

describe('getRc5Content', () => {
  it('parses and returns course data from the zip', async () => {
    const courseData = makeCourseData();
    const zip = await makeZipWithRc5(courseData);

    const result = await getRc5Content(zip);

    expect(result.courseTitle).toBe('Original Course');
    expect(result.courseId).toBe('https://example.com/original');
    expect(result.rc5Version).toBe('0.0.1');
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].aus).toHaveLength(2);
  });

  it('throws when no RC5.yaml is found in the zip', async () => {
    const zip = new JSZip();
    zip.file('compiled_course/blocks/Course/other.md', 'content');

    await expect(getRc5Content(zip)).rejects.toThrow(
      'No RC5.yaml file was found in the uploaded zip file',
    );
  });

  it.each([
    ['directly in the blocks folder', '', 'Course'],
    ['in the first folder', 'a/', 'Copy'],
  ])('reads the RC5.yaml %s after a copy', async (_, folder, expected) => {
    const zip = new JSZip();
    const put = (path: string, courseTitle: string) =>
      zip.file(path, YAML.stringify(makeCourseData({ courseTitle })));
    put(`${COMPILED_COURSE_PREFIX}-old/${RC5_FILENAME}`, 'Old');
    put(`${COMPILED_COURSE_PREFIX}/a/copy/${RC5_FILENAME}`, 'Copy');
    put(`${COMPILED_COURSE_PREFIX}/${folder}${RC5_FILENAME}`, 'Course');

    expect((await getRc5Content(zip)).courseTitle).toBe(expected);
  });

  it('finds RC5.yaml regardless of its location in the zip', async () => {
    const zip = new JSZip();
    const courseData = makeCourseData();
    zip.file(`some/nested/path/${RC5_FILENAME}`, YAML.stringify(courseData));

    const result = await getRc5Content(zip);
    expect(result.courseTitle).toBe('Original Course');
  });
});

// ============================================================================
// updateCourseData
// ============================================================================

describe('updateCourseData', () => {
  it('updates courseTitle, courseId, and courseDescription', async () => {
    const courseData = makeCourseData();

    const encoded = await updateCourseData(
      courseData,
      {
        folder: 'New Title',
        title: 'New Title',
        id: 'https://example.com/new',
        description: 'New description',
      },
      `${COMPILED_COURSE_PREFIX}/OriginalCourse/${RC5_FILENAME}`,
    );

    const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));
    expect(result.courseTitle).toBe('New Title');
    expect(result.courseId).toBe('https://example.com/new');
    expect(result.courseDescription).toBe('New description');
  });

  it('renames blockName to match the new course name', async () => {
    const courseData = makeCourseData();

    const encoded = await updateCourseData(
      courseData,
      {
        folder: 'NewCourse',
        title: 'NewCourse',
        id: 'id',
        description: 'desc',
      },
      `${COMPILED_COURSE_PREFIX}/OriginalCourse/${RC5_FILENAME}`,
    );
    const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));

    expect(result.blocks[0].blockName).toBe('NewCourse');
  });

  it('updates AU dirPaths to use the new course name', async () => {
    const courseData = makeCourseData();

    const encoded = await updateCourseData(
      courseData,
      {
        folder: 'NewCourse',
        title: 'NewCourse',
        id: 'id',
        description: 'desc',
      },
      `${COMPILED_COURSE_PREFIX}/OriginalCourse/${RC5_FILENAME}`,
    );
    const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));

    expect(result.blocks[0].aus[0].dirPath).toBe('NewCourse/au1');
    expect(result.blocks[0].aus[1].dirPath).toBe('NewCourse/au2');
  });

  it('updates slide filepaths to use the new AU dirPath', async () => {
    const courseData = makeCourseData();

    const encoded = await updateCourseData(
      courseData,
      {
        folder: 'NewCourse',
        title: 'NewCourse',
        id: 'id',
        description: 'desc',
      },
      `${COMPILED_COURSE_PREFIX}/OriginalCourse/${RC5_FILENAME}`,
    );
    const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));

    expect(result.blocks[0].aus[0].slides[0].filepath).toBe(
      'NewCourse/au1/lesson1.md',
    );
    expect(result.blocks[0].aus[1].slides[0].filepath).toBe(
      'NewCourse/au2/lesson2.md',
    );
  });

  it.each([
    ...['./field', '/field', 'trips/../field'].map((folder) => ({
      name: `keeps the folders of paths that start with ${folder}`,
      rc5Folder: '/field',
      dirPath: `${folder}/coast/map`,
      filepath: `${folder}/coast/map/pages/start.md`,
      expectedFolder: 'journey/coast/map',
      expected: 'journey/coast/map/pages/start.md',
    })),
    {
      name: 'keeps a folder with a backslash in its name',
      rc5Folder: '/field',
      dirPath: 'field/coast\\west/map',
      filepath: 'field/coast\\west/map/pages/start.md',
      expectedFolder: 'journey/coast\\west/map',
      expected: 'journey/coast\\west/map/pages/start.md',
    },
    {
      name: 'shortens paths that are written with backslashes',
      rc5Folder: '/field',
      dirPath: 'field\\coast\\map',
      filepath: 'field\\coast\\map\\start.md',
      expectedFolder: 'journey',
      expected: 'journey/field\\coast\\map\\start.md',
    },
    {
      name: 'shortens a path that starts with a backslash',
      rc5Folder: '/field',
      dirPath: '.\\field/coast/map',
      filepath: '.\\field/coast/map/pages/start.md',
      expectedFolder: 'journey/coast/map',
      expected: 'journey/coast/map/start.md',
    },
    {
      name: 'keeps folders with a name that starts with two dots',
      rc5Folder: '/..field',
      dirPath: '..field/..hills/map',
      filepath: '..field/..hills/map/pages/start.md',
      expectedFolder: 'journey/..hills/map',
      expected: 'journey/..hills/map/pages/start.md',
    },
    {
      name: 'does not let a slide path leave the course',
      rc5Folder: '/field',
      dirPath: 'field/map',
      filepath: 'field/../other/map/start.md',
      expectedFolder: 'journey/map',
      expected: 'journey/map/start.md',
    },
    {
      name: 'does not let a slide path leave the course and come back',
      rc5Folder: '/field',
      dirPath: 'field/map',
      filepath: 'field/../field/map/start.md',
      expectedFolder: 'journey/map',
      expected: 'journey/map/start.md',
    },
    {
      name: 'keeps the lesson folder when the zip has no course folder',
      rc5Folder: '',
      dirPath: '/map',
      filepath: '/map/start.md',
      expectedFolder: 'journey/map',
      expected: 'journey/map/start.md',
    },
  ])(
    '$name',
    async ({ rc5Folder, dirPath, filepath, expectedFolder, expected }) => {
      const slides = [{ filepath, content: '', slideTitle: 'Start' }];
      const courseData = makeCourseData({
        blocks: [
          { blockName: 'Field', aus: [{ auName: 'Map', dirPath, slides }] },
        ],
      });

      const encoded = await updateCourseData(
        courseData,
        { folder: 'journey', title: 'journey', id: 'id', description: 'desc' },
        `${COMPILED_COURSE_PREFIX}${rc5Folder}/${RC5_FILENAME}`,
      );
      const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));

      expect(result.blocks[0].aus[0].dirPath).toBe(expectedFolder);
      expect(result.blocks[0].aus[0].slides[0].filepath).toBe(expected);
    },
  );

  it.each([
    { name: 'without a course folder', rc5Folder: '', folder: 'docs/map' },
    { name: 'with a course folder', rc5Folder: '/field', folder: 'field/map' },
  ])(
    'moves the path of a block, a lesson and a slide once when they are used twice $name',
    async ({ rc5Folder, folder }) => {
      const filepath = `${folder}/pages/start.md`;
      const slide = { filepath, content: '', slideTitle: 'Start' };
      const lesson = { auName: 'Map', dirPath: folder, slides: [slide, slide] };
      const block = { blockName: 'Field', aus: [lesson, lesson] };
      const courseData = makeCourseData({
        blocks: [block, block],
      });

      const encoded = await updateCourseData(
        courseData,
        { folder: 'journey', title: 'journey', id: 'id', description: 'desc' },
        `${COMPILED_COURSE_PREFIX}${rc5Folder}/${RC5_FILENAME}`,
      );
      const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));

      const [first, second] = result.blocks[0].aus;
      const lessons = result.blocks.flatMap(({ aus }) => aus);
      const expected = rc5Folder ? 'journey/map' : 'journey/docs/map';
      expect(first.dirPath).toBe(expected);
      expect(first.slides[0].filepath).toBe(`${expected}/pages/start.md`);
      expect(first.slides[1]).toBe(first.slides[0]);
      expect(second.dirPath).toBe(expected);
      expect(second.slides[0]).toBe(first.slides[0]);
      expect(lessons).toHaveLength(4);
      expect(lessons[3].dirPath).toBe(expected);
      expect(lessons[3].slides[0]).toBe(first.slides[0]);
    },
  );

  it('returns an encoded buffer containing valid YAML', async () => {
    const courseData = makeCourseData();

    const encoded = await updateCourseData(
      courseData,
      {
        folder: 'NewCourse',
        title: 'NewCourse',
        id: 'id',
        description: 'desc',
      },
      `${COMPILED_COURSE_PREFIX}/OriginalCourse/${RC5_FILENAME}`,
    );

    expect(encoded.byteLength).toBeGreaterThan(0);
    const decoded = new TextDecoder().decode(encoded);
    expect(() => YAML.parse(decoded)).not.toThrow();
  });

  // YAML reads a name such as 101 without quotes as a number.
  it.each<[string, unknown, string]>([
    ['a number', 101, '101'],
    ['missing', undefined, 'NewCourse'],
    ['empty', ' ', 'NewCourse'],
  ])('opens a block whose name is %s', async (_name, blockName, expected) => {
    const makeBlock = (name: unknown, folder: string) => ({
      blockName: name as string,
      aus: [
        {
          auName: 'AU',
          dirPath: `OldCourse/${folder}`,
          slides: [
            {
              filepath: `OldCourse/${folder}/slide.md`,
              content: '',
              slideTitle: 'slide',
            },
          ],
        },
      ],
    });
    const encoded = await updateCourseData(
      makeCourseData({
        blocks: [makeBlock('Block A', 'one'), makeBlock(blockName, 'two')],
      }),
      {
        folder: 'NewCourse',
        title: 'NewCourse',
        id: 'id',
        description: 'desc',
      },
      `${COMPILED_COURSE_PREFIX}/OldCourse/${RC5_FILENAME}`,
    );
    const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));

    expect(result.blocks.map((block) => block.blockName)).toEqual([
      'Block A',
      expected,
    ]);
  });

  it('handles multiple blocks correctly', async () => {
    const courseData = makeCourseData({
      blocks: [
        {
          blockName: 'Block A',
          aus: [
            {
              auName: 'AU 1',
              dirPath: 'OldCourse/block-a/au1',
              slides: [
                {
                  filepath: 'OldCourse/block-a/au1/slide.md',
                  content: '',
                  slideTitle: 'slide',
                },
              ],
            },
          ],
        },
        {
          blockName: 'Block B',
          aus: [
            {
              auName: 'AU 2',
              dirPath: 'OldCourse/block-b/au2',
              slides: [
                {
                  filepath: 'OldCourse/block-b/au2/slide.md',
                  content: '',
                  slideTitle: 'slide',
                },
              ],
            },
          ],
        },
      ],
    });

    const encoded = await updateCourseData(
      courseData,
      {
        folder: 'NewCourse',
        title: 'NewCourse',
        id: 'id',
        description: 'desc',
      },
      `${COMPILED_COURSE_PREFIX}/OldCourse/${RC5_FILENAME}`,
    );
    const result: CourseData = YAML.parse(new TextDecoder().decode(encoded));

    expect(result.blocks[0].blockName).toBe('Block A');
    expect(result.blocks[1].blockName).toBe('Block B');
    expect(result.blocks[0].aus[0].dirPath).toBe('NewCourse/block-a/au1');
    expect(result.blocks[1].aus[0].dirPath).toBe('NewCourse/block-b/au2');
    expect(result.blocks[0].aus[0].slides[0].filepath).toBe(
      'NewCourse/block-a/au1/slide.md',
    );
    expect(result.blocks[1].aus[0].slides[0].filepath).toBe(
      'NewCourse/block-b/au2/slide.md',
    );
  });
});
