import { describe, expect, it } from 'vitest';
import { CourseData } from '../types';
import { FolderStruct } from './courseCreator';
import { findRecordedFolders } from './recordedFolder';

/** Builds the folder tree of a course from the paths of its files. */
function treeOf(files: string[], idSeparator = '/'): FolderStruct[] {
  const root: FolderStruct[] = [];
  for (const file of files) {
    const names = file.split('/');
    let siblings = root;
    names.forEach((name, index) => {
      let node = siblings.find((sibling) => sibling.name === name);
      if (!node) {
        const isBranch = index < names.length - 1;
        node = {
          id: ['checkout', ...names.slice(0, index + 1)].join(idSeparator),
          name,
          isBranch,
          ...(isBranch && { children: [] }),
        };
        siblings.push(node);
      }
      siblings = node.children ?? [];
    });
  }
  return root;
}

function courseOf(slidePaths: string[]): CourseData {
  return {
    courseTitle: 'Course',
    courseId: 'https://example.test/course',
    blocks: [
      {
        blockName: 'Block',
        aus: slidePaths.map((filepath) => ({
          auName: filepath,
          dirPath: 'course/lesson',
          slides: [{ slideTitle: filepath, filepath }],
        })),
      },
    ],
  };
}

describe('findRecordedFolders', () => {
  it.each([
    ['the recorded name', 'course'],
    ['another name', 'checkout'],
    ['a name that ends with the recorded one', 'my-course'],
  ])('finds the folder of a course under %s', (_case, nameOnDisk) => {
    expect(
      findRecordedFolders(
        treeOf(['RC5.yaml', 'intro/one.md', 'lab/one.md']),
        courseOf(['course/intro/one.md', 'course/lab/one.md']),
        nameOnDisk,
      ),
    ).toEqual(['course']);
  });

  it('finds a recorded folder of more than one part', () => {
    expect(
      findRecordedFolders(
        treeOf(['intro/one.md']),
        courseOf(['group/course/intro/one.md']),
        'checkout',
      ),
    ).toEqual(['group/course']);
  });

  it('returns an empty folder when the paths have no course folder', () => {
    expect(
      findRecordedFolders(
        treeOf(['intro/one.md']),
        courseOf(['intro/one.md']),
        'checkout',
      ),
    ).toEqual(['']);
  });

  it('reads Windows separators in the slide paths and in the file ids', () => {
    expect(
      findRecordedFolders(
        treeOf(['intro/one.md', 'intro/two.md'], '\\'),
        courseOf(['group\\course\\intro\\one.md', 'group/course/intro/two.md']),
        'checkout',
      ),
    ).toEqual(['group/course']);
  });

  it('uses the slides that are found when another one is missing', () => {
    expect(
      findRecordedFolders(
        treeOf(['intro/two.md']),
        courseOf(['course/intro/one.md', 'course/intro/two.md']),
        'checkout',
      ),
    ).toEqual(['course']);
  });

  it('keeps the right name when a file elsewhere is named like a missing slide', () => {
    expect(
      findRecordedFolders(
        treeOf(['one.md', 'intro/two.md']),
        courseOf(['course/intro/one.md', 'course/intro/two.md']),
        'course',
      ),
    ).toEqual(['course']);
  });

  it('uses the folder that all slides share when one slide fits two', () => {
    expect(
      findRecordedFolders(
        treeOf(['one.md', 'course/one.md', 'course/two.md']),
        courseOf(['course/course/one.md', 'course/course/two.md']),
        'checkout',
      ),
    ).toEqual(['course']);
  });

  it('returns every folder when the slides do not agree', () => {
    expect(
      findRecordedFolders(
        treeOf(['intro/one.md', 'lab/one.md']),
        courseOf(['first/intro/one.md', 'second/lab/one.md']),
        'checkout',
      ),
    ).toEqual(['first', 'second']);
  });

  it('returns nothing when no slide file is found', () => {
    expect(
      findRecordedFolders(
        treeOf(['RC5.yaml', 'other/one.md']),
        courseOf(['course/intro/one.md']),
        'course',
      ),
    ).toEqual([]);
  });

  it.each([
    ['an empty file', 'null'],
    ['no blocks', '{}'],
    ['blocks that are no list', '{"blocks":{"aus":[]}}'],
    ['empty entries', '{"blocks":[null,{"aus":[null,{"slides":[null,{}]}]}]}'],
    ['a number as path', '{"blocks":[{"aus":[{"slides":[{"filepath":7}]}]}]}'],
  ])('returns nothing for a course file with %s', (_case, courseFile) => {
    expect(
      findRecordedFolders(
        treeOf(['intro/one.md']),
        JSON.parse(courseFile),
        'course',
      ),
    ).toEqual([]);
  });
});
