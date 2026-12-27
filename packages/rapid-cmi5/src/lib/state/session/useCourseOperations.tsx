// hooks/useCourseLoader.ts
import { useCallback, useRef, useState } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import {
  setCourseList,
  selectCourse,
  Course,
  pushCourseList,
  recalculateFileTree,
  renameCurrentCourse,
  unselectCourse,
  RepoAccessObject,
  FileState,
} from '../store/repoManagerReducer';
import {
  openCourse,
  closeCourse,
  reopenCourse,
  raiseCourseRevision,
  courseClosedMessage,
  courseRevision,
  openSlidePath,
  updateCourseData,
  setIsLessonMounted,
  updateDirtyDisplay,
  currentViewMode,
  resetCourseOperations,
  recordSaveProgress,
  hasUnfinishedSave,
  CourseSource,
} from '../store/courseBuilderReducer';

import { AppDispatch, RootState } from '../store/store';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import { CourseData, RC5_FILENAME } from '@rapid-cmi5/cmi5-build-common';
import { CreateCourseType } from '../dialogs/CourseBuilderApiTypes';
import {
  deleteCourseFailMessage,
  gitStatusNotReadMessage,
  gitStatusNotReadTitle,
  lastCourseMessage,
  courseNotReadMessage,
  noCourseToSaveMessage,
  otherCourseOpenMessage,
  unfinishedSaveMessage,
} from './constants';
import {
  courseConflictsMessage,
  courseNameInUseMessage,
  courseRemovedMessage,
  courseUnreadableMessage,
  slideGoneMessage,
  viewedCourseIncompleteMessage,
  viewedCourseUnchangedMessage,
} from '../../services/course/messages';
import { join } from 'path-browserify';
import {
  getRepoPath,
  GitFS,
  statIfExists,
} from '../../services/storage/fileSystem';
import { warningModalId } from '../dialogs/constants';
import { defaultCourseData, setModal } from '@rapid-cmi5/ui';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import { getRepoAccess } from './GitContext';
import { useGitOperator } from './useGitOperator';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  findAllCourses,
  findPathOutsideCourse,
  flattenSlides,
  getCourseDataInFs,
  renameCourseInFs,
  slugifyPath,
} from '../../services/course/useCourseOperationsUtils';
import { AuthorError } from '../../services/course/authorError';
import { isSameCourse } from '../../services/course/courseFiles';
import { StorageChangedError } from '../../services/storage/browserStore';
import {
  assertNoExclusiveWork,
  runCourseDeletion,
  runExclusiveSave,
} from '../../services/course/exclusiveSave';
import {
  CourseRenameError,
  PartialSaveError,
} from '../../services/course/partialSaveError';

/** What a read of a course found, with its data or why it cannot be shown. */
type CourseRead =
  | { status: 'read'; courseData: CourseData }
  | { status: 'conflicts' | 'unreadable' | 'removed' };

/** Who asked for a save, and so is told when it is refused. */
export type SavedBy = 'author' | 'assistant';

/** The editor at the time when a read of a course was asked for. */
type EditorState = RootState['courseBuilder'];

/** What the editor last read or saved of the files of each opened course. */
const savedCourses = new WeakMap<CourseSource, CourseData>();
/**
 * The courses that stayed in the editor while their files were read. The files
 * can be newer, so they are compared once before the next save replaces them.
 */
const coursesToCompare = new WeakSet<CourseSource>();

