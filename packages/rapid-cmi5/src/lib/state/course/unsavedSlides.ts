import { Operation } from '@rapid-cmi5/cmi5-build-common';

import type { UnsavedText } from '../../services/storage/unsavedText';
import type { RootState } from '../store/store';

/**
 * The slides whose text is not in the course files yet.
 * @param openText The text in the slide editor, when a slide is open.
 */
export function unsavedSlides(
  { courseBuilder }: Pick<RootState, 'courseBuilder'>,
  openText: string | undefined,
): UnsavedText[] {
  const {
    courseData,
    courseOperations,
    currentBlockIndex,
    currentAuIndex,
    currentSlideIndex,
  } = courseBuilder;
  const openSlide =
    openText === undefined
      ? undefined
      : courseData.blocks[currentBlockIndex]?.aus[currentAuIndex]?.slides[
          currentSlideIndex
        ];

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
