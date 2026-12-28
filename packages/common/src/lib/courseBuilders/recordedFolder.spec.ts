import { describe, expect, it } from 'vitest';
import type { FolderStruct } from './courseCreator';
import { findRecordedFolder, readCourseForExport } from './recordedFolder';

describe('findRecordedFolder', () => {
  it.each([
    {
      name: 'the course folder',
      slidePath: 'course/intro/one.md',
      files: ['RC5.yaml', 'intro/one.md', 'intro/two.md'],
      folder: 'course',
    },
    {
      name: 'a course folder of more than one part',
      slidePath: 'group/course/intro/one.md',
      files: ['intro/one.md'],
      folder: 'group/course',
    },
    {
      name: 'an empty folder for a path without a course folder',
      slidePath: 'intro/one.md',
      files: ['intro/one.md'],
      folder: '',
    },
    {
      name: 'the course folder when the lesson folder has the same name',
      slidePath: 'quizzes/quizzes/slide-1.md',
      files: ['RC5.yaml', 'quizzes/slide-1.md'],
      folder: 'quizzes',
    },
    {
      name: 'the folder before the longest ending when several endings fit',
      slidePath: 'quizzes/quizzes/slide-1.md',
      files: ['slide-1.md', 'quizzes/slide-1.md'],
      folder: 'quizzes',
    },
    {
      name: 'the folder of a slide path with Windows separators',
      slidePath: 'group\\course\\intro\\one.md',
      files: ['intro/one.md'],
      folder: 'group/course',
    },
    {
      name: 'the folder for files with Windows separators',
      slidePath: 'course/intro/one.md',
      files: ['intro\\one.md'],
      folder: 'course',
    },
    {
      name: 'nothing when only a part of a file name fits',
      slidePath: 'course/intro/one.md',
      files: ['intro/one.md.bak', 'intro/number-one.md', 'my-intro/one.md'],
      folder: undefined,
    },
    {
      name: 'nothing for an empty path',
      slidePath: '',
      files: ['intro/one.md'],
      folder: undefined,
    },
    {
      name: 'nothing for a course without files',
      slidePath: 'course/intro/one.md',
      files: [],
      folder: undefined,
    },
  ])('returns $name', ({ slidePath, files, folder }) => {
    expect(findRecordedFolder(slidePath, files)).toBe(folder);
  });

  it.each([
    ['no slide path', '{"files":["intro/one.md"]}'],
    ['a number as slide path', '{"slidePath":7,"files":["intro/one.md"]}'],
    ['no list of files', '{"slidePath":"course/intro/one.md","files":null}'],
    [
      'an empty entry in the list',
      '{"slidePath":"course/intro/one.md","files":[null,"intro/one.md"]}',
    ],
  ])('returns nothing for %s', (_case, input) => {
    const { slidePath, files } = JSON.parse(input);

    expect(findRecordedFolder(slidePath, files)).toBeUndefined();
  });
});

/** Builds the course tree from paths relative to RC5.yaml. */
function courseTree(disk: string, files: Record<string, string>) {
  const tree: FolderStruct[] = [];
  for (const [path, content] of Object.entries(files)) {
    const [parent, child] = path.split('/');
    const file = {
      id: `${disk}/${path}`,
      name: child ?? parent,
      content,
      isBranch: false,
    };
    if (!child) {
      tree.push(file);
      continue;
    }
    const folder = tree.find((node) => node.name === parent);
    if (folder?.children) folder.children.push(file);
    else
      tree.push({
        id: `${disk}/${parent}`,
        name: parent,
        isBranch: true,
        children: [file],
      });
  }
  return tree;
}

