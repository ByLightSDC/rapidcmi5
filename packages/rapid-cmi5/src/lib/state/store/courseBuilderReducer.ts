import {
  CourseData,
  SlideType,
  Operation,
  CourseAU,
  ScenarioContent,
} from '@rapid-cmi5/cmi5-build-common';
import {
  createSlice,
  isAnyOf,
  PayloadAction,
  UnknownAction,
} from '@reduxjs/toolkit';
import { RootState } from './store';
import { defaultCourseData, resetPersistance } from '@rapid-cmi5/ui';
import { filesChangingMessage } from '../../services/course/messages';
import { hasCourseId } from '../../shared/courseId';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import {
  applySaveSteps,
  dropFolderOperations,
  PendingMove,
  SaveProgress,
} from '../../services/course/saveProgress';

/**
 * Before user is connected to repo, they can play in slides sandbox
 * FUTURE we will allow them to apply stash to a new lesson
 */
export type CourseSandbox = {
  wasRepo: string | null;
  wasCoursePath?: string;
  wasBlockIndex: number;
  wasSlides?: SlideType[];
  wasAuIndex: number;
};

/** The folder of the project and of the course that the editor holds. */
export type CourseSource = {
  repoPath: string;
  basePath: string;
};

type KnownCourse = { source: CourseSource; courseId: string };

export type CourseBuilderState = {
  // Where the course data was read from. Nothing is saved to another place.
  courseSource: CourseSource | null;
  // Why the files of the selected course cannot be shown, while the editor is empty
  closedMessage?: string;
  // Why a save could replace files that the editor does not know. Only a read
  // that puts a course in the editor, or closes it, takes this away.
  unsafeToSaveMessage?: string;
  // Raised each time an action that changed the files put the course in the editor
  courseRevision: number;
  // An action replaces files of the project, so no course can be edited
  isChangingFiles?: boolean;
  courseOperations: Record<string, Operation>;
  // Paths that a failed save already changed on disk and that are not staged yet
  unstagedSavedFiles: string[];
  // A move by a failed save that may or may not have happened
  pendingMove?: PendingMove;
  // Whether the last save was refused as a whole, so the text is only in this tab
  isSaveRefused?: boolean;
  courseData: CourseData;
  // Whether the file of the open course has lost the id that the editor still has
  isIdOnlyInEditor?: boolean;
  // The course that was last open, with its id, while its files cannot be shown
  closedCourse?: KnownCourse;
  currentRepo: string;
  currentCourse: string;
  currentSlideIndex: number;
  /**
   * Changes each time another slide is opened. Two slides can have the same
   * text, the same place in their lessons and no path, so only this mark tells
   * the editor whether the text it holds is of the open slide.
   */
  openSlideMark: number;
  dirtyDisplay: number;
  dirtyReason: string;
  gitViewCurrentTab: number;
  isLessonMounted: boolean;
  courseSandbox?: CourseSandbox;
  scenario?: ScenarioContent;
  teamScenario?: ScenarioContent;
  displayData: string;
  slides: SlideType[];
  version?: number;
  viewMode: ViewModeEnum;
  currentAuIndex: number;
  currentBlockIndex: number;
  currentAuPath?: string;
  expandedFileTreeNodes: { [key: string]: string[] };
  isFileTreeOpen: boolean;
  repoFolderChange: boolean;
  repoViewScrollTop: number;
  // The repo cache allows us to store current AU and slide per repo and course pair
  repoCache: RepoCache;
};

// Saves the state for various repos so you may swap between them easily.
// Uses the slide and AU paths instead of index, so that you may still return to the same slide or AU
// even if the slide order changes
export type AuCache = {
  currentBlockIndex: number;
  lastAuPath: string;
  lastSlidePath: string;
};

export type RepoCourseCache = {
  lastCourse: string;
  courses: {
    [courseName: string]: AuCache;
  };
};

export type RepoCache = {
  [repoName: string]: RepoCourseCache;
};

