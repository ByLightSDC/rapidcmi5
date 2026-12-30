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
  IconButton,
  Stack,
  Tooltip,
  Typography,
  useForkRef,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  CircleCheck,
  Columns2,
  FlaskConical,
  Menu,
  PanelLeftClose,
  TriangleAlert,
  X,
} from 'lucide-react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import ContentsList, { ContentsListProps } from './ContentsList';
import { FramePlacesContext } from './FramePlaces';
import { useDockOutline } from './useDockOutline';
import SkipLink from '../Menu/SkipLink';
import { TOOLTIP_ENTER_DELAY, TOOLTIP_ENTER_NEXT_DELAY } from '../Menu/shared';

export interface PlayerFrameProps extends Omit<ContentsListProps, 'tools'> {
  /** The logo of the course. A phone shows it above the slide list. */
  logo?: ReactNode;
  /**
   * Buttons that move below the slide list in a narrow window. They take their colour
   * from around them, because the list can be dark on a light page.
   */
  infoTools?: ReactNode;
  /** What the learner should know about saving. Leave it out while saving works. */
  saveStatus?: { text: string; isWarning?: boolean };
  /** A notice for the whole visit, such as that this is a test. */
  visitNotice?: string;
  /**
   * A place beside the slide for a lab. Leave it out while no console is docked,
   * because the button would only open an empty place. The lab gives the place up in
   * a narrow window, once its console has left it with the focus.
   */
  dock?: {
    label: string;
    isOpen: boolean;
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

/** Below this window width the slide list opens over the slide. */
const railMinWidth = 920;
const compactWindow = `(max-width: ${railMinWidth - 0.05}px)`;
const phoneWindow = '@media (max-width: 740px)';
const railWidth = 'clamp(268px, 20.6vw, 316px)';
const iconSize = 20;
/** The part of the width in percent that a lab gets when it opens. */
const defaultDockShare = 42;
const gone = { display: 'none' };
const logoImage = {
  '& img': { display: 'block', maxWidth: '100%', maxHeight: 32 },
};

function FrameButton({
  label,
  icon,
  ...button
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  'aria-expanded'?: boolean;
  'aria-haspopup'?: 'dialog';
  'aria-pressed'?: boolean;
}) {
  return (
    <Tooltip
      title={label}
      enterDelay={TOOLTIP_ENTER_DELAY}
      enterNextDelay={TOOLTIP_ENTER_NEXT_DELAY}
    >
      <IconButton
        aria-label={label}
        {...button}
        sx={{
          flex: 'none',
          width: 40,
          height: 40,
          borderRadius: 1,
          color: 'inherit',
          '&[aria-pressed="true"]': {
            color: 'primary.main',
            backgroundColor: 'action.selected',
          },
          '@media (pointer: coarse)': { width: 44, height: 44 },
        }}
      >
        {icon}
      </IconButton>
    </Tooltip>
  );
}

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
        gap: '8px',
        padding: '8px 24px',
        typography: 'body2',
        fontSize: '13px',
        lineHeight: '18px',
        overflowWrap: 'anywhere',
        backgroundColor: 'action.selected',
        borderBottom: '1px solid',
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

const resultText = {
  viewed: 'Viewed, not done',
  completed: 'Completed',
  passed: 'Passed',
  failed: 'Failed',
};

/**
 * The frame around a lesson: the header, the slide list, the slide with an optional
 * place for a lab beside it, and a bar with the slide controls. All data comes
 * through the props.
 */
export default function PlayerFrame({
  logo,
  infoTools,
  saveStatus,
  visitNotice,
  dock,
  contentRef,
  children,
  ...contents
}: PlayerFrameProps) {
  const { lessonTitle, slides, activeIndex, onSelect } = contents;
  const { nav, button } = useTheme();
  const isCompact = useMediaQuery(compactWindow, { noSsr: true });
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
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

  const places = useMemo(
    () => ({ tools, slideControls, slide, setCovered, hadSlideFocus }),
    [tools, slideControls, slide, setCovered],
  );

  // A console that covers the window hides these parts. The place of the lab is not
  // among them, because the console may be in it. This version of React knows no
  // inert property and passes on the empty text, which turns the attribute on.
  const lessonPart = {
    'data-lesson-part': '',
    ...(isCovered ? { inert: '' } : {}),
  };

  const isRailVisible = !isCompact && isRailShown;
  const isDockShown = Boolean(dock?.isOpen);
  const current = slides[activeIndex];

  const statusIcon = saveStatus && (
    <Box
      aria-hidden="true"
      sx={{
        display: 'flex',
        flex: 'none',
        color: saveStatus.isWarning ? 'warning.main' : 'success.main',
      }}
    >
      {saveStatus.isWarning ? (
        <TriangleAlert size={18} />
      ) : (
        <CircleCheck size={18} />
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
            ...logoImage,
            [phoneWindow]: gone,
          }}
        >
          {logo}
        </Box>
      )}
      <FrameButton
        label={isRailVisible ? 'Hide navigation' : 'Course navigation'}
        icon={
          isRailVisible ? (
            <PanelLeftClose size={iconSize} />
          ) : (
            <Menu size={iconSize} />
          )
        }
        aria-expanded={isCompact ? isPanelOpen : isRailShown}
        aria-haspopup={isCompact ? 'dialog' : undefined}
        onClick={() =>
          isCompact ? setIsPanelOpen(true) : setIsRailShown(!isRailShown)
        }
      />
    </>
  );

