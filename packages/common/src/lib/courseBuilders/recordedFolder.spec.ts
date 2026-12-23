import { describe, expect, it } from 'vitest';
import { findRecordedFolder } from './recordedFolder';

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
