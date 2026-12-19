import { afterEach, describe, expect, it, vi } from 'vitest';
import { CourseData, MoveOnCriteriaEnum } from '../types';
import { findCmi5IdCollisions, generateCmi5Xml } from './generateCmi5Xml';

const COURSE_ID = 'https://example.test/course';

function makeCourse(blocks: Record<string, string[]>): CourseData {
  return {
    courseId: COURSE_ID,
    courseTitle: 'Sample course',
    blocks: Object.entries(blocks).map(([blockName, auNames]) => ({
      blockName,
      aus: auNames.map((auName, index) => ({
        auName,
        dirPath: `sample/unit-${index}`,
        slides: [],
      })),
    })),
  };
}

/** Two blocks share an id and every lesson id is distinct. */
const SHARED_BLOCK_ID_COURSE: CourseData = {
  courseId: COURSE_ID,
  courseTitle: 'Sample course',
  courseDescription: 'A sample course',
  blocks: [
    {
      blockName: 'Week 1',
      blockDescription: 'First week',
      aus: [
        { auName: 'Intro', dirPath: 'sample/intro', slides: [] },
        {
          auName: 'Lab & Quiz',
          dirPath: 'sample/lab',
          moveOnCriteria: MoveOnCriteriaEnum.Passed,
          slides: [],
        },
      ],
    },
    {
      blockName: 'week_1',
      blockDescription: 'Second week',
      aus: [{ auName: 'Summary', dirPath: 'sample/summary', slides: [] }],
    },
  ],
};

/** The XML the builder produced for that course before it checked any ids. */
const SHARED_BLOCK_ID_XML = `<?xml version="1.0" encoding="UTF-8"?>
    <courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
        <course id="https://example.test/course">
            <title>
                <langstring lang="en-US">Sample course</langstring>
            </title>
            <description>
                <langstring lang="en-US">A sample course</langstring>
            </description>
        </course>
            <block id="https://example.test/course/week_1">
                <title>
                    <langstring lang="en-US">Week 1</langstring>
                </title>
                <description>
                    <langstring lang="en-US">
                        First week
                    </langstring>
                </description>
                <au id="https://example.test/course/week_1/intro" moveOn="CompletedOrPassed">
                    <title>
                        <langstring lang="en-US">Intro</langstring>
                    </title>
                    <description>
                        <langstring lang="en-US">Intro</langstring>
                    </description>
                    <url>compiled_course/blocks/sample/intro/index.html</url>
                </au>
                <au id="https://example.test/course/week_1/lab___quiz" moveOn="Passed">
                    <title>
                        <langstring lang="en-US">Lab &amp; Quiz</langstring>
                    </title>
                    <description>
                        <langstring lang="en-US">Lab &amp; Quiz</langstring>
                    </description>
                    <url>compiled_course/blocks/sample/lab/index.html</url>
                </au>
            </block>
            <block id="https://example.test/course/week_1">
                <title>
                    <langstring lang="en-US">week_1</langstring>
                </title>
                <description>
                    <langstring lang="en-US">
                        Second week
                    </langstring>
                </description>
                <au id="https://example.test/course/week_1/summary" moveOn="CompletedOrPassed">
                    <title>
                        <langstring lang="en-US">Summary</langstring>
                    </title>
                    <description>
                        <langstring lang="en-US">Summary</langstring>
                    </description>
                    <url>compiled_course/blocks/sample/summary/index.html</url>
                </au>
            </block></courseStructure>`;