/** @constant
    @type {ProjectState}
    @default
*/
export const initialStateCourseBuilder: CourseBuilderState = {
  courseSource: null,
  courseRevision: 0,
  courseOperations: {},
  unstagedSavedFiles: [],
  currentSlideIndex: 0,
  openSlideMark: 0,
  currentRepo: '',
  currentCourse: '',
  courseData: defaultCourseData,
  gitViewCurrentTab: 0,
  version: 0.1,
  dirtyDisplay: 0,
  dirtyReason: '',
  displayData: '',
  isLessonMounted: false,
  courseSandbox: undefined,
  scenario: undefined,
  teamScenario: undefined,
  slides: [{ slideTitle: '', content: '', filepath: '' }],
  viewMode: ViewModeEnum.RepoSelector,
  currentAuIndex: 0,
  currentBlockIndex: 0,
  currentAuPath: '',
  repoCache: {},
  expandedFileTreeNodes: {},
  isFileTreeOpen: true,
  repoFolderChange: false,
  repoViewScrollTop: 0,
};

type tDirtyState = { reason?: string; counter?: number };

/**
 * Slice to persist redux states for anything occuring once range is selected in the UI
 */
export const courseBuilderSlice = createSlice({
  name: 'courseBuilder',
  initialState: initialStateCourseBuilder,
  extraReducers: (builder) =>
    builder.addCase(resetPersistance, () => {
      return { ...initialStateCourseBuilder };
    }),
  reducers: {
    addCourseOperation: (
      state,
      action: PayloadAction<{ filepath: string; operation: Operation }>,
    ) => {
      const { filepath, operation } = action.payload;
      state.courseOperations[filepath] = operation;
    },
    /**
     * Shows a course that was read from disk. The pending work belonged to the
     * course data that is replaced, so it must not reach the opened course.
     */
    openCourse: (
      state,
      action: PayloadAction<{
        courseData: CourseData;
        source: CourseSource | null;
      }>,
    ) => {
      replaceCourse(state, action.payload.courseData, action.payload.source);
    },
    /**
     * Empties the editor while the files of the selected course cannot be shown.
     * The last slide stays remembered for when the course opens again.
     */
    closeCourse: (state, action: PayloadAction<string>) => {
      const closedCourse = knownCourse(state);
      replaceCourse(state, defaultCourseData, null);
      state.closedCourse = closedCourse;
      state.closedMessage = action.payload;
      state.currentBlockIndex = 0;
      state.currentAuIndex = 0;
      state.currentSlideIndex = 0;
      state.dirtyDisplay = 0;
      state.isLessonMounted = false;
    },
    /**
     * Shows the course again after an action has changed its files, on the slide
     * that was open. It opens the first slide of the lesson when that slide is
     * gone, and the first lesson when the lesson is gone.
     */
    reopenCourse: (
      state,
      action: PayloadAction<{ courseData: CourseData; source: CourseSource }>,
    ) => {
      const { courseData, source } = action.payload;
      const isOpen = isSameSource(state.courseSource, source);
      const lesson = isOpen
        ? state.courseData.blocks[state.currentBlockIndex]?.aus[
            state.currentAuIndex
          ]
        : undefined;
      const slidePath = lesson?.slides[state.currentSlideIndex]?.filepath;
      const placeOf = (
        aus: CourseAU[] | undefined,
      ): [auIndex: number, slideIndex: number] => {
        const auIndex =
          aus?.findIndex(({ dirPath }) => dirPath === lesson?.dirPath) ?? -1;
        const slideIndex =
          aus?.[auIndex]?.slides.findIndex(
            ({ filepath }) => filepath === slidePath,
          ) ?? -1;
        return [auIndex, Math.max(slideIndex, 0)];
      };

      const places = courseData.blocks.map(({ aus }) => placeOf(aus));
      const blockIndex = Math.max(
        places.findIndex(([auIndex]) => auIndex !== -1),
        0,
      );
      const [auIndex, slideIndex] = places[blockIndex];
      replaceCourse(state, courseData, source);
      state.currentBlockIndex = blockIndex;
      state.currentAuIndex = Math.max(auIndex, 0);
      state.currentSlideIndex = slideIndex;
      // Another course gets its last slide when the editor shows it.
      if (isOpen) updateLastSlideAndAuPath(state);
      state.courseRevision += 1;
      state.dirtyDisplay = 0;
      state.isLessonMounted = false;
    },
    /** Refuses every save until the files were read again without a problem. */
    markUnsafeToSave: (state, action: PayloadAction<string>) => {
      state.unsafeToSaveMessage = action.payload;
    },
    setIsChangingFiles: (state, action: PayloadAction<boolean>) => {
      state.isChangingFiles = action.payload;
    },
    /** Notes that an action has changed the files, for what was read before. */
    raiseCourseRevision: (state) => {
      state.courseRevision += 1;
    },
    resetCourseOperations: (state) => {
      state.courseOperations = {};
      state.unstagedSavedFiles = [];
      state.pendingMove = undefined;
      state.isSaveRefused = undefined;
      state.isIdOnlyInEditor = undefined;
    },
    /**
     * Takes over what a save did on disk, without replacing edits that were made
     * while it was running. The next save continues from there.
     */
    recordSaveProgress: (state, action: PayloadAction<SaveProgress>) => {
      applySaveSteps(state, action.payload.steps);
      state.unstagedSavedFiles = action.payload.changedFiles;
      state.pendingMove = action.payload.pendingMove;
      state.isSaveRefused = action.payload.isRefused;
      // There is still something to save, so leaving the course has to warn.
      state.dirtyDisplay = Math.max(state.dirtyDisplay, 1);
    },
    addASlide: (
      state,
      action: PayloadAction<{
        slide: SlideType;
        blockIndex: number;
        auIndex: number;
        insertionPoint?: number;
      }>,
    ) => {
      const { insertionPoint, blockIndex, auIndex } = action.payload;
      const newSlide = {
        ...action.payload.slide,
      };

      addSlideOperation(newSlide.filepath, state);

      const theSlides = [
        ...state.courseData.blocks[blockIndex].aus[auIndex].slides,
      ];

      // Decide if this is a push operation or an insertion
      if (insertionPoint) {
        theSlides.splice(insertionPoint, 0, newSlide);
      } else {
        theSlides.push(newSlide);
      }

      // Decide if we should move our current slide index
      // We dont want to move if the slide was added to a different lesson
      if (state.currentAuIndex === auIndex) {
        if (insertionPoint) {
          state.currentSlideIndex = insertionPoint;
        } else {
          state.currentSlideIndex = theSlides.length - 1;
        }
      }

      state.courseData.blocks[blockIndex].aus[auIndex].slides = theSlides;

      state.dirtyReason = 'add slide';
      state.dirtyDisplay += 1;
      updateLastSlidePath(state);
    },
    reorderSlide: (
      state,
      action: PayloadAction<{
        currentBlockIndex: number;
        currentAuIndex: number;
        newAuIndex: number;
        currentSlideIndex: number;
        newSlideIndex: number;
        currentSlideMarkdown?: string;
      }>,
    ) => {
      const {
        currentBlockIndex,
        newAuIndex,
        newSlideIndex,
        currentAuIndex,
        currentSlideIndex,
        currentSlideMarkdown,
      } = action.payload;

      if (currentAuIndex !== newAuIndex) return;

      const slides =
        state.courseData.blocks[currentBlockIndex].aus[currentAuIndex].slides;

      const [movedSlide] = slides.splice(currentSlideIndex, 1);
      slides.splice(newSlideIndex, 0, movedSlide);

      if (currentAuIndex !== state.currentAuIndex) return;

      const newCurrentSlideIndex = getReindexedPosition(
        state.currentSlideIndex,
        currentSlideIndex,
        newSlideIndex,
      );

      if (currentSlideMarkdown) {
        slides[newCurrentSlideIndex].content = currentSlideMarkdown;
      }

      state.currentSlideIndex = newCurrentSlideIndex;
    },
    reorderLesson: (
      state,
      action: PayloadAction<{
        currentBlockIndex: number;
        currentAuIndex: number;
        newAuIndex: number;
      }>,
    ) => {
      const { currentBlockIndex, newAuIndex, currentAuIndex } = action.payload;

      const aus = state.courseData.blocks[currentBlockIndex].aus;

      const [movedAu] = aus.splice(currentAuIndex, 1);
      aus.splice(newAuIndex, 0, movedAu);

      state.currentAuIndex = getReindexedPosition(
        state.currentAuIndex,
        currentAuIndex,
        newAuIndex,
      );
    },
    deleteSlide: (
      state,
      action: PayloadAction<{
        lessonIndex: number;
        slideIndex: number;
        currentSlideMarkdown?: string;
      }>,
    ) => {
      const { lessonIndex, slideIndex, currentSlideMarkdown } = action.payload;
      const block = state.courseData.blocks[state.currentBlockIndex];
      const au = block.aus[lessonIndex];
      const slides = au.slides;
      const slide = slides[slideIndex];

      deleteSlideOperation(slide.filepath, state);

      // The editor can hold a scenario that was not stored in the slide yet.
      const content = currentSlideMarkdown ?? slide.content;

      //remove scenario if slide with scenario is deleted
      if (typeof content === 'string') {
        if (content.includes(':::scenario')) {
          // Clear global scenario state
          state.scenario = undefined;

          // Clear scenario fields directly on the AU that owned the deleted slide
          au.rangeosScenarioName = undefined;
          au.rangeosScenarioUUID = undefined;
        }
        if (content.includes(':::consoles')) {
          // Clear global scenario state
          state.teamScenario = undefined;
        }
      }

      slides.splice(slideIndex, 1);

      if (lessonIndex === state.currentAuIndex) {
        // if the delete was below the current slide, we need to reindex
        if (slideIndex <= state.currentSlideIndex) {
          // Might as well insure we dont go lower than zero
          state.currentSlideIndex = Math.max(state.currentSlideIndex - 1, 0);
          updateLastSlidePath(state);
        }
      }

      state.dirtyReason = 'delete slide';
      state.dirtyDisplay += 1;
    },
    navigateSlide: (state, action: PayloadAction<number>) => {
      state.currentSlideIndex = action.payload;
      updateLastSlidePath(state);
    },
    changeViewMode(state, action: PayloadAction<ViewModeEnum>) {
      state.viewMode = action.payload;
    },
    setGitViewCurrentTab: (state, action: PayloadAction<number>) => {
      state.gitViewCurrentTab = action.payload;
    },
    setIsLessonMounted: (state, action: PayloadAction<boolean>) => {
      state.isLessonMounted = action.payload;
    },
    saveSlideContent: (
      state,
      action: PayloadAction<{
        position: number;
        content: string;
        skipShouldDirty?: boolean;
      }>,
    ) => {
      const block = state.courseData.blocks[state.currentBlockIndex];
      if (!block) return;

      const au = block.aus[state.currentAuIndex];
      if (!au) return;

      const slide = au.slides[state.currentSlideIndex];
      if (!slide) return;

      slide.content = action.payload.content;

      // For now we are just assuming that the file was edited, this must be fixed in the future
      editSlideOperation(slide.filepath, state);
    },
    updateCourseData: (state, action: PayloadAction<CourseData>) => {
      state.courseData = action.payload;
    },
    updateCourseSlideData: (
      state,
      action: PayloadAction<{
        blockIndex: number;
        lessonIndex: number;
        slideIndex: number;
        slide: SlideType;
      }>,
    ) => {
      const { blockIndex, lessonIndex, slideIndex, slide } = action.payload;
      editSlideOperation(slide.filepath, state);
      state.courseData.blocks[blockIndex].aus[lessonIndex].slides[slideIndex] =
        slide;
    },
    updateCourseAuData: (
      state,
      action: PayloadAction<{
        blockIndex: number;
        lessonIndex: number;
        au: CourseAU;
      }>,
    ) => {
      const { blockIndex, lessonIndex, au } = action.payload;
      state.courseData.blocks[blockIndex].aus[lessonIndex] = au;
    },
    removeCourseAu: (
      state,
      action: PayloadAction<{
        blockIndex: number;
        lessonIndex: number;
      }>,
    ) => {
      const { blockIndex, lessonIndex } = action.payload;

      const [removedAu] = state.courseData.blocks[blockIndex].aus.splice(
        lessonIndex,
        1,
      );
      if (removedAu) dropFolderOperations(state, removedAu.dirPath);
    },
    updateDirtyDisplay: (state, action: PayloadAction<tDirtyState>) => {
      state.dirtyReason = action.payload.reason || '';
      if (typeof action.payload.counter === 'undefined') {
        state.dirtyDisplay += 1;
      } else {
        state.dirtyDisplay = action.payload.counter;
      }
    },
    updateExpandedFileTreeNodes: (
      state,
      action: PayloadAction<{ repoName: string; nodeList: string[] }>,
    ) => {
      // Extra safety measure due to upgrading with a redux cache that does not have the object
      if (state.expandedFileTreeNodes === undefined)
        state.expandedFileTreeNodes = {};

      state.expandedFileTreeNodes[action.payload.repoName] =
        action.payload.nodeList;
    },
    setRepoViewScrollTop: (state, action: PayloadAction<number>) => {
      state.repoViewScrollTop = action.payload;
    },
    toggleRepoFolderChange: (state, action: PayloadAction<boolean>) => {
      state.repoFolderChange = action.payload;
    },
    updateScenario: (
      state,
      action: PayloadAction<{
        scenario: ScenarioContent | undefined;
        shouldDirty?: boolean;
      }>,
    ) => {
      state.scenario = action.payload.scenario;
      state.courseData = {
        ...state.courseData,
        blocks: state.courseData.blocks.map((block, blockIndex) =>
          blockIndex === state.currentBlockIndex
            ? {
                ...block,
                aus: block.aus.map((au, auIndex) =>
                  auIndex === state.currentAuIndex
                    ? {
                        ...au,
                        rangeosScenarioName: state.scenario?.name,
                        rangeosScenarioUUID: state.scenario?.uuid || undefined,
                      }
                    : au,
                ),
              }
            : block,
        ),
      };
      if (action.payload.shouldDirty) {
        state.dirtyReason = 'scenario updated';
        state.dirtyDisplay += 1;
      }
    },
    updateTeamScenario: (
      state,
      action: PayloadAction<{
        scenario: ScenarioContent | undefined;
      }>,
    ) => {
      state.teamScenario = action.payload.scenario;
    },
    updateDisplayText: (state, action: PayloadAction<string>) => {
      state.displayData = action.payload;
    },
    updateAuAndSlideIndex: (state, action: PayloadAction<number[]>) => {
      if (action.payload.length === 2) {
        state.currentSlideIndex = action.payload[1];
        state.currentAuIndex = action.payload[0];
      }
      updateLastAuPath(state);
    },
    updateAuIndex: (state, action: PayloadAction<number>) => {
      state.currentSlideIndex = 0;
      state.currentAuIndex = action.payload;
      updateLastAuPath(state);
    },
    updateAuPath: (state, action: PayloadAction<string | undefined>) => {
      state.currentAuPath = action.payload;
    },
    updateBlockIndex: (state, action: PayloadAction<number>) => {
      state.currentBlockIndex = action.payload;
      if (state.currentRepo) {
        state.repoCache[state.currentRepo].courses[
          state.currentCourse
        ].currentBlockIndex = state.currentBlockIndex;
      }
    },
    handleRepoDeletion: (state, action: PayloadAction<string>) => {
      const deletedRepo = action.payload;

      const newRepoCache = { ...state.repoCache };
      delete newRepoCache[deletedRepo];

      return {
        ...initialStateCourseBuilder,
        viewMode: ViewModeEnum.GitEditor, // stay on git repo view
        repoCache: newRepoCache,
      };
    },

    /**
     * Initializes or restores the repo cache state when a user switches to a specific repo-course combination.
     *
     * This reducer:
     * - Sets `currentRepo` and `currentCourse`
     * - Checks if a `repoCache` entry exists for this repo and course
     *   - If found: restores `currentBlockIndex`, `currentAuIndex`, and `currentSlideIndex` using the last cached AU/slide paths
     *   - If not: sets the cache to default (first block, AU, and slide)
     * - Updates `repoCache` with the current selection paths
     *
     * @example
     * dispatch(handleCacheChange({ currentRepo: 'sandbox', currentCourse: 'intro' }));
     *
     * @param state - The current `CourseBuilderState`
     * @param action - An object containing `currentRepo` and `currentCourse`
     */
    handleCacheChange: (
      state,
      action: PayloadAction<{ currentRepo: string; currentCourse: string }>,
    ) => {
      const { currentRepo, currentCourse } = action.payload;
      state.currentRepo = currentRepo;
      state.currentCourse = currentCourse;

      // Ensure cache structure
      if (!state.repoCache) state.repoCache = {};
      if (!state.repoCache[currentRepo])
        state.repoCache[currentRepo] = {
          courses: {},
          lastCourse: currentCourse,
        };

      if (state.repoCache[currentRepo].courses[currentCourse]) {
        const auIndex = getAuIndexFromCache(state, currentRepo, currentCourse);
        state.repoCache[currentRepo].lastCourse = currentCourse;
        if (auIndex !== -1) {
          const blockIndex =
            state.repoCache[currentRepo].courses[currentCourse]
              .currentBlockIndex;

          const slideIndex = getSlideIndexFromCache(
            state,
            blockIndex,
            auIndex,
            currentRepo,
            currentCourse,
          );

          state.currentBlockIndex = blockIndex;
          state.currentAuIndex = auIndex;
          state.currentSlideIndex = slideIndex !== -1 ? slideIndex : 0;
        } else {
          setDefaultCache(state, currentRepo, currentCourse);
        }
      } else {
        setDefaultCache(state, currentRepo, currentCourse);
      }

      updateLastSlideAndAuPath(state);
    },
  },
});

