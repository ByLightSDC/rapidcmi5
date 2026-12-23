// @vitest-environment jsdom
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CourseData } from '../types';
import { FsOperations, generateCourseDist } from './generateAuConfigs';
import {
  generateAuId,
  generateBlockId,
  generateCmi5Xml,
} from './generateCmi5Xml';

const fsOperations: FsOperations = {
  readFile: (file, encoding) =>
    encoding === 'utf-8' ? fs.readFile(file, 'utf8') : fs.readFile(file),
  writeFile: (file, content) => fs.writeFile(file, content),
  deleteFolder: (folder, options) => fs.rm(folder, options),
  copy: (source, target, options) => fs.cp(source, target, options),
  mkdir: async (folder, options) => {
    await fs.mkdir(folder, options);
  },
};

let temporaryDirectory: string;
let coursePath: string;
let playerPath: string;

beforeEach(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(tmpdir(), 'course-ids-'));
  coursePath = path.join(temporaryDirectory, 'lab');
  playerPath = path.join(temporaryDirectory, 'player');
  const earlierBuild = path.join(playerPath, 'compiled_course', 'blocks');
  await fs.mkdir(coursePath);
  await fs.mkdir(earlierBuild, { recursive: true });
  await fs.writeFile(path.join(coursePath, 'RC5.yaml'), 'courseTitle: Lab');
  await fs.writeFile(path.join(earlierBuild, 'earlier.txt'), 'earlier');
  await fs.writeFile(path.join(playerPath, 'index.html'), '<base href="/">');
  await fs.writeFile(path.join(playerPath, 'cfg.json'), '{}');
  await fs.writeFile(path.join(playerPath, 'favicon.ico'), 'icon');
});

afterEach(async () => {
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

const makeCourse = (
  courseId: string,
  blockName = 'Week 1',
  auName = 'Intro',
): CourseData => ({
  courseId,
  courseTitle: 'Lab',
  blocks: [
    {
      blockName,
      aus: [
        { auName, dirPath: 'lab/first', slides: [] },
        { auName: 'Last lesson', dirPath: 'lab/last', slides: [] },
      ],
    },
  ],
});

const build = (course: CourseData) =>
  generateCourseDist(
    coursePath,
    playerPath,
    course,
    fsOperations,
    path.join,
    path.relative,
    'lab',
  );

const listFiles = async () =>
  (await fs.readdir(temporaryDirectory, { recursive: true })).sort();

describe('the ids of a course', () => {
  it.each([
    ['https://example.test/course', 'Week 1', 'Intro'],
    ['https://example.test/?a=1&b="2"', 'Lab & Quiz', 'say "hello"'],
    ["https://example.test/<it's>", 'a < b', '</au><au id="x">'],
    ['https://example.test/&amp;&#65;', '&lt;', '&amp;'],
    ['https://example.test/]]>', ']]>', '<![CDATA[x]]>'],
    ['https://example.test/日本語/🚀', '週 1', '紹介 🚀'],
    ['https://example.test/course', 'We\u0001ek', 'In\uFFFEtro\uD83D'],
  ])(
    'are the same in every file for %j, %j and %j',
    async (courseId, blockName, auName) => {
      const course = makeCourse(courseId, blockName, auName);

      await build(course);
      const manifest = new DOMParser().parseFromString(
        generateCmi5Xml(course),
        'application/xml',
      );
      const schema = JSON.parse(
        await fs.readFile(path.join(playerPath, 'UCC_Schema.json'), 'utf8'),
      );

      const listIds = (selector: string) =>
        [...manifest.querySelectorAll(selector)].map((element) =>
          element.getAttribute('id'),
        );
      const blockId = generateBlockId({ courseId, blockName });
      const unitIds = [auName, 'Last lesson'].map((name) =>
        generateAuId({ blockId, auName: name }),
      );
      expect(listIds('course')).toEqual([courseId]);
      expect(listIds('block')).toEqual([blockId]);
      expect(listIds('au')).toEqual(unitIds);
      expect(schema.id).toBe(courseId);
      expect(schema.aus.map(({ id }: { id: string }) => id)).toEqual(unitIds);
    },
  );

  it.each([
    ['https://example.test/a\u0001b', 'https://example.test/a[U+0001]b'],
    ['\uFFFE', '[U+FFFE]'],
    ['a\u0000b\u001F', 'a[U+0000]b[U+001F]'],
  ])(
    'are refused before the output changes for the course id %j',
    async (courseId, shownId) => {
      const message =
        `The course id "${shownId}" in RC5.yaml is not allowed, because it has an invisible character ` +
        'that a course manifest cannot hold. Remove the character that is shown in square brackets.';
      const before = await listFiles();

      await expect(build(makeCourse(courseId))).rejects.toThrow(message);
      expect(() => generateCmi5Xml(makeCourse(courseId))).toThrow(message);

      expect(await listFiles()).toEqual(before);
    },
  );
});
