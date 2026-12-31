import {
  toolbarPlugin,
  listsPlugin,
  linkPlugin,
  linkDialogPlugin,
  tablePlugin,
  thematicBreakPlugin,
  codeBlockPlugin,
  directivesPlugin,
  frontmatterPlugin,
  quotePlugin,
} from '@mdxeditor/editor';
import { imagePlayerPlugin } from './plugins/image-player/';
import { ariaOverridePlugin } from './plugins/aria-override/ariaOverridePlugin';
import {
  animationPlayerPlugin,
  parseFrontmatterAnimations,
  useAnimationPlayback,
} from './plugins/animation-player';
import '@mdxeditor/editor/style.css';
import { useContext, useEffect, useMemo, useState, useRef } from 'react';

import { Box, Typography } from '@mui/material';
import {
  controlSizes,
  learnerLayout as layout,
  courseReading,
  AdmonitionDirectiveDescriptor,
  CodeMirrorEditor,
  codeMirrorPlugin,
  YoutubeDirectiveDescriptor,
  headingsPlugin,
  footnotePlugin,
  FootnoteDefinitionDescriptor,
  FootnoteReferenceDescriptor,
  mathPlugin,
  MathDescriptor,
  MathCodeBlockDescriptor,
  MermaidCodeBlockDescriptor,
  languageList,
  htmlPlugin,
  listFormattingPlugin,
  FxDirectiveDescriptor,
  AnimDirectiveDescriptor,
  InlineAnimDirectiveDescriptor,
  TabsDirectiveDescriptor,
  TabContentDirectiveDescriptor,
  AccordionDirectiveDescriptor,
  AccordionContentDirectiveDescriptor,
  ImageLabelDirectiveDescriptor,
  onCheckClickOutsideImageLabel,
  debugLog,
  AnimationConfig,
  themeColor,
  ImageTextDirectiveDescriptor,
  generateLessonThemeStyleTag,
  StepsDirectiveDescriptor,
  StepContentDirectiveDescriptor,
  placeholderAvatar,
  QuotesContainerDirectiveDescriptor,
  QuotesContentDirectiveDescriptor,
  StatementsContainerDirectiveDescriptor,
  StatementDirectiveDescriptor,
  useCoursePresentation,
} from '@rapid-cmi5/ui';

import { audioPlugin, videoPlugin } from '@rapid-cmi5/react-editor';
import { RC5PlayerToolbar } from './RC5PlayerToolbar';
import { ActivityDirectiveDescriptor } from './editors/directives/ActivityDirectiveDescriptor';
import { playerBase } from '../../playerBase';
import { AuManagerContext } from '../../session/AuManager';
import { kebabToCamel } from '../../utils/StringUtils';
import { LayoutBoxDirectiveDescriptor } from './editors/directives/LayoutBoxDirectiveDescriptor';
import { GridContainerDirectiveDescriptor } from './editors/directives/GridContainerDirectiveDescriptor';
import { GridCellDirectiveDescriptor } from './editors/directives/GridCellDirectiveDescriptor';
import { mediaEventManager } from '../../utils/MediaEventManager';
import { logger } from '../../debug';
import { useSelector } from 'react-redux';
import {
  auJsonSel,
  courseAUProgressSel,
  slideWidth,
} from '../../redux/auReducer';
import { FramePlacesContext, InFrame } from '../frame/FramePlaces';
import { useSlideFocus } from '../frame/useSlideFocus';
import { PageContents } from './PageContents';
import SlideControlBar from './SlideControlBar';
import { prepareSlideLink } from './slideLinks';
import { useSlideNavigation } from './useSlideNavigation';
import { useSlideEngagement } from './useSlideEngagement';
import { guardDirectives, PlaybackBoundary } from './PlaybackBoundary';
import { mediaNotice, mediaNoticePlugin } from './mediaNoticePlugin';
import { readSlide, SlideContent } from './SlideContent';
import { activityCheckFailed } from '../../utils/CourseAUProgressHelpers';
import type { RootState } from '../../redux/store';