const isSameSource = (one?: CourseSource | null, other?: CourseSource | null) =>
  !!one && one.repoPath === other?.repoPath && one.basePath === other.basePath;

/** The open course, or the one that was open until its files could not be shown. */
const knownCourse = (state: CourseBuilderState): KnownCourse | undefined =>
  state.courseSource
    ? { source: state.courseSource, courseId: state.courseData.courseId }
    : state.closedCourse;

/**
 * Puts a course in the editor. A pull or another action can bring a file that
 * has lost the id of the course. A learning platform would take a new id for a
 * new course, so the course keeps the one that it had in the editor.
 */
function replaceCourse(
  state: CourseBuilderState,
  courseData: CourseData,
  source: CourseSource | null,
) {
  const known = knownCourse(state);
  const keepsId =
    isSameSource(known?.source, source) &&
    !hasCourseId(courseData.courseId) &&
    hasCourseId(known?.courseId);
  state.courseData =
    keepsId && known ? { ...courseData, courseId: known.courseId } : courseData;
  state.isIdOnlyInEditor = keepsId || undefined;
  state.closedCourse = undefined;
  state.courseSource = source;
  state.closedMessage = undefined;
  state.unsafeToSaveMessage = undefined;
  state.courseOperations = {};
  state.unstagedSavedFiles = [];
  state.pendingMove = undefined;
  state.isSaveRefused = undefined;
}

