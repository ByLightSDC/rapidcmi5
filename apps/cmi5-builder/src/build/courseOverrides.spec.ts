import { describe, expect, it } from 'vitest';
import { ContentWidthEnum, CourseData } from '@rapid-cmi5/cmi5-build-common';
import { decomposeColor } from '@mui/system';
import { applyOverrides, overrideCourseFile } from './courseOverrides';

describe('applyOverrides', () => {
  it('updates descriptive metadata without inserting scenario slides or changing block names', () => {
    const course = {
      courseId: 'original-id',
      courseTitle: 'Original course',
      blocks: [
        {
          blockName: 'Module block',
          aus: [
            {
              auName: 'Lesson',
              slides: [
                {
                  slideTitle: 'Content',
                  content: 'Lesson text',
                  filepath: 'lesson.md',
                },
              ],
            },
          ],
        },
      ],
    } as CourseData;

    const result = applyOverrides(course, {
      courseBaseId: 'https://example.test/course',
      courseDescription: 'A course description',
      courseTheme: {
        contentWidth: ContentWidthEnum.Large,
        playerTitle: 'Example course',
      },
    });

    expect(result.courseId).toBe('https://example.test/course');
    expect(result.courseDescription).toBe('A course description');
    expect(result.courseTheme).toEqual({
      contentWidth: ContentWidthEnum.Large,
      playerTitle: 'Example course',
    });
    expect(result.blocks[0].blockName).toBe('Module block');
    expect(
      result.blocks[0].aus[0].slides.map((slide) => slide.slideTitle),
    ).toEqual(['Content']);
  });

  it('adds one scenario slide and one completion exam when applied twice', () => {
    const course = {
      courseId: 'course-id',
      courseTitle: 'Original course',
      blocks: [
        {
          blockName: 'Original block',
          aus: [
            {
              auName: 'Lesson',
              slides: [
                {
                  slideTitle: 'Content',
                  content: 'Lesson text',
                  filepath: 'lesson.md',
                },
              ],
            },
          ],
        },
      ],
    } as CourseData;
    const metadata = {
      courseName: 'Updated course',
      scenarioOverride: { uuid: 'scenario-id', name: 'Lab' },
      completionExam: true,
    };

    const result = applyOverrides(applyOverrides(course, metadata), metadata);
    const slides = result.blocks[0].aus[0].slides;

    expect(result.courseTitle).toBe('Updated course');
    expect(slides[0].content).toContain('"uuid": "scenario-id"');
    expect(
      slides.filter((slide) => slide.content?.includes(':::scenario')),
    ).toHaveLength(1);
    expect(
      slides.filter((slide) =>
        slide.content?.includes('"cmi5QuizId": "course-completion"'),
      ),
    ).toHaveLength(1);
  });
});

describe('overrideCourseFile', () => {
  const overrideColor = (color: string) =>
    overrideCourseFile('courseTitle: Course\n', {
      courseTheme: { light: { palette: { primary: { main: color } } } },
    });

  it.each([
    '#39F',
    '#39FC',
    '#315A96',
    '#315a96cc',
    'rgb(49, 90, 150)',
    'rgba(0, 0, 0, .6)',
    'hsl(216, 51%, 39%)',
    'hsla(216, 51%, 39%, 0.5)',
    'color(display-p3 0.2 0.35 0.6)',
    'color(srgb 0.2 0.35 0.6 /0.5)',
  ])('accepts %s, which the player can read', (color) => {
    expect(decomposeColor(color).values.every(Number.isFinite)).toBe(true);
    expect(overrideColor(color)).toContain(color);
  });

  it.each(['315A96', 'white', 'RGB(49, 90, 150)', 'color(hsl 1 2 3)'])(
    'refuses %s, which stops the player',
    (color) => {
      expect(() => decomposeColor(color)).toThrow('MUI:');
      expect(() => overrideColor(color)).toThrow(
        'courseTheme.light.palette.primary.main: Invalid color',
      );
    },
  );

  it.each(['#12345', '#GGGGGG', 'rgb(11 23 40)', 'hsl(216, 51, 39)'])(
    'refuses %s, which is not a complete color',
    (color) => {
      expect(() => overrideColor(color)).toThrow(
        'courseTheme.light.palette.primary.main: Invalid color',
      );
    },
  );
});
