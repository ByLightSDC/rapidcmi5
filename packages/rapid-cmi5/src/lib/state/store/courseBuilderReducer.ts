import {
  CourseData,
  SlideType,
  Operation,
  CourseAU,
  CourseBlock,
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
import type { SlideChoice } from '../../services/course/partialSaveError';
import { type SlideCursor, ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import {
  applySaveSteps,
  dropFolderOperations,
  followSaveSteps,
  movedPath,
  PendingMove,
  SaveProgress,
  SaveStep,
  SlideFiles,
  slideText,
  withSlideDeletions,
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

/** The block that a dialog was opened for. */
export type BlockPlace = {
  source: CourseSource | null;
  blockIndex: number;
  block?: CourseBlock;
};

export type CourseBuilderState = {
  outline?: string;
  // Where the course data was read from. Nothing is saved to another place.
  courseSource: CourseSource | null;
  renamedFrom?: string;
  // Why the files of the selected course cannot be shown, while the editor is empty
  closedMessage?: string;
  // Why a save could replace files that the editor does not know. Only a read
  // that puts a course in the editor, or closes it, takes this away.
  unsafeToSaveMessage?: string;
  // Raised each time an action that changed the files put the course in the editor
  courseRevision: number;
  // How often the author changed files in Project Files. The course stays open
  // in the editor, so its revision does not count these.
  fileChanges: number;
  // The files and folders of the changes that ended, one after another. A slide
  // that was read during a change is out of date only when one can touch it.
  endedFileChanges: string[];
  // An action replaces files of the project, so no course can be edited
  isChangingFiles?: boolean;
  // How many reads of a course are running. Each can replace the text in the
  // editor, so nothing can be typed until the last one has ended.
  runningReads?: number;
  /** The request to open a slide that the author still waits for. */
  openingSlide?: string;
  /** Where the cursor goes in the slide that was just opened. */
  slideCursor?: SlideCursor;
  courseOperations: Record<string, Operation>;
  // The slides that the author edited since the last save, also when the text
  // ended as it was. Their files belong to the next save.
  editedSlides: string[];
  // Paths that a failed save already changed on disk and that are not staged yet
  unstagedSavedFiles: string[];
  // The text of each slide that a save lists without having written it. It is
  // compared with the file again when the slide is staged.
  matchedSlides?: Record<string, string>;
  // The next save retries these paths even after the author closes the warning.
  filesLeftToStage?: string[];
  // The text of each slide that a complete save wrote and that is not staged
  // yet. The next save stages the slides that still have this text.
  savedSlides?: Record<string, string>;
  // The text of each slide file as the app last read or wrote it. A save compares
  // it with the file, so that it never writes over text from another program.
  slideFiles?: SlideFiles;
  // A move by a failed save that may or may not have happened
  pendingMove?: PendingMove;
  // Whether the last save was refused as a whole, so the text is only in this tab
  isSaveRefused?: boolean;
  savingCourse?: boolean;
  announceSaveInOutline?: boolean;
  lastSaveFailed?: boolean;
  /** When the open course was last written, since it was read. */
  savedAt?: number;
  // The folders of the lessons that are not in the course file yet
  newLessons?: string[];
  courseData: CourseData;
  currentRepo: string;
  currentCourse: string;
  currentSlideIndex: number;
  /**
   * Changes each time another slide is opened. Two slides can have the same
   * text, the same place in their lessons and no path, so only this mark tells
   * the editor whether the text it holds is of the open slide.
   */
  openSlideMark: number;
  /**
   * Changes each time a lesson is moved or deleted. Two lessons can share a
   * folder, so only this tells whether a place still holds the same lesson.
   */
  lessonOrderMark?: number;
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
  fileChanges: 0,
  endedFileChanges: [],
  courseOperations: {},
  editedSlides: [],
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
    builder.addCase(resetPersistance, ({ runningReads }) => {
      return { ...initialStateCourseBuilder, runningReads };
    }),
  reducers: {
    addCourseOperation: (
      state,
      action: PayloadAction<{ filepath: string; operation: Operation }>,
    ) => {
      const { filepath, operation } = action.payload;
      state.courseOperations[filepath] = operation;
    },
    markSlideEdited: (state, action: PayloadAction<string>) => {
      addEditedSlides(state, [action.payload]);
    },
    /** Starts a new list when a save begins, for the edits made during it. */
    clearEditedSlides: (state) => {
      state.editedSlides = [];
    },
    /** Puts back the slides of a save that failed, for the next one. */
    restoreEditedSlides: (state, action: PayloadAction<string[]>) => {
      const later = state.editedSlides;
      state.editedSlides = action.payload;
      addEditedSlides(state, later);
    },
    setMatchedSlides: (
      state,
      action: PayloadAction<Record<string, string>>,
    ) => {
      state.matchedSlides = action.payload;
    },
    /** Slides stay in savedSlides so the retry checks their text again. */
    setFilesLeftToStage: (
      state,
      action: PayloadAction<{ files: string[]; leaveOutMatched?: boolean }>,
    ) => {
      const { matchedSlides = {}, savedSlides = {} } = state;
      state.filesLeftToStage = action.payload.files.filter(
        (path) =>
          savedSlides[path] === undefined && matchedSlides[path] === undefined,
      );
      if (action.payload.leaveOutMatched) {
        for (const path of Object.keys(matchedSlides)) delete savedSlides[path];
      }
    },
    /** Keeps the text of the slides among the files of a complete save. */
    keepSavedSlides: (
      state,
      action: PayloadAction<{
        changedFiles: string[];
        steps: SaveStep[];
        courseData: CourseData;
      }>,
    ) => {
      const { changedFiles, steps, courseData } = action.payload;
      // A slide may have moved after its write, and the live editor may already
      // contain another edit. Follow only the operations confirmed on disk.
      const saved = followSaveSteps(state.savedSlides ?? {}, steps);
      // Earlier partial saves and matched slides can finish without a write.
      for (const { aus } of courseData.blocks)
        for (const { slides } of aus)
          for (const slide of slides)
            if (
              changedFiles.includes(slide.filepath) &&
              saved[slide.filepath] === undefined
            )
              saved[slide.filepath] = slideText(slide);
      state.savedSlides = saved;
    },
    rememberOutline: (state, action: PayloadAction<string>) => {
      state.outline = action.payload;
    },
    /** Notes what a save did with the files of the slides. */
    followSlideFiles: (state, action: PayloadAction<SaveStep[]>) => {
      state.slideFiles = followSaveSteps(
        state.slideFiles ?? {},
        action.payload,
        (previous, attempted) => ({
          expected:
            previous && typeof previous === 'object'
              ? previous.expected
              : (previous ?? null),
          attempted,
        }),
      );
    },
    /** Gives slides the text that another program wrote into their files. */
    takeOutsideText: (state, action: PayloadAction<SlideChoice[]>) => {
      state.slideFiles ??= {};
      const kept = action.payload.filter(
        ({ kind, useOther }) => kind === 'delete' && useOther,
      );
      if (kept.length)
        state.courseOperations = withSlideDeletions(
          state,
          kept.map(({ path }) => path),
        );
      for (const { path, text, useOther, kind } of action.payload) {
        if (kind === 'outline') {
          state.outline = text;
          continue;
        }
        // A kept file no longer belongs to the lesson if it is deleted later.
        if (kind === 'delete' && useOther) delete state.slideFiles[path];
        else state.slideFiles[path] = text;
        if (!useOther) continue;
        for (const { aus } of state.courseData.blocks)
          for (const { slides } of aus)
            for (const slide of slides)
              if (slide.filepath === path) slide.content = text;
        delete state.courseOperations[path];
      }
    },
    /** Forgets the slides that are staged, or that the author decided about. */
    forgetSavedSlides: (state, action: PayloadAction<string[] | undefined>) => {
      if (!action.payload) {
        state.savedSlides = undefined;
        state.filesLeftToStage = undefined;
      } else {
        const decided = action.payload;
        state.filesLeftToStage = state.filesLeftToStage?.filter(
          (path) => !decided.includes(path),
        );
        for (const path of decided) delete state.savedSlides?.[path];
      }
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
        /** The slides that are empty because they have no file. */
        missingSlides?: string[];
        outline?: string;
        renamedFrom?: string;
      }>,
    ) => {
      const { courseData, source, missingSlides, renamedFrom } = action.payload;
      replaceCourse(state, courseData, source, missingSlides, renamedFrom);
      state.outline = action.payload.outline;
    },
    /**
     * Empties the editor while the files of the selected course cannot be shown.
     * The last slide stays remembered for when the course opens again.
     */
    closeCourse: (state, action: PayloadAction<string>) => {
      replaceCourse(state, defaultCourseData, null);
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
      action: PayloadAction<{
        courseData: CourseData;
        source: CourseSource;
        missingSlides?: string[];
        outline?: string;
      }>,
    ) => {
      const { courseData, source, missingSlides } = action.payload;
      const isOpen =
        state.courseSource?.repoPath === source.repoPath &&
        state.courseSource.basePath === source.basePath;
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
      const [auIndex, slideIndex] = places[blockIndex] ?? [0, 0];
      replaceCourse(state, courseData, source, missingSlides);
      state.outline = action.payload.outline;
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
    startCourseRead: (state) => {
      state.runningReads = (state.runningReads ?? 0) + 1;
    },
    endCourseRead: (state) => {
      state.runningReads = (state.runningReads ?? 0) - 1;
    },
    /** Takes a request to open a slide, or drops the one there is. */
    setOpeningSlide: (state, action: PayloadAction<string | undefined>) => {
      state.openingSlide = action.payload;
    },
    setSlideCursor: (state, action: PayloadAction<SlideCursor | undefined>) => {
      state.slideCursor = action.payload;
    },
    /** Notes that an action has changed the files, for what was read before. */
    raiseCourseRevision: (state) => {
      state.courseRevision += 1;
    },
    countFileChange: (state) => {
      state.fileChanges += 1;
    },
    /** Notes every path that a change can have touched, also when it failed. */
    endFileChange: (state, action: PayloadAction<string[]>) => {
      state.endedFileChanges.push(...action.payload);
    },
    changeSuggestedLessons: (
      state,
      {
        payload,
      }: PayloadAction<{
        blockIndex: number;
        add: CourseAU[];
        remove: CourseAU[];
        at: number[];
        returnTo?: string;
      }>,
    ) => {
      const { blockIndex, add, remove, at, returnTo } = payload;
      const block = state.courseData.blocks[blockIndex];
      const removed = new Set(remove.map((au) => au.dirPath));
      for (const au of remove) {
        dropFolderOperations(state, au.dirPath);
        if (!state.newLessons?.includes(au.dirPath))
          for (const slide of au.slides)
            deleteSlideOperation(slide.filepath, state);
      }
      block.aus = block.aus.filter((au) => !removed.has(au.dirPath));
      add.forEach((lesson, index) =>
        block.aus.splice(at[index] + index, 0, lesson),
      );
      const fresh = (state.newLessons ?? []).filter((dir) => !removed.has(dir));
      for (const au of add) {
        for (const slide of au.slides) addSlideOperation(slide.filepath, state);
        fresh.push(au.dirPath);
      }
      state.newLessons = fresh;
      const target = returnTo ?? add[0]?.slides[0]?.filepath;
      const found = block.aus.findIndex((au) =>
        au.slides.some((slide) => slide.filepath === target),
      );
      const selected =
        found < 0 ? Math.min(at[0] ?? 0, block.aus.length - 1) : found;
      const au = block.aus[selected];
      state.currentBlockIndex = blockIndex;
      state.currentAuIndex = selected;
      state.currentSlideIndex = Math.max(
        0,
        au.slides.findIndex((slide) => slide.filepath === target),
      );
      state.currentAuPath = au.dirPath;
      state.isLessonMounted = false;
      updateLastSlideAndAuPath(state);
      state.lessonOrderMark = (state.lessonOrderMark ?? 0) + 1;
      state.dirtyReason = returnTo ? 'undid lesson' : 'created lesson';
      state.dirtyDisplay += 1;
    },
    addNewLesson: (state, action: PayloadAction<string>) => {
      state.newLessons = [...(state.newLessons ?? []), action.payload];
    },
    /** Call this once the course file can hold every lesson of the editor. */
    clearNewLessons: (state) => {
      state.newLessons = [];
    },
    setLastSaveFailed: (state, action: PayloadAction<boolean>) => {
      state.lastSaveFailed = action.payload;
    },
    /** Notes that the files hold the course now. Some can still be left to stage. */
    noteCourseWritten: (state, action: PayloadAction<number>) => {
      state.savedAt = action.payload;
      if (!isStagePending(state)) state.lastSaveFailed = false;
    },
    setSavingCourse: (state, action: PayloadAction<boolean>) => {
      state.savingCourse = action.payload;
      if (action.payload) state.announceSaveInOutline = false;
    },
    announceSaveInOutline: (state) => {
      state.announceSaveInOutline = true;
    },
    resetCourseOperations: (state) => {
      state.courseOperations = {};
      state.unstagedSavedFiles = [];
      state.pendingMove = undefined;
      state.isSaveRefused = undefined;
    },
    /**
     * Takes over what a save did on disk, without replacing edits that were made
     * while it was running. The next save continues from there.
     */
    recordSaveProgress: (state, action: PayloadAction<SaveProgress>) => {
      applySaveSteps(state, action.payload.steps);
      // A move can give the selected draft a different name from the file on disk.
      if (action.payload.steps.some((step) => step.type === 'move'))
        updateLastSlidePath(state);
      state.unstagedSavedFiles = action.payload.changedFiles;
      state.matchedSlides = action.payload.matchedSlides ?? state.matchedSlides;
      state.outline = action.payload.outline ?? state.outline;
      state.pendingMove = action.payload.pendingMove;
      state.isSaveRefused = action.payload.isRefused;
      // There is still something to save, so leaving the course has to warn.
      state.dirtyDisplay = Math.max(state.dirtyDisplay, 1);
    },
    /**
     * Lets the remembered lesson and slide follow the folders that a save moved.
     * Another lesson can take over an old folder, and would be opened instead.
     */
    moveRememberedPaths: (
      state,
      action: PayloadAction<{
        repoName: string;
        basePath: string;
        steps: SaveStep[];
        /** Whether the editor still holds the course that was saved. */
        isOpen: boolean;
      }>,
    ) => {
      const { repoName, basePath, steps, isOpen } = action.payload;
      // A course that was opened again during the save can have the new paths.
      if (
        !isOpen &&
        state.currentRepo === repoName &&
        state.currentCourse === basePath
      ) {
        return;
      }

      const follow = (path: string) =>
        steps.reduce(
          (current, step) =>
            step.type === 'move'
              ? (movedPath(step.move, current) ?? current)
              : current,
          path,
        );
      const remembered = state.repoCache?.[repoName]?.courses[basePath];
      if (remembered) {
        remembered.lastAuPath = follow(remembered.lastAuPath);
        remembered.lastSlidePath = follow(remembered.lastSlidePath);
      }
      if (isOpen && state.currentAuPath) {
        state.currentAuPath = follow(state.currentAuPath);
      }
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
      if (
        state.currentBlockIndex === blockIndex &&
        state.currentAuIndex === auIndex
      ) {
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
      state.lessonOrderMark = (state.lessonOrderMark ?? 0) + 1;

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
      // An older course can still need the file and its pending edits.
      const shared = state.courseData.blocks.some((block) =>
        block.aus.some((lesson) =>
          lesson.slides.some((other) => other.filepath === slide.filepath),
        ),
      );
      if (!shared) deleteSlideOperation(slide.filepath, state);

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
      // The author went on, so a slide that is still being read is not wanted.
      state.openingSlide = undefined;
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
      if (!removedAu) return;
      state.lessonOrderMark = (state.lessonOrderMark ?? 0) + 1;
      dropFolderOperations(state, removedAu.dirPath);
      // A save can move another lesson into this folder.
      state.newLessons = state.newLessons?.filter(
        (folder) => folder !== removedAu.dirPath,
      );

      if (blockIndex !== state.currentBlockIndex) return;
      if (lessonIndex < state.currentAuIndex) state.currentAuIndex -= 1;
      else if (lessonIndex === state.currentAuIndex) {
        const { aus } = state.courseData.blocks[blockIndex];
        state.currentAuIndex = Math.max(
          0,
          Math.min(lessonIndex, aus.length - 1),
        );
        state.currentSlideIndex = 0;
        state.currentAuPath = aus[state.currentAuIndex]?.dirPath;
        state.isLessonMounted = false;
        updateLastSlideAndAuPath(state);
      }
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
      updateLastSlideAndAuPath(state);
    },
    updateAuIndex: (state, action: PayloadAction<number>) => {
      state.currentSlideIndex = 0;
      state.currentAuIndex = action.payload;
      updateLastSlideAndAuPath(state);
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
    /** Makes a slide the place where its course opens next. */
    rememberSlide: (
      state,
      {
        payload: { repo, course, lessonPath, slidePath },
      }: PayloadAction<
        Record<'repo' | 'course' | 'lessonPath' | 'slidePath', string>
      >,
    ) => {
      state.repoCache[repo] ??= { courses: {}, lastCourse: course };
      state.repoCache[repo].courses[course] = {
        currentBlockIndex: 0,
        lastAuPath: lessonPath,
        lastSlidePath: slidePath,
      };
    },
    handleRepoDeletion: (state, action: PayloadAction<string>) => {
      const deletedRepo = action.payload;

      const newRepoCache = { ...state.repoCache };
      delete newRepoCache[deletedRepo];

      return {
        ...initialStateCourseBuilder,
        // Each read that is running still counts itself out at its end.
        runningReads: state.runningReads,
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

      const lastPlace = state.repoCache[currentRepo].courses[currentCourse];
      if (lastPlace) {
        // The block that is open now can belong to another course.
        const places = state.courseData.blocks.flatMap(({ aus }, blockIndex) =>
          aus.flatMap((au, auIndex) => {
            if (au?.dirPath !== lastPlace.lastAuPath) return [];
            const slideIndex = au.slides.findIndex(
              ({ filepath }) => filepath === lastPlace.lastSlidePath,
            );
            return [{ blockIndex, auIndex, slideIndex }];
          }),
        );
        // Lessons can share a folder, and even its slides.
        const withSlide = places.filter(({ slideIndex }) => slideIndex !== -1);
        const found = withSlide.length ? withSlide : places;
        const place =
          found.find(
            ({ blockIndex }) => blockIndex === lastPlace.currentBlockIndex,
          ) ?? found[0];
        state.repoCache[currentRepo].lastCourse = currentCourse;
        if (place) {
          const { blockIndex, auIndex, slideIndex } = place;
          lastPlace.currentBlockIndex = blockIndex;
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

function replaceCourse(
  state: CourseBuilderState,
  courseData: CourseData,
  source: CourseSource | null,
  missingSlides: string[] = [],
  renamedFrom?: string,
) {
  state.renamedFrom = renamedFrom;
  state.courseData = courseData;
  state.courseSource = source;
  state.lastSaveFailed = undefined;
  state.savedAt = undefined;
  state.announceSaveInOutline = false;
  state.closedMessage = undefined;
  state.unsafeToSaveMessage = undefined;
  state.newLessons = [];
  state.courseOperations = {};
  state.editedSlides = [];
  state.unstagedSavedFiles = [];
  state.matchedSlides = undefined;
  state.filesLeftToStage = undefined;
  state.savedSlides = undefined;
  state.slideFiles = Object.fromEntries(
    courseData.blocks.flatMap(({ aus }) =>
      aus.flatMap(({ slides }) =>
        slides.map((slide) => [
          slide.filepath,
          missingSlides.includes(slide.filepath) ? null : slideText(slide),
        ]),
      ),
    ),
  );
  state.pendingMove = undefined;
  state.isSaveRefused = undefined;
}

const isStagePending = (state: CourseBuilderState) =>
  Boolean(
    state.filesLeftToStage?.length ||
      Object.keys(state.savedSlides ?? {}).length,
  );

/** Tells whether a save lists this file, or a folder that it is in. */
export const isListed = (files: string[], path: string) =>
  files.some((file) => path === file || path.startsWith(`${file}/`));

/** Adds slides to the edited ones. An older stored state has no such list. */
function addEditedSlides(state: CourseBuilderState, paths: string[]) {
  state.editedSlides = [...new Set([...(state.editedSlides ?? []), ...paths])];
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

function setDefaultCache(
  state: CourseBuilderState,
  repo: string,
  course: string,
) {
  const firstAu = state.courseData.blocks[0]?.aus[0];

  state.currentBlockIndex = 0;
  state.currentAuIndex = 0;
  state.currentSlideIndex = 0;

  state.repoCache[repo].courses[course] = {
    lastSlidePath: firstAu?.slides[0]?.filepath ?? '',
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
    const currentAu = currentBlock?.aus[state.currentAuIndex];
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
      state.courseData.blocks[state.currentBlockIndex]?.aus[
        state.currentAuIndex
      ]?.slides[state.currentSlideIndex];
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
export function getReindexedPosition(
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

// Export actions to dispatch from components
export const {
  openCourse,
  changeSuggestedLessons,
  addNewLesson,
  clearNewLessons,
  closeCourse,
  markUnsafeToSave,
  reopenCourse,
  raiseCourseRevision,
  countFileChange,
  endFileChange,
  setIsChangingFiles,
  startCourseRead,
  endCourseRead,
  setOpeningSlide,
  setSlideCursor,
  setLastSaveFailed,
  noteCourseWritten,
  announceSaveInOutline,
  setSavingCourse,
  resetCourseOperations,
  recordSaveProgress,
  moveRememberedPaths,
  addCourseOperation,
  markSlideEdited,
  clearEditedSlides,
  restoreEditedSlides,
  setMatchedSlides,
  setFilesLeftToStage,
  followSlideFiles,
  rememberOutline,
  keepSavedSlides,
  takeOutsideText,
  forgetSavedSlides,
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
  rememberSlide,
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
export const lastSaveFailed = (state: RootState) =>
  Boolean(state.courseBuilder.lastSaveFailed);
/** When the open course was last written, or undefined before the first save. */
export const shouldAnnounceSaveInOutline = (state: RootState) =>
  state.courseBuilder.announceSaveInOutline;
export const courseSavedAt = (state: RootState) => state.courseBuilder.savedAt;
export const isSavingCourse = (state: RootState) =>
  Boolean(state.courseBuilder.savingCourse);
/** Files that the next save has to stage with its own. */
export const hasPendingStage = ({ courseBuilder }: RootState) =>
  isStagePending(courseBuilder);
export const filesLeftToStage = (state: RootState) =>
  state.courseBuilder.filesLeftToStage;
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
export const blockPlace = (
  { courseBuilder: { courseData, courseSource } }: RootState,
  blockIndex: number,
): BlockPlace => ({
  source: courseSource,
  blockIndex,
  block: courseData.blocks[blockIndex],
});
/** Tells whether a dialog that was opened for a block can still change it. */
export const isBlockInPlace = (state: RootState, place: BlockPlace) => {
  const { source, block } = blockPlace(state, place.blockIndex);
  if (!block || !place.block) return false;
  // Only a read replaces the source. A save keeps it, and can move the folders.
  if (source === place.source) return true;
  const lessons = ({ aus }: CourseBlock) =>
    JSON.stringify(aus.map((au) => [au?.auName, au?.dirPath]));
  return (
    source?.repoPath === place.source?.repoPath &&
    source?.basePath === place.source?.basePath &&
    block.blockName === place.block.blockName &&
    lessons(block) === lessons(place.block)
  );
};
/** Tells whether a read is running that can replace the text in the editor. */
export const isCourseLoading = (state: RootState) =>
  Boolean(state.courseBuilder.runningReads);
/** The file of the slide that the author looks at. */
export const openSlidePath = ({ courseBuilder: state }: RootState) =>
  state.courseData.blocks[state.currentBlockIndex]?.aus[state.currentAuIndex]
    ?.slides[state.currentSlideIndex]?.filepath;
export const courseRevision = (state: RootState) =>
  state.courseBuilder.courseRevision;

export const fileChanges = (state: RootState) =>
  state.courseBuilder.fileChanges;
export const endedFileChanges = (state: RootState) =>
  state.courseBuilder.endedFileChanges;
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
/** The path of the open slide when it is empty because its file is missing. */
export const missingSlidePath = (state: RootState) => {
  const slide = openSlide(state);
  return slide &&
    !slideText(slide) &&
    state.courseBuilder.slideFiles?.[slide.filepath] === null
    ? slide.filepath
    : undefined;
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
export const isDisplayDirty = (state: RootState) =>
  state.courseBuilder.dirtyDisplay > 0 ? true : false;
/**
 * Whether the open course gets its id at the first save, even without a change.
 * It is not exported before that. An empty text is an id that can be exported.
 */
export const isFirstSaveNeeded = ({ courseBuilder: state }: RootState) =>
  Boolean(state.courseSource) && state.courseData.courseId == null;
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