function editSlideOperation(filepath: string, state: CourseBuilderState) {
  // Its still an add for a first time file
  if (state.courseOperations[filepath] !== Operation.Add) {
    state.courseOperations[filepath] = Operation.Edit;
  }
}
function deleteSlideOperation(filepath: string, state: CourseBuilderState) {
  if (state.courseOperations[filepath] === Operation.Add) {
    state.courseOperations[filepath] = Operation.Cancel;
  } else {
    state.courseOperations[filepath] = Operation.Delete;
  }
}
function addSlideOperation(filepath: string, state: CourseBuilderState) {
  state.courseOperations[filepath] = Operation.Add;
}

function getAuIndexFromCache(
  state: CourseBuilderState,
  repo: string,
  course: string,
): number {
  const lastAuPath = state.repoCache[repo].courses[course].lastAuPath;
  return state.courseData.blocks[state.currentBlockIndex].aus.findIndex(
    (au) => au?.dirPath === lastAuPath,
  );
}

function getSlideIndexFromCache(
  state: CourseBuilderState,
  blockIndex: number,
  auIndex: number,
  repo: string,
  course: string,
): number {
  const lastSlidePath = state.repoCache[repo].courses[course].lastSlidePath;
  return state.courseData.blocks[blockIndex].aus[auIndex].slides.findIndex(
    (slide) => slide.filepath === lastSlidePath,
  );
}

