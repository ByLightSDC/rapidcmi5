import {
  ReactNode,
  Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Box,
  Drawer,
  Stack,
  Typography,
  useForkRef,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  CircleCheck,
  Columns2,
  FlaskConical,
  Maximize2,
  Menu,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  TriangleAlert,
  X,
} from 'lucide-react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { PanelTitle } from '../../../../layout/PanelTitle';
import { ToolButton } from '../../../../inputs/buttons/ToolButton';
import {
  controlSizes,
  learnerLayout,
  productTokens,
  surfaceMode,
} from '../../../../styles/theme';
import { visuallyHidden } from '@mui/utils';
import ContentsList, { ContentsListProps, progressLabel } from './ContentsList';
import { FramePlacesContext } from './FramePlaces';
import { useDockOutline } from './useDockOutline';
import SkipLink from '../Menu/SkipLink';
export interface PlayerFrameProps extends Omit<ContentsListProps, 'tools'> {
  /** The logo of the course. A phone shows it above the slide list. */
  logo?: ReactNode;
  barColours?: { background: string; icon?: string };
  courseTitle?: string;
  readingTools?: ReactNode;
  textSize?: keyof typeof learnerLayout.body;
  /**
   * Buttons that move below the slide list in a narrow window. They take their colour
   * from around them, because the list can be dark on a light page.
   */
  infoTools?: ReactNode;
  /** What the learner should know about saving. Leave it out while saving works. */
  saveStatus?: { text: string; isWarning?: boolean };
  /** A notice for the whole visit, such as that this is a test. */
  visitNotice?: string;
  /** The button also restores hidden windows that need no place beside the slide. */
  dock?: {
    label: string;
    isOpen: boolean;
    hasHidden?: boolean;
    onOpenChange: (isOpen: boolean) => void;
    /** Receives the element of the place, and null when the place goes away. */
    slotRef: Ref<HTMLDivElement>;
  };
  /** The element that scrolls the slide. */
  contentRef?: Ref<HTMLDivElement>;
  /**
   * The slide or the exit page, with everything that depends on a lab around it. It
   * brings the main landmark and reaches the rest of the frame through FramePlaces.
   */
  children: ReactNode;
}

const { compactWindow, outlineWidth: railWidth } = learnerLayout;
const phoneWindow = `@media ${learnerLayout.phoneWindow}`;
/** The part of the width in percent that a lab gets when it opens. */
const defaultDockShare = 42;
const gone = { display: 'none' };
/** A row below the header. Its text is never cut, so the row grows with it. */
function NoticeRow(row: {
  role?: 'note';
  'aria-hidden'?: 'true';
  children: ReactNode;
}) {
  return (
    <Stack
      direction="row"
      {...row}
      sx={{
        flex: 'none',
        alignItems: 'center',
        gap: 1,
        py: 1,
        px: 3,
        typography: 'body2',
        fontSize: productTokens.font.size.tip,

        overflowWrap: 'anywhere',
        backgroundColor: 'action.selected',
        borderBottom: 1,
        borderColor: 'divider',
        '& svg': { flex: 'none' },
      }}
    />
  );
}