const closedMessages = {
  conflicts: courseConflictsMessage,
  unreadable: courseUnreadableMessage,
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
  const viewMode = useSelector(currentViewMode);
  const store = useStore<RootState>();
  const gitOperator = useGitOperator(fsInstance, repoAccessObject);
  // The last selected course of which the data was also put in the editor.
  const openedCourse = useRef<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<string | null>(null);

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
   * with the text of the editor, so a course that has any is not shown.
   */
  const readCourse = useCallback(
    async (r: RepoAccessObject, basePath: string): Promise<CourseRead> => {
      const hasConflicts = await gitOperator
        .hasConflictIn(r, basePath)
        .catch((error: unknown) => {
          // A project can be edited without its Git data. The author is told
          // about that where the Git status is read.
          debugLogError(`Could not look for conflicts: ${error}`);
          return false;
        });
      if (hasConflicts) return { status: 'conflicts' };
      const courseData = await getCourseData(r, basePath);
      if (courseData?.blocks?.length) return { status: 'read', courseData };
      const isThere = await statIfExists(
        fsInstance.fs,
        join(getRepoPath(r), basePath, RC5_FILENAME),
      ).then(Boolean, () => true);
      return { status: isThere ? 'unreadable' : 'removed' };
    },
    [fsInstance, getCourseData, gitOperator],
  );

  /**
   * Reads files and uses the result at once. It reads them again when an action
   * changed the project in the meantime, because a part can be from before it.
   */
  const readUnchanged = useCallback(
    async <Read, Result>(
      read: () => Promise<Read>,
      use: (result: Read) => Result,
    ): Promise<Result> => {
      for (;;) {
        const revision = courseRevision(store.getState());
        const result = await read();
        if (courseRevision(store.getState()) === revision) return use(result);
      }
    },
    [store],
  );

  /** Remembers that the files of the open course match this data. */
  const rememberFiles = useCallback(
    (courseData: CourseData) => {
      const { courseSource } = store.getState().courseBuilder;
      if (courseSource) savedCourses.set(courseSource, courseData);
    },
    [store],
  );

  /**
   * Tells whether the course is in the editor with work that is newer than the
   * read of its files, which must then not replace it. A scenario that is looked
   * up makes new objects without an edit, so the contents are compared.
   */
  const isEditedSince = useCallback(
    (before: EditorState, r: RepoAccessObject, basePath: string) => {
      const now = store.getState().courseBuilder;
      return (
        isCourseSource(now.courseSource, r, basePath) &&
        (now.courseSource !== before.courseSource ||
          now.dirtyDisplay !== before.dirtyDisplay ||
          !isSameCourse(now.courseData, before.courseData))
      );
    },
    [store],
  );

  /** Keeps a course selected of which the files cannot be shown. */
  const showWhyClosed = useCallback(
    (basePath: string, status: keyof typeof closedMessages) => {
      const message = closedMessages[status](basePath);
      openedCourse.current = null;
      dispatch(closeCourse(message));
      dispatch(selectCourse({ basePath }));
      return message;
    },
    [dispatch],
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

  /**
   * Opens a course from disk, and tells what the read of it found.
   * @param isWanted Is asked after each read. If it returns false, the author
   * opened something else in the meantime, and nothing changes.
   * @param isAlwaysInEditor Puts the course in the editor in every view. The
   * project puts the selected course there itself outside of the designer.
   * @param before The editor when the author asked for the course. An edit since
   * then keeps the course in the editor, and the result is "kept".
   */
  const loadCourse = useCallback(
    async (
      coursePath: string,
      r: RepoAccessObject,
      isWanted: () => boolean = () => true,
      isAlwaysInEditor = false,
      before: EditorState = store.getState().courseBuilder,
    ): Promise<CourseRead['status'] | 'unwanted' | 'kept'> => {
      if (
        before.courseSource &&
        isCourseSource(before.courseSource, r, coursePath)
      ) {
        coursesToCompare.add(before.courseSource);
        // A course from before a restart matched its files as far as is known.
        if (!savedCourses.has(before.courseSource)) {
          savedCourses.set(before.courseSource, before.courseData);
        }
      }
      const read = async () => {
        const courses = await findAllCourses({ r, fsInstance });
        const isListed = courses.some(
          ({ basePath }) => basePath === coursePath,
        );
        const course: CourseRead =
          isListed && isWanted()
            ? await readCourse(r, coursePath)
            : { status: 'removed' };
        return { courses, course };
      };
      try {
        return await readUnchanged(read, ({ courses, course }) => {
          // A quicker read can have opened the course since this one began. Its
          // files can have changed after that, also if this read is not used.
          const { courseSource } = store.getState().courseBuilder;
          if (courseSource && isCourseSource(courseSource, r, coursePath)) {
            coursesToCompare.add(courseSource);
          }
          if (!isWanted()) return 'unwanted';
          dispatch(setCourseList(courses));
          if (isEditedSince(before, r, coursePath)) {
            const { courseBuilder, repoManager } = store.getState();
            const { selectedCourse } = repoManager.fileState;
            const { courseData } = courseBuilder;
            // Another selection would show the stored slide in the text field,
            // without what the author typed since.
            const selection =
              selectedCourse?.basePath === coursePath
                ? selectedCourse
                : { courseData, basePath: coursePath };
            openedCourse.current = selection;
            dispatch(selectCourse(selection));
            return 'kept';
          }
          if (course.status !== 'read') {
            debugLogError(`Could not open ${coursePath}: ${course.status}`);
            return course.status;
          }

          const { courseData } = course;
          const selection = { courseData, basePath: coursePath };
          dispatch(selectCourse(selection));

          if (
            isAlwaysInEditor ||
            currentViewMode(store.getState()) === ViewModeEnum.Designer
          ) {
            openedCourse.current = selection;
            dispatch(
              openCourse({
                courseData,
                source: { repoPath: getRepoPath(r), basePath: coursePath },
              }),
            );
            rememberFiles(courseData);
            dispatch(setIsLessonMounted(false));
            dispatch(updateDirtyDisplay({ counter: 0 }));
          }
          return course.status;
        });
      } catch (error) {
        throw Error(String(error));
      }
    },
    [
      dispatch,
      fsInstance,
      isEditedSince,
      readCourse,
      readUnchanged,
      rememberFiles,
      store,
    ],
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
      before: EditorState,
    ) => {
      const status = await loadCourse(basePath, r, isWanted, true, before);
      if (status === 'removed') {
        dispatch(openCourse({ courseData: defaultCourseData, source: null }));
      } else if (status === 'conflicts' || status === 'unreadable') {
        showWhyClosed(basePath, status);
      }
    },
    [dispatch, loadCourse, showWhyClosed],
  );

  /** Opens the course that the author chose, or says why it stays closed. */
  const openChosenCourse = async (basePath: string, r: RepoAccessObject) => {
    assertCourseCanBeReplaced();
    const status = await loadCourse(basePath, r);
    if (status === 'read' || status === 'kept') return;
    const { selectedCourse } = store.getState().repoManager.fileState;
    const isClosed =
      selectedCourse?.basePath === basePath &&
      courseClosedMessage(store.getState()) !== undefined;
    if (isClosed && (status === 'conflicts' || status === 'unreadable')) {
      throw new AuthorError(showWhyClosed(basePath, status));
    }
    throw new AuthorError(
      status === 'conflicts'
        ? courseConflictsMessage(basePath)
        : courseNotReadMessage,
    );
  };

  /**
   * Tells whether the load of the selected course also put it in the editor.
   * Another read could then only replace what the author wrote since.
   */
  const isCourseInEditor = useCallback(() => {
    const { selectedCourse } = store.getState().repoManager.fileState;
    return !!selectedCourse && selectedCourse === openedCourse.current;
  }, [store]);

  const renameCourse = (r: RepoAccessObject, newCourseName: string) =>
    runExclusiveSave(async () => {
      if (!currentCourse?.basePath) throw Error('No course selected');
      const cleanedCourseName = slugifyPath(newCourseName);
      if (
        availableCourses.find((course) => course.basePath === cleanedCourseName)
      ) {
        throw new AuthorError(courseNameInUseMessage);
      }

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
          const { from, to } = err.move;
          throw new AuthorError(viewedCourseIncompleteMessage(from, to));
        }
        if (isOnlyViewed && !(err instanceof AuthorError)) {
          throw new AuthorError(viewedCourseUnchangedMessage);
        }
        const editor = store.getState().courseBuilder;
        if (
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
      dispatch(renameCurrentCourse(newCourseName));
    });

  const handleAutoSelectCourse = async (r: RepoAccessObject) => {
    // The author can already edit the course of the last time.
    const before = store.getState().courseBuilder;
    const firstCourse = await getFirstCoursePath(r);
    if (!firstCourse) {
      return;
    }

    await loadCourse(firstCourse.basePath, r, undefined, undefined, before);
    // dispatch(recalculateFileTree(r));
  };

  /**
   * Saves the course that is in the editor now.
   * @param newCourseData The same course, which can hold a new course ID.
   * @param savedBy Who gets the error when the save is refused.
   * @returns The changed files, which still have to be staged.
   */
  const syncCurrentCourseWithGit = async (
    newCourseData: CourseData,
    savedBy: SavedBy = 'author',
  ): Promise<string[]> => {
    const r = getRepoAccess(repoAccessObject);
    if (!currentCourse) {
      throw new AuthorError(noCourseToSaveMessage);
    }

    return runExclusiveSave(async () => {
      const changedFiles = await writeEditorCourse(
        r,
        currentCourse.basePath,
        newCourseData.courseId,
        savedBy,
      );

      await dispatch(recalculateFileTree(r));
      return changedFiles;
    });
  };

  const createCourse = async (req: CreateCourseType) => {
    assertCourseCanBeReplaced();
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
        }),
      );
      rememberFiles(course.courseData);
      dispatch(setIsLessonMounted(false));
      dispatch(updateDirtyDisplay({ counter: 0 }));
    }

    return course;
  };

  const setAllCourses = async (r: RepoAccessObject) => {
    const courses = await findAllCourses({ r, fsInstance });
    if (courses !== null) {
      dispatch(setCourseList(courses));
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
      // Opening a course also drops the pending work of the deleted one.
      await loadCourse(basePath, r, isDeletedCourseOpen, true).catch(
        (error: unknown) =>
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
  ): Promise<string | null> => {
    const isProjectOpen = () => {
      const { repoAccessObject: open } = store.getState().repoManager;
      return !!open && getRepoPath(open) === getRepoPath(r);
    };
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
      const course = selection && (await readCourse(r, selection.basePath));
      if (!isProjectOpen()) return null;
      // A course that was being opened before the action can appear meanwhile.
      if (selected() !== selection) continue;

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
        dispatch(reopenCourse({ courseData: course.courseData, source }));
        rememberFiles(course.courseData);
        return isInEditor && openSlidePath(store.getState()) !== slide
          ? slideGoneMessage
          : null;
      }
      dispatch(raiseCourseRevision());
      if (course.status !== 'removed') {
        return showWhyClosed(basePath, course.status);
      }
      await openSurvivingCourse(
        r,
        courses ?? [],
        () => isProjectOpen() && selected() === selection,
      );
      return courseRemovedMessage(basePath, selected()?.basePath);
    }
  };

  /**
   * Deletes a course and opens another one if it was open. Until all of this
   * has settled, the editor accepts no course action and no edit.
   * @param readStatus Reads the Git status of the folder of the course.
   */
  const deleteCourse = async (
    r: RepoAccessObject,
    courseName: string,
    readStatus: () => Promise<void>,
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
        await openSurvivingCourse(r, survivors, isDeletedCourseOpen);
      }

      // A deletion that failed can have removed a part of the files.
      const isStatusRead =
        !isProjectOpen() ||
        (await readStatus().then(
          () => true,
          (error) => {
            debugLogError(`No git status of ${courseName}: ${error}`);
            return false;
          },
        ));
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
   * Compares the files of a course that stayed in the editor while they were
   * read. A save that would replace files that changed outside the app fails
   * once for the author, who knows about them after that, so the next save is
   * meant. The author does not see what the assistant is told, so a save by the
   * assistant fails until the author knows.
   */
  const assertFilesAreKnown = async (
    r: RepoAccessObject,
    basePath: string,
    savedBy: SavedBy,
  ) => {
    const { courseSource } = store.getState().courseBuilder;
    if (!courseSource || !coursesToCompare.has(courseSource)) return;
    // A failed save has changed the files itself, and the next one repairs them.
    if (hasUnfinishedSave(store.getState())) return;

    const files = await readCourse(r, basePath);
    if (files.status === 'conflicts') {
      throw new AuthorError(courseConflictsMessage(basePath));
    }
    const isKnown =
      files.status === 'read' &&
      [
        savedCourses.get(courseSource),
        store.getState().courseBuilder.courseData,
      ].some((known) => known && isSameCourse(files.courseData, known));
    if (isKnown || savedBy === 'author') coursesToCompare.delete(courseSource);
    if (!isKnown) throw new StorageChangedError();
  };

  /**
   * Writes the course in the editor to the file system. It reads the store and
   * not the rendered values, which can be older than the last save.
   *
   * @param r - The repository that holds the course.
   * @param basePath - The folder of the course.
   * @param courseId - A course ID that replaces the one in the editor.
   * @param savedBy - Who gets the error when the save is refused.
   */
  const writeEditorCourse = async (
    r: RepoAccessObject,
    basePath: string,
    courseId?: string,
    savedBy: SavedBy = 'author',
  ): Promise<string[]> => {
    if (
      isCourseSource(store.getState().courseBuilder.courseSource, r, basePath)
    )
      await assertFilesAreKnown(r, basePath, savedBy);
    let editor = store.getState().courseBuilder;
    if (!isCourseSource(editor.courseSource, r, basePath)) {
      throw new AuthorError(otherCourseOpenMessage);
    }
    if (courseId && courseId !== editor.courseData.courseId) {
      dispatch(updateCourseData({ ...editor.courseData, courseId }));
      editor = store.getState().courseBuilder;
    }
    // Another course can be opened while this one is written. What happens here
    // must not change that course, not even if it has the same paths.
    const isStillOpen = () =>
      store.getState().courseBuilder.courseSource === editor.courseSource;

    // If there are no course operations, then we are not updating any files, only things such as ordering
    try {
      const { changedFiles, courseData, steps } = await computeCourseFromJsonFs(
        {
          r,
          fsInstance,
          course: { basePath, courseData: editor.courseData },
          courseOperationsSet: editor.courseOperations,
          earlierChangedFiles: editor.unstagedSavedFiles,
          pendingMove: editor.pendingMove,
        },
      );

      if (editor.courseSource)
        savedCourses.set(editor.courseSource, courseData);
      const current = store.getState().courseBuilder;
      if (!isStillOpen()) return changedFiles;
      if (
        current.courseData === editor.courseData &&
        current.courseOperations === editor.courseOperations
      ) {
        // update our current course data in visual designer
        dispatch(updateCourseData(courseData));
        dispatch(resetCourseOperations());
        // Typing only raises the counter until the slide is stored.
        if (current.dirtyDisplay === editor.dirtyDisplay) {
          dispatch(updateDirtyDisplay({ counter: 0 }));
        }
      } else {
        dispatch(recordSaveProgress({ steps, changedFiles: [] }));
      }
      return changedFiles;
    } catch (err) {
      debugLogError(
        `Could not compute from course object to directory structure, ${err}`,
      );
      // A failed save can be retried from the state that it left on disk.
      if (err instanceof PartialSaveError && isStillOpen()) {
        dispatch(recordSaveProgress(err.progress));
      }
      throw err;
    }
  };

  return {
    assertCourseCanBeReplaced,
    loadCourse,
    openChosenCourse,
    rereadOpenCourse,
    showSelectedCourse,
    isCourseInEditor,
    syncCurrentCourseWithGit,
    createCourse,
    deleteCourse,
    deletingCourse,
    handleAutoSelectCourse,
    getCourseData,
    setAllCourses,
    renameCourse,
    getFirstCoursePath,
  };
};