function setDefaultCache(
  state: CourseBuilderState,
  repo: string,
  course: string,
) {
  const firstSlide = state.courseData.blocks[0].aus[0]?.slides[0];
  const firstAu = state.courseData.blocks[0].aus[0];

  state.currentBlockIndex = 0;
  state.currentAuIndex = 0;
  state.currentSlideIndex = 0;

  state.repoCache[repo].courses[course] = {
    lastSlidePath: firstSlide?.filepath ?? '',
    lastAuPath: firstAu?.dirPath ?? '',
    currentBlockIndex: 0,
  };
}

function updateLastSlideAndAuPath(state: CourseBuilderState) {
  if (
    state.currentRepo &&
    state.repoCache[state.currentRepo] &&
    state.repoCache[state.currentRepo].courses[state.currentCourse]
  ) {
    const currentBlock = state.courseData.blocks[state.currentBlockIndex];
    const currentAu = currentBlock.aus[state.currentAuIndex];
    const currentSlide = currentAu?.slides[state.currentSlideIndex];

    state.repoCache[state.currentRepo].courses[state.currentCourse] = {
      ...state.repoCache[state.currentRepo].courses[state.currentCourse],
      currentBlockIndex: state.currentBlockIndex,
      // A course that was changed elsewhere can have a lesson without a slide.
      lastSlidePath: currentSlide?.filepath ?? '',
      lastAuPath: currentAu?.dirPath ?? '',
    };
  }
}

