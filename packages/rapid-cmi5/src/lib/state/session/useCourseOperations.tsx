// hooks/useCourseLoader.ts
import { useCallback, useRef, useState } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import {
  setCourseList,
  setFileContent,
  selectCourse,
  Course,
  pushCourseList,
  recalculateFileTree,
  renameCurrentCourse,
  unselectCourse,
  RepoAccessObject,
  FileState,
} from '../store/repoManagerReducer';
import { failureReason } from '../../services/git/gitErrors';
import {
  changeViewMode,
  handleCacheChange,
  isDisplayDirty,
  openCourse,
  rememberSlide,
  closeCourse,
  reopenCourse,
  markUnsafeToSave,
  followSlideFiles,
  rememberOutline,
  raiseCourseRevision,
  takeOutsideText,
  courseRevision,
  openSlidePath,
  updateCourseData,
  setIsLessonMounted,
  updateDirtyDisplay,
  currentViewMode,
  clearNewLessons,
  clearEditedSlides,
  resetCourseOperations,
  restoreEditedSlides,
  keepSavedSlides,
  setMatchedSlides,
  recordSaveProgress,
  moveRememberedPaths,
  hasUnfinishedSave,
  startCourseRead,
  endCourseRead,
  isCourseLoading,
  CourseSource,
  noteCourseWritten,
  setLastSaveFailed,
  setSlideCursor,
} from '../store/courseBuilderReducer';

import { AppDispatch, RootState } from '../store/store';
import { type SlidePlace, ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import {
  CourseData,
  RC5_FILENAME,
  UnreadSlideError,
} from '@rapid-cmi5/cmi5-build-common';
import { CreateCourseType } from '../dialogs/CourseBuilderApiTypes';
import {
  deleteCourseFailMessage,
  editsBeforeDiscardMessage,
  editsBeforeSlideMessage,
  gitStatusNotReadMessage,
  gitStatusNotReadTitle,
  lastCourseMessage,
  courseNotReadMessage,
  noCourseToSaveMessage,
  otherCourseOpenMessage,
  slideFileChangedMessage,
  slideNotFoundMessage,
  unfinishedSaveMessage,
} from './constants';
import {
  courseConflictsMessage,
  courseLoadingMessage,
  courseUncheckedMessage,
  courseNameInUseMessage,
  courseRemovedMessage,
  courseKeptOpenMessage,
  courseUnreadableMessage,
  discardConflictsMessage,
  discardNotReadMessage,
  discardUncheckedMessage,
  slideGoneMessage,
  slideUnreadableMessage,
  unsafeToSaveMessages,
  unsavedFieldBlocksMessage,
  unsavedTextMessage,
  viewedCourseIncompleteMessage,
  viewedCourseUnchangedMessage,
} from '../../services/course/messages';
import { join } from 'path-browserify';
import {
  getRepoPath,
  GitFS,
  statIfExists,
} from '../../services/storage/fileSystem';
import {
  hasUnsavedEdits,
  hasUnsavedFields,
  hasUnsavedSlides,
} from '../../services/storage/unsavedText';
import { warningModalId } from '../dialogs/constants';
import { defaultCourseData, setModal, useToaster } from '@rapid-cmi5/ui';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import { getRepoAccess } from './GitContext';
import { useGitOperator } from './useGitOperator';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  findAllCourses,
  findLostSlides,
  findOutsideChanges,
  findPathOutsideCourse,
  flattenSlides,
  pathsInUse,
  getCourseDataInFs,
  readRC5Meta,
  readOutlines,
  renameCourseInFs,
  slugifyPath,
} from '../../services/course/useCourseOperationsUtils';
import {
  isInside,
  withSlideDeletions,
} from '../../services/course/saveProgress';
import {
  AuthorError,
  SaveCanceledError,
  SavedCourseHiddenError,
} from '../../services/course/authorError';
import {
  assertNoExclusiveWork,
  reserveSavePaths,
  runCourseDeletion,
  runExclusiveSave,
  waitForUploads,
} from '../../services/course/exclusiveSave';
import {
  CourseRenameError,
  PartialSaveError,
  OutsideChangesError,
  SlideChoice,
} from '../../services/course/partialSaveError';
import {
  KeptFileError,
  StalledMoveError,
  StalledReadError,
} from '../../services/storage/folderStore';
import { SaveStep } from '../../services/course/saveProgress';
import { useSlideQuestion } from './useSlideQuestion';

// Counts the courses that were asked for, also by the assistant, which has its
// own instance of this hook. A slow read must not replace a later choice.
let newestChoice = 0;

// The saves in Project Files that are still being written, and how many were
// started. A slow read of a course can hold the text from before such a save.
const runningFileSaves = new Set<Promise<void>>();
let fileSaveCount = 0;

/** What a read of a course found, with its data or why it cannot be shown. */
type CourseRead =
  | { status: 'read'; courseData: CourseData; missingSlides: string[] }
  | ClosedCourse
  | { status: 'removed'; unsafeMessage: string };

/** A course that is there, but of which the files cannot be shown. */
interface ClosedCourse {
  status: 'conflicts' | 'unchecked' | 'unreadable' | 'unreadSlide';
  /** Tells the author why the course is closed and what they can do. */
  message: string;
  /** The same for a course that stays in the editor with the author's text. */
  unsafeMessage: string;
}

/** Why a course that could be read was not opened. */
interface OpenRefusal {
  status: 'refused';
  reason: string;
}

/** The text without its line endings, which Git can store in another form. */
const withoutLineEndings = (text: string) => text.replace(/\r\n/g, '\n');

/**
 * Tells whether a course got no edit between two states. A form can still copy
 * the scenario of a slide to its lesson after the author confirmed a discard.
 */
const hasNoNewEdit = (before: CourseData, current: CourseData) => {
  const copied = ['rangeosScenarioName', 'rangeosScenarioUUID'];
  const edits = (course: CourseData) =>
    JSON.stringify(course, (key, value: unknown) =>
      copied.includes(key) ? undefined : value,
    );
  return before === current || edits(before) === edits(current);
};

const isCourseSource = (
  source: CourseSource | null,
  r: RepoAccessObject,
  basePath: string,
) => source?.repoPath === getRepoPath(r) && source.basePath === basePath;

