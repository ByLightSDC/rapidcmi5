import { defaultSlideContent } from '@rapid-cmi5/cmi5-build-common';
import { useToaster } from '@rapid-cmi5/ui';
import { useDispatch, useStore } from 'react-redux';
import { foldName } from '../../services/storage/reserveRoot';
import { pathsBeingSaved } from '../../services/course/exclusiveSave';
import { getFsInstance } from '../../services/storage/gitFsInstance';
import { getRepoPath } from '../../services/git/gitOperations';
import {
  createUniquePath,
  pathsInUse,
  slugifyPath,
} from '../../services/course/useCourseOperationsUtils';
import {
  addSlideFailMessage,
  addSlideLessonGoneMessage,
} from '../session/constants';
import { addASlide } from '../store/courseBuilderReducer';
import type { RootState } from '../store/store';

type NewSlide = {
  blockIndex: number;
  auIndex: number;
  slideTitle?: string;
  /** The place in the lesson. Without it the slide is added at the end. */
  insertionPoint?: number;
};

/** Returns a function that adds an empty slide with a free file name to a lesson. */
export const useAddSlide = () => {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const displayToaster = useToaster();

  return async ({
    blockIndex,
    auIndex,
    slideTitle: requestedTitle,
    insertionPoint,
  }: NewSlide) => {
    const readPlace = () => {
      const { courseData, courseSource, lessonOrderMark } =
        store.getState().courseBuilder;
      const dirPath = courseData.blocks[blockIndex]?.aus[auIndex]?.dirPath;
      return { courseSource, lessonOrderMark, dirPath, courseData };
    };
    const place = readPlace();
    const { repoAccessObject } = store.getState().repoManager;
    if (!repoAccessObject) {
      throw new Error('Repo access object is required');
    }
    if (!place.dirPath) {
      throw new Error('Slide could not be added: missing lesson');
    }

    const repoPath = getRepoPath(repoAccessObject);
    let filepath: string;
    let slideTitle: string;
    let current = place;
    for (;;) {
      const slides = current.courseData.blocks[blockIndex].aus[auIndex].slides;
      const names = new Set(
        slides.map((slide) => slide.slideTitle.trim().toLowerCase()),
      );
      let number = (insertionPoint ?? slides.length) + 1;
      while (names.has(`slide ${number}`)) number++;
      slideTitle = requestedTitle ?? `Slide ${number}`;
      const saving = pathsBeingSaved(repoPath);
      const takenPaths = pathsInUse(current.courseData);
      const count = saving?.paths.size;
      saving?.paths.forEach((path) => takenPaths.add(path));
      try {
        filepath = await createUniquePath({
          repoPath,
          basePath: place.dirPath,
          name: slugifyPath(slideTitle),
          takenPaths,
          fsInstance: getFsInstance(),
        });
      } catch (error) {
        console.error('Failed to find a file name', error);
        displayToaster({ message: addSlideFailMessage, severity: 'error' });
        return;
      }

      const next = readPlace();
      if (
        next.courseSource !== place.courseSource ||
        next.lessonOrderMark !== place.lessonOrderMark ||
        next.dirPath !== place.dirPath
      ) {
        displayToaster({
          message: addSlideLessonGoneMessage,
          severity: 'error',
        });
        return;
      }
      // Another addition can claim the same name while the folder is being read.
      if (
        next.courseData === current.courseData &&
        saving === pathsBeingSaved(repoPath) &&
        count === saving?.paths.size
      ) {
        saving?.additions.add(foldName(filepath));
        break;
      }
      current = next;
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
