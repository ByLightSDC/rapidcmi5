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
import { Message, MessageType } from '../dialogs/CourseBuilderTypes';
import { useDispatch, useSelector, useStore } from 'react-redux';

import { GitContext } from '../session/GitContext';
import { courseNotReadMessage } from '../session/constants';
import { AuthorError } from '../../services/course/authorError';
import { assertCourseCanBeEdited } from '../../services/course/exclusiveSave';
import { useAskBeforeUnload } from '../../services/storage/useAskBeforeUnload';
import { registerUnsavedText } from '../../services/storage/unsavedText';

import {
  createCourseModalId,
  downloadCmi5ZipModalId,
  saveCourseFileModalId,
  testInPlayerModalId,
  warningModalId,
} from '../dialogs/constants';
import type { ILessonNode } from './lessonNode';
import { getOpenSlide, unsavedSlides } from './unsavedSlides';
import {
  MoveOnCriteriaEnum,
  Operation,
  CourseAU,
  Rc5Theme,
  CourseData,
  SlideType,
} from '@rapid-cmi5/cmi5-build-common';
import {
  debugLog,
  debugLogError,
  setModal,
  type UnwritablePart,
  validateYamlFrontmatter,
} from '@rapid-cmi5/ui';
import {
  currentSlideNum,
  courseDataCache,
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
} from '../store/courseBuilderReducer';
import type { RootState } from '../store/store';

interface tProviderProps {
  isEnabled?: boolean;
  children?: React.ReactNode;
}

