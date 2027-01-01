import { AuthorError } from '../services/course/authorError';
import { slideText } from '../services/course/saveProgress';
import type { RootState } from '../state/store/store';

// What an assistant may know of the open course. It comes from the course as
// the editor holds it, so it has the changes that are not saved yet.

type OpenCourse = Pick<
  RootState['courseBuilder'],
  'courseData' | 'currentBlockIndex' | 'currentAuIndex' | 'currentSlideIndex'
>;

/** The place of a slide: its block, lesson and position, each counted from one. */
const placeOf = (...indexes: number[]) =>
  indexes.map((index) => index + 1).join('.');

/** The place of the slide that the author has open. */
export const openPlace = (course: OpenCourse) =>
  placeOf(
    course.currentBlockIndex,
    course.currentAuIndex,
    course.currentSlideIndex,
  );

const slidesOf = ({ courseData }: OpenCourse) =>
  courseData.blocks.flatMap((block, blockIndex) =>
    block.aus.flatMap((lesson, lessonIndex) =>
      lesson.slides.map((slide, index) => ({
        place: placeOf(blockIndex, lessonIndex, index),
        lesson: lesson.auName,
        slide,
      })),
    ),
  );

/** The lessons and slides of the course, and where the author is. */
export function outlineOf(course: OpenCourse) {
  const { courseData } = course;
  const place = openPlace(course);
  const found = slidesOf(course).find((one) => one.place === place);
  return {
    course: courseData.courseTitle,
    lessons: courseData.blocks.flatMap((block, blockIndex) =>
      block.aus.map((lesson, lessonIndex) => ({
        block: block.blockName,
        lesson: lesson.auName,
        slides: lesson.slides.map(({ slideTitle }, index) => ({
          place: placeOf(blockIndex, lessonIndex, index),
          slide: slideTitle,
        })),
      })),
    ),
    open: found && {
      place,
      lesson: found.lesson,
      slide: found.slide.slideTitle,
    },
  };
}

/**
 * A slide by its place.
 * @param openText The newest text of the open slide, which the course can lack.
 */
export function slideAt(
  course: OpenCourse,
  place: string,
  openText: string | undefined,
) {
  const found = slidesOf(course).find((one) => one.place === place);
  if (!found)
    throw new AuthorError(
      'The open course has no slide at this place. Get the outline again.',
    );
  const isOpen = openText !== undefined && place === openPlace(course);
  return {
    markdown: isOpen ? openText : slideText(found.slide),
    lesson: found.lesson,
    slide: found.slide.slideTitle,
    isOpen,
  };
}