function getBuildError(course: CourseData): string {
  try {
    generateCmi5Xml(course);
  } catch (error) {
    return (error as Error).message;
  }
  return '';
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('generateCmi5Xml', () => {
  it('refuses two units in one block that produce the same id and names both', () => {
    const message = getBuildError(
      makeCourse({ 'Week 1': ['Intro 1', 'Summary', 'intro-1'] }),
    );

    expect(message).toContain('lessons "Intro 1" and "intro-1"');
    expect(message).toContain('Rename');
    expect(message).not.toContain('Summary');
  });

  it('builds the same XML as before when only block ids collide', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(generateCmi5Xml(SHARED_BLOCK_ID_COURSE)).toBe(SHARED_BLOCK_ID_XML);
  });

  it('warns once and names every block when only block ids collide', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    generateCmi5Xml(
      makeCourse({
        'Week 1': ['Intro'],
        week_1: ['Lab'],
        'Week 2': ['Intro'],
        'week-2': ['Lab'],
      }),
    );

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(
      'blocks "Week 1" and "week_1"; blocks "Week 2" and "week-2"',
    );
  });

  it('names only the lessons when the blocks that share an id are harmless', () => {
    const message = getBuildError(
      makeCourse({ 'Week 1': ['Lab?', 'Lab!'], week_1: ['Intro'] }),
    );

    expect(message).toContain('lessons "Lab?" and "Lab!"');
    expect(message).not.toContain('blocks');
  });

  it('keeps the message for lessons of one block', () => {
    expect(
      getBuildError(makeCourse({ 'Week 1': ['Intro 1', 'intro-1'] })),
    ).toBe(
      'The course cannot be built because some names produce the same cmi5 id: ' +
        'lessons "Intro 1" and "intro-1". ' +
        'Rename one of them so that the names differ in the letters a-z or the digits 0-9. ' +
        'Capital letters, spaces and punctuation do not make a name different.',
    );
  });

  it('names the lessons and their blocks when blocks that share an id make them collide', () => {
    const message = getBuildError(
      makeCourse({ 'Week 1': ['Intro', 'Lab'], week_1: ['intro', 'Summary'] }),
    );

    expect(message).toBe(
      'The course cannot be built because some names produce the same cmi5 id: ' +
        'lessons "Intro" in block "Week 1" and "intro" in block "week_1". ' +
        'Rename one of them so that the names differ in the letters a-z or the digits 0-9. ' +
        'Capital letters, spaces and punctuation do not make a name different.',
    );
  });

  it('names every lesson when an id repeats both within a block and across blocks', () => {
    const message = getBuildError(
      makeCourse({ 'Week 1': ['Lab?', 'Lab!'], week_1: ['lab.'] }),
    );

    expect(message).toContain(
      'lessons "Lab?" in block "Week 1" and "Lab!" in block "Week 1" and "lab." in block "week_1"',
    );
  });

  it('names the blocks when two blocks have the same name', () => {
    const course = makeCourse({ 'my-course': ['Intro'] });
    const message = getBuildError({
      ...course,
      blocks: [...course.blocks, ...course.blocks],
    });

    expect(message).toContain(
      'lessons "Intro" in block "my-course" and "Intro" in block "my-course"',
    );
  });

  it('accepts colliding unit names in different blocks', () => {
    const xml = generateCmi5Xml(
      makeCourse({ 'Week 1': ['Intro 1'], 'Week 2': ['intro-1'] }),
    );

    expect(xml).toContain(`<au id="${COURSE_ID}/week_1/intro_1"`);
    expect(xml).toContain(`<au id="${COURSE_ID}/week_2/intro_1"`);
  });

  it('keeps the ids of a course without collisions and does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const xml = generateCmi5Xml(
      makeCourse({ 'Week 1: Basics': ['Intro 1', 'Lab?'] }),
    );

    const ids = [...xml.matchAll(/<(?:block|au) id="([^"]*)"/g)].map(
      (match) => match[1],
    );
    expect(ids).toEqual([
      'https://example.test/course/week_1__basics',
      'https://example.test/course/week_1__basics/intro_1',
      'https://example.test/course/week_1__basics/lab_',
    ]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('findCmi5IdCollisions', () => {
  it('returns every duplicated id with the names that produce it', () => {
    expect(
      findCmi5IdCollisions(
        makeCourse({
          'Week 1': ['Lab?', 'Lab!', 'LAB.'],
          week_1: ['Intro'],
        }),
      ),
    ).toEqual([
      {
        kind: 'block',
        id: `${COURSE_ID}/week_1`,
        names: ['Week 1', 'week_1'],
      },
      {
        kind: 'unit',
        id: `${COURSE_ID}/week_1/lab_`,
        names: ['Lab?', 'Lab!', 'LAB.'],
      },
    ]);
  });

  it('returns nothing for a course without collisions', () => {
    expect(
      findCmi5IdCollisions(makeCourse({ 'Week 1': ['Intro', 'Lab'] })),
    ).toEqual([]);
  });
});
