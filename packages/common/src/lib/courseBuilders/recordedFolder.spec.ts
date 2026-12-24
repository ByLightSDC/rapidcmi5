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
  // The same layouts gave 567 correct exports on release/v1 (c69ede68)
  // and 621 on 48ec4e29. Check the intended bodies for every layout, including
  // those both missed. There are no exceptions for correct exports.
  // With no file or saved text, release exported empty slides. Stop instead.
  for (const [disk, dirPath, prefix] of [
    ['course', 'course/unit', 'course'],
    ['renamed', 'course/unit', 'course'],
    ['unit', 'unit/unit', 'unit'],
    ['course', 'course/unit', ''],
    ['renamed', 'course/unit', ''],
    ['unit', 'unit/unit', ''],
    ['unit', 'course/unit', ''],
    ['course', 'unit', ''],
    ['unit', 'unit', ''],
    ['renamed', 'unit/unit', 'unit'],
    ['renamed', 'unit/unit', ''],
    ['unit', 'unit', 'unit'],
    ['renamed', 'unit', 'unit'],
    ['course', 'unit', 'course'],
    ['renamed', 'unit', 'course'],
    ['group/course', 'group/course/unit', ''],
    ['renamed', 'group/course/unit', ''],
    ['flat', 'flat', 'flat'],
    ['flat', 'flat/flat', 'flat'],
  ]) {
    const flat = disk === 'flat';
    const lesson = flat ? '' : 'unit';
    const names = ['one.md', 'two.md'];
    for (const second of [lesson, 'shared']) {
      const files = names.map((name, i) =>
        [i ? second : lesson, name].filter(Boolean).join('/'),
      );
      const paths = files.map((file) => (prefix ? `${prefix}/${file}` : file));
      // A file beside RC5.yaml cannot have a second copy at the root.
      const roots = ['', ...names.filter((name, i) => files[i] !== name)];
      const layouts = [];
      for (const present of [names, ['one.md'], ['two.md'], []]) {
        for (const root of roots) {
          for (const saved of [false, true])
            layouts.push({ present, root, saved });
        }
      }

      it.each(layouts)(
        `in ${disk} with lesson ${dirPath} and slides ${paths.join(', ')} (files $present, root "$root", saved $saved)`,
        ({ present, root, saved }) => {
          const slides = names.map((name, i) => ({
            slideTitle: name,
            filepath: paths[i],
            content: saved ? `Saved ${name}` : '',
          }));
          const course = { blocks: [{ aus: [{ dirPath, slides }] }] };
          const sources: Record<string, string> = {
            'RC5.yaml': JSON.stringify(course),
          };
          if (root) sources[root] = 'Root';
          names.forEach((name, i) => {
            if (present.includes(name)) sources[files[i]] = `File ${name}`;
          });

          const expected = slides.map(({ filepath, content }, i) => {
            // With no relative file, unit/one.md names the root file in unit
            // for lessons unit, unit/unit and course/unit alike.
            if (!present.length && root && filepath === `${disk}/${root}`)
              return 'Root';
            return sources[files[i]] ?? content;
          });
          const warnings: string[] = [];
          const read = () =>
            readCourseForExport(courseTree(disk, sources), disk, (message) =>
              warnings.push(message),
            );
          if (!expected.some(Boolean)) {
            expect(read).toThrow(
              `No slide file was found in the course folder "${disk}", so the course cannot be exported. Check the slide paths in RC5.yaml.`,
            );
            return;
          }
          const { courseData, folder } = read();
          const actual = courseData.blocks[0].aus[0].slides;
          expect(actual.map(({ content }) => content)).toEqual(expected);
          expect(folder).toBe(present.length && prefix ? prefix : disk);
          expect(warnings).toEqual(
            slides.flatMap(({ filepath, slideTitle, content }, i) =>
              expected[i] === content
                ? [
                    `The slide file "${filepath}" was not found in the course folder. ` +
                      `The slide "${slideTitle}" ${saved ? 'keeps the text saved in RC5.yaml' : 'is empty'}.`,
                  ]
                : [],
            ),
          );
        },
      );
    }
  }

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
