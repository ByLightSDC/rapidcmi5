import { describe, expect, it } from 'vitest';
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

describe('slide paths in an editor export', () => {
  it.each([
    ['course', 'course/unit', 'course/unit'],
    ['renamed', 'course/unit', 'course/unit'],
    ['unit', 'unit/unit', 'unit/unit'],
    ['course', 'course/unit', 'unit'],
    ['renamed', 'course/unit', 'unit'],
    ['unit', 'unit/unit', 'unit'],
    ['unit', 'course/unit', 'unit'],
    ['course', 'unit', 'unit'],
    ['unit', 'unit', 'unit'],
    ['renamed', 'unit/unit', 'unit/unit'],
    ['renamed', 'unit/unit', 'unit'],
    ['unit', 'unit', 'unit/unit'],
    ['renamed', 'unit', 'unit/unit'],
    ['course', 'unit', 'course/unit'],
    ['renamed', 'unit', 'course/unit'],
    ['group/course', 'group/course/unit', 'unit'],
    ['renamed', 'group/course/unit', 'unit'],
  ])('in %s with lesson %s and slides under %s', (disk, dirPath, parent) => {
    for (const count of [2, 1, 0]) {
      for (const rootFile of [false, true]) {
        const slides = ['one.md', 'two.md'].map((name) => ({
          slideTitle: name,
          filepath: `${parent}/${name}`,
          content: `Saved ${name}`,
        }));
        const course = { blocks: [{ aus: [{ dirPath, slides }] }] };
        const file = (name: string, content: string) => ({
          id: `${disk}/${name}`,
          name,
          content,
          isBranch: false,
        });
        const meta = file('RC5.yaml', JSON.stringify(course));
        const tree = [
          meta,
          ...(rootFile ? [file('one.md', 'Root')] : []),
          {
            id: `${disk}/unit`,
            name: 'unit',
            isBranch: true,
            children: slides.slice(0, count).map(({ slideTitle }) => ({
              ...file(slideTitle, `File ${slideTitle}`),
              id: `${disk}/unit/${slideTitle}`,
            })),
          },
        ];
        const read = () => readCourseForExport(tree, disk, () => undefined);
        const { courseData, folder } = read();
        const actual = courseData.blocks[0].aus[0].slides;
        expect(
          actual.map(({ content }) => content),
          `${count} slide files, root file ${rootFile}`,
        ).toEqual(
          slides.map(({ slideTitle, content }, index) =>
            index < count ? `File ${slideTitle}` : content,
          ),
        );
        expect(folder).toBe(
          count && parent.includes('/') ? parent.split('/')[0] : disk,
        );
        if (count === 0) {
          slides.forEach((slide) => {
            slide.content = '';
          });
          meta.content = JSON.stringify(course);
          expect(read).toThrow('No slide file was found');
        }
      }
    }
  });

  it('keeps numeric text saved in RC5.yaml', () => {
    const slides = [{ filepath: 'unit/one.md', content: 2024 }];
    const content = JSON.stringify({
      blocks: [{ aus: [{ dirPath: 'course/unit', slides }] }],
    });
    const tree = [
      { id: 'course/RC5.yaml', name: 'RC5.yaml', content, isBranch: false },
    ];
    const { courseData } = readCourseForExport(tree, 'course', () => undefined);
    expect(courseData.blocks[0].aus[0].slides).toEqual(slides);
  });
});
