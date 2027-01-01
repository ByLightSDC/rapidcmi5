import {
  toolbarPlugin,
  realmPlugin,
  listsPlugin,
  linkDialogPlugin,
  tablePlugin,
  thematicBreakPlugin,
  codeBlockPlugin,
  directivesPlugin,
  frontmatterPlugin,
  quotePlugin,
  type Realm,
} from '@mdxeditor/editor';
import { createEmptyHistoryState } from '@lexical/react/LexicalHistoryPlugin.js';
import {
  historyState$,
  slideHistory$,
} from '../../../mdx/plugins/history/vars';
import { imagePlayerPlugin } from './plugins/image-player';
import { ariaOverridePlugin } from './plugins/aria-override/ariaOverridePlugin';
import { animationPlayerPlugin } from './plugins/animation-player/animationPlayerPlugin';
import { useAnimationPlayback } from './plugins/animation-player/useAnimationPlayback';
import { controlSizes } from '../../../../styles/theme/controls';
import { learnerLayout as layout } from '../../../../styles/theme/learner';
import { courseReading } from '../../../../styles/theme/adapters';
import { AdmonitionDirectiveDescriptor } from '../../../mdx/editors/AdmonitionDirectiveDescriptor';
import { CodeMirrorEditor } from '../../../mdx/plugins/code/CodeMirrorEditor';
import { textLinkPlugins } from '../../../mdx/plugins/autoLink';
import { codeMirrorPlugin } from '../../../mdx/plugins/code';
import { YoutubeDirectiveDescriptor } from '../../../mdx/editors/YouTubeDirectiveDescriptor';
import { headingsPlugin } from '../../../mdx/plugins/TOC';
import { footnotePlugin } from '../../../mdx/plugins/footnote';
import { FootnoteDefinitionDescriptor } from '../../../mdx/plugins/footnote/FootnoteDefinitionDescriptor';
import { FootnoteReferenceDescriptor } from '../../../mdx/plugins/footnote/FootnoteReferenceDescriptor';
import { mathPlugin } from '../../../mdx/plugins/math';
import { MathDescriptor } from '../../../mdx/plugins/math/MathDescriptor';
import { MathCodeBlockDescriptor } from '../../../mdx/plugins/code/MathCodeBlockDescriptor';
import { MermaidCodeBlockDescriptor } from '../../../mdx/plugins/code/MermaidCodeBlockDescriptor';
import { languageList } from '../../../mdx/plugins/code/vars';
import { htmlPlugin } from '../../../mdx/plugins/html';
import { listFormattingPlugin } from '../../../mdx/plugins/listFormatting';
import { FxDirectiveDescriptor } from '../../../mdx/editors/FxDirectiveDescriptor';
import {
  AnimDirectiveDescriptor,
  InlineAnimDirectiveDescriptor,
} from '../../../mdx/editors/AnimDirectiveDescriptor';
import { TabsDirectiveDescriptor } from '../../../mdx/plugins/tabs/TabsDirectiveDescriptor';
import { TabContentDirectiveDescriptor } from '../../../mdx/plugins/tabs/TabContentDirectiveDescriptor';
import { AccordionDirectiveDescriptor } from '../../../mdx/plugins/accordion/AccordionDirectiveDescriptor';
import { AccordionContentDirectiveDescriptor } from '../../../mdx/plugins/accordion/AccordionContentDirectiveDescriptor';
import { ImageLabelDirectiveDescriptor } from '../../../mdx/plugins/image-label/ImageLabelDirectiveDescriptor';
import { onCheckClickOutsideImageLabel } from '../../../mdx/plugins/image-label/methods';
import { debugLog } from '../../../../utility/logger';
import { AnimationConfig } from '../../../mdx/animation/types/Animation.types';
import { ImageTextDirectiveDescriptor } from '../../../mdx/plugins/image-text/ImageTextDirectiveDescriptor';
import { generateLessonThemeStyleTag } from '../../../../styles/lessonThemeStyles';
import { StepsDirectiveDescriptor } from '../../../mdx/plugins/steps/StepsDirectiveDescriptor';
import { StepContentDirectiveDescriptor } from '../../../mdx/plugins/steps/StepContentDirectiveDescriptor';
import { placeholderAvatar } from '../../../mdx/plugins/quotes/constants';
import { QuotesContainerDirectiveDescriptor } from '../../../mdx/plugins/quotes/QuotesContainerDirectiveDescriptor';
import { QuotesContentDirectiveDescriptor } from '../../../mdx/plugins/quotes/QuotesContentDirectiveDescriptor';
import { StatementsContainerDirectiveDescriptor } from '../../../mdx/plugins/statements/StatementsContainerDirectiveDescriptor';
import { StatementDirectiveDescriptor } from '../../../mdx/plugins/statements/StatementDirectiveDescriptor';
import { useCoursePresentation } from '../../../mdx/contexts/PresentationContext';
import { LayoutBoxDirectiveDescriptor } from './editors/directives/LayoutBoxDirectiveDescriptor';
import { GridContainerDirectiveDescriptor } from './editors/directives/GridContainerDirectiveDescriptor';
import { GridCellDirectiveDescriptor } from './editors/directives/GridCellDirectiveDescriptor';
import '@mdxeditor/editor/style.css';
import './rc5-styles.css';
import {
  type MutableRefObject,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
} from 'react';

