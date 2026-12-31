import { Operation } from '@rapid-cmi5/cmi5-build-common';

import type { UnsavedText } from '../../services/storage/unsavedText';
import type { CourseBuilderState } from '../store/courseBuilderReducer';

type CourseState = { courseBuilder: CourseBuilderState };

/** The stored slide that the slide editor shows. */
export const getOpenSlide = ({ courseBuilder }: CourseState) =>
  courseBuilder.courseData.blocks[courseBuilder.currentBlockIndex]?.aus[
    courseBuilder.currentAuIndex
  ]?.slides[courseBuilder.currentSlideIndex];

/**
 * The slides whose text is not in the course files yet.
 * @param openText The text in the slide editor, when a slide is open.
 */
export function unsavedSlides(
  state: CourseState,
  openText: string | undefined,
): UnsavedText[] {
  const { courseData, courseOperations } = state.courseBuilder;
  const openSlide = openText === undefined ? undefined : getOpenSlide(state);

  return courseData.blocks
    .flatMap((block) => block.aus)
    .flatMap((au) => au.slides)
    .flatMap((slide): UnsavedText[] => {
      const name = slide.filepath || `${slide.slideTitle}.md`;
      if (slide === openSlide) {
        return [{ name, text: openText ?? '', isOpen: true }];
      }
      const operation = courseOperations[slide.filepath];
      const isChanged =
        operation === Operation.Edit || operation === Operation.Add;
      return isChanged && typeof slide.content === 'string'
        ? [{ name, text: slide.content }]
        : [];
    });
}