/** The slide editor. Its methods are null while it has crashed. */
export interface SlideEditorRef extends RefObject<MDXEditorMethods> {
  /** Writes waiting block edits into the open slide before it is saved. */
  flushPendingFields?: () => void;
  /** Tells whether an open field has a change that the slide does not hold. */
  hasUnsavedField?: () => boolean;
  /** Marks the course as unsaved now if an edit is still waiting for that. */
  markPendingEdit?: () => void;
  /** Forgets an edit that is still waiting, because its slide is deleted. */
  cancelPendingEdit?: () => void;
  /** Whether the author changed the slide since it was opened or stored. */
  hasEdit?: () => boolean;
  /** Tells once that the editor crashed with changes that were not stored. */
  takeLostEdit?: () => boolean;
  /** Tells whether the text in the editor is the text of the open slide. */
  isOpenSlideLoaded?: () => boolean;
  /** Tells what of the open slide the editor cannot write as Markdown. */
  getUnwritablePart?: () => UnwritablePart;
  /** Tells once that the editor cannot write the last changes to the slide. */
  takeRefusedEdit?: () => boolean;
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
    moveOn: MoveOnCriteriaEnum,
    element: ILessonNode,
    slideDwellSeconds?: number,
  ) => void;
  changeLessonName: (newName: string, element: ILessonNode) => void;
  changeSlideName: (newName: string, element: ILessonNode) => void;
  changeCourseTheme: (theme: Rc5Theme) => void;
  deleteLesson: (lessonIndex: number) => void;
  deleteSlide: (lessonIndex: number, slideIndex: number) => void;
  /** Closes a course that cannot be shown only if the author agreed to that. */
  discardLessonChanges: (canClose?: boolean) => Promise<void>;
  saveCourseFile: () => Promise<string[]>;
  saveSlide: () => boolean;
  saveMarkdownToCurrentSlide: (markdown: string) => boolean;
  getMarkdownData: () => string | undefined;
  /** Says which part of the open slide a save leaves out, if there is one. */
  getUnsavedPartMessage: () => string | undefined;
  /** Tells whether leaving the open slide would lose the text of a field. */
  hasUnsavedField: () => boolean;
  hasEditorCrashed: () => boolean;
  sendMessage: (message: Message) => void;
}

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
  changeLessonMoveOn: (moveOn: MoveOnCriteriaEnum, element: ILessonNode) => {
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
  deleteLesson: (lessonIndex: number) => {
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
  saveMarkdownToCurrentSlide: (markdown: string) => false,
  getMarkdownData: () => {
    return undefined;
  },
  getUnsavedPartMessage: () => undefined,
  hasUnsavedField: () => false,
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
  useAskBeforeUnload(useSelector(isDisplayDirty));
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

  const onDeleteLesson = (lessonIndex: number) => {
    debugLog('onDeleteLesson', lessonIndex);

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

    const currentAu = block.aus[currentAuIndex];
    if (!currentAu) {
      debugLogError('Current AU not found');
      return;
    }
    // Removing a lesson can reload the open slide, so its text is stored
    // first unless the open slide is removed with its lesson.
    if (lessonIndex !== currentAuIndex && !onSaveSlide()) return;

    dispatch(
      addCourseOperation({
        filepath: au.dirPath,
        operation: Operation.Delete,
      }),
    );

    const newLessonIndex = block.aus.findIndex(
      (lesson) => lesson.dirPath === currentAu.dirPath,
    );

    dispatch(updateAuIndex(newLessonIndex));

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
    if (!isOpenSlide && !onSaveSlide()) return;
    const currentSlideMarkdown = isOpenSlide ? getMarkdownData() : undefined;
    // An edit of the deleted slide must not count as one of the next slide.
    if (isOpenSlide) editorRef.current?.cancelPendingEdit?.();
    dispatch(deleteSlide({ lessonIndex, slideIndex, currentSlideMarkdown }));
  };

  const onChangeCourseName = async (newName: string) => {
    if (!newName) {
      return;
    }

    await handleRenameCourse(newName);
  };

  const onChangeLessonMoveOn = (
    moveOnCriteria: MoveOnCriteriaEnum,
    element: ILessonNode,
    slideDwellSeconds?: number,
  ) => {
    if (element.id === undefined) {
      return;
    }
    const lessonIndex = element.id as number;

    const au: CourseAU = {
      ...courseData.blocks[currentBlockIndex].aus[lessonIndex],
      moveOnCriteria: moveOnCriteria,
      ...(slideDwellSeconds !== undefined && { slideDwellSeconds }),
    };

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
    if (element.id === undefined) {
      return;
    }
    const lessonIndex = element.id as number;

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

    const au: CourseAU = {
      ...courseData.blocks[currentBlockIndex].aus[lessonIndex],
      auName: newName,
    };

    dispatch(
      updateCourseAuData({
        au,
        blockIndex: currentBlockIndex,
        lessonIndex,
      }),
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
    // discarded edit was never stored, so a new editor shows the saved text.
    setEditorRevision((value) => value + 1);
  };

  /**
   * Shows why the slide text cannot be stored. Before the author leaves a
   * slide, the warning also offers to discard the unsaved course changes,
   * which is the other way to leave the slide besides correcting it.
   */
  const warnInvalidFrontmatter = (
    validationResult: ReturnType<typeof validateYamlFrontmatter>,
    canDiscardCourse: boolean,
  ) => {
    const location = validationResult.lineNumber
      ? ` at line ${validationResult.lineNumber}`
      : '';
    const reason = canDiscardCourse
      ? `The action was stopped because the slide has invalid YAML frontmatter${location}. Correct the YAML, or discard all unsaved course changes.`
      : `Cannot save slide: Invalid YAML frontmatter${location}`;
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
          canDiscardCourse,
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
  const onSaveSlide = () => {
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
    if (slideContent === lessonSlides[currentSlideIndex]?.content) return true;

    const validationResult = validateYamlFrontmatter(slideContent);
    // The text of a lost project is never written, only downloaded, so there it
    // is kept as it was typed and does not stop the author.
    if (!validationResult.isValid && storageEnd !== 'lost') {
      warnInvalidFrontmatter(validationResult, true);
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
    const { courseBuilder } = store.getState();
    const slide = openSlide({ courseBuilder });
    const part = editorRef.current?.getUnwritablePart?.();
    if (!slide || !part) return undefined;
    if (part === 'edit') {
      return `The last changes to the slide "${slide.slideTitle}" are not saved.`;
    }
    // Changes made in source mode are saved like those of any other slide.
    return courseBuilder.courseOperations[slide.filepath] &&
      !onlyRenamedSlidesRef.current.has(slide.filepath)
      ? undefined
      : `The slide "${slide.slideTitle}" was left as it was, because it cannot be edited in rich text.`;
  };

  const saveMarkdownToCurrentSlide = (markdown: string) => {
    assertCourseCanBeEdited();
    const validationResult = validateYamlFrontmatter(markdown);

    if (!validationResult.isValid) {
      warnInvalidFrontmatter(validationResult, false);
      return false;
    }

    // A text that the slide already has is nothing to save.
    if (markdown === openSlide(store.getState())?.content) return true;

    markTextChanged();
    dispatch(
      saveSlideContent({
        position: currentSlideIndex,
        content: markdown,
        skipShouldDirty: true,
      }),
    );
    dispatch(updateDisplayText(markdown));
    // The text editor reports only what the author types, not a text it is given.
    dispatch(updateDirtyDisplay({ reason: 'slide updated by the assistant' }));
    return true;
  };

  const containsUuid = (str: string): boolean => {
    const lastSegment = str.split('/').pop() ?? '';

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    return uuidRegex.test(lastSegment);
  };

  /**
   * Whether the author typed text that a save of the stored course leaves out.
   * The text editor can spell a slide differently without an edit, so another
   * text alone does not count.
   */
  const hasTypedText = () => {
    const text = getMarkdownData();
    return (
      text !== undefined &&
      editorRef.current?.hasEdit?.() === true &&
      text !== getOpenSlide(store.getState())?.content
    );
  };

  const onSaveCourseFile = async () => {
    // correct old courses without uuid
    const newCourseData: CourseData = {
      ...courseData,
    };
    if (!containsUuid(courseData.courseId)) {
      newCourseData.courseId = `${courseData.courseId ?? ''}/${crypto.randomUUID()}`;
    }

    return await syncCurrentCourseWithGit(newCourseData, hasTypedText);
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
            await handleLoadCourse(message.meta.coursePath);
          } catch (error) {
            console.error('Failed to open course', error);
            dispatch(
              setModal({
                type: warningModalId,
                id: null,
                name: null,
                meta: {
                  title: 'Error Opening Course',
                  message:
                    error instanceof AuthorError
                      ? error.message
                      : courseNotReadMessage,
                },
              }),
            );
          }
        }
        break;
      case MessageType.createCourse:
        dispatch(
          setModal({
            type: createCourseModalId,
            id: null,
            name: null,
            meta: {
              title: 'Create Course',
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
        dispatch(
          setModal({
            type: saveCourseFileModalId,
            id: null,
            name: null,
            meta: {
              title: 'Save Course?',
              message: '',
            },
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
        saveCourseFile: onSaveCourseFile,
        saveSlide: onSaveSlide,
        saveMarkdownToCurrentSlide,
        getMarkdownData,
        getUnsavedPartMessage,
        hasUnsavedField: () => editorRef.current?.hasUnsavedField?.() ?? false,
        hasEditorCrashed,
        sendMessage,
      }}
    >
      {children}
    </RC5Context.Provider>
  );
};