import { Box, Typography } from '@mui/material';

import {
  ReaderRoot,
  ReaderContext,
  useReaderSession,
  type ReaderSession,
} from '../../ReaderSession';
import { RC5PlayerToolbar } from './RC5PlayerToolbar';
import { ActivityDirectiveDescriptor } from './editors/directives/ActivityDirectiveDescriptor';
import { parseFrontmatterAnimations } from './plugins/animation-player/parseFrontmatterAnimations';
import { playerBase } from '../../playerBase';
import { FramePlacesContext, InFrame } from '../frame/FramePlaces';
import { useSlideFocus } from '../frame/useSlideFocus';
import { PageContents } from './PageContents';
import { default as SlideControlBar } from './SlideControlBar';
import { prepareCopy } from './copySelection';
import { prepareSlideLink } from './slideLinks';
import { kebabToCamel } from './StringUtils';
import { activityCheckFailed } from '@rapid-cmi5/cmi5-build-common';
import { useSlideNavigation } from './useSlideNavigation';
import { useSlideEngagement } from './useSlideEngagement';
import { guardDirectives, PlaybackBoundary } from './PlaybackBoundary';
import { mediaNotice, mediaNoticePlugin } from './mediaNoticePlugin';
import { readSlide, SlideContent } from './SlideContent';

// The default histories are mutable objects shared by every editor on the
// page. Loading a learner slide must not clear Redo in the authoring editor.
const readerHistory = realmPlugin({
  init(realm) {
    realm.pub(slideHistory$, createEmptyHistoryState());
    realm.pub(historyState$, createEmptyHistoryState());
  },
});

/** A click on the slide needs the state of the editor that shows it. */
const readerRealm = realmPlugin<{ current: MutableRefObject<Realm | null> }>({
  init(realm, params) {
    if (params) params.current.current = realm;
  },
});

