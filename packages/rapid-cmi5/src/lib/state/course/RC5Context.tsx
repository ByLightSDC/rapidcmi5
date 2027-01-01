import {
  defaultMoveOn,
  type LessonRule,
} from '../../services/course/moveOnCriteria';
import { MDXEditorMethods } from '@mdxeditor/editor';

import {
  createContext,
  RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { Message, MessageType } from '../dialogs/CourseBuilderTypes';
import { useDispatch, useSelector, useStore } from 'react-redux';

import { GitContext } from '../session/GitContext';
import {
  courseNotReadMessage,
  deleteLessonBlockChangedMessage,
} from '../session/constants';
import { AuthorError } from '../../services/course/authorError';
import {
  assertCourseCanBeEdited,
  isExclusiveWorkRunning,
} from '../../services/course/exclusiveSave';
import { renameLesson } from '../../services/course/lessonIds';
import {
  courseLoadingMessage,
  editorCrashedMessage,
  unsavedFieldBlocksMessage,
} from '../../services/course/messages';
import { useAskBeforeUnload } from '../../services/storage/useAskBeforeUnload';
import {
  hasUnsavedFields,
  leaveOutClosedFields,
  registerUnsavedText,
} from '../../services/storage/unsavedText';

import {
  createCourseModalId,
  downloadCmi5ZipModalId,
  saveCourseFileModalId,
  testInPlayerModalId,
  warningModalId,
  unsavedFieldMessage,
} from '../dialogs/constants';
import type { ILessonNode } from './lessonNode';
import { getOpenSlide, unsavedSlides } from './unsavedSlides';
import {
  Operation,
  CourseAU,
  Rc5Theme,
  SlideType,
} from '@rapid-cmi5/cmi5-build-common';
import {
  debugLog,
  debugLogError,
  type ReplaceResult,
  setModal,
  type SettleResult,
  type TextCheck,
  type UnwritablePart,
  validateYamlFrontmatter,
} from '@rapid-cmi5/ui';
import {
  currentSlideNum,
  type BlockPlace,
  courseDataCache,
  isBlockInPlace,
  isCourseLoading,
  currentAu,
  currentBlock,
  updateBlockIndex,
  updateAuIndex,
  navigateSlide,
  updateDisplayText,
  addCourseOperation,
  removeCourseAu,
  deleteSlide,
  updateDirtyDisplay,
  updateCourseData,
  updateCourseAuData,
  updateCourseSlideData,
  saveSlideContent,
  setIsLessonMounted,
  changeViewMode,
  isDisplayDirty,
  courseRevision,
  openSlide,
  isSavingCourse,
} from '../store/courseBuilderReducer';
import type { RootState } from '../store/store';
import { newCourseId } from '../../shared/courseId';

interface tProviderProps {
  isEnabled?: boolean;
  children?: React.ReactNode;
}

/** The slide editor. Its methods are null while it has crashed. */
export interface SlideEditorRef extends RefObject<MDXEditorMethods> {
  /** Writes waiting block edits into the open slide before it is saved. */
  flushPendingFields?: () => void;
  /** Names the open fields with a change that the slide does not hold. */
  getUnsavedFields?: () => (string | undefined)[];
  /** Marks the course as unsaved now if an edit is still waiting for that. */
  markPendingEdit?: () => void;
  /** Forgets an edit that is still waiting, because its slide is deleted. */
  cancelPendingEdit?: () => void;
  /** Whether the author changed the slide since it was opened or stored. */
  hasEdit?: () => boolean;
  /**
   * Tells the editor that its slide would be stored with the text that it is
   * already stored with. The store does not change then, but the author can
   * have written the header in another way.
   */
  noteStored?: (text: string) => void;
  /** Tells once that the editor crashed with changes that were not stored. */
  takeLostEdit?: () => boolean;
  /** Tells whether the text in the editor is the text of the open slide. */
  isOpenSlideLoaded?: () => boolean;
  /** Tells what of the open slide the editor cannot write as Markdown. */
  getUnwritablePart?: () => UnwritablePart;
  /** Tells once that the editor cannot write the last changes to the slide. */
  takeRefusedEdit?: () => boolean;
  /** Passes the text of every field in a block to the slide. */
  settleFields?: () => Promise<SettleResult>;
  /** Tells what replaceText would answer, and changes nothing. */
  checkText?: (text: string) => TextCheck;
  /** Returns how a save would write a text, if the editor can show it. */
  spellText?: (text: string) => string | undefined;
  /** Replaces the text of the open slide as one edit of the author. */
  replaceText?: (text: string, isStored?: boolean) => Promise<ReplaceResult>;
}

interface IRC5Context {
  isEnabled?: boolean;
  /** Changes when the slide editor has to be created again. */
  editorRevision: number;
  lessonSlides: SlideType[];
  addEditor: (ref: SlideEditorRef) => void;
  removeEditor: () => void;
  changeCourseName: (newName: string) => Promise<void>;
  changeLessonMoveOn: (
    moveOn: LessonRule | undefined,
    element: ILessonNode,
    slideDwellSeconds?: number,
  ) => void;
  changeLessonName: (newName: string, element: ILessonNode) => void;
  changeSlideName: (newName: string, element: ILessonNode) => void;
  changeCourseTheme: (theme: Rc5Theme) => void;
  deleteLesson: (lessonIndex: number, openedFor?: BlockPlace) => void;
  deleteSlide: (lessonIndex: number, slideIndex: number) => void;
  /** Closes a course that cannot be shown only if the author agreed to that. */
  discardLessonChanges: (canClose?: boolean) => Promise<void>;
  courseStart?: CourseStart;
  setCourseStart?: (start?: CourseStart) => void;
  pendingLesson?: string;
  setPendingLesson?: (name?: string) => void;
  saveCourseFile: () => Promise<string[]>;
  /**
   * Stores the open slide and tells whether the author can go on. It asks about
   * a field that would lose its text, unless the slide stays open for now.
   */
  saveSlide: (staysOpen?: boolean) => boolean;
  getMarkdownData: () => string | undefined;
  /**
   * Puts what the author typed in the blocks into the open slide, so that
   * getMarkdownData gives all of it.
   */
  settleSlideFields: () => Promise<SettleResult>;
  /**
   * Replaces the text of the open slide as one edit, which Undo takes back. The
   * slide changes at once or not at all, and the promise gives its text once
   * the new blocks have loaded. Settle the fields before. A stored text is one
   * that the file of this slide held, and it comes back byte for byte.
   */
  replaceSlideText: (
    text: string,
    isStored?: boolean,
  ) => Promise<ReplaceResult>;
  /** Tells what replaceSlideText would answer, and changes nothing. */
  checkSlideText: (text: string) => TextCheck;
  /** Returns how a save would write a text, if the editor can show it. */
  spellSlideText: (text: string) => string | undefined;
  /** Says which changes to the open slide a save leaves out, if there are any. */
  getUnsavedPartMessage: () => string | undefined;
  /** Says that a save keeps the file of the open slide, which has no changes. */
  getKeptSlideMessage: () => string | undefined;
  /** Names the fields that would lose their text with the open slide. */
  getUnsavedFieldMessage: (flush?: boolean) => string | undefined;
  /**
   * Tells whether the author agreed to lose the text of the fields that would
   * lose it now.
   * @param leftFields The message that named the fields to the author.
   */
  canLeaveFields: (leftFields?: string) => boolean;
  /** Asks about those fields, and tells whether there was one to ask about. */
  askAboutUnsavedField: () => boolean;
  /** Shows the open slide again without the text of those fields. */
  discardUnsavedFields: () => void;
  hasEditorCrashed: () => boolean;
  sendMessage: (message: Message) => void;
}

const noSlideOpen = {
  status: 'refused',
  reason: 'No slide is open in the editor.',
} as const;
const editorCrashed = {
  status: 'refused',
  reason: editorCrashedMessage,
} as const;
const projectNotWritable = {
  status: 'refused',
  reason: 'This window can no longer save the project, so nothing was changed.',
} as const;

/**
 * Context for Building CMI5 Course
 * @see ICourseBuilderContext
 * @return {Context} React Context
 */
export const RC5Context = createContext<IRC5Context>({
  isEnabled: true,
  editorRevision: 0,
  lessonSlides: [],
  addEditor: (editorRef: SlideEditorRef) => {
    // The default context does nothing until a provider supplies this.
  },
  removeEditor: () => {
    // The default context does nothing until a provider supplies this.
  },
  changeCourseName: async (newName: string) => {
    // The default context does nothing until a provider supplies this.
  },
  changeLessonMoveOn: (
    moveOn: LessonRule | undefined,
    element: ILessonNode,
  ) => {
    // The default context does nothing until a provider supplies this.
  },
  changeCourseTheme: (theme: Rc5Theme) => {
    // The default context does nothing until a provider supplies this.
  },
  changeLessonName: (newName: string, element: ILessonNode) => {
    // The default context does nothing until a provider supplies this.
  },
  changeSlideName: (newName: string, element: ILessonNode) => {
    // The default context does nothing until a provider supplies this.
  },
  deleteLesson: (lessonIndex: number, openedFor?: BlockPlace) => {
    // The default context does nothing until a provider supplies this.
  },
  deleteSlide: (lessonIndex: number, slideIndex: number) => {
    // The default context does nothing until a provider supplies this.
  },
  discardLessonChanges: async () => {
    // The default context does nothing until a provider supplies this.
  },
  saveCourseFile: async () => [],
  saveSlide: () => true,
  getMarkdownData: () => {
    return undefined;
  },
  settleSlideFields: async () => noSlideOpen,
  replaceSlideText: async () => noSlideOpen,
  checkSlideText: () => noSlideOpen,
  spellSlideText: () => undefined,
  getUnsavedPartMessage: () => undefined,
  getKeptSlideMessage: () => undefined,
  getUnsavedFieldMessage: () => undefined,
  canLeaveFields: () => false,
  askAboutUnsavedField: () => false,
  discardUnsavedFields: () => {
    // The default context does nothing until a provider supplies this.
  },
  hasEditorCrashed: () => false,
  sendMessage: (message: Message) => {
    // The default context does nothing until a provider supplies this.
  },
});

// Project Context Provider
export const RC5ContextProvider = (props: tProviderProps) => {
  const { children, isEnabled = true } = props;
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const {
    handleLoadCourse,
    handleDiscardChanges,
    syncCurrentCourseWithGit,
    handleRenameCourse,
    storageEnd,
  } = useContext(GitContext);
  const [courseStart, setCourseStart] = useState<CourseStart>();
  const [pendingLesson, setPendingLesson] = useState<string>();
  useAskBeforeUnload(useSelector(isDisplayDirty) || !!pendingLesson);
  const currentSlideIndex = useSelector(currentSlideNum);
  const courseData = useSelector(courseDataCache);
  const currentAuIndex = useSelector(currentAu);
  const currentBlockIndex = useSelector(currentBlock);

  const editorRef = useRef<SlideEditorRef | null>(null);
  // Slides that count as changed only because they got another title.
  const onlyRenamedSlidesRef = useRef(new Set<string>());
  const [discardCount, setEditorRevision] = useState(0);
  // A course that was read again needs a new editor, without the old undo steps.
  const editorRevision = discardCount + useSelector(courseRevision);

  const lessonSlides = useMemo(() => {
    //defensive
    if (
      !courseData ||
      !courseData.blocks ||
      currentBlockIndex > courseData.blocks.length - 1
    ) {
      if (
        courseData &&
        courseData.blocks &&
        currentBlockIndex > courseData.blocks.length - 1
      ) {
        dispatch(updateBlockIndex(0));
      }
      return [];
    }
    if (courseData && currentAuIndex >= 0 && currentBlockIndex >= 0) {
      const currentBlock = courseData.blocks[currentBlockIndex];
      if (!currentBlock || !currentBlock.aus || currentBlock.aus.length === 0) {
        return [];
      }

      const normAuIndex = Math.min(currentBlock.aus.length - 1, currentAuIndex);
      if (normAuIndex !== currentAuIndex) {
        dispatch(updateAuIndex(normAuIndex));
      }

      const currentAu = currentBlock.aus[normAuIndex];
      if (!currentAu || !currentAu.slides || currentAu.slides.length === 0) {
        return [];
      }

      const normSlideIndex = Math.min(
        currentAu.slides.length - 1,
        currentSlideIndex,
      );
      if (normSlideIndex !== currentSlideIndex) {
        dispatch(navigateSlide(normSlideIndex));
      }

      const currentSlide = currentAu.slides[normSlideIndex];
      if (!currentSlide) {
        return [];
      }

      const content = currentSlide.content as string;
      dispatch(updateDisplayText(content));
      return currentAu.slides;
    }

    return [];
  }, [
    courseData,
    currentAuIndex,
    currentBlockIndex,
    currentSlideIndex,
    dispatch,
  ]);

  const onAddEditor = useCallback((ref: SlideEditorRef) => {
    editorRef.current = ref;
  }, []);

  const onRemoveEditor = useCallback(() => {
    editorRef.current = null;
  }, []);

  const getMarkdownData = useCallback(() => {
    // Until its load has finished, the editor holds the text of another slide.
    if (editorRef.current?.isOpenSlideLoaded?.() === false) return undefined;
    return editorRef.current?.current?.getMarkdown();
  }, []);

  const hasEditorCrashed = useCallback(
    () => editorRef.current !== null && editorRef.current.current === null,
    [],
  );

  useEffect(
    () =>
      registerUnsavedText({
        isUnsaved: () => {
          // An edit counts at once, although its mark follows a moment later.
          editorRef.current?.markPendingEdit?.();
          return isDisplayDirty(store.getState());
        },
        texts: () => unsavedSlides(store.getState(), getMarkdownData()),
      }),
    [getMarkdownData, store],
  );

  const onDeleteLesson = (lessonIndex: number, openedFor?: BlockPlace) => {
    debugLog('onDeleteLesson', lessonIndex);

    // The index only counts in the block that the question was asked for.
    if (
      openedFor &&
      (openedFor.blockIndex !== currentBlockIndex ||
        !isBlockInPlace(store.getState(), openedFor))
    ) {
      dispatch(
        setModal({
          type: warningModalId,
          id: '',
          name: '',
          meta: {
            message: deleteLessonBlockChangedMessage,
            title: 'Error Deleting Lesson',
          },
        }),
      );
      return;
    }

    if (
      !courseData ||
      !courseData.blocks ||
      !courseData.blocks[currentBlockIndex]
    ) {
      debugLogError('Course data not available for lesson deletion');
      return;
    }

    const block = courseData.blocks[currentBlockIndex];
    if (!block || !block.aus) {
      debugLogError('Block or aus not available for lesson deletion');
      return;
    }

    const au = block.aus[lessonIndex];
    if (!au) {
      debugLogError('AU not found at lesson index');
      return;
    }

    const lessonCount = block.aus.length;
    if (lessonCount <= 1) {
      dispatch(
        setModal({
          type: warningModalId,
          id: '',
          name: '',
          meta: {
            message: 'You MUST have at least one lesson in your course.',
            title: 'Error Deleting Lesson',
          },
        }),
      );
      return;
    }

    // The open slide is stored first unless it is removed with its lesson.
    if (lessonIndex !== currentAuIndex && !onSaveSlide()) return;

    dispatch(
      addCourseOperation({
        filepath: au.dirPath,
        operation: Operation.Delete,
      }),
    );

    dispatch(
      removeCourseAu({
        blockIndex: currentBlockIndex,
        lessonIndex: lessonIndex,
      }),
    );
    dispatch(updateDirtyDisplay({ reason: 'delete lesson' }));
  };

  const onDeleteSlide = (lessonIndex: number, slideIndex: number) => {
    // Deleting the open slide needs no valid text, so only another slide has
    // the open one stored first.
    const isOpenSlide =
      lessonIndex === currentAuIndex && slideIndex === currentSlideIndex;
    if (!isOpenSlide && !onSaveSlide(true)) return;
    const currentSlideMarkdown = isOpenSlide ? getMarkdownData() : undefined;
    // An edit of the deleted slide must not count as one of the next slide.
    if (isOpenSlide) editorRef.current?.cancelPendingEdit?.();
    dispatch(deleteSlide({ lessonIndex, slideIndex, currentSlideMarkdown }));
  };

  const onChangeCourseName = async (newName: string) => {
    if (!newName) {
      return;
    }

    // The rename itself says that a field has a change that is not saved.
    await handleRenameCourse(newName, () => onSaveSlide(true));
  };

  const onChangeLessonMoveOn = (
    moveOnCriteria: LessonRule | undefined,
    element: ILessonNode,
    slideDwellSeconds?: number,
  ) => {
    if (element.lesson === undefined) {
      return;
    }
    const lessonIndex = element.lesson;

    const au: CourseAU = {
      ...courseData.blocks[currentBlockIndex].aus[lessonIndex],
      ...(slideDwellSeconds !== undefined && { slideDwellSeconds }),
    };
    if (moveOnCriteria !== undefined) {
      delete au.moveOn;
      if (moveOnCriteria === defaultMoveOn) delete au.moveOnCriteria;
      else au.moveOnCriteria = moveOnCriteria;
    }

    dispatch(
      updateCourseAuData({
        au,
        blockIndex: currentBlockIndex,
        lessonIndex,
      }),
    );
    dispatch(updateDirtyDisplay({ reason: 'change lesson move on criteria' }));
  };

  const onChangeCourseTheme = (theme: Rc5Theme) => {
    dispatch(updateCourseData({ ...courseData, courseTheme: theme }));
    dispatch(updateDirtyDisplay({ reason: 'change course theme settings' }));
  };

  const onChangeLessonName = (newName: string, element: ILessonNode) => {
    if (element.lesson === undefined) {
      return;
    }
    const lessonIndex = element.lesson;

    if (
      !courseData ||
      !courseData.blocks ||
      !courseData.blocks[currentBlockIndex] ||
      !courseData.blocks[currentBlockIndex].aus ||
      !courseData.blocks[currentBlockIndex].aus[lessonIndex]
    ) {
      debugLogError('Course data or AU not available for lesson name change');
      return;
    }

    // The rendered course can be older than the text that was just stored.
    const editor = store.getState().courseBuilder;
    const { dirPath } =
      editor.courseData.blocks[currentBlockIndex].aus[lessonIndex];
    // A save that is running writes the lesson with the name it had before.
    const isNew =
      !isExclusiveWorkRunning() && !!editor.newLessons?.includes(dirPath);
    dispatch(
      updateCourseData(
        renameLesson(
          editor.courseData,
          currentBlockIndex,
          lessonIndex,
          newName,
          isNew,
        ),
      ),
    );
    dispatch(updateDirtyDisplay({ reason: 'change lesson name' }));
  };

  const onChangeSlideName = (newName: string, element: ILessonNode) => {
    if (element.lesson === undefined || element.slide === undefined) {
      return;
    }

    if (
      !courseData ||
      !courseData.blocks ||
      !courseData.blocks[currentBlockIndex] ||
      !courseData.blocks[currentBlockIndex].aus ||
      !courseData.blocks[currentBlockIndex].aus[element.lesson] ||
      !courseData.blocks[currentBlockIndex].aus[element.lesson].slides ||
      !courseData.blocks[currentBlockIndex].aus[element.lesson].slides[
        element.slide
      ]
    ) {
      debugLogError('Course data or slide not available for slide name change');
      return;
    }

    const slide = {
      ...courseData.blocks[currentBlockIndex].aus[element.lesson].slides[
        element.slide
      ],
      slideTitle: newName,
    };
    if (!store.getState().courseBuilder.courseOperations[slide.filepath]) {
      onlyRenamedSlidesRef.current.add(slide.filepath);
    }

    dispatch(
      updateCourseSlideData({
        blockIndex: currentBlockIndex,
        lessonIndex: element.lesson,
        slide,
        slideIndex: element.slide,
      }),
    );
    dispatch(updateDirtyDisplay({ reason: 'change slide name' }));
  };

  const onDiscardLessonChanges = async (canClose = false) => {
    // Opening the saved course also drops the pending operations.
    await handleDiscardChanges(canClose);
    // The editor reloads a slide only when its stored text changes, and a
    // discarded edit was never stored, so a new editor shows the saved text. The
    // old one goes at once, or its fields would still count as unsaved.
    flushSync(() => setEditorRevision((value) => value + 1));
  };

  /**
   * Shows why the slide text cannot be stored. Before the author leaves a
   * slide, the warning also offers to discard the unsaved course changes,
   * which is the other way to leave the slide besides correcting it.
   */
  const warnInvalidFrontmatter = (
    validationResult: ReturnType<typeof validateYamlFrontmatter>,
  ) => {
    const location = validationResult.lineNumber
      ? ` at line ${validationResult.lineNumber}`
      : '';
    const reason = `The action was stopped because the slide has invalid YAML frontmatter${location}. Correct the YAML, or discard all unsaved course changes.`;
    const errorMsg = `${reason}\n\n${validationResult.details}`;

    console.error('YAML validation error:', validationResult);

    dispatch(
      setModal({
        type: warningModalId,
        id: null,
        name: null,
        meta: {
          title: 'Invalid YAML Frontmatter',
          message: errorMsg,
          canDiscardCourse: true,
        },
      }),
    );
  };

  /**
   * Stores the text of the open slide in redux before the author leaves it.
   * @returns Whether the slide can be left, which is false while its text
   * cannot be stored. Changes lost in a crash stop the author only once,
   * because there is nothing left to correct.
   */
  const onSaveSlide = (staysOpen = false) =>
    storeOpenSlide() && (staysOpen || !askAboutUnsavedField());

  const storeOpenSlide = () => {
    if (editorRef.current?.isOpenSlideLoaded?.() !== false) {
      editorRef.current?.flushPendingFields?.();
    }
    // The author can leave or save right after typing. The mark must be there
    // before that, and must not follow once the save has cleared it.
    editorRef.current?.markPendingEdit?.();
    const slideContent = getMarkdownData();
    if (slideContent == null) {
      if (!editorRef.current?.takeLostEdit?.()) return true;
      dispatch(
        setModal({
          type: warningModalId,
          id: null,
          name: null,
          meta: {
            title: 'Changes Not Saved',
            message:
              'The slide editor crashed. All changes made to this slide since you last saved or left it are lost. To go on, repeat the action.',
          },
        }),
      );
      return false;
    }

    if (editorRef.current?.takeRefusedEdit?.()) {
      dispatch(
        setModal({
          type: warningModalId,
          id: null,
          name: null,
          meta: {
            title: 'Changes Not Saved',
            message: `The last changes to the slide "${lessonSlides[currentSlideIndex]?.slideTitle}" cannot be saved. Undo them to keep working on the slide. To go on without them, repeat the action.`,
          },
        }),
      );
      return false;
    }

    // A slide without a change stays out of the save. This also lets the author
    // leave a slide that was already invalid in its file without repairing it.
    if (slideContent === lessonSlides[currentSlideIndex]?.content) {
      editorRef.current?.noteStored?.(slideContent);
      return true;
    }

    const validationResult = validateYamlFrontmatter(slideContent);
    // The text of a lost project is never written, only downloaded, so there it
    // is kept as it was typed and does not stop the author.
    if (!validationResult.isValid && storageEnd !== 'lost') {
      warnInvalidFrontmatter(validationResult);
      return false;
    }

    markTextChanged();
    dispatch(
      saveSlideContent({
        position: currentSlideIndex,
        content: slideContent,
        skipShouldDirty: true,
      }),
    );
    return true;
  };

  const markTextChanged = () => {
    const slide = openSlide(store.getState());
    if (slide) onlyRenamedSlidesRef.current.delete(slide.filepath);
  };

  const getUnsavedPartMessage = () => {
    const slide = openSlide(store.getState());
    return slide && editorRef.current?.getUnwritablePart?.() === 'edit'
      ? `The last changes to the slide "${slide.slideTitle}" are not saved.`
      : undefined;
  };

  const getKeptSlideMessage = () => {
    const { courseBuilder } = store.getState();
    const slide = openSlide({ courseBuilder });
    if (!slide || editorRef.current?.getUnwritablePart?.() !== 'slide')
      return undefined;
    // Changes made in source mode are saved like those of any other slide.
    return courseBuilder.courseOperations[slide.filepath] &&
      !onlyRenamedSlidesRef.current.has(slide.filepath)
      ? undefined
      : `The slide "${slide.slideTitle}" was left as it was, because it cannot be edited in rich text.`;
  };

  const getUnsavedFieldMessage = (flush = false) => {
    if (flush && editorRef.current?.isOpenSlideLoaded?.() !== false) {
      editorRef.current?.flushPendingFields?.();
    }
    const fields = [...new Set(editorRef.current?.getUnsavedFields?.())];
    if (fields.length === 0) return undefined;
    if (fields.includes(undefined)) {
      return unsavedFieldMessage;
    }
    const names = fields.map((name) => `"${name}"`);
    const last = names.pop();
    return names.length === 0
      ? `The field ${last} has a change that is not saved.`
      : `The fields ${names.join(', ')} and ${last} have changes that are not saved.`;
  };

  const canLeaveFields = (leftFields?: string) =>
    !!leftFields && leftFields === getUnsavedFieldMessage();

  const askAboutUnsavedField = () => {
    const message = getUnsavedFieldMessage();
    if (!message) return false;
    dispatch(
      setModal({
        type: warningModalId,
        id: null,
        name: null,
        meta: {
          title: 'Changes Not Saved',
          message: `${message} Correct the text to keep it. To go on without it, discard it and repeat the action. Discarding it also clears the Undo steps of this slide.`,
          canDiscardFields: true,
        },
      }),
    );
    return true;
  };

  /** Stores the slide first, so that only the refused text is lost. */
  const discardUnsavedFields = () => {
    if (storeOpenSlide()) setEditorRevision((value) => value + 1);
  };

  /** The editor, while it holds the text of the open slide. */
  const getSlideEditor = () => {
    const slideEditor = editorRef.current;
    if (hasEditorCrashed()) return { refusal: editorCrashed };
    return slideEditor && slideEditor.isOpenSlideLoaded?.() !== false
      ? { slideEditor }
      : { refusal: noSlideOpen };
  };

  const settleSlideFields = async () => {
    const { slideEditor, refusal } = getSlideEditor();
    if (refusal) return refusal;
    return (await slideEditor.settleFields?.()) ?? noSlideOpen;
  };

  /** The editor of the open slide, while its text may change. */
  const getWritableEditor = () => {
    const { slideEditor, refusal } = getSlideEditor();
    if (refusal) return { refusal };
    if (storageEnd) return { refusal: projectNotWritable };
    try {
      assertCourseCanBeEdited();
    } catch (error) {
      if (!(error instanceof AuthorError)) throw error;
      const refusal = { status: 'refused', reason: error.message } as const;
      return { refusal };
    }
    if (isCourseLoading(store.getState())) {
      const reason = courseLoadingMessage;
      return { refusal: { status: 'refused', reason } as const };
    }
    return { slideEditor };
  };

  const replaceSlideText = async (
    text: string,
    isStored?: boolean,
  ): Promise<ReplaceResult> => {
    const { slideEditor, refusal } = getWritableEditor();
    if (refusal) return refusal;
    return (await slideEditor.replaceText?.(text, isStored)) ?? noSlideOpen;
  };

  const spellSlideText = (text: string) =>
    getSlideEditor().slideEditor?.spellText?.(text);

  const checkSlideText = (text: string): TextCheck => {
    const { slideEditor, refusal } = getWritableEditor();
    return refusal ?? slideEditor.checkText?.(text) ?? noSlideOpen;
  };

  /**
   * Whether the author typed text that a save of the stored course leaves out.
   * The text editor can spell a slide differently without an edit, so another
   * text alone does not count. An edit that the editor cannot write is not in
   * its text, but a save leaves it out as well.
   */
  const hasTypedText = () => {
    if (editorRef.current?.getUnwritablePart?.() === 'edit') return true;
    const text = getMarkdownData();
    return (
      text !== undefined &&
      editorRef.current?.hasEdit?.() === true &&
      text !== getOpenSlide(store.getState())?.content
    );
  };

  const onSaveCourseFile = async () => {
    // The rendered course can be older than the last save, which can have
    // given the course its id.
    const { courseData } = store.getState().courseBuilder;
    // A learning platform can take a course with another id for a new course,
    // so an id is never changed. Only a missing or empty one is replaced.
    return await syncCurrentCourseWithGit(
      courseData.courseId?.trim()
        ? courseData
        : { ...courseData, courseId: newCourseId('') },
      () => {
        // The course is saved now, without the change of a field that is gone.
        leaveOutClosedFields();
        return hasTypedText();
      },
    );
  };

  /** Says why another course cannot be opened, and offers to discard a field. */
  const warnCourseStaysOpen = (title: string, message: string) => {
    dispatch(
      setModal({
        type: warningModalId,
        id: null,
        name: null,
        meta: { title, message, canDiscardCourse: hasUnsavedFields() },
      }),
    );
  };

  //#region Message Bus
  /**
   * Message Bus for communicating between context and drawing canvas
   * @param {Message} message Sends message
   * @returns
   */
  const sendMessage = async (message: Message) => {
    switch (message.type) {
      case MessageType.remountLesson:
        dispatch(setIsLessonMounted(false));
        break;
      case MessageType.changeCourse:
        if (message.meta?.coursePath) {
          try {
            await handleLoadCourse(
              message.meta.coursePath,
              message.meta.slide,
              () => canLeaveFields(message.meta?.leftFields),
            );
          } catch (error) {
            console.error('Failed to open course', error);
            warnCourseStaysOpen(
              'Error Opening Course',
              error instanceof AuthorError
                ? error.message
                : courseNotReadMessage,
            );
          }
        }
        break;
      case MessageType.createCourse:
        // The form would only be refused at its end.
        if (hasUnsavedFields() && !canLeaveFields(message.meta?.leftFields)) {
          warnCourseStaysOpen('Create Course', unsavedFieldBlocksMessage);
          break;
        }
        dispatch(
          setModal({
            type: createCourseModalId,
            id: null,
            name: null,
            meta: {
              title: 'Create Course',
              courseRequest: message.meta?.courseRequest,
              leftFields: message.meta?.leftFields,
            },
          }),
        );
        break;
      case MessageType.downloadCourseZip:
        dispatch(
          setModal({
            type: downloadCmi5ZipModalId,
            id: null,
            name: null,
            meta: {
              title: 'Download Course Zip',
            },
          }),
        );
        break;
      case MessageType.testInPlayer:
        dispatch(
          setModal({
            type: testInPlayerModalId,
            id: null,
            name: null,
          }),
        );
        break;
      case MessageType.navigate:
        if (message?.meta?.meta?.destination) {
          dispatch(changeViewMode(message.meta.meta.destination));
        }

        break;
      case MessageType.saveCourse:
        if (isSavingCourse(store.getState())) return;
        dispatch(
          setModal({
            type: saveCourseFileModalId,
            id: null,
            name: null,
          }),
        );
    }
  };

  return (
    <RC5Context.Provider
      value={{
        isEnabled,
        editorRevision,
        lessonSlides,
        addEditor: onAddEditor,
        changeCourseName: onChangeCourseName,
        changeLessonMoveOn: onChangeLessonMoveOn,
        changeCourseTheme: onChangeCourseTheme,
        changeLessonName: onChangeLessonName,
        changeSlideName: onChangeSlideName,
        deleteLesson: onDeleteLesson,
        deleteSlide: onDeleteSlide,
        discardLessonChanges: onDiscardLessonChanges,
        removeEditor: onRemoveEditor,
        courseStart,
        setCourseStart,
        pendingLesson,
        setPendingLesson,
        saveCourseFile: onSaveCourseFile,
        saveSlide: onSaveSlide,
        getMarkdownData,
        settleSlideFields,
        replaceSlideText,
        checkSlideText,
        spellSlideText,
        getUnsavedPartMessage,
        getKeptSlideMessage,
        getUnsavedFieldMessage,
        canLeaveFields,
        askAboutUnsavedField,
        discardUnsavedFields,
        hasEditorCrashed,
        sendMessage,
      }}
    >
      {children}
    </RC5Context.Provider>
  );
};

export interface CourseStart {
  id: string;
  lesson: string;
  request: string;
}