function updateLastSlidePath(state: CourseBuilderState) {
  if (
    state.currentRepo &&
    state.repoCache[state.currentRepo]?.courses[state.currentCourse]
  ) {
    const currentSlide =
      state.courseData.blocks[state.currentBlockIndex].aus[state.currentAuIndex]
        .slides[state.currentSlideIndex];
    if (!currentSlide?.filepath) return;

    state.repoCache[state.currentRepo].courses[
      state.currentCourse
    ].lastSlidePath = currentSlide.filepath;
  }
}

/**
 * Calculates the new index of an item after reordering in a list.
 *
 * @param currentIndex - The original index of the item being reindexed.
 * @param fromIndex - The index from which an item is being moved.
 * @param toIndex - The index to which the item is being moved.
 * @returns The new index for the item at `currentIndex` after the reordering.
 *
 * @remarks
 * This is used when reordering items (e.g. slides or lessons) in a list.
 * It determines how the position of your current slide or lesson changes due to the move.
 *
 */
function getReindexedPosition(
  currentIndex: number,
  fromIndex: number,
  toIndex: number,
): number {
  if (currentIndex === fromIndex) return toIndex;
  if (currentIndex > fromIndex && currentIndex <= toIndex)
    return currentIndex - 1;
  if (currentIndex < fromIndex && currentIndex >= toIndex)
    return currentIndex + 1;
  return currentIndex;
}

