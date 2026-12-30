import './RC5VisualEditor.css';
import { SlidePage, sourceFooterPlugin } from './SlidePage';
import '../plugins/animation/styles/animationIndicators.css';

import {
  defaultSvgIcons,
  MDXEditor,
  MDXEditorMethods,
  toolbarPlugin,
  listsPlugin,
  linkPlugin,
  thematicBreakPlugin,
  codeBlockPlugin,
  directivesPlugin,
  frontmatterPlugin,
  quotePlugin,
  RealmPlugin,
} from '@mdxeditor/editor';

import { history } from '@codemirror/commands';
import { autocompletion } from '@codemirror/autocomplete';

import '@mdxeditor/editor/style.css';

import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';

import { Box, Typography, useTheme } from '@mui/material';

import {
  AdmonitionDirectiveDescriptor,
  debugLogError,
  YoutubeDirectiveDescriptor,
  codeMirrorPlugin,
  headingsPlugin,
  footnotePlugin,
  FootnoteDefinitionDescriptor,
  FootnoteReferenceDescriptor,
  MathCodeBlockDescriptor,
  MathDescriptor,
  mathPlugin,
  languageList,
  CodeMirrorEditor,
  htmlPlugin,
  listFormattingPlugin,
  diffSourcePlugin,
  frontmatterCheckPlugin,
  debugLog,
  FxDirectiveDescriptor,
  AnimDirectiveDescriptor,
  InlineAnimDirectiveDescriptor,
  animationDirectivePlugin,
  keepBlockPlugin,
  slideHistoryPlugin,
  rc5TablePlugin,
  TabsDirectiveDescriptor,
  TabContentDirectiveDescriptor,
  AccordionDirectiveDescriptor,
  AccordionContentDirectiveDescriptor,
  ImageLabelDirectiveDescriptor,
  GridContainerDirectiveDescriptor,
  GridCellDirectiveDescriptor,
  ImageTextDirectiveDescriptor,
  generateLessonThemeStyleTag,
  StepsDirectiveDescriptor,
  StepContentDirectiveDescriptor,
  QuotesContainerDirectiveDescriptor,
  QuotesContentDirectiveDescriptor,
  StatementsContainerDirectiveDescriptor,
  StatementDirectiveDescriptor,
  FieldEditContext,
  OpenDialogsContext,
  useToaster,
  withLineFeeds,
  WriteCheck,
  writeCheckPlugin,
} from '@rapid-cmi5/ui';

import {
  animationPlugin,
  AnimationConfig,
  parseAnimationsFromFrontmatter,
  injectAnimationsIntoFrontmatter,
  writeOutFrontmatter,
  areAnimationsEqual,
  differsOnlyInTargetKeys,
} from '../plugins/animation';
import {
  PendingSlideEdit,
  useDebouncedDirtyFlag,
} from './useDebouncedDirtyFlag';

import { imagePlugin } from '../plugins/image';
import { videoPlugin } from '../plugins/video';
import { audioPlugin } from '../plugins/audio';
import { EditableMermaidCodeBlockDescriptor } from '../plugins/mermaid';
import { RC5LinkDialog } from '../plugins/link/RC5LinkDialog';

import {
  currentSlideNum,
  currentAuPath,
  displayData,
  updateDirtyDisplay,
  updateScenario,
  updateTeamScenario,
  courseDataCache,
  courseHiddenMessage,
  isCourseLoading,
  markSlideEdited,
  openSlide,
  openSlideMark,
  openSlidePath,
  teamScenario,
} from '../../../state/store/courseBuilderReducer';
import type { RootState } from '../../../state/store/store';
import { currentRepoAccessObjectSel } from '../../../state/store/repoManagerReducer';

import {
  type AssetUploadHandler,
  useAssetUploadHandlers,
} from '../../../state/course/useUploadFile';
import { GitContext } from '../../../state/session/GitContext';

import { directiveLinter } from './code/codeMirrorUtils';

import { ActivityDirectiveDescriptor } from './directives/ActivityDirectiveDescriptor';
import { LayoutBoxDirectiveDescriptor } from './directives/layout-box/LayoutBoxDirectiveDescriptor';

import { ChevronDown } from 'lucide-react';
import { CoursePresentationProvider, editorBar } from '@rapid-cmi5/ui';
import { CourseLoadingStatus, CourseReadLock } from './CourseReadLock';

import {
  RC5Context,
  type SlideEditorRef,
} from '../../../state/course/RC5Context';
import { RapidCmi5Toolbar, SlideFields } from '../toolbar/RapidCmi5Toolbar';
import { ErrorBoundary } from './ErrorBoundary';
import { linkDialogPlugin } from '../plugins/link-dialog';
import { draggableBlockPlugin } from '../plugins/draggable-block';
import { propertiesPlugin } from '../plugins/properties/Properties';
import { gutterClickPlugin } from '../plugins/gutter-click/GutterClickPlugin';
import { slideFocusPlugin } from '../plugins/slide-focus/slideFocusPlugin';
import { slideUndoPlugin } from '../plugins/slide-undo/slideUndoPlugin';
import { blockTabPlugin } from '../plugins/slide-focus/blockTabPlugin';
import { isSlideAddress, ScenarioContent } from '@rapid-cmi5/cmi5-build-common';