/** Tells whether the LMS shows only a part of the lesson, without this element. */
function useIsOutOfView(element: HTMLElement | null) {
  const [isOutOfView, setIsOutOfView] = useState(false);
  useEffect(() => {
    if (!element) return undefined;
    const observer = new IntersectionObserver(
      (entries) =>
        setIsOutOfView(entries[entries.length - 1].intersectionRatio < 0.9),
      { threshold: 0.9 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return isOutOfView;
}

/**
 * The frame around a lesson: the header, the slide list, the slide with an optional
 * place for a lab beside it, and a bar with the slide controls. All data comes
 * through the props.
 */
export default function PlayerFrame({
  logo,
  barColours,
  courseTitle,
  readingTools,
  textSize,
  infoTools,
  saveStatus,
  visitNotice,
  dock,
  contentRef,
  children,
  ...contents
}: PlayerFrameProps) {
  const { lessonTitle, slides, activeIndex, onSelect } = contents;
  const { nav, palette } = useTheme();
  const barStyle = {
    bgcolor: barColours?.background ?? 'background.paper',
    ...(barColours?.icon && {
      '--rc-text': barColours.icon,
      '--rc-muted': barColours.icon,
      '--rc-link': barColours.icon,
      '--rc-focus': barColours.icon,
      '--rc-tint':
        productTokens.accent[surfaceMode(barColours.background, palette.mode)]
          .tint,
    }),
  };
  const isCompact = useMediaQuery(compactWindow, { noSsr: true });
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
  const singlePanel = useMediaQuery(learnerLayout.singlePanelWindow, {
    noSsr: true,
  });
  const [focused, setFocused] = useState(false);
  const [headingsOpen, setHeadingsOpen] = useState(false);
  const [isRailShown, setIsRailShown] = useDockOutline(Boolean(dock?.isOpen));
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [isCovered, setIsCovered] = useState(false);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [slideControls, setSlideControls] = useState<HTMLElement | null>(null);
  const [slide, setSlide] = useState<HTMLElement | null>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const isBarOutOfView = useIsOutOfView(bar);
  const [dockShare, setDockShare] = useState(defaultDockShare);
  const frameRef = useRef<HTMLDivElement>(null);
  const slideRef = useForkRef(contentRef, setSlide);
  const hadSlideFocus = useRef(false);

  // A panel that was open must not come back with a narrow window or an uncovered lesson.
  useEffect(() => {
    if (!isCompact || isCovered) setIsPanelOpen(false);
    if (isCompact) setFocused(false);
  }, [isCompact, isCovered]);

  // The learner chose another slide, so that one may take the focus.
  useEffect(() => {
    hadSlideFocus.current = false;
  }, [activeIndex]);

  // React would lift the attribute too late for the focus that a closing console
  // gives back, so the elements change here. The state keeps the next drawing equal.
  const setCovered = useCallback((next: boolean) => {
    frameRef.current
      ?.querySelectorAll('[data-lesson-part]')
      .forEach((part) => part.toggleAttribute('inert', next));
    setIsCovered(next);
  }, []);

  const showPageLinks = useCallback((open: boolean) => {
    if (open) setFocused(false);
    setHeadingsOpen(open);
  }, []);
  const isDockShown = Boolean(dock?.isOpen);
  const [narrowPane, setNarrowPane] = useState(false);
  useEffect(() => {
    // Measure the whole pane so opening the list cannot shrink its own measurement.
    const pane = slide?.parentElement;
    if (!pane || !isDockShown || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setNarrowPane(entry.contentRect.width <= learnerLayout.compactWidth);
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [slide, isDockShown]);
  const headingsDrawer = isCompact || (isDockShown && narrowPane);
  // A narrower pane must not open a modal and take focus from the divider.
  const [wasDrawer, setWasDrawer] = useState(headingsDrawer);
  if (wasDrawer !== headingsDrawer) {
    setWasDrawer(headingsDrawer);
    if (headingsDrawer) setHeadingsOpen(false);
  }
  const places = useMemo(
    () => ({
      headingsOpen: headingsOpen && !focused,
      headingsDrawer,
      setHeadingsOpen: showPageLinks,
      tools,
      slideControls,
      slide,
      setCovered,
      hadSlideFocus,
    }),
    [
      showPageLinks,
      focused,
      headingsOpen,
      headingsDrawer,
      tools,
      slideControls,
      slide,
      setCovered,
    ],
  );

  // A console that covers the window hides these parts. The place of the lab is not
  // among them, because the console may be in it. This version of React knows no
  // inert property and passes on the empty text, which turns the attribute on.
  const lessonPart = {
    'data-lesson-part': '',
    ...(isCovered ? { inert: '' } : {}),
  };

  const isFocused = focused && !isCompact && Boolean(slides[activeIndex]);
  const hideRail =
    (singlePanel && headingsOpen && !headingsDrawer) || isFocused;
  useEffect(() => {
    if (!focused) return;
    const leaveFocus = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !frameRef.current?.querySelector('[role="dialog"]')
      ) {
        event.preventDefault();
        setFocused(false);
      }
    };
    document.addEventListener('keydown', leaveFocus);
    return () => document.removeEventListener('keydown', leaveFocus);
  }, [focused]);
  const isRailVisible = !isCompact && isRailShown && !hideRail;
  const current = slides[activeIndex];

  // The summary shows the warning inline. Keep the same live region for
  // announcements when the learner moves between the summary and a slide.
  const inlineWarning = !current && saveStatus?.isWarning;
  const barStatus = !inlineWarning && saveStatus;
  const statusIcon = barStatus && (
    <Box
      aria-hidden="true"
      sx={{
        display: 'flex',
        flex: 'none',
        color: barStatus.isWarning ? 'warning.main' : 'success.main',
      }}
    >
      {barStatus.isWarning ? (
        <TriangleAlert size={controlSizes.smallIcon} />
      ) : (
        <CircleCheck size={controlSizes.smallIcon} />
      )}
    </Box>
  );

  const identity = (
    <>
      {logo && (
        <Box
          sx={{
            display: 'flex',
            flex: '0 1 auto',
            minWidth: 0,
            [phoneWindow]: gone,
          }}
        >
          {logo}
        </Box>
      )}
      <ToolButton
        variant="header"
        label={isRailVisible ? 'Hide navigation' : 'Course navigation'}
        Icon={isCompact ? Menu : isRailVisible ? PanelLeftClose : PanelLeftOpen}
        aria-expanded={isCompact ? isPanelOpen : isRailVisible}
        aria-haspopup={isCompact ? 'dialog' : undefined}
        onClick={() => {
          setFocused(false);
          if (hideRail) setHeadingsOpen(false);
          if (isCompact) setIsPanelOpen(true);
          else setIsRailShown(!isRailVisible);
        }}
      />
    </>
  );

  return (
    <Box
      ref={frameRef}
      data-reader=""
      sx={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minWidth: 0,
        height: '100%',
        color: 'text.primary',
        backgroundColor: 'background.default',
        ...(textSize && {
          '--rc-learner-body': `${learnerLayout.body[textSize]}px`,
        }),
      }}
    >
      <div {...lessonPart}>
        <SkipLink slide={slide} />
      </div>
      <Box
        component="header"
        {...lessonPart}
        sx={{
          display: 'flex',
          alignItems: 'center',
          flex: 'none',
          boxSizing: 'border-box',
          height: isCompact
            ? learnerLayout.compactHeader
            : learnerLayout.header,
          ...barStyle,
          pr: isCompact ? 1.5 : 3,
          [phoneWindow]: { pr: 0.625 },
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            flex: 'none',
            boxSizing: 'border-box',
            height: '100%',
            gap: 1.5,
            ...(isRailVisible
              ? {
                  width: railWidth,
                  justifyContent: 'space-between',
                  pl: 3,
                  pr: 1.5,
                  borderRight: 1,
                  borderColor: 'divider',
                }
              : {
                  maxWidth: '50%',
                  pl: isCompact ? 1 : 3,
                }),
          }}
        >
          {identity}
        </Box>
        <Typography
          noWrap
          title={courseTitle || lessonTitle}
          sx={{
            flex: 1,
            minWidth: 0,
            ml: isRailVisible ? 3.25 : 1,
            mr: isRailVisible ? 2.25 : 1,
            fontSize: learnerLayout.body.small,
            fontWeight: 600,
            letterSpacing: learnerLayout.courseTracking,
            lineHeight: learnerLayout.courseLeading,
            [phoneWindow]: {
              fontSize: learnerLayout.actionText,
              ml: 1.25,
              mr: 0.625,
            },
          }}
        >
          {courseTitle || lessonTitle}
        </Typography>
        <Stack
          role="group"
          aria-label="Lesson options"
          direction="row"
          sx={{
            alignItems: 'center',
            flex: 'none',
            gap: 0.5,
            [phoneWindow]: { gap: 0.125 },
          }}
        >
          <Box
            ref={setTools}
            sx={{ display: 'flex', alignItems: 'center', '&:empty': gone }}
          />
          {dock && (!isCompact || dock.hasHidden) && (
            <ToolButton
              variant="header"
              label="Split screen"
              Icon={Columns2}
              pressed={dock.isOpen && !dock.hasHidden}
              onClick={() =>
                dock.onOpenChange(!dock.isOpen || !!dock.hasHidden)
              }
            />
          )}
          {readingTools}
          {!isCompact && current && (
            <ToolButton
              variant="header"
              Icon={focused ? Minimize2 : Maximize2}
              label={focused ? 'Leave focus mode' : 'Focus mode'}
              pressed={focused}
              onClick={() => setFocused(!focused)}
            />
          )}
          {!isCompact && (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
              }}
            >
              {infoTools}
            </Box>
          )}
        </Stack>
      </Box>
      {visitNotice && (
        <NoticeRow role="note">
          <FlaskConical size={controlSizes.smallIcon} aria-hidden="true" />
          {visitNotice}
        </NoticeRow>
      )}
      {/* An LMS can show the lesson taller than the window. The status in the bar is
          then out of view at the top. It alone is read out, so this is for the eye. */}
      {barStatus && isBarOutOfView && (
        <NoticeRow aria-hidden="true">
          {statusIcon}
          <span>{barStatus.text}</span>
        </NoticeRow>
      )}
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {isRailVisible && (
          <Box
            {...lessonPart}
            sx={{
              display: 'flex',
              flex: 'none',
              boxSizing: 'border-box',
              width: railWidth,
              borderRight: 1,
              borderColor: nav.deselectedTabBorder,
            }}
          >
            <ContentsList {...contents} />
          </Box>
        )}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <PanelGroup
            direction="horizontal"
            onLayout={([, share]) => setDockShare(share ?? defaultDockShare)}
            // The bar stands below the slide and the lab, but between them in the page.
            // A console keeps the Tab key for its machine, so the keyboard would not
            // reach anything that comes after it.
            style={{
              display: 'grid',
              gridTemplateRows: 'minmax(0, 1fr) auto',
              gridTemplateColumns: isDockShown
                ? `minmax(0, ${100 - dockShare}fr) auto minmax(0, ${dockShare}fr)`
                : 'minmax(0, 1fr)',
            }}
          >
            <Panel
              id="player-slide"
              order={1}
              style={{ position: 'relative', display: 'flex' }}
            >
              <Box
                {...lessonPart}
                ref={slideRef}
                data-testid="player-slide-content"
                sx={{
                  height: '100%',
                  flex: 1,
                  minWidth: 0,
                  overflow: 'auto',
                  '&:has(main[data-reading-column])': {
                    scrollbarGutter: 'stable both-edges',
                  },
                }}
              >
                <FramePlacesContext.Provider value={places}>
                  {children}
                </FramePlacesContext.Provider>
              </Box>
              <Box
                {...lessonPart}
                data-contents-panel=""
                sx={{
                  width: learnerLayout.contentsWidth,
                  maxWidth: '100%',
                  borderLeft: 1,
                  borderColor: 'divider',
                  '&:empty': gone,
                }}
              />
            </Panel>
            <Box
              ref={setBar}
              sx={{
                gridRow: 2,
                gridColumn: '1 / -1',
                display: 'grid',
                gridTemplateColumns: 'minmax(0,1fr)',
                alignContent: 'center',
                alignItems: 'center',
                boxSizing: 'border-box',
                minHeight: current || barStatus ? learnerLayout.footer : 0,
                py: current || barStatus ? 1 : 0,
                ...(current || barStatus
                  ? {
                      [phoneWindow]: {
                        minHeight: 0,
                        py: 1.25,
                        px: 1.75,
                        fontSize: controlSizes.smallText,
                      },
                      [`@media ${learnerLayout.smallWindow}`]: {
                        px: 1.5,
                        py: 1.125,
                        paddingBottom:
                          'max(var(--rc-footer-pad),env(safe-area-inset-bottom))',
                        fontWeight: 500,
                      },
                    }
                  : {}),
                paddingInline: learnerLayout.footerInset,
                borderTop: 1,
                borderColor: 'divider',
                ...barStyle,
                typography: 'body2',
                fontSize: productTokens.font.size.tip,
              }}
            >
              <Stack
                direction="row"
                sx={{
                  gridRow: 1,
                  alignItems: 'center',
                  ...(!barStatus && { height: 0 }),
                  gap: 1,
                  justifyContent: 'center',
                  ...(barStatus && { pb: 1 }),
                }}
              >
                {statusIcon}
                {/* The region is on the page before its text, so a change is announced. */}
                <Box
                  role="status"
                  sx={
                    inlineWarning
                      ? visuallyHidden
                      : { minWidth: 0, overflowWrap: 'anywhere' }
                  }
                >
                  {saveStatus?.text}
                </Box>
              </Stack>
              {current && (
                <Stack
                  direction="row"
                  sx={{
                    gridArea: '2 / 1',
                    justifySelf: 'center',
                    alignItems: 'center',
                    fontVariantNumeric: 'tabular-nums',
                    letterSpacing: controlSizes.tracking,
                    lineHeight: learnerLayout.courseLeading,
                    pointerEvents: 'none',
                    color: 'text.secondary',
                  }}
                >
                  <Box component="span">{`${activeIndex + 1} of ${slides.length}`}</Box>
                  <Stack
                    component="span"
                    direction="row"
                    sx={{
                      alignItems: 'center',
                      gap: 0.5,
                      pl: 1.5,
                      ml: 1.5,
                      borderLeft: 1,
                      borderColor: 'divider',
                      [`@media ${learnerLayout.smallWindow}`]: visuallyHidden,
                    }}
                  >
                    {(current.result === 'passed' ||
                      current.result === 'completed') && (
                      <CircleCheck aria-hidden size={controlSizes.smallIcon} />
                    )}
                    {progressLabel(current, true)}
                  </Stack>
                </Stack>
              )}
              <Box
                {...lessonPart}
                ref={setSlideControls}
                sx={{ gridArea: '2 / 1', '&:empty': gone }}
              />
            </Box>
            {dock && isDockShown && (
              <>
                <Box
                  component={PanelResizeHandle}
                  {...lessonPart}
                  aria-label={`Resize ${dock.label}`}
                  // A mouse can hit the first pixels of the console beside it.
                  hitAreaMargins={{ fine: 0, coarse: 15 }}
                  sx={{
                    width: (theme) => theme.spacing(0.625),
                    backgroundColor: 'divider',
                    '&:hover, &:focus-visible, &[data-resize-handle-state="drag"]':
                      { backgroundColor: 'primary.main' },
                    '&:focus-visible': {
                      outline: `${controlSizes.focus}px solid`,
                      outlineColor: 'primary.main',
                    },
                  }}
                />
                <Panel
                  id="player-dock"
                  order={2}
                  defaultSize={defaultDockShare}
                  minSize={35}
                  maxSize={60}
                >
                  <Box
                    ref={dock.slotRef}
                    role="region"
                    aria-label={dock.label}
                    sx={{
                      height: '100%',
                      flex: 1,
                      minWidth: 0,
                      overflow: 'auto',
                    }}
                  />
                </Panel>
              </>
            )}
          </PanelGroup>
        </Box>
      </Box>
      <Drawer
        open={isCompact && isPanelOpen && !isCovered}
        onClose={() => setIsPanelOpen(false)}
        transitionDuration={isStill ? 0 : undefined}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-modal': true,
            'aria-label': 'Course navigation',
            sx: {
              width: learnerLayout.drawerWidth,
              '--rc-heading': nav.deselectedTabText,
              '--rc-text': nav.deselectedTabText,
              color: nav.deselectedTabText,
              backgroundColor: nav.tabPanel,
              backgroundImage: 'none',
            },
          },
        }}
      >
        <PanelTitle
          variant="reading"
          title="Course navigation"
          actions={
            logo && (
              <Box
                sx={{
                  display: 'none',
                  minWidth: 0,
                  [phoneWindow]: { display: 'flex', maxWidth: '30%' },
                }}
              >
                {logo}
              </Box>
            )
          }
          hideButton={
            <ToolButton
              label="Close panel"
              Icon={X}
              onClick={() => setIsPanelOpen(false)}
            />
          }
        />
        <ContentsList
          {...contents}
          tools={infoTools}
          onSelect={(index, destination) => {
            setIsPanelOpen(false);
            onSelect(index, destination);
          }}
        />
      </Drawer>
    </Box>
  );
}