export const useCourseOperations = (
  fsInstance: GitFS,
  repoAccessObject: RepoAccessObject | null,
  fileState?: FileState,
) => {
  const availableCourses = fileState?.availableCourses ?? [];
  const currentCourse = fileState?.selectedCourse;

  const dispatch = useDispatch<AppDispatch>();
  const displayToaster = useToaster();
  const viewMode = useSelector(currentViewMode);
  const store = useStore<RootState>();
  const gitOperator = useGitOperator(fsInstance, repoAccessObject);
  // The last selected course of which the data was also put in the editor.
  const openedCourse = useRef<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<string | null>(null);
  const { askAboutSlides, slideQuestion } = useSlideQuestion();

  const getFirstCoursePath = useCallback(
    async (r: RepoAccessObject) => {
      const courses = await findAllCourses({ r, fsInstance });
      dispatch(setCourseList(courses));
      if (!courses || courses.length === 0) return null;
      return courses.find(({ isUnreadable }) => !isUnreadable) ?? courses[0];
    },
    [dispatch, fsInstance],
  );

  const getCourseData = useCallback(
    async (
      r: RepoAccessObject,
      coursePath: string,
      getContents = true,
    ): Promise<CourseData | null> => {
      return await getCourseDataInFs({
        r,
        fsInstance,
        coursePath,
        getContents,
      });
    },
    [fsInstance],
  );

  /**
   * Reads a course for the editor. A save would replace the conflicts in a file
   * with the text of the editor, so a course that has any, or of which that is
   * not known, is not shown.
   */
  const readCourse = useCallback(
    async (r: RepoAccessObject, basePath: string): Promise<CourseRead> => {
      try {
        if (await gitOperator.hasConflictIn(r, basePath)) {
          return {
            status: 'conflicts',
            message: courseConflictsMessage(basePath),
            unsafeMessage: unsafeToSaveMessages.conflicts(basePath),
          };
        }
      } catch (error) {
        debugLogError(`Could not look for conflicts: ${error}`);
        const reason = failureReason(error);
        return {
          status: 'unchecked',
          message: courseUncheckedMessage(basePath, reason),
          unsafeMessage: unsafeToSaveMessages.unchecked(basePath, reason),
        };
      }
      // The next read accepts more than a save does. A course that no save would
      // accept stays closed, because the author's text in it would be lost.
      const metaPath = join(basePath, RC5_FILENAME);
      const unsafeMessage = unsafeToSaveMessages.unreadable(basePath);
      const missingSlides: string[] = [];
      let courseData: CourseData | null;
      try {
        courseData =
          (await readRC5Meta(r, fsInstance, metaPath)) &&
          (await getCourseDataInFs({
            r,
            fsInstance,
            coursePath: basePath,
            missingSlides,
          }));
      } catch (error) {
        if (!(error instanceof UnreadSlideError)) throw error;
        const message = slideUnreadableMessage(basePath, error.filepath);
        return { status: 'unreadSlide', message, unsafeMessage };
      }
      // A course without a block or a slide can be read, and has nothing to edit.
      if (courseData?.blocks) {
        return { status: 'read', courseData, missingSlides };
      }
      const isThere = await statIfExists(
        fsInstance.fs,
        join(getRepoPath(r), metaPath),
      ).then(Boolean, () => true);
      if (!isThere) return { status: 'removed', unsafeMessage };
      const message = courseUnreadableMessage(basePath);
      return { status: 'unreadable', message, unsafeMessage };
    },
    [fsInstance, gitOperator],
  );

  /**
   * Reads files and uses the result at once. It reads them again when an action
   * or a save in Project Files changed the project in the meantime, because a
   * part can be from before it.
   */
  const readUnchanged = useCallback(
    async <Read, Result>(
      read: () => Promise<Read>,
      use: (result: Read) => Result,
    ): Promise<Result> => {
      for (;;) {
        // Another save can start while this waits.
        while (runningFileSaves.size)
          await Promise.allSettled(runningFileSaves);
        const saveCount = fileSaveCount;
        const revision = courseRevision(store.getState());
        const result = await read();
        if (
          fileSaveCount === saveCount &&
          courseRevision(store.getState()) === revision
        )
          return use(result);
      }
    },
    [store],
  );

  /** Keeps a course selected of which the files cannot be shown. */
  const showWhyClosed = useCallback(
    (basePath: string, { message }: ClosedCourse) => {
      openedCourse.current = null;
      dispatch(closeCourse(message));
      dispatch(selectCourse({ basePath }));
      // The list leaves out a folder that could not be read, and the author has
      // to be able to choose the course again.
      const { availableCourses } = store.getState().repoManager.fileState;
      if (!availableCourses.some((course) => course.basePath === basePath)) {
        const closed = { basePath, isUnreadable: true };
        dispatch(setCourseList([...availableCourses, closed]));
      }
      return message;
    },
    [dispatch, store],
  );

  /**
   * Fails when the editor holds the only course data that matches the files.
   * Call this before the author opens a course or goes back to the saved one.
   */
  const assertCourseCanBeReplaced = () => {
    assertNoExclusiveWork();
    if (hasUnfinishedSave(store.getState())) {
      throw new AuthorError(unfinishedSaveMessage);
    }
  };

  /** Fails when a field of the slide has a change that the slide lacks. */
  const assertFieldsAreSaved = () => {
    if (hasUnsavedFields()) throw new AuthorError(unsavedFieldBlocksMessage);
  };

  /**
   * Fails when another course would replace text that is only in the editor.
   * @param canLeaveFields Whether the author agreed to lose the text that the
   * fields of the slide hold now.
   */
  const assertTextCanBeReplaced = (canLeaveFields = () => false) => {
    assertCourseCanBeReplaced();
    if (!canLeaveFields()) assertFieldsAreSaved();
    if (hasUnsavedEdits()) throw new AuthorError(unsavedTextMessage);
  };

  /** Fails while a read is running that can replace the text in the editor. */
  const assertNoCourseRead = () => {
    if (isCourseLoading(store.getState())) {
      throw new AuthorError(courseLoadingMessage);
    }
  };

  /**
   * Tells why a slide of a course that was just read cannot be shown. The read
   * shows a lost file as an empty slide or as a file with a similar path, so its
   * text has to be the one the author saw, and the file has to hold it still. After
   * a save by the author only the file counts.
   */
  const whyNoSlide = useCallback(
    async (
      r: RepoAccessObject,
      courseData: CourseData,
      { lessonPath, slidePath, shownText }: SlidePlace,
    ): Promise<string | undefined> => {
      const slide = courseData.blocks
        .flatMap(({ aus }) => aus)
        .filter(({ dirPath }) => dirPath === lessonPath)
        .flatMap(({ slides }) => slides)
        .find(({ filepath }) => filepath === slidePath);
      const file = join(getRepoPath(r), slidePath);
      const isFile =
        slide && (await statIfExists(fsInstance.fs, file))?.isFile();
      const bytes =
        isFile && (await gitOperator.readVersion(r, 'current', slidePath));
      if (!bytes) return slideNotFoundMessage;
      // The desktop app keeps the mark at the start of a file that a decoder
      // leaves out.
      const readText = String(slide.content ?? '').replace(/^\uFEFF/, '');
      const isAsShown =
        (shownText === undefined ||
          withoutLineEndings(readText) === withoutLineEndings(shownText)) &&
        readText === new TextDecoder().decode(bytes);
      return isAsShown ? undefined : slideFileChangedMessage;
    },
    [fsInstance, gitOperator],
  );

  /**
   * Makes a course the newest choice. The result tells whether it still is, in
   * the project that is open now.
   */
  const chooseCourse = useCallback(() => {
    const choice = ++newestChoice;
    const project = store.getState().repoManager.repoAccessObject;
    return () =>
      choice === newestChoice &&
      store.getState().repoManager.repoAccessObject === project;
  }, [store]);

  /** Runs work during which nothing can be typed in the course. */
  const lockEditor = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
      dispatch(startCourseRead());
      try {
        return await work();
      } finally {
        dispatch(endCourseRead());
      }
    },
    [dispatch],
  );

  /**
   * Runs work that reads a course into the editor. Nothing can be typed until
   * it has ended, because the read would replace that text. An upload that is
   * running ends first, because its picture would be missing in the slide.
   */
  const runCourseRead = useCallback(
    <T,>(work: () => Promise<T>): Promise<T> =>
      lockEditor(async () => {
        await waitForUploads();
        return work();
      }),
    [lockEditor],
  );

  /**
   * Shows the course that was just opened in a new editor when the author left
   * text in a field of the old one. That text would still count as unsaved.
   */
  const dropLeftFields = () => {
    if (hasUnsavedFields()) dispatch(raiseCourseRevision());
  };

  /** Runs work that opens another course, unless the editor has unsaved text. */
  const replaceCourse = async <T,>(
    work: () => Promise<T>,
    canLeaveFields?: () => boolean,
  ): Promise<T> => {
    assertTextCanBeReplaced(canLeaveFields);
    return runCourseRead(async () => {
      // An upload can have put a picture in the slide.
      assertTextCanBeReplaced(canLeaveFields);
      const result = await work();
      dropLeftFields();
      return result;
    });
  };

  /**
   * Reads a course and shows it, as part of a read that is already running.
   * @param slide Is shown in the designer, which stays away until the course is
   * there. The course is only opened when it still has the slide as it was shown.
   * @param isDiscard Whether the author agreed to drop the edits there are now.
   * An edit that comes during the read is newer, so the course then stays open.
   */
  const readIntoEditor = useCallback(
    async (
      coursePath: string,
      r: RepoAccessObject,
      isWanted: () => boolean,
      isAlwaysInEditor = false,
      slide?: SlidePlace,
      isDiscard = false,
      renamedFrom?: string,
    ): Promise<CourseRead | OpenRefusal | { status: 'unwanted' }> => {
      const before = store.getState().courseBuilder.courseData;
      const read = async () => {
        const courses = await findAllCourses({ r, fsInstance });
        // The list leaves out what could not be read, so the disk is asked.
        const course = isWanted() ? await readCourse(r, coursePath) : null;
        const slideRefusal =
          slide && course?.status === 'read'
            ? await whyNoSlide(r, course.courseData, slide)
            : undefined;
        return { courses, course, slideRefusal };
      };
      // The course can stay in the editor after this, where every save of it
      // would write over files that nobody could look at.
      const refuseSaves = (message: string) => {
        const { courseSource } = store.getState().courseBuilder;
        if (isCourseSource(courseSource, r, coursePath)) {
          dispatch(markUnsafeToSave(message));
        }
      };
      try {
        return await readUnchanged(
          read,
          ({ courses, course, slideRefusal }) => {
            if (!course || !isWanted()) return { status: 'unwanted' };
            dispatch(setCourseList(courses));
            if (course.status !== 'read') {
              debugLogError(`Could not open ${coursePath}: ${course.status}`);
              refuseSaves(course.unsafeMessage);
              return course;
            }

            const { courseData, missingSlides } = course;
            const current = store.getState().courseBuilder.courseData;
            if (isDiscard && !hasNoNewEdit(before, current)) {
              return { status: 'refused', reason: editsBeforeDiscardMessage };
            }
            if (slide) {
              if (slideRefusal) {
                return { status: 'refused', reason: slideRefusal };
              }
              // The author answered for the edits there were before this read. A
              // save since then can be newer than what was read.
              if (isDisplayDirty(store.getState()) || current !== before) {
                return { status: 'refused', reason: editsBeforeSlideMessage };
              }
              const { lessonPath, slidePath } = slide;
              dispatch(
                rememberSlide({
                  repo: r.repoName,
                  course: coursePath,
                  lessonPath,
                  slidePath,
                }),
              );
            }
            const selection = { courseData, basePath: coursePath };
            dispatch(selectCourse(selection));

            if (
              isAlwaysInEditor ||
              slide ||
              currentViewMode(store.getState()) === ViewModeEnum.Designer
            ) {
              openedCourse.current = selection;
              dispatch(
                openCourse({
                  courseData,
                  source: { repoPath: getRepoPath(r), basePath: coursePath },
                  missingSlides,
                  renamedFrom,
                  outline: readOutlines.get(courseData),
                }),
              );
              dispatch(setIsLessonMounted(false));
              dispatch(updateDirtyDisplay({ counter: 0 }));
            }
            if (slide) {
              dispatch(
                handleCacheChange({
                  currentRepo: r.repoName,
                  currentCourse: coursePath,
                }),
              );
              dispatch(changeViewMode(ViewModeEnum.Designer));
              dispatch(setSlideCursor(slide.cursor));
            }
            return course;
          },
        );
      } catch (error) {
        if (!isWanted()) return { status: 'unwanted' };
        refuseSaves(unsafeToSaveMessages.unreadable(coursePath));
        throw Error(String(error));
      }
    },
    [dispatch, fsInstance, readCourse, readUnchanged, store, whyNoSlide],
  );

  /**
   * Opens a course from disk, and tells what the read of it found.
   * @param isWanted Is asked after each read. If it returns false, the author
   * did something else in the meantime, and nothing changes. Without it, the
   * course is a new choice, which a later choice replaces.
   * @param isAlwaysInEditor Puts the course in the editor in every view. The
   * project puts the selected course there itself outside of the designer.
   */
  const loadCourse = useCallback(
    (
      coursePath: string,
      r: RepoAccessObject,
      isWanted: () => boolean = chooseCourse(),
      isAlwaysInEditor = false,
      renamedFrom?: string,
    ) =>
      runCourseRead(() =>
        readIntoEditor(
          coursePath,
          r,
          isWanted,
          isAlwaysInEditor,
          undefined,
          false,
          renamedFrom,
        ),
      ),
    [chooseCourse, readIntoEditor, runCourseRead],
  );

  /**
   * Puts the selected course in the editor when a project opens, or shows why
   * its files cannot be shown.
   */
  const showSelectedCourse = useCallback(
    async (
      r: RepoAccessObject,
      basePath: string,
      isWanted: () => boolean,
      renamedFrom?: string,
    ) => {
      const course = await loadCourse(basePath, r, isWanted, true, renamedFrom);
      if (course.status === 'removed') {
        dispatch(openCourse({ courseData: defaultCourseData, source: null }));
      } else if ('message' in course) {
        showWhyClosed(basePath, course);
      }
    },
    [dispatch, loadCourse, showWhyClosed],
  );

  /**
   * Empties the editor for a project that has no course. A rename of the course
   * before it can wait for an upload, and still needs that course to write it.
   */
  const showNoCourse = useCallback(
    (isWanted: () => boolean) =>
      runCourseRead(async () => {
        if (!isWanted()) return;
        dispatch(openCourse({ courseData: defaultCourseData, source: null }));
      }),
    [dispatch, runCourseRead],
  );

  /**
   * Opens the course that the author chose, or fails with the reason why it
   * stays closed. The open course stays when it was changed since then.
   * @param slide Is shown in the designer once the course is open.
   * @param isSlideWanted Whether the author still waits for the slide.
   * @param canLeaveFields Whether the author agreed to lose the text that the
   * fields of the slide hold now.
   * @returns What the author has to know, or null.
   */
  const openChosenCourse = async (
    basePath: string,
    r: RepoAccessObject,
    slide?: SlidePlace,
    isSlideWanted = () => true,
    canLeaveFields = () => false,
  ): Promise<string | null> => {
    assertTextCanBeReplaced(canLeaveFields);
    const isNewestChoice = chooseCourse();
    // Nothing can be typed during the read, but an upload can end before it and
    // put a picture in the slide.
    const hasNewText = () =>
      hasUnsavedEdits() || (hasUnsavedFields() && !canLeaveFields());
    const isWanted = () =>
      isNewestChoice() && (slide ? isSlideWanted() : !hasNewText());
    const course = await runCourseRead(async () => {
      assertCourseCanBeReplaced();
      if (slide && hasNewText()) throw new AuthorError(editsBeforeSlideMessage);
      // The course goes to the editor in every view. Otherwise the author could
      // go back to the old one while the project reads this one again.
      const read = await readIntoEditor(basePath, r, isWanted, true, slide);
      if (read.status === 'read') dropLeftFields();
      return read;
    });
    if (course.status === 'read') return null;
    if (course.status === 'unwanted') {
      return !slide && isNewestChoice()
        ? courseKeptOpenMessage(basePath)
        : null;
    }
    if (course.status === 'refused') throw new AuthorError(course.reason);
    if (slide && course.status === 'removed') {
      throw new AuthorError(slideNotFoundMessage);
    }
    const { selectedCourse } = store.getState().repoManager.fileState;
    if (selectedCourse?.basePath === basePath) {
      const { unsafeToSaveMessage } = store.getState().courseBuilder;
      if (hasUnsavedSlides()) {
        if (unsafeToSaveMessage) throw new AuthorError(unsafeToSaveMessage);
      } else if ('message' in course) {
        throw new AuthorError(showWhyClosed(basePath, course));
      }
    }
    throw new AuthorError(
      course.status === 'unreadable' || course.status === 'removed'
        ? courseNotReadMessage
        : course.message,
    );
  };

  /**
   * Goes back to the saved course. When that cannot be shown, the editor can
   * hold the only copy of the text, so it is kept until the author agrees.
   * @param canClose Whether the author agreed to close the course then.
   * @returns What the author has to know, or null.
   */
  const discardChanges = async (
    r: RepoAccessObject,
    canClose: boolean,
  ): Promise<string | null> => {
    assertCourseCanBeReplaced();
    const { selectedCourse } = store.getState().repoManager.fileState;
    if (!selectedCourse) throw new AuthorError(noCourseToSaveMessage);
    const { basePath } = selectedCourse;
    const isWanted = chooseCourse();
    return runCourseRead(async () => {
      const { courseData: discarded } = store.getState().courseBuilder;
      const assertNoNewEdit = () => {
        const { courseData } = store.getState().courseBuilder;
        if (!hasNoNewEdit(discarded, courseData)) {
          throw new AuthorError(editsBeforeDiscardMessage);
        }
      };
      // The edits have to leave the editor in every view, or a later save would
      // still write them.
      const { status } = await readIntoEditor(
        basePath,
        r,
        isWanted,
        true,
        undefined,
        true,
      ).catch((error: unknown) => {
        debugLogError(`Could not read ${basePath}: ${error}`);
        return { status: 'unreadable' };
      });
      if (status === 'read' || status === 'unwanted') return null;
      if (status === 'refused')
        throw new AuthorError(editsBeforeDiscardMessage);
      if (canClose) return await rereadOpenCourse(r, assertNoNewEdit);
      throw new SavedCourseHiddenError(
        status === 'conflicts'
          ? discardConflictsMessage
          : status === 'unchecked'
            ? discardUncheckedMessage
            : discardNotReadMessage,
      );
    });
  };

  /** Fails when the files hold something that a save of the course would lose. */
  const assertSafeToSave = () => {
    const { unsafeToSaveMessage } = store.getState().courseBuilder;
    if (unsafeToSaveMessage) throw new AuthorError(unsafeToSaveMessage);
  };

  /**
   * Tells whether the load of the selected course also put it in the editor.
   * Another read could then only replace what the author wrote since.
   */
  const isCourseInEditor = useCallback(() => {
    const { selectedCourse } = store.getState().repoManager.fileState;
    return !!selectedCourse && selectedCourse === openedCourse.current;
  }, [store]);

  /** Tells whether a course is selected in the project that is open now. */
  const isSelected = (r: RepoAccessObject, basePath: string) => {
    const { repoAccessObject: open, fileState } = store.getState().repoManager;
    return (
      open !== null &&
      getRepoPath(open) === getRepoPath(r) &&
      fileState.selectedCourse?.basePath === basePath
    );
  };

  /**
   * Runs a save, and asks the author when it would write over text from another
   * program. The answer goes into the editor, and the save runs again.
   */
  const askBeforeOverwrite = async <T,>(
    runSave: () => Promise<T>,
  ): Promise<T> => {
    for (;;) {
      const { courseSource } = store.getState().courseBuilder;
      try {
        return await runSave();
      } catch (error) {
        if (!(error instanceof OutsideChangesError)) throw error;
        let { slides } = error;
        const choices = new Map<string, SlideChoice>();
        const editor = store.getState().courseBuilder;
        if (!courseSource || editor.courseSource !== courseSource)
          throw new SaveCanceledError();
        const run = {
          editor: { ...editor, courseOperations: withSlideDeletions(editor) },
          fsInstance,
          repo: courseSource.repoPath,
          slideFiles: new Map(Object.entries(editor.slideFiles ?? {})),
        };
        while (slides.length) {
          const answer = await askAboutSlides(slides);
          if (
            answer === 'cancel' ||
            store.getState().courseBuilder.courseSource !== courseSource
          )
            throw new SaveCanceledError();
          for (const slide of slides)
            choices.set(slide.path, {
              ...slide,
              useOther: answer === 'useOther',
            });
          slides = await findOutsideChanges(run, choices);
          const current = store.getState().courseBuilder;
          if (
            current.courseSource !== courseSource ||
            current.courseData !== editor.courseData
          )
            throw new SaveCanceledError();
        }
        const openPath = openSlidePath(store.getState());
        dispatch(takeOutsideText([...choices.values()]));
        if (openPath && choices.get(openPath)?.useOther)
          dispatch(raiseCourseRevision());
      }
    }
  };

  const renameFiles = (r: RepoAccessObject, newCourseName: string) =>
    runExclusiveSave(async () => {
      if (!currentCourse?.basePath) throw Error('No course selected');
      // The author can open another project before the files have moved.
      const renameSelected = () => {
        if (!isSelected(r, currentCourse.basePath)) return;
        dispatch(renameCurrentCourse(newCourseName));
        // The project can react to the selection before the rename starts its read.
        openedCourse.current =
          store.getState().repoManager.fileState.selectedCourse;
      };
      const cleanedCourseName = slugifyPath(newCourseName);
      if (
        availableCourses.find((course) => course.basePath === cleanedCourseName)
      ) {
        throw new AuthorError(courseNameInUseMessage);
      }
      assertSafeToSave();

      // The slide on screen always counts as edited. If the course names files
      // outside its folder, the save is refused, but this rename can repair it.
      const { courseSource, dirtyDisplay, ...editor } =
        store.getState().courseBuilder;
      const isOnlyViewed =
        dirtyDisplay === 0 &&
        isCourseSource(courseSource, r, currentCourse.basePath) &&
        findPathOutsideCourse(currentCourse.basePath, editor) !== undefined;
      if (!isOnlyViewed) await writeEditorCourse(r, currentCourse.basePath);

      try {
        await renameCourseInFs({
          r,
          fsInstance,
          newCourseTitle: newCourseName,
          oldCoursePath: currentCourse.basePath,
        });
      } catch (err) {
        // Every save of this course is refused, so recording an unfinished save
        // would leave the author with no way out.
        if (isOnlyViewed && err instanceof CourseRenameError) {
          // This message names the files that were kept, and asks for no save.
          if (err.kept) throw err;
          const { from, to } = err.move;
          throw new AuthorError(viewedCourseIncompleteMessage(from, to));
        }
        if (isOnlyViewed && !(err instanceof AuthorError)) {
          throw new AuthorError(viewedCourseUnchangedMessage);
        }
        const editor = store.getState().courseBuilder;
        if (err instanceof StalledMoveError || err instanceof KeptFileError) {
          // The course has moved, and only something of the old folder is left.
          renameSelected();
        } else if (
          err instanceof CourseRenameError &&
          editor.courseSource === courseSource
        ) {
          // The files can be incomplete, and the editor holds all the text. So
          // the course stays open, and the next save writes all of it again.
          const { move, isPutBack } = err;
          dispatch(
            recordSaveProgress({
              steps: flattenSlides(editor.courseData)
                .filter(({ content }) => typeof content === 'string')
                .map(({ filepath }) => ({ type: 'write', path: filepath })),
              changedFiles: [
                move.from,
                move.to,
                `${move.from}/${RC5_FILENAME}`,
              ],
              pendingMove: isPutBack
                ? undefined
                : { ...move, isCourseFolder: true },
            }),
          );
        }
        throw err;
      }
      renameSelected();
    });

  /**
   * Renames the open course and reads it again.
   * @param storeSlide Stores the text of the open slide, and returns false when
   * that is not possible.
   */
  const renameCourse = async (
    r: RepoAccessObject,
    newCourseName: string,
    storeSlide: () => boolean = () => true,
  ) => {
    assertNoExclusiveWork();
    assertNoCourseRead();
    await runCourseRead(async () => {
      if (!storeSlide()) throw new AuthorError(unsavedTextMessage);
      // The read at the end would drop it, such as a file that a form lists.
      assertFieldsAreSaved();
      const selected = () =>
        store.getState().repoManager.fileState.selectedCourse;
      const before = selected();
      try {
        await askBeforeOverwrite(() => renameFiles(r, newCourseName));
      } finally {
        // The project reads a selected course that is not in the editor yet. This
        // one is read here, so that nothing can be typed between the two. It can
        // also have moved when the rename fails, because old files were left.
        const renamed = selected();
        if (
          renamed &&
          renamed !== before &&
          isSelected(r, slugifyPath(newCourseName))
        ) {
          await showSelectedCourse(
            r,
            renamed.basePath,
            () => selected() === renamed,
            before?.basePath,
          ).catch((error: unknown) =>
            debugLogError(`Could not read the renamed course: ${error}`),
          );
        }
      }
    });
  };

  const handleAutoSelectCourse = async (r: RepoAccessObject) => {
    const firstCourse = await getFirstCoursePath(r);
    if (!firstCourse) {
      return;
    }

    const course = await loadCourse(firstCourse.basePath, r);
    if ('message' in course) showWhyClosed(firstCourse.basePath, course);
    // dispatch(recalculateFileTree(r));
  };

  /**
   * Saves the course that is in the editor now.
   * @param newCourseData The same course, which can hold a new course ID.
   * @param hasTypedText Whether the open slide has text that is not stored.
   * @returns The changed files, which still have to be staged.
   */
  const syncCurrentCourseWithGit = async (
    newCourseData: CourseData,
    hasTypedText?: () => boolean,
  ): Promise<string[]> => {
    const r = getRepoAccess(repoAccessObject);
    if (!currentCourse) {
      throw new AuthorError(noCourseToSaveMessage);
    }

    return askBeforeOverwrite(() =>
      runExclusiveSave(async () => {
        const changedFiles = await writeEditorCourse(
          r,
          currentCourse.basePath,
          newCourseData.courseId,
          hasTypedText,
        );

        await dispatch(recalculateFileTree(r));
        return changedFiles;
      }),
    );
  };

  const createCourse = async (
    req: CreateCourseType,
    canLeaveFields?: () => boolean,
  ) => {
    assertCourseCanBeReplaced();
    assertNoCourseRead();
    return replaceCourse(() => createAndOpenCourse(req), canLeaveFields);
  };

  const createAndOpenCourse = async (req: CreateCourseType) => {
    const r = getRepoAccess(repoAccessObject);

    const { courseName, courseDescription, firstAuName, courseId, zipFile } =
      req;

    const course = await createCourseInFs({
      availableCourses,
      courseTitle: courseName,
      zipFile,
      fsInstance,
      r,
      courseDescription,
      courseId,
      courseAu: firstAuName,
    });
    // An imported course can name a slide that the package does not have.
    const missingSlides =
      course.courseData &&
      (await findLostSlides(course.courseData, { r, fsInstance }));

    chooseCourse();
    // The files are the ones that were just written, so nothing has to read them
    // again. The author can already type in the new course by then.
    if (viewMode === ViewModeEnum.Designer && course.courseData) {
      openedCourse.current = course;
    }
    dispatch(selectCourse(course));
    dispatch(pushCourseList(course));
    void dispatch(recalculateFileTree(r));

    if (!course.courseData) {
      throw Error('Course Data Could Not Be Created');
    }

    //save lesson and reset block and au when a new course is created from designer
    if (viewMode === ViewModeEnum.Designer) {
      dispatch(
        openCourse({
          courseData: course.courseData,
          source: { repoPath: getRepoPath(r), basePath: course.basePath },
          missingSlides: missingSlides ?? [],
          outline: readOutlines.get(course.courseData),
        }),
      );
      dispatch(setIsLessonMounted(false));
      dispatch(updateDirtyDisplay({ counter: 0 }));
    }

    return course;
  };

  const isProjectOpen = (r: RepoAccessObject) => {
    const { repoAccessObject: open } = store.getState().repoManager;
    return !!open && getRepoPath(open) === getRepoPath(r);
  };

  /**
   * Lists the courses again, after a paste has added files to the project. The
   * list stays as it is when a folder cannot be read, and the author is told.
   */
  const listCoursesAgain = async (r: RepoAccessObject) => {
    // A course that is being opened then also reads its list once more.
    fileSaveCount += 1;
    const listed = () =>
      store.getState().repoManager.fileState.availableCourses;
    for (;;) {
      const before = listed();
      const courses = await findAllCourses({
        r,
        fsInstance,
        mustBeComplete: true,
      });
      if (!isProjectOpen(r)) return;
      // Another action can have changed the list, and the files, meanwhile.
      if (listed() !== before) continue;
      dispatch(setCourseList(courses));
      return;
    }
  };

  /**
   * Replaces the open course, of which the files were deleted, with the first
   * other course that can be read. The editor holds no course if there is none.
   * Nothing changes once the deleted course is no longer the open one.
   */
  const openSurvivingCourse = async (
    r: RepoAccessObject,
    courses: Course[],
    isDeletedCourseOpen: () => boolean,
  ) => {
    for (const { basePath } of courses) {
      if (!isDeletedCourseOpen()) return;
      // Opening a course also drops the pending work of the deleted one. This
      // does not wait for uploads, because a file save counts as one and can
      // be what opens the course.
      await lockEditor(() =>
        readIntoEditor(basePath, r, isDeletedCourseOpen, true),
      ).catch((error: unknown) =>
        debugLogError(`Could not open ${basePath}: ${error}`),
      );
    }
    if (!isDeletedCourseOpen()) return;
    dispatch(unselectCourse());
    dispatch(openCourse({ courseData: defaultCourseData, source: null }));
    dispatch(updateDirtyDisplay({ counter: 0 }));
  };

  /**
   * Reads the courses and the open course again, after an action has changed
   * the files of the project. The course is put in the editor in every view,
   * because the next save would otherwise write the text from before the action.
   * @returns What the author has to know, or null.
   */
  const rereadOpenCourse = async (
    r: RepoAccessObject,
    assertCanReplace: () => void = () => undefined,
  ): Promise<string | null> => {
    const selected = () =>
      store.getState().repoManager.fileState.selectedCourse;

    for (;;) {
      const selection = selected();
      const courses = await findAllCourses({ r, fsInstance }).catch(
        (error: unknown) => {
          debugLogError(`Could not list the courses again: ${error}`);
          return null;
        },
      );
      // The files may already have changed when a picked folder stops answering.
      const course =
        selection &&
        (await readCourse(r, selection.basePath).catch(
          (error: unknown): ClosedCourse => {
            if (!(error instanceof StalledReadError)) throw error;
            return {
              status: 'unreadable',
              message: `${courseUnreadableMessage(selection.basePath)} ${error.message}`,
              unsafeMessage: unsafeToSaveMessages.unreadable(
                selection.basePath,
              ),
            };
          },
        ));
      if (!isProjectOpen(r)) return null;
      // A course that was being opened before the action can appear meanwhile.
      if (selected() !== selection) continue;
      assertCanReplace();

      if (courses) dispatch(setCourseList(courses));
      if (!course) {
        dispatch(raiseCourseRevision());
        return null;
      }
      const { basePath } = selection;
      if (course.status === 'read') {
        const source = { repoPath: getRepoPath(r), basePath };
        const isInEditor = isCourseSource(
          store.getState().courseBuilder.courseSource,
          r,
          basePath,
        );
        const slide = openSlidePath(store.getState());
        const opened = { basePath, courseData: course.courseData };
        openedCourse.current = opened;
        dispatch(selectCourse(opened));
        const { courseData, missingSlides } = course;
        const outline = readOutlines.get(courseData);
        dispatch(reopenCourse({ courseData, source, missingSlides, outline }));
        return isInEditor && openSlidePath(store.getState()) !== slide
          ? slideGoneMessage
          : null;
      }
      dispatch(raiseCourseRevision());
      if (course.status !== 'removed') {
        return showWhyClosed(basePath, course);
      }
      await openSurvivingCourse(
        r,
        courses ?? [],
        () => isProjectOpen(r) && selected() === selection,
      );
      return courseRemovedMessage(basePath, selected()?.basePath);
    }
  };

  /**
   * Saves a file of the project. The next save of the open course would write
   * its old text back, so a file of that course is saved only while the editor
   * has no other changes, and the course is read again.
   * @returns What the author has to know, or null.
   */
  const updateFile = async (
    r: RepoAccessObject,
    path: string,
    text: string,
  ): Promise<string | null> => {
    const write = async () => {
      const save = fsInstance.updateFile(r, path, text);
      fileSaveCount += 1;
      runningFileSaves.add(save);
      await save.finally(() => runningFileSaves.delete(save));
      const { repoAccessObject, fileState } = store.getState().repoManager;
      if (repoAccessObject === r && fileState.selectedFile === path)
        dispatch(setFileContent({ content: text, type: fileState.fileType }));
    };
    const { selectedCourse } = store.getState().repoManager.fileState;
    if (!selectedCourse || !isInside(selectedCourse.basePath, path)) {
      await write();
      return null;
    }
    assertCourseCanBeReplaced();
    if (isDisplayDirty(store.getState())) {
      throw new AuthorError(
        'Copy your file text, then return to the course and discard the changes to the open file. Save your slide changes or choose Discard unsaved changes in the course menu. Then paste the text back in Project Files.',
      );
    }
    // The author can go back to the designer before the new file is shown there.
    return lockEditor(() =>
      runExclusiveSave(async () => {
        await write();
        return rereadOpenCourse(r);
      }),
    );
  };

  /**
   * Deletes a course and opens another one if it was open. Until all of this
   * has settled, the editor accepts no course action and no edit.
   * @param readStatus Reads the Git status of the folder of the course.
   */
  const deleteCourse = async (
    r: RepoAccessObject,
    courseName: string,
    readStatus: (isDeleted: boolean) => Promise<void>,
  ) => {
    debugLog('delete course');

    // A course that was already being opened can still appear after this. So the
    // result only applies to this project and this selection, also if another
    // one has the same path.
    const { repoAccessObject: project, fileState: files } =
      store.getState().repoManager;
    const selection = files.selectedCourse;
    const isProjectOpen = () =>
      store.getState().repoManager.repoAccessObject === project;
    const isDeletedCourseOpen = () =>
      isProjectOpen() &&
      selection?.basePath === courseName &&
      store.getState().repoManager.fileState.selectedCourse === selection;
    const warn = (title: string, message: string) => {
      if (!isProjectOpen()) {
        debugLogError(`${message} (${courseName}, in a closed project)`);
        return;
      }
      dispatch(
        setModal({
          type: warningModalId,
          id: '',
          name: '',
          meta: { message, title },
        }),
      );
    };

    const deleteAndOpenNext = async () => {
      await fsInstance.deleteDir(r, courseName);
      // The delete only logs its errors, so confirm that the folder is gone. The
      // editor can hold the only complete copy of a course that is still there.
      const isDeleted = await statIfExists(
        fsInstance.fs,
        join(getRepoPath(r), courseName),
      ).then(
        (stat) => !stat,
        () => false,
      );

      if (isDeleted && isProjectOpen()) {
        const survivors = store
          .getState()
          .repoManager.fileState.availableCourses.filter(
            ({ basePath }) => basePath !== courseName,
          );
        dispatch(setCourseList(survivors));
        // A picture that is still being uploaded belongs to the deleted course.
        if (isDeletedCourseOpen()) await waitForUploads();
        await openSurvivingCourse(r, survivors, isDeletedCourseOpen);
      }

      // A deletion that failed can have removed a part of the files.
      const isStatusRead = await readStatus(isDeleted).then(
        () => true,
        (error) => {
          debugLogError(`No git status of ${courseName}: ${error}`);
          return false;
        },
      );
      if (!isDeleted) throw new AuthorError(deleteCourseFailMessage);
      if (!isStatusRead) warn(gitStatusNotReadTitle, gitStatusNotReadMessage);
    };

    try {
      await runCourseDeletion(async () => {
        // After a failed attempt, the list can already be without this course.
        if (!availableCourses.some(({ basePath }) => basePath !== courseName)) {
          throw new AuthorError(lastCourseMessage);
        }
        setDeletingCourse(courseName);
        await deleteAndOpenNext().finally(() => setDeletingCourse(null));
      });
    } catch (error) {
      debugLogError(`Could not delete ${courseName}: ${error}`);
      warn(
        'Error Deleting Course',
        error instanceof AuthorError ? error.message : deleteCourseFailMessage,
      );
    }
  };

  /**
   * Writes the course in the editor to the file system. It reads the store and
   * not the rendered values, which can be older than the last save.
   *
   * @param r - The repository that holds the course.
   * @param basePath - The folder of the course.
   * @param courseId - A course ID that replaces the one in the editor.
   * @param hasTypedText - Whether the open slide has text that is not stored.
   * This save leaves it out, so a course that is marked as unsaved stays so.
   */
  const writeEditorCourse = async (
    r: RepoAccessObject,
    basePath: string,
    courseId?: string,
    hasTypedText = () => false,
  ): Promise<string[]> => {
    let editor = store.getState().courseBuilder;
    if (!isCourseSource(editor.courseSource, r, basePath)) {
      throw new AuthorError(otherCourseOpenMessage);
    }
    assertSafeToSave();
    if (courseId && courseId !== editor.courseData.courseId) {
      dispatch(updateCourseData({ ...editor.courseData, courseId }));
      editor = store.getState().courseBuilder;
    }
    // Another course can be opened while this one is written. What happens here
    // must not change that course, not even if it has the same paths.
    const isStillOpen = () =>
      store.getState().courseBuilder.courseSource === editor.courseSource;
    const followSteps = (steps: SaveStep[]) => {
      dispatch(
        moveRememberedPaths({
          repoName: r.repoName,
          basePath,
          steps,
          isOpen: isStillOpen(),
        }),
      );
      if (isStillOpen()) dispatch(followSlideFiles(steps));
    };

    const { editedSlides } = editor;
    const paths = pathsInUse(editor.courseData);
    for (const path of Object.keys(editor.courseOperations)) paths.add(path);
    reserveSavePaths(getRepoPath(r), paths);
    dispatch(clearEditedSlides());
    // If there are no course operations, then we are not updating any files, only things such as ordering
    try {
      const saved = await computeCourseFromJsonFs({
        r,
        fsInstance,
        course: { basePath, courseData: editor.courseData },
        courseOperationsSet: withSlideDeletions(editor),
        editedSlides,
        earlierChangedFiles: editor.unstagedSavedFiles,
        earlierMatchedSlides: editor.matchedSlides,
        pendingMove: editor.pendingMove,
        slideFiles: editor.slideFiles,
        outline: editor.outline,
      });

      const { changedFiles, courseData, matchedSlides, steps, keptSlides } =
        saved;
      followSteps(steps);
      const current = store.getState().courseBuilder;
      if (!isStillOpen()) return changedFiles;
      dispatch(rememberOutline(saved.outline));
      dispatch(clearNewLessons());
      dispatch(setMatchedSlides(matchedSlides));
      if (current.savingCourse)
        dispatch(keepSavedSlides({ changedFiles, steps, courseData }));
      if (keptSlides?.length)
        displayToaster({
          message: `The lesson is deleted. Its folder has slides that the course doesn't list, so they were kept: ${keptSlides.join(', ')}.`,
          severity: 'info',
          autoHideDuration: 10000,
        });
      if (
        current.courseData === editor.courseData &&
        current.courseOperations === editor.courseOperations &&
        current.editedSlides.length === 0
      ) {
        // update our current course data in visual designer
        dispatch(updateCourseData(courseData));
        dispatch(resetCourseOperations());
        // Typing only raises the counter until the slide is stored.
        if (current.dirtyDisplay === editor.dirtyDisplay && !hasTypedText()) {
          dispatch(updateDirtyDisplay({ counter: 0 }));
        }
      } else {
        dispatch(recordSaveProgress({ steps, changedFiles: [] }));
      }
      dispatch(noteCourseWritten(Date.now()));
      return changedFiles;
    } catch (err) {
      // Nothing happened, so the course stays as unsaved as it was.
      if (err instanceof OutsideChangesError && !err.progress.steps.length) {
        if (isStillOpen()) dispatch(restoreEditedSlides(editedSlides));
        throw err;
      }
      debugLogError(
        `Could not compute from course object to directory structure, ${err}`,
      );
      // Unless it is certain that the course file was not written, its lessons can
      // be exported, so each of them has to keep its id from now on.
      const isCourseFileKept =
        err instanceof PartialSaveError &&
        !err.progress.changedFiles.includes(`${basePath}/${RC5_FILENAME}`);
      if (!isCourseFileKept && isStillOpen()) dispatch(clearNewLessons());
      if (isStillOpen()) {
        dispatch(restoreEditedSlides(editedSlides));
        dispatch(setLastSaveFailed(true));
      }
      // A failed save can be retried from the state that it left on disk.
      if (err instanceof PartialSaveError) {
        followSteps(err.progress.steps);
        if (isStillOpen()) dispatch(recordSaveProgress(err.progress));
      }
      throw err;
    }
  };

  return {
    assertNoCourseRead,
    replaceCourse,
    updateFile,
    loadCourse,
    openChosenCourse,
    discardChanges,
    rereadOpenCourse,
    showSelectedCourse,
    showNoCourse,
    isCourseInEditor,
    syncCurrentCourseWithGit,
    slideQuestion,
    createCourse,
    deleteCourse,
    deletingCourse,
    handleAutoSelectCourse,
    getCourseData,
    listCoursesAgain,
    renameCourse,
    getFirstCoursePath,
  };
};