function updateLastAuPath(state: CourseBuilderState) {
  if (
    state.currentRepo &&
    state.repoCache[state.currentRepo] &&
    state.repoCache[state.currentRepo].courses[state.currentCourse]
  ) {
    const currentBlock = state.courseData.blocks[state.currentBlockIndex];
    const currentAu = currentBlock.aus[state.currentAuIndex];

    state.repoCache[state.currentRepo].courses[state.currentCourse].lastAuPath =
      currentAu.dirPath;
  }
}

// Export actions to dispatch from components
export const {
  openCourse,
  closeCourse,
  markUnsafeToSave,
  reopenCourse,
  raiseCourseRevision,
  setIsChangingFiles,
  resetCourseOperations,
  recordSaveProgress,
  addCourseOperation,
  addASlide,
  changeViewMode,
  deleteSlide,
  navigateSlide,
  saveSlideContent,
  setGitViewCurrentTab,
  setIsLessonMounted,
  setRepoViewScrollTop,
  toggleRepoFolderChange,
  reorderSlide,
  reorderLesson,
  updateAuAndSlideIndex,
  updateCourseData,
  updateCourseSlideData,
  updateCourseAuData,
  updateDisplayText,
  updateExpandedFileTreeNodes,
  updateScenario,
  updateTeamScenario,
  updateDirtyDisplay,
  updateAuIndex,
  updateAuPath,
  updateBlockIndex,
  handleCacheChange,
  handleRepoDeletion,
  removeCourseAu,
} = courseBuilderSlice.actions;

// The function below is called a selector and allows us to select a value from
// the state. Selectors can also be defined inline where they're used instead of
// in the slice file. For example: `useSelector((state: RootState) => state.counter.value)`
// Ex.package is entry in store
export const currentSlideNum = (state: RootState) =>
  state.courseBuilder.currentSlideIndex;
export const courseOperations = (state: RootState) =>
  state.courseBuilder.courseOperations;
/**
 * Tells whether a failed save has changed files. The course file on disk can
 * list files that were moved or deleted, until a save succeeds.
 */
export const hasUnfinishedSave = (state: RootState) =>
  state.courseBuilder.unstagedSavedFiles.length > 0;
/** Tells whether the changes of a refused save are only in this tab. */
export const hasRefusedSave = (state: RootState) =>
  Boolean(state.courseBuilder.isSaveRefused);
/** Why the files of the selected course cannot be shown, or undefined. */
export const courseClosedMessage = (state: RootState) =>
  state.courseBuilder.closedMessage;
/** Why no course can be shown or edited now, or undefined. */
export const courseHiddenMessage = (state: RootState) =>
  state.courseBuilder.isChangingFiles
    ? filesChangingMessage
    : courseClosedMessage(state);
/** The file of the slide that the author looks at. */
export const openSlidePath = ({ courseBuilder: state }: RootState) =>
  state.courseData.blocks[state.currentBlockIndex]?.aus[state.currentAuIndex]
    ?.slides[state.currentSlideIndex]?.filepath;