export function LessonSlide({ session }: { session: ReaderSession }) {
  return (
    <ReaderContext.Provider value={session}>
      <Slide />
    </ReaderContext.Provider>
  );
}
function Slide() {
  const {
    lesson,
    unit,
    slideData,
    activeTab,
    setActiveTab,
    assets,
    preferences,
    engage,
    mediaReady,
  } = useReaderSession();
  const frame = useContext(FramePlacesContext);
  // Wait for the manager to switch the text and activity callbacks together.
  // Importing the previous slide here could leave its notice on the new one.

  const page = lesson?.slides[activeTab];
  const current = page?.content;
  const markdown = slideData === current ? slideData : '';
  const currentSlide = unit?.courseStructure.slides[activeTab];
  const unchecked =
    unit && currentSlide && activityCheckFailed(unit, currentSlide.slideGuid);
  const slide = useMemo(
    () => readSlide(unchecked ? undefined : markdown),
    [unchecked, markdown],
  );
  const [fullScreenImage, setFullScreenImage] = useState<string>('');
  const [fullScreenImageStyle, setFullScreenImageStyle] = useState({});
  const themeSel = preferences.mode;
  const [mdxTheme, setMdxTheme] = useState(
    `${themeSel}-theme ${themeSel}-editor nested-editable-${themeSel}`,
  );
  const [slideAnimations, setSlideAnimations] = useState<AnimationConfig[]>([]);
  const slideWidthSel = preferences.slideWidth;

  const { rc5Theme } = useCoursePresentation();
  const { reading, paper } = courseReading(
    themeSel,
    rc5Theme?.[themeSel]?.palette,
  );

  const authoredWidth =
    rc5Theme?.contentWidth && rc5Theme.contentWidth !== 'none';
  const columnSize = ({
    columnInset,
    topInset,
    title,
  }: {
    columnInset: number;
    topInset: number;
    title: number | string;
  }) => ({
    width: authoredWidth
      ? 'calc(100% - 2 * var(--rc-page-pad))'
      : `calc(100% - ${columnInset}px)`,
    paddingTop: `${topInset}px`,
    '--rc-learner-title': typeof title === 'number' ? `${title}px` : title,
  });

  const themeClass = useRef(
    `lesson-theme-${Math.random().toString(36).slice(2, 9)}`,
  ).current;

  const mainRef = useRef<HTMLElement>(null);
  const realmRef = useRef<Realm | null>(null);
  useSlideFocus(activeTab, mainRef);

  // Inactive tabs and collapsed sections keep their headings mounted. WebKit
  // can keep a stale :has() match when an ancestor of a heading changes.
  useEffect(() => {
    const main = mainRef.current;
    const title = main?.querySelector<HTMLElement>(':scope > .slide-title');
    if (!main || !title) return;
    const update = () => {
      const authored = main.querySelector(
        '.mdxeditor-root-contenteditable h1:not([hidden] *, [style*="display: none"] *, .MuiCollapse-hidden *)',
      );
      if (title.hidden !== Boolean(authored)) title.hidden = Boolean(authored);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(main, {
      childList: true,
      subtree: true,
      attributeFilter: ['class', 'style', 'hidden'],
    });
    return () => observer.disconnect();
  }, [activeTab, page?.slideTitle]);

  // The Markdown editor owns the wrappers. Only overflowing tables need a
  // keyboard stop, and a change of reading size can change which ones do.
  useEffect(() => {
    const main = mainRef.current;
    if (!main || typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const area =
          target instanceof HTMLTableElement ? target.parentElement : target;
        if (!area) continue;
        if (area.scrollWidth > area.clientWidth) {
          area.setAttribute('role', 'region');
          area.setAttribute('aria-label', 'Scrollable table');
          area.setAttribute('tabindex', '0');
        } else {
          area.removeAttribute('role');
          area.removeAttribute('aria-label');
          area.removeAttribute('tabindex');
        }
      }
    });
    const observeTables = () => {
      sizes.disconnect();
      main
        .querySelectorAll(
          '.mdxeditor-root-contenteditable div > table:not([data-editing])',
        )
        .forEach((table) => {
          if (table.parentElement) sizes.observe(table.parentElement);
          sizes.observe(table);
        });
    };
    const changes = new MutationObserver(observeTables);
    changes.observe(main, { childList: true, subtree: true });
    observeTables();
    return () => {
      changes.disconnect();
      sizes.disconnect();
    };
  }, [activeTab]);

  // marks the end of the slide; seeing it credits a slide without activities
  const slideEndRef = useRef<HTMLDivElement>(null);
  useSlideEngagement(activeTab, slideData, slideEndRef, lesson, engage);
  const fullScreenDialogRef = useRef<HTMLDivElement>(null);
  // remembers whatever had focus (usually the image) so it can be restored
  // when the full screen dialog closes
  const fullScreenTriggerRef = useRef<HTMLElement | null>(null);

  const thePlugins = useMemo(() => {
    const initialList = [
      readerHistory(),
      readerRealm({ current: realmRef }),
      frontmatterPlugin(), // CRITICAL: Hide frontmatter (animations, etc) from rendering
      mathPlugin({ mathEditorDescriptors: [MathDescriptor] }),
      codeBlockPlugin({
        defaultCodeBlockLanguage: 'js',
        codeBlockEditorDescriptors: [
          MathCodeBlockDescriptor,
          MermaidCodeBlockDescriptor,
          {
            priority: 2,
            match: (language, meta) =>
              !MathCodeBlockDescriptor.match(language, meta) &&
              !MermaidCodeBlockDescriptor.match(language, meta),
            Editor: CodeMirrorEditor,
          },
        ],
      }),
      directivesPlugin({
        directiveDescriptors: guardDirectives([
          mediaNotice,
          AccordionDirectiveDescriptor,
          AccordionContentDirectiveDescriptor,
          AdmonitionDirectiveDescriptor,
          ActivityDirectiveDescriptor,
          FxDirectiveDescriptor,
          AnimDirectiveDescriptor,
          InlineAnimDirectiveDescriptor,
          YoutubeDirectiveDescriptor,
          LayoutBoxDirectiveDescriptor,
          GridContainerDirectiveDescriptor,
          GridCellDirectiveDescriptor,
          StepsDirectiveDescriptor,
          StepContentDirectiveDescriptor,
          TabsDirectiveDescriptor,
          TabContentDirectiveDescriptor,
          ImageLabelDirectiveDescriptor,
          ImageTextDirectiveDescriptor,
          QuotesContainerDirectiveDescriptor,
          QuotesContentDirectiveDescriptor,
          StatementsContainerDirectiveDescriptor,
          StatementDirectiveDescriptor,
        ]),
      }),
      codeMirrorPlugin({
        codeBlockLanguages: languageList,
      }),
      footnotePlugin({
        footnoteDefinitionEditorDescriptors: [FootnoteDefinitionDescriptor],
        footnoteReferenceEditorDescriptors: [FootnoteReferenceDescriptor],
      }),
      headingsPlugin({ ContentsWrapper: PageContents }),
      htmlPlugin({ editor: assets.editorHtml === true }),
      ...assets.mediaPlugins,
      mediaNoticePlugin(),
      imagePlayerPlugin({
        imagePreviewHandler: async (source) =>
          source === placeholderAvatar
            ? new URL(source, playerBase()).href
            : assets.resolve
              ? assets.resolve(source)
              : source,
      }),
      animationPlayerPlugin(),
      ariaOverridePlugin(),
      listsPlugin(),
      listFormattingPlugin(),
      ...textLinkPlugins(),
      linkDialogPlugin(),
      quotePlugin(),
      tablePlugin(),
      thematicBreakPlugin(),
      toolbarPlugin({
        toolbarClassName: 'mdxeditor-preview-toolbar',
        toolbarContents: () => <RC5PlayerToolbar />,
      }),
    ];
    return initialList;
  }, [assets]);

  /**
   * Resize Image full screen
   * @param event
   */
  const onClickSlide = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const id = target?.id ?? null;

    if (!target || !id) {
      return;
    }

    // image labels covers image width and height 100%
    if (target.nodeName === 'DIV' && id && id.startsWith('image-labels')) {
      event.stopPropagation();

      const imageId = id.replace('image-labels-', '');
      debugLog('clicked imageId', imageId);

      if (
        realmRef.current &&
        onCheckClickOutsideImageLabel(realmRef.current, imageId)
      ) {
        // clickoutside of open label content so block full screen
        return;
      }
      const imgEl = target.parentElement?.querySelector('img');
      if (imgEl) {
        const src = imgEl.getAttribute('src');
        const styleObj = imgEl.style;
        if (src) {
          //check whether to go fullscreen

          // don't set the image to full screen if the image is the child of an
          // anchor tag
          const hasAnchorAncestor = imgEl.closest('a') !== null;
          if (hasAnchorAncestor) {
            return;
          }

          // set the style of the full screen image if it exists on the image that
          // was clicked
          if (styleObj) {
            // create a usable object of style properties
            const inlineStyles: Record<string, string> = {};
            for (let i = 0; i < styleObj.length; i++) {
              const propName = styleObj.item(i);
              const propNameCamelCase = kebabToCamel(styleObj.item(i));
              const propValue = styleObj.getPropertyValue(propName);
              if (propValue) {
                inlineStyles[propNameCamelCase] = propValue;
              }
            }

            setFullScreenImageStyle(inlineStyles);
          } else {
            setFullScreenImageStyle({});
          }

          fullScreenTriggerRef.current =
            document.activeElement as HTMLElement | null;

          // set the full screen image
          setFullScreenImage(src);
        }
      }
    }
  };

  /**
   * create lesson css
   */
  const lessonStyleCss = useMemo(() => {
    const css = generateLessonThemeStyleTag(
      themeClass,
      rc5Theme,
      slideWidthSel,
      true,
    );
    return css;
  }, [themeClass, rc5Theme, slideWidthSel]);

  /**
   * Move focus into the full screen dialog when it opens, and restore focus
   * to whatever triggered it (usually the image) when it closes. Without
   * this, focus silently stays on the (now hidden) slide image the whole
   * time, which is what left screen readers unable to tell the dialog had
   * opened or closed.
   */
  useEffect(() => {
    if (fullScreenImage) {
      fullScreenDialogRef.current?.focus();
    } else {
      fullScreenTriggerRef.current?.focus();
    }
  }, [fullScreenImage]);

  const editorContainerRef = useRef<HTMLDivElement>(null);

  /**
   * Parse animations from markdown BEFORE loading into editor
   * This runs every time slide content changes
   */
  useEffect(() => {
    if (typeof slide.markdown === 'string') {
      const animations = parseFrontmatterAnimations(slide.markdown);
      setSlideAnimations(animations);
    } else {
      setSlideAnimations([]);
    }
  }, [slide.markdown, activeTab]);

  /**
   * Scroll to top when tab changes
   */
  useEffect(() => {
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
  }, [slideData, activeTab]);

  /**
   * Attach media event listeners after slide content renders
   * This enables audio/video playback tracking for LRS events
   */
  useEffect(() => {
    if (!mediaReady) return;
    const timeoutId = setTimeout(() => {
      const root = editorContainerRef.current;
      if (root) mediaReady(root, activeTab);
    }, 100);
    return () => clearTimeout(timeoutId);
  }, [slideData, activeTab, mediaReady]);

  /**
   * UE sets mdx theme when MUI theme changes
   */
  useEffect(() => {
    setMdxTheme(
      `${themeSel}-theme ${themeSel}-editor nested-editable-${themeSel}`,
    );
  }, [themeSel]);

  // Use the animation playback hook with parsed animations
  const { hasAnimations, isPaused, isComplete, toggle, replay } =
    useAnimationPlayback(slideAnimations, activeTab, mainRef);

  const { canGoPrevious, canGoNext, goToPrevious, goToNext } =
    useSlideNavigation(activeTab, lesson?.slides?.length ?? 0, setActiveTab);

  return (
    <ReaderRoot.Provider value={editorContainerRef}>
      <Box
        className={themeClass}
        data-reader-slide=""
        sx={{
          containerType: 'inline-size',
          ...(reading && { backgroundColor: paper, minHeight: '100%' }),
          pb: frame ? 0 : 'var(--rc-learner-heading-inset)',
        }}
        onCopyCapture={prepareCopy}
        // Links are read first, because a button or an animation of a question
        // keeps a click to itself.
        onClickCapture={(event) => prepareSlideLink(event, assets.openFile)}
        onAuxClickCapture={
          assets.openFile &&
          ((event) => {
            if (event.button === 1) prepareSlideLink(event, assets.openFile);
          })
        }
        onClick={onClickSlide}
        ref={editorContainerRef}
      >
        {rc5Theme && <style>{lessonStyleCss}</style>}
        {thePlugins && thePlugins.length > 0 && (
          <div>
            {/* The frame has its own place for the outline, beside what scrolls. */}
            {!frame && <div data-contents-panel="" />}
            {/*
              Slide controls come immediately AFTER the <main> landmark.
              On slide change focus is placed on <main> (see useSlideFocus),
              so this ordering makes the controls the very next forward Tab stop
              — the pause control required by WCAG 2.2.2 is reachable with one
              Tab instead of being buried behind the slide's content.
            */}
            {/* Add main landmark for ease of nav and skip link to use */}
            <Box
              component="main"
              id="main-content"
              data-reading-column={authoredWidth ? undefined : true}
              tabIndex={-1}
              ref={mainRef}
              sx={{
                ...reading,
                ...(reading && { '--rc-lead-ink': 'var(--rc-text)' }),
                mx: 'auto',
                // Authored widths are relative to the full pane.
                maxWidth: authoredWidth ? 'none' : layout.proseWidth,
                ...columnSize(layout),
                [layout.narrow.query]: {
                  ...columnSize(layout.narrow),
                  '--rc-lead-size': '1em',
                  '--rc-lead-gap': 'var(--rc-panel-pad)',
                },
                [layout.phone.query]: {
                  ...columnSize(layout.phone),
                  '--rc-learner-heading': layout.phone.heading,
                  '--rc-learner-tab-content': `${layout.body.small}px`,
                  '--rc-learner-table-inset': layout.narrowTableInset,
                  '--rc-learner-label-width': layout.narrowRow,
                  '--rc-table-copy-size': layout.narrowTable,
                },
              }}
            >
              <Box
                className="lesson-byline"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  minHeight: layout.bylineHeight,
                  '@media (pointer: coarse)': { minHeight: controlSizes.touch },
                  justifyContent: 'space-between',
                  gap: 1,
                }}
              >
                <Typography
                  variant="body2"
                  noWrap
                  color={reading ? 'var(--rc-muted)' : 'text.secondary'}
                  sx={{
                    flex: 1,
                    fontWeight: 500,
                    fontSize: controlSizes.text,
                    lineHeight: 'var(--rc-prose-leading)',
                    letterSpacing: layout.bylineTracking,
                    [layout.narrow.query]: { fontSize: controlSizes.smallText },
                  }}
                >
                  {lesson?.auName}
                </Typography>
                <Box
                  data-contents-trigger=""
                  sx={{
                    '&:empty': { display: 'none' },
                    my: -0.25,
                    '@media (pointer: coarse)': { my: 0 },
                    '& button': {
                      fontSize: layout.detailText,
                      fontWeight: 500,
                      px: 1,
                      color: 'var(--rc-muted)',
                      '& svg': {
                        width: controlSizes.smallIcon,
                        height: controlSizes.smallIcon,
                      },
                    },
                  }}
                />
              </Box>
              {page?.slideTitle && (
                <h1 className="slide-title" dir="auto">
                  {page.slideTitle}
                </h1>
              )}
              <PlaybackBoundary key={activeTab} reason="slide">
                <SlideContent
                  {...slide}
                  className={mdxTheme}
                  plugins={thePlugins}
                />
              </PlaybackBoundary>
              {/* The end must clear the space that the frame reserves for the controls. */}
              <Box aria-hidden sx={{ height: layout.header + layout.footer }} />
              <div
                ref={slideEndRef}
                aria-hidden="true"
                data-testid="slide-end-sentinel"
                style={{ height: 1 }}
              />
            </Box>
            <InFrame place="slideControls">
              <SlideControlBar
                main={mainRef}
                canGoPrevious={canGoPrevious}
                canGoNext={canGoNext}
                isLastSlide={activeTab + 1 === lesson?.slides.length}
                onPrevious={goToPrevious}
                onNext={goToNext}
                hasAnimations={hasAnimations}
                isPaused={isPaused}
                isComplete={isComplete}
                onTogglePause={toggle}
                onReplay={replay}
              />
            </InFrame>
          </div>
        )}
      </Box>
      {fullScreenImage && (
        <Box
          role="dialog"
          aria-modal="true"
          aria-label="Full screen image. Press Escape to exit."
          ref={fullScreenDialogRef}
          tabIndex={-1}
          onClick={(e: React.MouseEvent<HTMLDivElement>) => {
            e.stopPropagation();
            setFullScreenImage('');
          }}
          onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setFullScreenImage('');
              return;
            }
            // there's nothing else to tab to in here, so keep focus in the
            // dialog rather than letting it wander into the hidden slide behind it
            if (e.key === 'Tab') {
              e.preventDefault();
              fullScreenDialogRef.current?.focus();
            }
          }}
          id="full screen"
          sx={{
            bgcolor: 'common.black',
            position: 'fixed',
            zIndex: (theme) => theme.zIndex.modal,
            width: '100vw',
            height: '100vh',
            left: 0,
            top: 0,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          {/* The slide dimensions apply only on the slide. */}
          <img
            style={{
              ...fullScreenImageStyle,
              width: 'auto',
              height: 'auto',
              aspectRatio: 'auto',
              maxWidth: '96%',
              display: 'block',
              margin: 'auto',
              maxHeight: '96%',
            }}
            src={fullScreenImage}
            alt="Full Screen"
          />
          <Typography
            variant="caption"
            color="common.white"
            sx={{ p: 1, position: 'absolute', left: 0, bottom: 0 }}
          >
            Click anywhere or press Escape to close
          </Typography>
        </Box>
      )}
    </ReaderRoot.Provider>
  );
}
