import { setModal } from '@rapid-cmi5/ui';
import {
  commitChangesModalId,
  createNewLessonModalId,
  deleteAllSlidesModalId,
  deleteCourseModalId,
  deleteLessonModalId,
  deleteSlideModalId,
  deleteRepoModalId,
  gitPullModalId,
  gitPushModalId,
  leaveFieldModalId,
  remindFileSystem,
  revertCommitModalId,
  saveCourseFileBeforeModalId,
  saveCourseFileModalId,
  setGitConfigModalId,
  testInPlayerModalId,
} from './constants';
import { useDispatch, useStore } from 'react-redux';
import type { Reviewed } from '../../services/git/commitRules';
import {
  Message,
  MessageType,
  type SlidePlace,
  ViewModeEnum,
} from './CourseBuilderTypes';

import {
  blockPlace,
  type CourseSource,
  isDisplayDirty,
} from '../store/courseBuilderReducer';
import { RootState } from '../store/store';
import { useContext } from 'react';
import { slideLabel } from '../course/lessonNode';
import { RC5Context } from '../course/RC5Context';

export const useRC5Prompts = () => {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  // The click that prompts also stores the open slide, which can mark the course
  // as unsaved, so the rendered value would be too old here.
  const hasFilesToSave = () => isDisplayDirty(store.getState());
  const { getUnsavedFieldMessage, sendMessage } = useContext(RC5Context);

  /**
   * Goes on to an action that closes the open slide when there is nothing to
   * save, or no save is possible. A save cannot keep the text that a field holds
   * and its block refuses, so the author chooses between that text and leaving.
   */
  const leaveWithoutSave = (notify: MessageType, meta?: Message['meta']) => {
    const fieldMessage = getUnsavedFieldMessage();
    if (!fieldMessage) {
      sendMessage({ type: notify, meta });
      return;
    }
    dispatch(
      setModal({
        type: leaveFieldModalId,
        id: null,
        name: null,
        meta: {
          ...meta,
          title: 'Leave Without Saving?',
          message: `${fieldMessage} What you typed there is lost when you leave.`,
          notify,
          leftFields: fieldMessage,
        },
      }),
    );
  };

  const promptDeleteAllSlides = () => {
    dispatch(
      setModal({
        type: deleteAllSlidesModalId,
        id: null,
        name: null,
        meta: {
          title: 'Delete All',
          message: 'Are you sure you want to delete all slides?',
        },
      }),
    );
  };

  /**
   * Save Course File
   */
  const promptSaveCourseFile = (
    title?: string,
    message?: string,
    meta?: Message['meta'] & { notify?: MessageType },
    modalId?: string,
  ) => {
    dispatch(
      setModal({
        type: modalId || saveCourseFileModalId,
        id: null,
        name: null,
        meta: {
          title: title || 'Save Course?',
          message: '',
          ...meta,
        },
      }),
    );
  };

  /**
   * Change Course
   */
  const promptChangeCourse = (coursePath: string, slide?: SlidePlace) => {
    if (hasFilesToSave()) {
      promptSaveCourseFile(
        'Save Changes First?',
        remindFileSystem,
        {
          notify: MessageType.changeCourse,
          coursePath: coursePath,
          slide,
        },
        saveCourseFileBeforeModalId,
      );
    } else {
      leaveWithoutSave(MessageType.changeCourse, { coursePath, slide });
    }
  };

  /** Asks for a commit of what the author has reviewed, or of what is staged. */
  const promptCommit = (reviewed?: Reviewed) => {
    dispatch(
      setModal({
        type: commitChangesModalId,
        id: null,
        name: null,
        meta: {
          title: 'Commit Staged Changes',
          // The store holds plain data only, which a map is not.
          reviewed: reviewed && { ...reviewed, files: [...reviewed.files] },
        },
      }),
    );
  };

  const promptRevertToCommit = (repoName: string, commitHash: string) => {
    dispatch(
      setModal({
        type: revertCommitModalId,
        id: null,
        name: repoName,
        meta: {
          commitHash,
          title: 'Reset project',
          message: `Reset "${repoName}" to commit ${commitHash}?`,
          permanentWarning:
            'This removes local changes and commits made after that commit. The remote repository stays as it is.',
        },
      }),
    );
  };

  const promptCreateCourse = () => {
    if (hasFilesToSave()) {
      promptSaveCourseFile(
        'Save Changes First?',
        remindFileSystem,
        {
          notify: MessageType.createCourse,
        },
        saveCourseFileBeforeModalId,
      );
    } else {
      leaveWithoutSave(MessageType.createCourse);
    }
  };

  const promptCreateLesson = (
    courseTitle: string,
    { repoPath, basePath }: CourseSource,
    blockIndex: number,
  ) => {
    dispatch(
      setModal({
        type: createNewLessonModalId,
        id: null,
        name: null,
        meta: {
          courseName: courseTitle,
          blockIndex: blockIndex,
          openedFor: blockPlace(store.getState(), blockIndex),
          repoPath,
          coursePath: basePath,
        },
      }),
    );
  };

  const promptDeleteCourse = (courseName: string, coursePath: string) => {
    dispatch(
      setModal({
        type: deleteCourseModalId,
        id: null,
        name: courseName,
        meta: {
          title: 'Delete Course',
          message: 'Are you sure you want to delete the course named ',
          coursePath: coursePath,
        },
      }),
    );
  };

  const promptDeleteSlide = (lessonIndex: number, slideIndex: number) => {
    const { courseData, currentBlockIndex, openSlideMark } =
      store.getState().courseBuilder;
    const slides =
      courseData.blocks[currentBlockIndex]?.aus[lessonIndex]?.slides;
    const slide = slides?.[slideIndex];
    if (!slide || slides.length <= 1) return;
    dispatch(
      setModal({
        type: deleteSlideModalId,
        id: null,
        name: slideLabel(slide.slideTitle, slideIndex),
        meta: {
          title: 'Delete Slide',
          message: 'Are you sure you want to delete the slide named ',
          lessonIndex,
          slideIndex,
          slide,
          openSlideMark,
        },
      }),
    );
  };

  const promptDeleteLesson = (
    lessonName: string,
    lessonIndex: number,
    blockIndex: number,
  ) => {
    dispatch(
      setModal({
        type: deleteLessonModalId,
        id: null,
        name: lessonName,
        meta: {
          title: 'Delete Lesson',
          message: 'Are you sure you want to delete the lesson named ',
          lessonIndex: lessonIndex,
          openedFor: blockPlace(store.getState(), blockIndex),
        },
      }),
    );
  };

  const promptDeleteRepo = (repoName: string) => {
    dispatch(
      setModal({
        type: deleteRepoModalId,
        id: null,
        name: repoName,
        meta: {
          title: 'Delete Project',
          confirmNameOnDelete: true,
          message: 'Are you sure you want to delete the project named ',
          permanentWarning:
            'This will only effect your local files. The remote repository will remain intact. Be sure to commit & push any pending changes before you delete!',
        },
      }),
    );
  };

  const promptDownloadCourseCMI5Zip = () => {
    if (hasFilesToSave()) {
      promptSaveCourseFile(
        'Save Changes First?',
        remindFileSystem,
        {
          notify: MessageType.downloadCourseZip,
        },
        saveCourseFileBeforeModalId,
      );
    } else {
      sendMessage({
        type: MessageType.downloadCourseZip,
      });
    }
  };

  const promptTestInPlayer = () => {
    if (hasFilesToSave()) {
      promptSaveCourseFile(
        'Save Changes First?',
        remindFileSystem,
        {
          notify: MessageType.testInPlayer,
        },
        saveCourseFileBeforeModalId,
      );
    } else {
      dispatch(
        setModal({
          type: testInPlayerModalId,
          id: null,
          name: null,
        }),
      );
    }
  };

  const promptGitConfig = () => {
    dispatch(
      setModal({
        type: setGitConfigModalId,
        id: null,
        name: null,
        meta: {
          title: 'Set Git Config',
        },
      }),
    );
  };

  /**
   * Leaves the open slide for another view.
   * @param canSave Whether a save of the course can still reach its files.
   */
  const promptNavAway = (destination: ViewModeEnum, canSave = true) => {
    if (canSave && hasFilesToSave()) {
      promptSaveCourseFile('Save Changes First?', remindFileSystem, {
        notify: MessageType.navigate,
        meta: { destination },
      });
    } else {
      leaveWithoutSave(MessageType.navigate, { meta: { destination } });
    }
  };

  const promptPull = () => {
    dispatch(
      setModal({
        type: gitPullModalId,
        id: null,
        name: null,
        meta: {
          title: 'Pull From Remote Git Repo',
        },
      }),
    );
  };

  const promptPush = () => {
    dispatch(
      setModal({
        type: gitPushModalId,
        id: null,
        name: null,
        meta: {
          title: 'Push to Remote Git Repo',
        },
      }),
    );
  };

  return {
    promptChangeCourse,
    promptCommit,
    promptRevertToCommit,
    promptDeleteAllSlides,
    promptGitConfig,
    promptPull,
    promptPush,
    promptCreateCourse,
    promptCreateLesson,
    promptDeleteCourse,
    promptDeleteLesson,
    promptDeleteSlide,
    promptDeleteRepo,
    promptDownloadCourseCMI5Zip,
    promptTestInPlayer,
    promptNavAway,
    promptSaveCourseFile,
  };
};