  return (
    <Box
      ref={frameRef}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minWidth: 0,
        height: '100%',
        color: 'text.primary',
        backgroundColor: 'background.default',
      }}
    >
      <div {...lessonPart}>
        <SkipLink />
      </div>
      <Box
        component="header"
        {...lessonPart}
        sx={{
          display: 'flex',
          alignItems: 'center',
          flex: 'none',
          boxSizing: 'border-box',
          height: isCompact ? 56 : 65,
          paddingRight: isCompact ? '8px' : '24px',
          borderBottom: '1px solid',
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
            gap: '12px',
            ...(isRailVisible
              ? {
                  width: railWidth,
                  justifyContent: 'space-between',
                  padding: '0 12px 0 24px',
                  borderRight: '1px solid',
                  borderColor: 'divider',
                }
              : {
                  maxWidth: '50%',
                  paddingLeft: isCompact ? '8px' : '24px',
                }),
          }}
        >
          {identity}
        </Box>
        <Typography
          noWrap
          title={lessonTitle}
          sx={{
            flex: 1,
            minWidth: 0,
            marginInline: isRailVisible ? '26px 18px' : '8px',
            fontSize: '15px',
            fontWeight: 600,
            letterSpacing: '-0.023em',
          }}
        >
          {lessonTitle}
        </Typography>
        <Stack
          role="group"
          aria-label="Lesson options"
          direction="row"
          sx={{ alignItems: 'center', flex: 'none', gap: '4px' }}
        >
          <Box
            ref={setTools}
            sx={{ display: 'flex', alignItems: 'center', '&:empty': gone }}
          />
          {dock && !isCompact && (
            <FrameButton
              label="Split screen"
              icon={<Columns2 size={iconSize} />}
              aria-pressed={dock.isOpen}
              onClick={() => dock.onOpenChange(!dock.isOpen)}
            />
          )}
          {!isCompact && (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                color: button.iconColor,
              }}
            >
              {infoTools}
            </Box>
          )}
        </Stack>
      </Box>
      {visitNotice && (
        <NoticeRow role="note">
          <FlaskConical size={16} aria-hidden="true" />
          {visitNotice}
        </NoticeRow>
      )}
      {/* An LMS can show the lesson taller than the window. The status in the bar is
          then out of view at the top. It alone is read out, so this is for the eye. */}
      {saveStatus && isBarOutOfView && (
        <NoticeRow aria-hidden="true">
          {statusIcon}
          <span>{saveStatus.text}</span>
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
              borderRight: `1px solid ${nav.deselectedTabBorder}`,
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
            <Panel id="player-slide" order={1} style={{ position: 'relative' }}>
              {/* The outline of the slide is drawn into this element. It lies over the
                  slide and lets the pointer through. */}
              <Box
                {...lessonPart}
                id="toc-portal-target"
                sx={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  '& > *': { pointerEvents: 'auto' },
                }}
              />
              <Box
                {...lessonPart}
                ref={slideRef}
                data-testid="player-slide-content"
                sx={{ height: '100%', overflow: 'auto' }}
              >
                <FramePlacesContext.Provider value={places}>
                  {children}
                </FramePlacesContext.Provider>
              </Box>
            </Panel>
            <Stack
              ref={setBar}
              direction="row"
              sx={{
                gridRow: 2,
                gridColumn: '1 / -1',
                alignItems: 'center',
                boxSizing: 'border-box',
                // A message is never cut, so the bar grows with it.
                minHeight: 66,
                gap: '8px 16px',
                paddingBlock: '8px',
                paddingInline: 'clamp(16px, 3vw, 44px)',
                borderTop: '1px solid',
                borderColor: 'divider',
                typography: 'body2',
                fontSize: '13px',
                ...(saveStatus && { [phoneWindow]: { flexWrap: 'wrap' } }),
              }}
            >
              <Box
                sx={{
                  flex: 'none',
                  color: 'text.secondary',
                  fontVariantNumeric: 'tabular-nums',
                  // On a phone a message takes the room of the count, but a warning
                  // gets a row of its own.
                  ...(saveStatus &&
                    !saveStatus.isWarning && { [phoneWindow]: gone }),
                }}
              >
                {current
                  ? `${activeIndex + 1} of ${slides.length}${
                      current.result ? ` · ${resultText[current.result]}` : ''
                    }`
                  : 'Exit'}
              </Box>
              {/* The messages while the lesson is loaded are drawn into this element. */}
              <Box
                id="error-portal"
                sx={{ minWidth: 0, overflow: 'hidden', '&:empty': gone }}
              />
              <Stack
                direction="row"
                sx={{
                  flex: 1,
                  minWidth: 0,
                  alignItems: 'center',
                  gap: '8px',
                  ...(saveStatus && {
                    [phoneWindow]: { flex: '1 1 auto', order: -1 },
                  }),
                }}
              >
                {statusIcon}
                {/* The region is on the page before its text, so a change is announced. */}
                <Box
                  role="status"
                  sx={{
                    minWidth: 0,
                    lineHeight: '17px',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {saveStatus?.text}
                </Box>
              </Stack>
              <Box
                {...lessonPart}
                ref={setSlideControls}
                sx={{
                  flex: 'none',
                  marginLeft: 'auto',
                  '&:empty': gone,
                  // The controls float over the slide on their own. Here they have a bar.
                  '& > [role="toolbar"]': {
                    position: 'static',
                    transform: 'none',
                    boxShadow: 'none',
                  },
                }}
              />
            </Stack>
            {dock && isDockShown && (
              <>
                <Box
                  component={PanelResizeHandle}
                  {...lessonPart}
                  aria-label={`Resize ${dock.label}`}
                  // A mouse can hit the first pixels of the console beside it.
                  hitAreaMargins={{ fine: 0, coarse: 15 }}
                  sx={{
                    width: '5px',
                    backgroundColor: 'divider',
                    '&:hover, &:focus-visible, &[data-resize-handle-state="drag"]':
                      { backgroundColor: 'primary.main' },
                    '&:focus-visible': {
                      outline: '3px solid',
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
                    sx={{ height: '100%', overflow: 'auto' }}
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
              width: 'min(100%, 450px)',
              color: nav.deselectedTabText,
              backgroundColor: nav.tabPanel,
              backgroundImage: 'none',
            },
          },
        }}
      >
        <Stack
          direction="row"
          sx={{
            flex: 'none',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 8px 8px 24px',
            borderBottom: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Typography sx={{ fontSize: '15px', fontWeight: 600 }}>
            Course navigation
          </Typography>
          <FrameButton
            label="Close panel"
            icon={<X size={iconSize} />}
            onClick={() => setIsPanelOpen(false)}
          />
        </Stack>
        {logo && (
          <Box
            sx={{
              display: 'none',
              flex: 'none',
              padding: '16px 24px 0',
              ...logoImage,
              [phoneWindow]: { display: 'flex' },
            }}
          >
            {logo}
          </Box>
        )}
        <ContentsList
          {...contents}
          tools={infoTools}
          onSelect={(index) => {
            setIsPanelOpen(false);
            onSelect(index);
          }}
        />
      </Drawer>
    </Box>
  );
}