describe('slide paths in an editor export', () => {
  it.each([
    ['g/c', 'c', 'c/one.md', 'c/two.md', 'one.md', 'two.md'],
    ['g/c', 'c', 'c/u/one.md', 'c/s/two.md', 'u/one.md', 's/two.md'],
    ['c', 'c', 'c/one.md', 'two.md', 'one.md', 'two.md'],
    ['g/c', 'u', 'c/u/one.md', 'u/two.md', 'u/one.md', 'u/two.md'],
  ])(
    'reads both slides in %s with lesson %s and paths %s and %s',
    (disk, dirPath, first, second, one, two) => {
      const slides = [first, second].map((filepath) => ({
        filepath,
        content: 'Saved',
      }));
      const tree = courseTree(disk, {
        'RC5.yaml': JSON.stringify({
          courseId: 'https://example.com/course',
          blocks: [{ aus: [{ dirPath, slides }] }],
        }),
        [one]: 'First',
        [two]: 'Second',
      });
      const warnings: string[] = [];
      const { courseData, folder } = readCourseForExport(
        tree,
        disk,
        (message) => warnings.push(message),
      );
      expect(courseData.blocks[0].aus[0].slides.map((s) => s.content)).toEqual([
        'First',
        'Second',
      ]);
      expect(folder).toBe(disk);
      expect(warnings).toEqual([]);
    },
  );

  it.each([
    ['g/c', 'g/c', 'g/c/one.md', 'g/c/two.md', ['c/one.md', 'c/two.md']],
    [
      'copy',
      'old/unit',
      'old/unit/one.md',
      'old/unit/two.md',
      ['one.md', 'two.md'],
    ],
    ['copy', 'unit', 'old/unit/one.md', 'old/unit/two.md', ['unit/one.md']],
    [
      'copy',
      'unit',
      'old/unit/one.md',
      'other/unit/two.md',
      ['unit/one.md', 'unit/two.md'],
    ],
  ] as const)(
    'keeps saved text in %s with lesson %s and paths %s and %s',
    (disk, dirPath, first, second, files) => {
      const slides = [first, second].map((filepath, index) => ({
        filepath,
        slideTitle: String(index + 1),
        content: `Saved ${index + 1}`,
      }));
      const tree = courseTree(disk, {
        'RC5.yaml': JSON.stringify({
          courseId: 'https://example.com/course',
          blocks: [{ aus: [{ dirPath, slides }] }],
        }),
        ...Object.fromEntries(files.map((file) => [file, 'Other'])),
      });
      const warnings: string[] = [];
      const { courseData, folder } = readCourseForExport(
        tree,
        disk,
        (message) => warnings.push(message),
      );
      expect(courseData.blocks[0].aus[0].slides).toEqual(slides);
      expect(folder).toBe(disk);
      expect(warnings).toEqual(
        slides.map(
          ({ filepath, slideTitle }) =>
            `The slide file "${filepath}" was not found in the course folder. ` +
            `The slide "${slideTitle}" keeps the text saved in RC5.yaml.`,
        ),
      );
    },
  );

  it('keeps numeric text saved in RC5.yaml', () => {
    const slides = [{ filepath: 'unit/one.md', content: 2024 }];
    const content = JSON.stringify({
      courseId: 'https://example.com/course',
      blocks: [{ aus: [{ dirPath: 'course/unit', slides }] }],
    });
    const tree = [
      { id: 'course/RC5.yaml', name: 'RC5.yaml', content, isBranch: false },
    ];
    const { courseData } = readCourseForExport(tree, 'course', () => undefined);
    expect(courseData.blocks[0].aus[0].slides).toEqual(slides);
  });
});

describe('a course that has no id until its first save', () => {
  const exportWith = (course: object) => {
    const content = JSON.stringify({ blocks: [], ...course });
    const tree = courseTree('course', { 'RC5.yaml': content });
    return readCourseForExport(tree, 'course').courseData;
  };

  it.each([{}, { courseId: null }, { courseId: '' }, { courseId: '  ' }])(
    'is not exported with %j',
    (course) => {
      expect(() => exportWith(course)).toThrow(
        new Error(
          'Save the course first. It has no id yet, and the first save gives it one.',
        ),
      );
    },
  );

  it.each(['course', 0])('is exported unchanged with the id %j', (courseId) => {
    expect(exportWith({ courseId })).toMatchObject({ courseId, blocks: [] });
  });
});
