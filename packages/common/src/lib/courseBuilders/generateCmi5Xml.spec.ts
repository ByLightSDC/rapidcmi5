import { describe, expect, it } from 'vitest';
import { CourseData } from '../types';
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

function getBuildError(course: CourseData): string {
  try {
    generateCmi5Xml(course);
  } catch (error) {
    return (error as Error).message;
  }
  return '';
}

describe('generateCmi5Xml', () => {
  it('refuses two units in one block that produce the same id and names both', () => {
    const message = getBuildError(
      makeCourse({ 'Week 1': ['Intro 1', 'Summary', 'intro-1'] }),
    );

    expect(message).toContain('lessons "Intro 1" and "intro-1"');
    expect(message).toContain('Rename');
    expect(message).not.toContain('Summary');
  });

  it('refuses two blocks that produce the same id and names both', () => {
    const message = getBuildError(
      makeCourse({ 'Week 1': ['Intro'], week_1: ['Summary'] }),
    );

    expect(message).toContain('blocks "Week 1" and "week_1"');
  });

  it('does not blame units that collide only because their blocks do', () => {
    const message = getBuildError(
      makeCourse({ 'Week 1': ['Intro'], week_1: ['Intro'] }),
    );

    expect(message).toContain('blocks "Week 1" and "week_1"');
    expect(message).not.toContain('Intro');
  });

  it('accepts colliding unit names in different blocks', () => {
    const xml = generateCmi5Xml(
      makeCourse({ 'Week 1': ['Intro 1'], 'Week 2': ['intro-1'] }),
    );

    expect(xml).toContain(`<au id="${COURSE_ID}/week_1/intro_1"`);
    expect(xml).toContain(`<au id="${COURSE_ID}/week_2/intro_1"`);
  });

  it('keeps the ids of a course without collisions', () => {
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
