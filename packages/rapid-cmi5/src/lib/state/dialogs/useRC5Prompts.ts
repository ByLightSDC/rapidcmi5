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
  discardCourseModalId,
  revertCommitModalId,
  saveCourseFileBeforeModalId,
  saveCourseFileModalId,
  setGitConfigModalId,
} from './constants';
import { useDispatch, useStore } from 'react-redux';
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
  isSavingCourse,
  hasPendingStage,
} from '../store/courseBuilderReducer';
import { RootState } from '../store/store';
import { useContext } from 'react';
import { slideLabel } from '../course/lessonNode';
import { RC5Context } from '../course/RC5Context';

export const useRC5Prompts = () => {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const {
    pendingLesson,
    getUnsavedFieldMessage,
    getUnsavedPartMessage,
    sendMessage,
  } = useContext(RC5Context);
  const promptSaveCourseFile = (
    meta?: Message['meta'] & { notify?: MessageType },
    modalId = saveCourseFileModalId,
  ) => {
    if (isSavingCourse(store.getState())) return;
    dispatch(
      setModal({
        type: modalId,
        id: null,
        name: null,
        meta: { ...meta, captured: true },
      }),
    );
  };

  const before = (
    notify: MessageType,
    meta?: Message['meta'],
    canSave = true,
  ) => {
    const state = store.getState();
    if (isSavingCourse(state)) return;
    // A pull review holds the files. Changes keeps the slide open behind it.
    if (!canSave && meta?.meta?.destination === ViewModeEnum.Changes) {
      sendMessage({ type: notify, meta });
      return;
    }
    const leavesLesson =
      notify === MessageType.createCourse ||
      (notify === MessageType.changeCourse &&
        meta?.coursePath !== state.courseBuilder.courseSource?.basePath) ||
      (notify === MessageType.navigate &&
        meta?.meta?.destination === ViewModeEnum.RepoSelector);
    if (
      (canSave &&
        ((pendingLesson && leavesLesson && !meta?.courseRequest) ||
          isDisplayDirty(state) ||
          hasPendingStage(state) ||
          getUnsavedPartMessage())) ||
      getUnsavedFieldMessage()
    ) {
      promptSaveCourseFile(
        { ...meta, notify },
        notify === MessageType.navigate
          ? saveCourseFileModalId
          : saveCourseFileBeforeModalId,
      );
    } else {
      sendMessage({ type: notify, meta });
    }
  };

  const promptDiscardCourse = () =>
    promptSaveCourseFile(undefined, discardCourseModalId);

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

  const promptChangeCourse = (coursePath: string, slide?: SlidePlace) =>
    before(MessageType.changeCourse, { coursePath, slide });

  const promptCommit = () => {
    dispatch(
      setModal({
        type: commitChangesModalId,
        id: null,
        name: null,
        meta: {
          title: 'Commit Staged Changes',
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

  const promptCreateCourse = (courseRequest?: string) =>
    before(
      MessageType.createCourse,
      courseRequest ? { courseRequest } : undefined,
    );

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
          message: 'Delete the course in the folder named ',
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
          message: 'Delete the project named ',
          permanentWarning:
            'This permanently deletes all courses and other local files in the project folder. The remote repository stays intact. To keep your changes, commit and push them before deleting the project.',
        },
      }),
    );
  };

  const promptDownloadCourseCMI5Zip = () =>
    before(MessageType.downloadCourseZip);
  const promptTestInPlayer = () => before(MessageType.testInPlayer);

  const promptGitConfig = () => {
    dispatch(
      setModal({
        type: setGitConfigModalId,
        id: null,
        name: null,
        meta: {
          title: 'Project Settings',
        },
      }),
    );
  };

  /**
   * Leaves the open slide for another view.
   * @param canSave Whether a save of the course can still reach its files.
   */
  const promptNavAway = (destination: ViewModeEnum, canSave = true) =>
    before(MessageType.navigate, { meta: { destination } }, canSave);

  const promptPull = () => {
    dispatch(
      setModal({
        type: gitPullModalId,
        id: null,
        name: null,
        meta: {
          title: 'Pull from remote',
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
          title: 'Push to remote',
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
    promptDiscardCourse,
  };
};