export const courseRevision = (state: RootState) =>
  state.courseBuilder.courseRevision;
export const dirtyDisplay = (state: RootState) =>
  state.courseBuilder.dirtyDisplay;
export const gitViewCurrentTab = (state: RootState) =>
  state.courseBuilder.gitViewCurrentTab;
export const isLessonMounted = (state: RootState) =>
  state.courseBuilder.isLessonMounted;
export const scenario = (state: RootState) => state.courseBuilder.scenario;
export const teamScenario = (state: RootState) =>
  state.courseBuilder.teamScenario;
export const slideDeck = (state: RootState) => state.courseBuilder.slides;
export const displayData: (state: RootState) => string = (state) =>
  state.courseBuilder.displayData; //TO BE REMOVED
export const courseDataCache = (state: RootState) =>
  state.courseBuilder.courseData;
export const openSlide = ({
  courseBuilder,
}: {
  courseBuilder: CourseBuilderState;
}): SlideType | undefined => {
  const { courseData, currentBlockIndex, currentAuIndex, currentSlideIndex } =
    courseBuilder;
  return courseData?.blocks?.[currentBlockIndex]?.aus?.[currentAuIndex]
    ?.slides?.[currentSlideIndex];
};
export const openSlideMark = (state: RootState) =>
  state.courseBuilder.openSlideMark;
export const currentViewMode = (state: RootState) =>
  state.courseBuilder.viewMode;
export const currentAu = (state: RootState) =>
  state.courseBuilder.currentAuIndex;
export const currentAuPath = (state: RootState) =>
  state.courseBuilder.currentAuPath;
export const currentBlock = (state: RootState) =>
  state.courseBuilder.currentBlockIndex;
export const currentCourse = (state: RootState) =>
  state.courseBuilder.currentCourse;
export const expandedFileTreeNodes = (state: RootState) =>
  state.courseBuilder.expandedFileTreeNodes;
export const isFileTreeOpen = (state: RootState) =>
  state.courseBuilder.isFileTreeOpen;
export const isDisplayDirty = (state: RootState) =>
  state.courseBuilder.dirtyDisplay > 0 ? true : false;
/**
 * Whether the file of the open course gets its id at the next save, even without
 * a change. A course without an id is not exported before that.
 */
export const isFirstSaveNeeded = ({ courseBuilder: state }: RootState) =>
  Boolean(state.courseSource) &&
  (state.courseData.courseId == null || state.isIdOnlyInEditor === true);
export const repoFolderChange = (state: RootState) =>
  state.courseBuilder.repoFolderChange;

/** The actions that change the open slide or its place, but open no other. */
const keepsOpenSlide = isAnyOf(
  recordSaveProgress,
  reorderSlide,
  saveSlideContent,
  updateCourseAuData,
  updateCourseData,
  updateCourseSlideData,
);

/**
 * A project can read its open course again, which gives new objects. A new text
 * in the file of the open slide still has to be loaded in full.
 */
const isUnchangedFile = (
  before: CourseBuilderState,
  after: CourseBuilderState,
) => {
  const slide = openSlide({ courseBuilder: before });
  const nextSlide = openSlide({ courseBuilder: after });
  return (
    !!slide?.filepath &&
    slide.filepath === nextSlide?.filepath &&
    slide.content === nextSlide.content &&
    !!before.courseSource &&
    before.courseSource.repoPath === after.courseSource?.repoPath &&
    before.courseSource.basePath === after.courseSource?.basePath
  );
};

/**
 * Runs the slice and then marks the open slide. An action that leaves the slide
 * alone keeps its object, wherever the slide is now. The mark only counts up,
 * also when the rest of the state starts again.
 */
export default function courseBuilderReducer(
  state: CourseBuilderState | undefined,
  action: UnknownAction,
): CourseBuilderState {
  const next = courseBuilderSlice.reducer(state, action);
  if (!state) return next;
  const isSameSlide =
    keepsOpenSlide(action) ||
    (openCourse.match(action) && isUnchangedFile(state, next)) ||
    openSlide({ courseBuilder: state }) === openSlide({ courseBuilder: next });
  const mark = (state.openSlideMark ?? 0) + (isSameSlide ? 0 : 1);
  return next.openSlideMark === mark ? next : { ...next, openSlideMark: mark };
}
