import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { CourseData } from '../types';
import {
  parseCourseDataYaml,
  parseCourseDataYamlForEditor,
  stringifyCourseDataYaml,
} from './zod';

const makeCourse = (text: string): CourseData => ({
  courseTitle: text,
  courseId: text,
  courseDescription: text,
  rc5Version: '0.0.1',
  blocks: [
    {
      blockName: text,
      aus: [
        {
          auName: text,
          dirPath: 'field/map',
          slides: [
            { slideTitle: text, filepath: 'field/map/start.md', content: '' },
          ],
        },
      ],
    },
  ],
});

describe('stringifyCourseDataYaml', () => {
  it.each(['1_000', '-1_000', '0b1010', '+0x1F', '0o1_7', '1_0.5', '1_0e3'])(
    'writes %s so that both readers take it for a text',
    (text) => {
      const course = makeCourse(text);

      const file = stringifyCourseDataYaml(course);

      expect(file).toContain(`courseId: "${text}"\n`);
      expect(YAML.parse(file)).toEqual(course);
      expect(parseCourseDataYaml(file)).toMatchObject(course);
    },
  );

  it.each([
    'https://example.com/field',
    'https://example.com/1_000',
    '1000',
    '-1.5',
    '1_',
    '_1',
    '1.2.3',
    '2026-12-28',
    'true',
    'No',
    'null',
    '~',
    '',
    '  ',
    ' 1_000',
    '-',
    '---',
    '...',
    '[1',
    'say "1"',
    "it's: 1",
    '# 1',
    '1_000\n',
    'one\ntwo\n',
    `${'a long description '.repeat(10)}1_000`,
  ])('writes a course with the text %j as before', (text) => {
    const course = makeCourse(text);

    const file = stringifyCourseDataYaml(course);

    expect(file).toBe(YAML.stringify(course));
    expect(parseCourseDataYaml(file)).toMatchObject(course);
  });
});

describe('a course file without a usable id', () => {
  const makeFile = (idLine: string) =>
    YAML.stringify(makeCourse('Field')).replace(/^courseId: .*$/m, idLine);

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['', 'courseId:', 'courseId: null'])(
    'is read by the editor and refused by the player with the line "%s"',
    (idLine) => {
      const file = makeFile(idLine);

      expect(parseCourseDataYamlForEditor(file)).toMatchObject({
        ...makeCourse('Field'),
        courseId: '',
      });
      expect(() => parseCourseDataYaml(file)).toThrow();
    },
  );

  it.each(['courseId: 1234', 'courseId: 0', 'courseId: false', 'courseId: []'])(
    'is refused by both with the line "%s"',
    (idLine) => {
      const file = makeFile(idLine);

      expect(() => parseCourseDataYamlForEditor(file)).toThrow();
      expect(() => parseCourseDataYaml(file)).toThrow();
    },
  );

  it.each(['', '- 1', 'text'])(
    'is refused by both as the text "%s"',
    (file) => {
      expect(() => parseCourseDataYamlForEditor(file)).toThrow();
      expect(() => parseCourseDataYaml(file)).toThrow();
    },
  );
});
