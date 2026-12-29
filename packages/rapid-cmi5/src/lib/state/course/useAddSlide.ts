import { defaultSlideContent } from '@rapid-cmi5/cmi5-build-common';
import { useToaster } from '@rapid-cmi5/ui';
import { useContext } from 'react';
import { useDispatch, useStore } from 'react-redux';
import { slugifyPath } from '../../services/course/useCourseOperationsUtils';
import {
  addSlideFailMessage,
  addSlideLessonGoneMessage,
} from '../session/constants';
import { GitContext } from '../session/GitContext';
import { addASlide } from '../store/courseBuilderReducer';
import type { RootState } from '../store/store';

type NewSlide = {
  blockIndex: number;
  auIndex: number;
  slideTitle: string;
  /** The place in the lesson. Without it the slide is added at the end. */
  insertionPoint?: number;
};

/** Returns a function that adds an empty slide with a free file name to a lesson. */
export const useAddSlide = () => {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const { handleGetUniqueFilePath } = useContext(GitContext);
  const displayToaster = useToaster();

  return async ({
    blockIndex,
    auIndex,
    slideTitle,
    insertionPoint,
  }: NewSlide) => {
    const readPlace = () => {
      const { courseData, courseSource, lessonOrderMark } =
        store.getState().courseBuilder;
      const dirPath = courseData.blocks[blockIndex]?.aus[auIndex]?.dirPath;
      return { courseSource, lessonOrderMark, dirPath };
    };
    const place = readPlace();
    const { repoAccessObject } = store.getState().repoManager;
    if (!repoAccessObject) {
      throw new Error('Repo access object is required');
    }
    if (!place.dirPath) {
      throw new Error('Slide could not be added: missing lesson');
    }

    let filepath: string;
    try {
      filepath = await handleGetUniqueFilePath(
        repoAccessObject,
        slugifyPath(slideTitle),
        place.dirPath,
      );
    } catch (error) {
      console.error('Failed to find a file name', error);
      displayToaster({ message: addSlideFailMessage, severity: 'error' });
      return;
    }

    // The author can open or move something else during the wait. The file name
    // is only right for this lesson, so nothing is added elsewhere.
    const next = readPlace();
    if (
      next.courseSource !== place.courseSource ||
      next.lessonOrderMark !== place.lessonOrderMark ||
      next.dirPath !== place.dirPath
    ) {
      displayToaster({ message: addSlideLessonGoneMessage, severity: 'error' });
      return;
    }

    dispatch(
      addASlide({
        auIndex,
        blockIndex,
        slide: { content: defaultSlideContent, slideTitle, filepath },
        insertionPoint,
      }),
    );
  };
};
