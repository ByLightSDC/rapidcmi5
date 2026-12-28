// hooks/useCourseLoader.ts
import { useCallback, useEffect, useRef, useState } from 'react';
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
import {
  openCourse,
  blockUnreadCourse,
  courseReadError,
  isDisplayDirty,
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
  courseNotReadMessage,
  deleteCourseFailMessage,
  gitStatusNotReadMessage,
  gitStatusNotReadTitle,
  lastCourseMessage,
  noCourseToSaveMessage,
  otherCourseOpenMessage,
  unfinishedSaveMessage,
} from './constants';
import {
  courseNameInUseMessage,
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
import { defaultCourseData, setModal, useToaster } from '@rapid-cmi5/ui';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import { getRepoAccess } from './GitContext';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  findAllCourses,
  findPathOutsideCourse,
  flattenSlides,
  getCourseDataInFs,
  renameCourseInFs,
  readRC5Meta,
  slugifyPath,
} from '../../services/course/useCourseOperationsUtils';
import { isInside } from '../../services/course/saveProgress';
import { AuthorError } from '../../services/course/authorError';
import {
  assertNoExclusiveWork,
  runCourseDeletion,
  runExclusiveSave,
} from '../../services/course/exclusiveSave';
import {
  CourseRenameError,
  PartialSaveError,
} from '../../services/course/partialSaveError';
import {
  KeptFileError,
  StalledMoveError,
} from '../../services/storage/folderStore';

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
  // The last selected course of which the data was also put in the editor.
  const openedCourse = useRef<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<string | null>(null);

  const getFirstCoursePath = useCallback(
    async (r: RepoAccessObject) => {
      const courses = await findAllCourses({ r, fsInstance });
      dispatch(setCourseList(courses));
      if (!courses || courses.length === 0) return null;
      return courses[0];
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
   * Opens a course from disk, and tells whether it was opened.
   * @param isWanted Is asked after each read. If it returns false, the author
   * opened something else in the meantime, and nothing changes.
   */
  const loadCourse = useCallback(
    async (
      coursePath: string,
      r: RepoAccessObject,
      isWanted: () => boolean = () => true,
    ): Promise<boolean> => {
      try {
        const courses = await findAllCourses({ r, fsInstance });
        if (!isWanted()) return false;
        dispatch(setCourseList(courses));
        const course = courses?.find((c) => c.basePath === coursePath);
        const courseData = course
          ? await getCourseData(r, course.basePath)
          : null;
        if (!isWanted()) return false;

        if (!course || !courseData) {
          debugLogError('Course not found or could not fetch course data');
          return false;
        }

        const selection = { courseData, basePath: course.basePath };
        dispatch(selectCourse(selection));

        if (currentViewMode(store.getState()) === ViewModeEnum.Designer) {
          openedCourse.current = selection;
          dispatch(
            openCourse({
              courseData,
              source: { repoPath: getRepoPath(r), basePath: course.basePath },
            }),
          );
          dispatch(setIsLessonMounted(false));
          dispatch(updateDirtyDisplay({ counter: 0 }));
        }
        return true;
      } catch (error) {
        throw Error(String(error));
      }
    },
    [dispatch, fsInstance, getCourseData, store],
  );

  /**
   * Tells whether the load of the selected course also put it in the editor.
   * Another read could then only replace what the author wrote since.
   */
  const isCourseInEditor = useCallback(() => {
    const { selectedCourse } = store.getState().repoManager.fileState;
    return !!selectedCourse && selectedCourse === openedCourse.current;
  }, [store]);

  const readError = useSelector(courseReadError);
  const rereadCourse = useCallback(
    async (r: RepoAccessObject, selected: Course, isWanted: () => boolean) => {
      const course = selected.basePath;
      const meta = await readRC5Meta(r, fsInstance, join(course, RC5_FILENAME));
      const courseData = meta && (await getCourseData(r, course));
      if (
        !isWanted() ||
        store.getState().repoManager.fileState.selectedCourse !== selected
      )
        return;
      if (!courseData) throw new AuthorError(courseNotReadMessage);

      const selection = { courseData, basePath: course };
      openedCourse.current = selection;
      dispatch(selectCourse(selection));
      dispatch(
        openCourse({
          courseData,
          source: { repoPath: getRepoPath(r), basePath: course },
          keepPlace: true,
        }),
      );
      dispatch(setIsLessonMounted(false));
    },
    [dispatch, fsInstance, getCourseData, store],
  );

  // A revert or an external repair may have made the course readable again.
  useEffect(() => {
    if (
      !readError ||
      viewMode !== ViewModeEnum.Designer ||
      !repoAccessObject ||
      !currentCourse
    )
      return;
    let cancelled = false;
    rereadCourse(repoAccessObject, currentCourse, () => !cancelled).catch(
      (error) => {
        // Keep the explanation and the course picker visible until a read succeeds.
        if (!cancelled) debugLogError(String(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [currentCourse, readError, repoAccessObject, rereadCourse, viewMode]);

  /** Reloads the saved files before the Designer can write the course again. */
  const updateFile = async (
    r: RepoAccessObject,
    path: string,
    text: string,
  ) => {
    const { selectedCourse } = store.getState().repoManager.fileState;
    const write = async () => {
      await fsInstance.updateFile(r, path, text);
      const { repoAccessObject, fileState } = store.getState().repoManager;
      if (repoAccessObject === r && fileState.selectedFile === path)
        dispatch(setFileContent({ content: text, type: fileState.fileType }));
    };
    const course = selectedCourse?.basePath;
    if (!course || !isInside(course, path)) {
      return write();
    }
    assertCourseCanBeReplaced();
    if (isDisplayDirty(store.getState())) {
      throw new AuthorError(
        'Copy your file text, then choose Discard when returning to Designer. Save or discard your slide changes before pasting the text back into Project Files.',
      );
    }

    await runExclusiveSave(async () => {
      await write();
      try {
        await rereadCourse(r, selectedCourse, () => true);
      } catch (error) {
        if (
          store.getState().repoManager.fileState.selectedCourse !==
          selectedCourse
        )
          return;
        debugLogError(String(error));
        const message =
          'The file was saved, but Designer could not read the course. Check RC5.yaml and the course files in Project Files, then save again or reopen the project.';
        dispatch(blockUnreadCourse(message));
        throw new AuthorError(message);
      }
    });
  };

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
          dispatch(renameCurrentCourse(newCourseName));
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
      dispatch(renameCurrentCourse(newCourseName));
    });

  const handleAutoSelectCourse = async (r: RepoAccessObject) => {
    const firstCourse = await getFirstCoursePath(r);
    if (!firstCourse) {
      return;
    }

    await loadCourse(firstCourse.basePath, r);
    // dispatch(recalculateFileTree(r));
  };

  /**
   * Saves the course that is in the editor now.
   * @param newCourseData The same course, which can hold a new course ID.
   * @returns The changed files, which still have to be staged.
   */
  const syncCurrentCourseWithGit = async (
    newCourseData: CourseData,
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
      dispatch(setIsLessonMounted(false));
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
      await loadCourse(basePath, r, isDeletedCourseOpen).catch(() => false);
    }
    if (!isDeletedCourseOpen()) return;
    dispatch(unselectCourse());
    dispatch(openCourse({ courseData: defaultCourseData, source: null }));
    dispatch(updateDirtyDisplay({ counter: 0 }));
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
   * Writes the course in the editor to the file system. It reads the store and
   * not the rendered values, which can be older than the last save.
   *
   * @param r - The repository that holds the course.
   * @param basePath - The folder of the course.
   * @param courseId - A course ID that replaces the one in the editor.
   */
  const writeEditorCourse = async (
    r: RepoAccessObject,
    basePath: string,
    courseId?: string,
  ): Promise<string[]> => {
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
      const { changedFiles, courseData, steps, keptSlides } =
        await computeCourseFromJsonFs({
          r,
          fsInstance,
          course: { basePath, courseData: editor.courseData },
          courseOperationsSet: editor.courseOperations,
          earlierChangedFiles: editor.unstagedSavedFiles,
          pendingMove: editor.pendingMove,
        });

      const current = store.getState().courseBuilder;
      if (!isStillOpen()) return changedFiles;
      if (keptSlides?.length)
        displayToaster({
          message: `The lesson is deleted. Its folder has slides that the course doesn't list, so they were kept: ${keptSlides.join(', ')}.`,
          severity: 'info',
          autoHideDuration: 10000,
        });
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
    updateFile,
    loadCourse,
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