/** The editor has crashed or is not there yet. */
const notReady = {
  status: 'refused',
  reason: 'The slide editor is not ready.',
} as const;

const getFrontmatter = (markdown: string) =>
  /^---\s*\n([\s\S]*?)\n---/.exec(markdown)?.[1] ?? '';

/** Every edit of an author begins with one of these events. */
const authorEvents = [
  'pointerdown',
  'click',
  'keydown',
  'beforeinput',
  'input',
  'change',
  'paste',
  'cut',
  'drop',
];

/** The team scenario that a slide needs, which its block fills in later. */
const teamScenarioOf = (text: string): ScenarioContent | undefined =>
  text.indexOf(':consoles') > 0
    ? { uuid: 'unknown', name: 'unknown' }
    : undefined;

/**
 * The editor of the open slide. It only exists while a course is open, because
 * its effects register the text editor and expect it to be there. Without that
 * registration a save does not see the text of the slide.
 */
function SlideEditor() {
  const ref = React.useRef<MDXEditorMethods>(null);
  const slideFieldsRef = useRef<SlideFields>(null);
  const dispatch = useDispatch();
  const { addEditor, removeEditor } = useContext(RC5Context);

  const currentSlideIndex = useSelector(currentSlideNum);
  const muiTheme = useTheme();
  const themeMode = muiTheme.palette.mode;

  const [mdxTheme, setMdxTheme] = useState(
    `${themeMode}-theme ${themeMode}-editor nested-editable-${themeMode}`,
  );
  const content = useSelector(displayData); //CAREFUL here, retrieving from context causes inf rendering loop
  const currentAuPathSel = useSelector(currentAuPath);
  const currentRepoAccessObject = useSelector(currentRepoAccessObjectSel);
  const { handleBlobImageFile, isFsLoaded, currentCourse } =
    useContext(GitContext);
  const courseData = useSelector(courseDataCache);
  const isLoading = useSelector(isCourseLoading);
  const needsFocusRef = useRef(false);

  const editorContainerRef = React.useRef<HTMLDivElement>(null);
  const isEditing = true;

  const currentCourseTheme = useMemo(() => {
    return courseData?.courseTheme;
  }, [courseData]);

  const themeClass = useRef(
    `lesson-theme-${Math.random().toString(36).slice(2, 9)}`,
  ).current;
  //WARNING NOT SURE WHY THIS WORKS-------------------------------------------------------

  const {
    pendingEdit,
    schedule: scheduleDirtyFlag,
    flush: markPendingEdit,
    cancel: cancelPendingEdit,
  } = useDebouncedDirtyFlag();
  const hasCrashedRef = useRef(false);
  const storedTextRef = useRef(content);
  // The text of the last edit since the open slide was loaded or stored.
  const editedTextRef = useRef<string | null>(null);
  // The text that the editor gave when the author first acted on the open
  // slide. The editor can change a text by itself after the load, and nothing
  // counts as an edit before the author acts, which null stands for.
  const shownTextRef = useRef<string | null>(null);
  const lastFrontmatterRef = useRef<string | null>(null);
  // A replaced text does not pass through the load of a slide.
  const hasReplacedTextRef = useRef(false);
  // Whether the text of the open slide had a scenario before the last change.
  const hadScenarioRef = useRef(false);
  // A block can still show the text from before an Undo on the slide.
  const hasUndoneRef = useRef(false);

  const store = useStore<RootState>();
  const slideTitle = useSelector(openSlide)?.slideTitle ?? '';
  // The slide index and the text change one after the other, so a slide counts
  // as shown only once the text for the editor is its own.
  const slideMark = useSelector(openSlideMark);
  const shownSlideMark = useSelector((state: RootState) => {
    const slide = openSlide(state);
    return slide && slide.content === displayData(state)
      ? openSlideMark(state)
      : undefined;
  });
  const isTextLoadedRef = useRef(false);
  // Set at the load of a slide. It tells whose text the editor holds.
  const loadedSlideMarkRef = useRef<number | undefined>(undefined);

  const writeCheckRef = useRef<WriteCheck | null>(null);
  const hasWarnedOfEditRef = useRef(false);

  // Store animations per slide (keyed by slide index)
  const slideAnimationsRef = useRef<Map<number, AnimationConfig[]>>(new Map());
  // Save callbacks need immediate reads, while the plugin needs a snapshot on change.
  const [pluginAnimations, setPluginAnimations] = useState(
    () => new Map<number, AnimationConfig[]>(),
  );
  const initialAnimationsForSlide = useMemo(
    () => pluginAnimations.get(currentSlideIndex) ?? [],
    [currentSlideIndex, pluginAnimations],
  );

  const onReplacedRef = useRef<() => void>(() => undefined);
  const displayToaster = useToaster();
  const openDialogsRef = useRef(0);

  const noteAuthorAction = useCallback(() => {
    shownTextRef.current ??= ref.current?.getMarkdown() ?? null;
  }, []);

  // Forms and menus open outside the editor, so the whole window is watched.
  // These listeners run first, before the action can change the text.
  useEffect(() => {
    for (const name of authorEvents) {
      window.addEventListener(name, noteAuthorAction, true);
    }
    return () => {
      for (const name of authorEvents) {
        window.removeEventListener(name, noteAuthorAction, true);
      }
    };
  }, [noteAuthorAction]);

  /** Returns the text of the file when only its line ends are different. */
  const findStoredText = useCallback((text: string) => {
    const storedText = storedTextRef.current;
    return typeof storedText === 'string' &&
      withLineFeeds(storedText) === withLineFeeds(text)
      ? storedText
      : undefined;
  }, []);

  /** Returns what a save after an edit writes for the text of the editor. */
  const getEditedText = useCallback(
    (baseMarkdown: string) => {
      // The source view changes the line ends of a text without an edit.
      const restoredText =
        writeCheckRef.current?.getStoredText() ?? findStoredText(baseMarkdown);
      // The text of a slide that cannot be edited stays as it is.
      if (writeCheckRef.current?.getUnwritablePart() === 'slide') {
        return restoredText ?? baseMarkdown;
      }
      const cachedAnims =
        slideAnimationsRef.current.get(currentSlideIndex) || [];

      // IMPORTANT: If the user modified animations in source mode (or otherwise),
      // the markdown frontmatter is the source of truth. Do NOT resurrect stale
      // in-memory animations by injecting the cache over the markdown.
      const parsedFromMarkdown = parseAnimationsFromFrontmatter(baseMarkdown);
      const animsToPersist = areAnimationsEqual(cachedAnims, parsedFromMarkdown)
        ? cachedAnims
        : parsedFromMarkdown;

      if (!areAnimationsEqual(cachedAnims, animsToPersist)) {
        slideAnimationsRef.current.set(currentSlideIndex, animsToPersist);
      }
      if (restoredText !== undefined) return restoredText;

      debugLog(
        `Injecting animations into markdown for slide ${currentSlideIndex}:`,
        animsToPersist,
      );
      return injectAnimationsIntoFrontmatter(baseMarkdown, animsToPersist);
    },
    [currentSlideIndex, findStoredText],
  );

  /** Keeps the scenario of a block, and changes only whether there is one. */
  const followTeamScenario = useCallback(
    (text: string) => {
      const scenario = teamScenarioOf(text);
      if (!scenario !== !teamScenario(store.getState())) {
        dispatch(updateTeamScenario({ scenario }));
      }
    },
    [dispatch, store],
  );

  const getMarkdownCb = useCallback(() => ref.current?.getMarkdown() || '', []);

  const setMarkdownCb = useCallback((markdown: string) => {
    ref.current?.setMarkdown(markdown);
  }, []);

  const onAnimationsChangeCb = useCallback(
    (animations: AnimationConfig[]) => {
      const currentAnims =
        slideAnimationsRef.current.get(currentSlideIndex) || [];

      debugLog(
        `🔔 onAnimationsChange triggered for slide ${currentSlideIndex}`,
        { prevCount: currentAnims.length, nextCount: animations.length },
        undefined,
        'plugin',
      );

      // ALWAYS update the ref (needed for save to work correctly)
      const oldAnimations =
        slideAnimationsRef.current.get(currentSlideIndex) || [];
      slideAnimationsRef.current.set(currentSlideIndex, animations);

      // Check if animations actually changed (deep comparison of relevant fields)
      const hasActuallyChanged = !areAnimationsEqual(oldAnimations, animations);

      if (!hasActuallyChanged) {
        debugLog(
          '⏭️  Animations unchanged (same content), skipping dirty flag',
        );
        // Note: AnimationResolver will update indicators after key resolution
        return; // Don't rebuild plugins or mark as dirty if nothing changed
      }

      setPluginAnimations(new Map(slideAnimationsRef.current));

      debugLog('✅ Animations have changed, marking as dirty');

      // Update editor frontmatter in real-time to reflect animation changes
      if (ref.current) {
        try {
          const currentMarkdown = ref.current.getMarkdown();
          const updatedMarkdown = injectAnimationsIntoFrontmatter(
            currentMarkdown,
            animations,
          );

          // Only update if the markdown actually changed (to avoid unnecessary re-renders)
          if (currentMarkdown !== updatedMarkdown) {
            debugLog('📝 Updating editor frontmatter with new animations');
            ref.current.setMarkdown(updatedMarkdown);
            // The editor does not report this change, so the next one it reports,
            // such as an undo, has to renew the list whatever it was before.
            lastFrontmatterRef.current = null;
            editedTextRef.current = updatedMarkdown;
          }
        } catch (error) {
          console.error('❌ Error updating editor frontmatter:', error);
        }
      }

      // Mark slide as dirty (enables save button)
      debugLog('💾 Setting dirty flag: animation changed');
      dispatch(updateDirtyDisplay({ reason: 'animation changed' }));
      // A setting of an animation is not in the text that the editor watches.
      // The editor can also report animations by itself while a slide loads.
      const slidePath = openSlidePath(store.getState());
      if (shownTextRef.current !== null && slidePath) {
        dispatch(markSlideEdited(slidePath));
      }

      // Note: AnimationResolver will update indicators after key resolution

      debugLog(
        `Animations changed for slide ${currentSlideIndex}:`,
        animations,
      );
    },
    [currentSlideIndex, dispatch, store],
  );

  const uploadHandlers = useAssetUploadHandlers();
  const {
    image: imageUploadHandler,
    video: videoUploadHandler,
    audio: audioUploadHandler,
  } = useMemo(() => {
    // The author can open another slide during an upload, and the file is then
    // put into that slide without a new action of the author.
    const noteUpload =
      (upload: AssetUploadHandler): AssetUploadHandler =>
      async (file) => {
        const path = await upload(file);
        noteAuthorAction();
        return path;
      };
    return {
      image: noteUpload(uploadHandlers.image),
      video: noteUpload(uploadHandlers.video),
      audio: noteUpload(uploadHandlers.audio),
    };
  }, [noteAuthorAction, uploadHandlers]);

  // Preview handlers convert GitFS paths to blob URLs for browser display
  const imagePreviewHandler = useCallback(
    async (imageSrc: string) => {
      if (!isFsLoaded || !currentRepoAccessObject) {
        debugLogError('Cant return image');
        debugLog('isFsLoaded', isFsLoaded);
        debugLog('currentRepoAccessObject', currentRepoAccessObject);
        return imageSrc;
      }

      if (!imageSrc.startsWith('./')) {
        debugLog('Cant return blob, check url', imageSrc);
        return imageSrc;
      }

      const fullPath = `${currentAuPathSel}/${imageSrc.slice(2)}`;

      const blob = await handleBlobImageFile(
        currentRepoAccessObject,
        fullPath,
        'image/*',
      );

      if (blob) {
        return URL.createObjectURL(blob);
      }
      debugLog('No blob found');
      return imageSrc;
    },
    [
      currentRepoAccessObject,
      currentAuPathSel,
      handleBlobImageFile,
      isFsLoaded,
    ],
  );

  const audioPreviewHandler = useCallback(
    async (audioSrc: string) => {
      if (!isFsLoaded || !currentRepoAccessObject) return audioSrc;

      if (!audioSrc.startsWith('./')) return audioSrc;

      const fullPath = `${currentAuPathSel}/${audioSrc.slice(2)}`;

      const blob = await handleBlobImageFile(
        currentRepoAccessObject,
        fullPath,
        'audio/mpeg',
      );

      if (blob) {
        return URL.createObjectURL(blob);
      }

      return audioSrc;
    },
    [
      currentRepoAccessObject,
      currentAuPathSel,
      handleBlobImageFile,
      isFsLoaded,
    ],
  );

  const videoPreviewHandler = useCallback(
    async (videoSrc: string) => {
      if (!isFsLoaded || !currentRepoAccessObject) return videoSrc;
      if (!videoSrc.startsWith('./')) return videoSrc;

      const fullPath = `${currentAuPathSel}/${videoSrc.slice(2)}`;
      const blob = await handleBlobImageFile(
        currentRepoAccessObject,
        fullPath,
        'video/*',
      );

      if (blob) {
        return URL.createObjectURL(blob);
      }
      return videoSrc;
    },
    [
      currentAuPathSel,
      currentRepoAccessObject,
      handleBlobImageFile,
      isFsLoaded,
    ],
  );

  const thePlugins = useMemo(() => {
    const initialList: RealmPlugin[] = [
      frontmatterPlugin(), // ✅ Parse and hide YAML frontmatter
      frontmatterCheckPlugin(),
      mathPlugin({ mathEditorDescriptors: [MathDescriptor] }),
      codeBlockPlugin({
        defaultCodeBlockLanguage: 'js',
        codeBlockEditorDescriptors: [
          MathCodeBlockDescriptor,
          EditableMermaidCodeBlockDescriptor,
          {
            priority: -10,
            match: (_) => true,
            Editor: CodeMirrorEditor,
          },
        ],
      }),
      directivesPlugin({
        directiveDescriptors: [
          AccordionDirectiveDescriptor,
          AccordionContentDirectiveDescriptor,
          AdmonitionDirectiveDescriptor,
          ActivityDirectiveDescriptor,
          FxDirectiveDescriptor,
          ImageLabelDirectiveDescriptor,
          ImageTextDirectiveDescriptor,
          YoutubeDirectiveDescriptor,
          LayoutBoxDirectiveDescriptor,
          StepsDirectiveDescriptor,
          StepContentDirectiveDescriptor,
          TabsDirectiveDescriptor,
          TabContentDirectiveDescriptor,
          AnimDirectiveDescriptor,
          InlineAnimDirectiveDescriptor,
          GridContainerDirectiveDescriptor,
          GridCellDirectiveDescriptor,
          QuotesContainerDirectiveDescriptor,
          QuotesContentDirectiveDescriptor,
          StatementsContainerDirectiveDescriptor,
          StatementDirectiveDescriptor,
        ],
        escapeUnknownTextDirectives: true,
      }),
      codeMirrorPlugin({
        codeBlockLanguages: languageList,
        codeMirrorExtensions: [directiveLinter],
      }),
      footnotePlugin({
        footnoteDefinitionEditorDescriptors: [FootnoteDefinitionDescriptor],
        footnoteReferenceEditorDescriptors: [FootnoteReferenceDescriptor],
      }),
      animationDirectivePlugin(),
      keepBlockPlugin(),
      slideHistoryPlugin(),
      imagePlugin({
        imageUploadHandler: imageUploadHandler,
        imagePreviewHandler: imagePreviewHandler,
      }),
      videoPlugin({
        videoUploadHandler: videoUploadHandler,
        videoPreviewHandler: videoPreviewHandler,
      }),
      audioPlugin({
        audioUploadHandler: audioUploadHandler,
        audioPreviewHandler: audioPreviewHandler,
      }),
      animationPlugin({
        initialAnimations: initialAnimationsForSlide,
        slideIndex: currentSlideIndex,
        getMarkdown: getMarkdownCb,
        setMarkdown: setMarkdownCb,
        onAnimationsChange: onAnimationsChangeCb,
      }),
      htmlPlugin({ editor: true }),
      listsPlugin(),
      listFormattingPlugin(),
      linkPlugin({ disableAutoLink: false }),
      linkDialogPlugin({
        LinkDialog: () => <RC5LinkDialog />,
        onClickLinkCallback(url) {
          debugLog(
            `clicked ${url} in the edit link dialog`,
            undefined,
            undefined,
            'editor',
          );
        },
        onReadOnlyClickLinkCallback(e, _node, url) {
          //there is no read only editor, playback mode is a simulation of read only
          e.preventDefault();
          debugLog(
            `clicked ${url} in the read-only editor mode`,
            undefined,
            undefined,
            'editor',
          );
          if (isSlideAddress(url)) window.open(url, '_blank', 'noreferrer');
        },
      }),
      quotePlugin(),
      rc5TablePlugin(),
      thematicBreakPlugin(),
      gutterClickPlugin(),
      slideFocusPlugin(),
      slideUndoPlugin({
        onUndo: () => {
          hasUndoneRef.current = true;
        },
      }),
      blockTabPlugin(),
    ];

    if (!isEditing) {
      return initialList.concat(
        headingsPlugin(),
        toolbarPlugin({
          toolbarClassName: 'mdxeditor-preview-toolbar',
          toolbarContents: () => <div />,
        }),
      );
    } else {
      return initialList.concat(
        draggableBlockPlugin(),
        propertiesPlugin(),
        writeCheckPlugin({
          slideTitle,
          checkRef: writeCheckRef,
          onEditRefused: () => {
            hasWarnedOfEditRef.current = false;
            scheduleDirtyFlag();
          },
          hasOpenDialog: () => openDialogsRef.current > 0,
          onReplace: noteAuthorAction,
          onReplaced: () => onReplacedRef.current(),
          onUndoFailed: (message) =>
            displayToaster({ message, severity: 'warning' }),
        }),
        diffSourcePlugin({
          previewPlugins: [...initialList, headingsPlugin()],
          readOnlyDiff: true,
          viewMode: 'rich-text',
          codeMirrorExtensions: [autocompletion(), history(), directiveLinter],
        }),
        headingsPlugin({ ContentsWrapper: SlidePage }),
        sourceFooterPlugin(),
        toolbarPlugin({
          toolbarClassName: 'mdxeditor-editor-toolbar',
          toolbarContents: () => (
            <RapidCmi5Toolbar slideFieldsRef={slideFieldsRef} />
          ),
        }),
      );
    }
  }, [
    isEditing,
    imageUploadHandler,
    imagePreviewHandler,
    videoUploadHandler,
    videoPreviewHandler,
    audioUploadHandler,
    audioPreviewHandler,
    currentSlideIndex,
    initialAnimationsForSlide,
    getMarkdownCb,
    setMarkdownCb,
    onAnimationsChangeCb,
    slideTitle,
    scheduleDirtyFlag,
    noteAuthorAction,
    displayToaster,
  ]);

  const onChange = (e: string) => {
    // A crashed editor reports its half loaded text once more, which is no edit.
    if (!ref.current) return;
    const isEdit = shownTextRef.current !== null && e !== shownTextRef.current;
    editedTextRef.current = isEdit ? e : null;
    hasWarnedOfEditRef.current = false;
    // Source edits must replace cached animations before the next save.
    try {
      const frontmatter = getFrontmatter(e);

      if (frontmatter !== lastFrontmatterRef.current) {
        lastFrontmatterRef.current = frontmatter;
        const parsed = parseAnimationsFromFrontmatter(e);
        const existing =
          slideAnimationsRef.current.get(currentSlideIndex) || [];
        console.info('[Animations][RC5] onChange frontmatter parsed', {
          slide: currentSlideIndex,
          parsedCount: parsed.length,
          existingCount: existing.length,
          equal: areAnimationsEqual(existing, parsed),
        });

        if (!areAnimationsEqual(existing, parsed)) {
          debugLog(
            '🧬 Source markdown frontmatter changed → syncing animations',
            {
              slide: currentSlideIndex,
              prevCount: existing.length,
              nextCount: parsed.length,
              parsed,
            },
          );
          slideAnimationsRef.current.set(currentSlideIndex, parsed);

          setPluginAnimations(new Map(slideAnimationsRef.current));
        }
      }
    } catch (err) {
      // Don't break editing if parsing fails; just log and continue.
      const message = err instanceof Error ? err.message : String(err);
      debugLogError(
        `❌ Failed to sync animations from markdown onChange: ${message}`,
      );
    }

    if (hasReplacedTextRef.current) followTeamScenario(e);
    // A scenario can leave with the block around it, such as tabs, and then its
    // own delete button is not used.
    const hasScenario = e.includes(':::scenario');
    if (hadScenarioRef.current && !hasScenario) {
      dispatch(updateScenario({ scenario: undefined }));
    }
    hadScenarioRef.current = hasScenario;

    if (isEdit) scheduleDirtyFlag();
  };

  useLayoutEffect(() => {
    onReplacedRef.current = () => {
      if (!ref.current) return;
      hasReplacedTextRef.current = true;
      onChange(ref.current.getMarkdown());
      markPendingEdit();
    };
  });

  /**
   * create lesson css
   */
  const lessonStyleCss = useMemo(() => {
    const css = generateLessonThemeStyleTag(themeClass, currentCourseTheme);
    return css;
  }, [themeClass, currentCourseTheme]);

  useEffect(() => {
    storedTextRef.current = content;
    editedTextRef.current = null;
  }, [content, slideMark]);

  useEffect(() => {
    // A crashed editor stays registered, so that it is not taken for no editor.
    if (ref.current || hasCrashedRef.current) {
      const readSlide = () => slideEditor.current?.getMarkdown() ?? '';
      // A later note on a part of the header that a save writes out would not
      // reach the file. Another spelling of the slide as it is changes nothing.
      const writeOutNewText = (text: string) => {
        const written = writeOutFrontmatter(text);
        const isShown = () =>
          writeCheckRef.current?.checkText(text, readSlide).status ===
          'unchanged';
        return written === text || isShown() ? text : written;
      };
      const slideEditor: SlideEditorRef = {
        flushPendingFields: () => slideFieldsRef.current?.flush(),
        getUnsavedFields: () => slideFieldsRef.current?.getUnsavedNames() ?? [],
        markPendingEdit,
        cancelPendingEdit,
        hasEdit: () => editedTextRef.current !== null,
        takeLostEdit: () => {
          const editedText = editedTextRef.current;
          editedTextRef.current = null;
          return editedText !== null && editedText !== storedTextRef.current;
        },
        isOpenSlideLoaded: () =>
          isTextLoadedRef.current &&
          loadedSlideMarkRef.current === openSlideMark(store.getState()),
        getUnwritablePart: () =>
          writeCheckRef.current?.getUnwritablePart() ?? null,
        takeRefusedEdit: () => {
          if (
            hasWarnedOfEditRef.current ||
            writeCheckRef.current?.getUnwritablePart() !== 'edit'
          ) {
            return false;
          }
          hasWarnedOfEditRef.current = true;
          return true;
        },
        // A render error unmounts the editor without a new effect here, so the
        // editor is read on each use. Its missing text must not be saved.
        get current() {
          const methods = ref.current;
          if (!methods) return null;
          return {
            ...methods,
            getMarkdown: () => {
              const baseMarkdown = methods.getMarkdown();
              const editedText = getEditedText(baseMarkdown);
              // The editor can write a text in another way than its file does,
              // so a slide without an edit gives the text that is stored.
              const isEdited =
                hasReplacedTextRef.current ||
                typeof storedTextRef.current !== 'string' ||
                (shownTextRef.current !== null &&
                  shownTextRef.current !== baseMarkdown);
              return isEdited ||
                writeCheckRef.current?.getUnwritablePart() === 'slide'
                ? editedText
                : storedTextRef.current;
            },
          };
        },
        settleFields: async () =>
          (await writeCheckRef.current?.settleFields()) ?? notReady,
        checkText: (text) => {
          const check = writeCheckRef.current;
          if (!check || !ref.current) return notReady;
          return check.checkText(
            writeOutNewText(text),
            readSlide,
            (written) =>
              findStoredText(written) ??
              injectAnimationsIntoFrontmatter(
                written,
                parseAnimationsFromFrontmatter(written),
              ),
          );
        },
        replaceText: async (text, isStored) => {
          const check = writeCheckRef.current;
          if (!check || !ref.current) return notReady;
          return check.replaceText(
            // A stored text stays as its file held it.
            isStored ? text : writeOutNewText(text),
            readSlide,
            (shown) =>
              !hasReplacedTextRef.current &&
              withLineFeeds(shown) === withLineFeeds(shownTextRef.current ?? '')
                ? storedTextRef.current
                : undefined,
            isStored,
          );
        },
      };
      addEditor(slideEditor);
    }
    return () => {
      removeEditor();
    };
  }, [
    addEditor,
    cancelPendingEdit,
    currentSlideIndex,
    findStoredText,
    getEditedText,
    markPendingEdit,
    removeEditor,
    store,
  ]);

  /**
   * UE sets mdx theme when MUI theme changes
   */
  useEffect(() => {
    setMdxTheme(
      `${themeMode}-theme ${themeMode}-editor nested-editable-${themeMode}`,
    );
  }, [themeMode]);

  /**
   * Load animations for current slide when slide changes
   * This runs BEFORE markdown is parsed, so it loads from our in-memory store
   * The import visitor will then update if frontmatter has different data
   */
  useEffect(() => {
    const savedAnimations =
      slideAnimationsRef.current.get(currentSlideIndex) || [];
    debugLog(
      `Pre-loading animations for slide ${currentSlideIndex}`,
      savedAnimations,
    );
  }, [currentSlideIndex]);

  /**
   * Scroll to top when another slide is shown
   */
  useEffect(() => {
    if (shownSlideMark === undefined) return;
    // Defer until after setMarkdown and its DOM updates complete
    const timeoutId = setTimeout(() => {
      const el = editorContainerRef.current?.querySelector(
        '.mdxeditor-root-contenteditable',
      ) as HTMLElement | null;

      if (!el) return;

      // walk up to find the nearest scrollable ancestor
      let scroller: HTMLElement | null = el;
      while (scroller) {
        const style = window.getComputedStyle(scroller);
        const overflowY = style.overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll') break;
        scroller = scroller.parentElement;
      }

      (scroller ?? el).scrollTo({ top: 0 });
    }, 0);

    return () => clearTimeout(timeoutId);
  }, [shownSlideMark]);

  /**
   * UE injects markdown from lesson into editor, and a load resets focus
   */
  useEffect(() => {
    // The text of the open slide comes with a later run.
    if (shownSlideMark === undefined && openSlide(store.getState())) return;
    if (ref.current) {
      isTextLoadedRef.current = typeof content === 'string';
      if (typeof content !== 'string') {
        debugLogError('Attempting to inject non string data into MdxEditor');
        ref.current.setMarkdown('This slide data could not be presented ');
        needsFocusRef.current = true;
      } else {
        // Another slide can have the same text, but the editor can still show
        // or undo changes of the slide before.
        const isOtherSlide = loadedSlideMarkRef.current !== shownSlideMark;
        const shownText = ref.current.getMarkdown();
        // A save can store other keys for the animations than the editor shows.
        // A load of that text would move the caret, and it would end the Undo
        // of a replaced text. After another Undo the blocks need the load. The
        // source needs it when the save wrote more of the header anew, because
        // a later note on the old header would not reach the file. After a
        // replaced text only a header that lost a part in the save needs it.
        const isHeaderWrittenOut = () =>
          writeOutFrontmatter(shownText) !== shownText &&
          writeOutFrontmatter(content) === content;
        const isOwnSave = () =>
          (hasReplacedTextRef.current
            ? !isHeaderWrittenOut()
            : !hasUndoneRef.current &&
              differsOnlyInTargetKeys(content, shownText)) &&
          content === getEditedText(shownText);
        const isLoadNeeded =
          isOtherSlide || (content !== shownText && !isOwnSave());
        // An edit can still arrive after the save of an earlier one, so only a
        // new text waits for the next action of the author.
        if (isLoadNeeded) {
          // After a save that loads nothing, the focus belongs to its dialog.
          needsFocusRef.current = true;
          shownTextRef.current = null;
          hasReplacedTextRef.current = false;
          hasUndoneRef.current = false;
        } else if (shownTextRef.current !== null) {
          shownTextRef.current = shownText;
        }
        if (isLoadNeeded) {
          debugLog(
            'sees content !== shownText',
            undefined,
            undefined,
            'editor',
          );
          try {
            // Another slide without a scenario does not remove the one before.
            hadScenarioRef.current = content.includes(':::scenario');
            debugLog('updateTeamScenario (load slide)');

            dispatch(updateTeamScenario({ scenario: teamScenarioOf(content) }));

            // Parse animations from frontmatter before setting markdown.
            // The animations in memory can be of a slide in another lesson, so they
            // are kept only while the same slide stays open.
            const parsedAnimations = parseAnimationsFromFrontmatter(content);
            const existingAnimations =
              slideAnimationsRef.current.get(currentSlideIndex) || [];

            const shouldKeepExisting =
              !isOtherSlide &&
              existingAnimations.length > 0 &&
              parsedAnimations.length === 0;

            const animationsToUse = shouldKeepExisting
              ? existingAnimations
              : parsedAnimations;

            // The next edit is compared with this slide, not with the one before.
            if (isOtherSlide) {
              lastFrontmatterRef.current = getFrontmatter(content);
            }

            // Only update if animations actually changed to avoid unnecessary plugin rebuilds
            const animationsChanged = !areAnimationsEqual(
              existingAnimations,
              animationsToUse,
            );

            if (animationsChanged) {
              slideAnimationsRef.current.set(
                currentSlideIndex,
                animationsToUse,
              );
              setPluginAnimations(new Map(slideAnimationsRef.current));
            }

            debugLog(
              `Loaded animations for slide ${currentSlideIndex}:`,
              animationsToUse,
            );
            if (shouldKeepExisting) {
              debugLog(
                '↩️  Keeping in-memory animations because parsed frontmatter was empty',
              );
            }

            //debugLog('setting markdown to', content, undefined, 'editor');
            if (isOtherSlide && writeCheckRef.current) {
              writeCheckRef.current.openSlide(content);
            } else {
              ref.current.setMarkdown(content);
            }
          } catch (error) {
            debugLog('Could not set markdown', error, undefined, 'editor');
            writeCheckRef.current?.keepText(content, error);
          }
        } else {
          followTeamScenario(shownText);
        }
      }

      loadedSlideMarkRef.current = shownSlideMark;
    }
  }, [
    content,
    currentSlideIndex,
    currentCourse,
    dispatch,
    followTeamScenario,
    getEditedText,
    shownSlideMark,
    store,
  ]);

  /** The slide can take the focus only once the read of the course has ended. */
  useEffect(() => {
    if (isLoading || !needsFocusRef.current) return;
    needsFocusRef.current = false;
    ref.current?.focus();
  }, [content, currentSlideIndex, currentCourse, isLoading, shownSlideMark]);

  /**
   * Note: Animation indicators are now updated by AnimationResolver
   * after key resolution to ensure targetNodeKey values are current
   */

  const onErrorHelper = (payload: { error: string; source: string }) => {
    debugLog('error src', payload, undefined, 'editor');
  };
  return (
    // Visual editor will be able to access Images and Assets from the file system
    <Box
      data-slide-mark={shownSlideMark}
      className={themeClass}
      sx={{ height: '100%' }}
      ref={editorContainerRef}
    >
      {currentCourseTheme && <style>{lessonStyleCss}</style>}

      <ErrorBoundary
        onCrash={() => {
          hasCrashedRef.current = true;
        }}
      >
        <CoursePresentationProvider
          themeMode={themeMode}
          courseTheme={currentCourseTheme}
        >
          <CourseReadLock>
            <OpenDialogsContext.Provider value={openDialogsRef}>
              <PendingSlideEdit.Provider value={pendingEdit}>
                <FieldEditContext.Provider value={scheduleDirtyFlag}>
                  <MDXEditor
                    iconComponentFor={(name) =>
                      name === 'arrow_drop_down' ? (
                        <ChevronDown
                          size={editorBar.blockChevron}
                          aria-hidden
                        />
                      ) : (
                        defaultSvgIcons[name]
                      )
                    }
                    className={mdxTheme}
                    onChange={onChange}
                    ref={ref}
                    markdown={''}
                    plugins={thePlugins}
                    readOnly={!isEditing}
                    onError={onErrorHelper}
                  />
                </FieldEditContext.Provider>
              </PendingSlideEdit.Provider>
            </OpenDialogsContext.Provider>
          </CourseReadLock>
        </CoursePresentationProvider>
      </ErrorBoundary>
    </Box>
  );
}

/**
 * Rapid CMI5 Visual Editor
 * @returns
 */
function RC5VisualEditor() {
  const { currentCourse } = useContext(GitContext);
  const hiddenMessage = useSelector(courseHiddenMessage);

  const editor =
    currentCourse && !hiddenMessage ? (
      <SlideEditor />
    ) : (
      <Box
        sx={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Typography
          variant="h6"
          sx={{
            color: 'text.secondary',
            fontWeight: 400,
            letterSpacing: '0.02em',
          }}
        >
          {hiddenMessage ?? 'Please create or open a course to begin editing'}
        </Typography>
      </Box>
    );
  return (
    <>
      <CourseLoadingStatus />
      {editor}
    </>
  );
}

export default RC5VisualEditor;