/**
 * Rapid CMI5 Visual Editor
 * @returns
 */
function RC5Player() {
  const { slideData, activeTab } = useContext(AuManagerContext);
  const frame = useContext(FramePlacesContext);
  // Wait for the manager to switch the text and activity callbacks together.
  // Importing the previous slide here could leave its notice on the new one.
  const lesson = useSelector(auJsonSel);
  const page = lesson?.slides[activeTab];
  const current = page?.content;
  const markdown = slideData === current ? slideData : '';
  const unchecked = useSelector((state: RootState) => {
    const unit = courseAUProgressSel(state);
    const slide = unit?.courseStructure.slides[activeTab];
    return unit && slide && activityCheckFailed(unit, slide.slideGuid);
  });
  const slide = useMemo(
    () => readSlide(unchecked ? undefined : markdown),
    [unchecked, markdown],
  );
  const [fullScreenImage, setFullScreenImage] = useState<string>('');
  const [fullScreenImageStyle, setFullScreenImageStyle] = useState({});
  const themeSel = useSelector(themeColor);
  const [mdxTheme, setMdxTheme] = useState(
    `${themeSel}-theme ${themeSel}-editor nested-editable-${themeSel}`,
  );
  const [slideAnimations, setSlideAnimations] = useState<AnimationConfig[]>([]);
  const slideWidthSel = useSelector(slideWidth);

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
  useSlideEngagement(activeTab, slideData, slideEndRef);
  const fullScreenDialogRef = useRef<HTMLDivElement>(null);
  // remembers whatever had focus (usually the image) so it can be restored
  // when the full screen dialog closes
  const fullScreenTriggerRef = useRef<HTMLElement | null>(null);

  const thePlugins = useMemo(() => {
    const initialList = [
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
      htmlPlugin(),
      videoPlugin({
        disableVideoResize: true,
        disableVideoSettingsButton: true,
      }),
      audioPlugin({ disableAudioSettingsButton: true }),
      mediaNoticePlugin(),
      imagePlayerPlugin({
        imagePreviewHandler: async (source) =>
          source === placeholderAvatar
            ? new URL(source, playerBase()).href
            : source,
      }),
      animationPlayerPlugin(),
      ariaOverridePlugin(),
      listsPlugin(),
      listFormattingPlugin(),
      linkPlugin(),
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
  }, []);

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

      if (onCheckClickOutsideImageLabel(imageId)) {
        // clickoutside of open label content so block full screen
        return;
      }
      const imgEl = document.getElementById(imageId);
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
    // Small delay to ensure DOM is fully rendered after MDX content loads
    const timeoutId = setTimeout(() => {
      logger.debug(
        `Attaching media event listeners for slide ${activeTab}`,
        undefined,
        'media',
      );
      mediaEventManager.attachMediaEventListeners();
    }, 100);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [slideData, activeTab]);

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
    useAnimationPlayback(slideAnimations, activeTab, true);

  const { canGoPrevious, canGoNext, goToPrevious, goToNext } =
    useSlideNavigation();

  return (
    <>
      <Box
        className={themeClass}
        sx={{
          containerType: 'inline-size',
          ...(reading && { backgroundColor: paper, minHeight: '100%' }),
          pb: frame ? 0 : 'var(--rc-learner-heading-inset)',
        }}
        // Links are read first, because a button or an animation of a question
        // keeps a click to itself.
        onClickCapture={prepareSlideLink}
        onClick={onClickSlide}
        ref={editorContainerRef}
      >
        {rc5Theme && <style>{lessonStyleCss}</style>}
        {thePlugins && thePlugins.length > 0 && (
          <div>
            {/* The frame has its own place for the outline, beside what scrolls. */}
            {!frame && <div id="toc-portal-target" />}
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
                  id="page-contents-trigger"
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
    </>
  );
}

export default RC5Player;
