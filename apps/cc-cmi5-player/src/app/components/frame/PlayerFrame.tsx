import { ReactNode, Ref, useEffect, useState } from 'react';
import {
  Box,
  Drawer,
  IconButton,
  Stack,
  Tooltip,
  Typography,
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
import SkipLink from '../Menu/SkipLink';
import { TOOLTIP_ENTER_DELAY, TOOLTIP_ENTER_NEXT_DELAY } from '../Menu/shared';

export interface PlayerFrameProps extends Omit<ContentsListProps, 'tools'> {
  /** The logo of the course. A phone has no room for it. */
  logo?: ReactNode;
  /** Buttons that stay in the header at every width, such as the autograders. */
  tools?: ReactNode;
  /** Buttons that move below the slide list in a narrow window. */
  infoTools?: ReactNode;
  /** The previous and next buttons with the animation control. */
  slideControls?: ReactNode;
  /** What the learner should know about saving. Leave it out while saving works. */
  saveStatus?: { text: string; isWarning?: boolean };
  /** A notice for the whole visit, such as that this is a test. */
  visitNotice?: string;
  /** A place beside the slide for a lab. A narrow window has none. */
  dock?: {
    label: string;
    isOpen: boolean;
    onOpenChange: (isOpen: boolean) => void;
    /** Receives the element of the place, and null when the place goes away. */
    slotRef: Ref<HTMLDivElement>;
  };
  /**
   * A console covers the whole window. The parts of the frame that it hides then
   * take no focus. The place of the lab stays in use, because the console may be in it.
   */
  isCovered?: boolean;
  /** The element that scrolls the slide. */
  contentRef?: Ref<HTMLDivElement>;
  /** The slide or the exit page. It brings the main landmark. */
  children: ReactNode;
}

/** Below this window width the slide list opens over the slide. */
const railMinWidth = 920;
const compactWindow = `(max-width: ${railMinWidth - 0.05}px)`;
const phoneWindow = '@media (max-width: 740px)';
const railWidth = 'clamp(268px, 20.6vw, 316px)';
const iconSize = 20;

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
          color: 'text.primary',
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

const resultText = { passed: 'Complete', failed: 'Not passed' };

/**
 * The frame around a lesson: the header, the slide list, the slide with an optional
 * place for a lab beside it, and a bar with the slide controls. All data comes
 * through the props.
 */
export default function PlayerFrame({
  logo,
  tools,
  infoTools,
  slideControls,
  saveStatus,
  visitNotice,
  dock,
  isCovered = false,
  contentRef,
  children,
  ...contents
}: PlayerFrameProps) {
  const { lessonTitle, slides, activeIndex, onSelect } = contents;
  const { nav } = useTheme();
  const isCompact = useMediaQuery(compactWindow, { noSsr: true });
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
  const [isRailShown, setIsRailShown] = useState(true);
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  // A panel that was open must not come back with a narrow window or an uncovered lesson.
  useEffect(() => {
    if (!isCompact || isCovered) setIsPanelOpen(false);
  }, [isCompact, isCovered]);

  // This version of React knows no inert property and passes on the empty text, which
  // turns the attribute on.
  const covered = isCovered ? { inert: '' } : {};

  const isRailVisible = !isCompact && isRailShown;
  const current = slides[activeIndex];

  const identity = (
    <>
      {logo && (
        <Box
          sx={{
            display: 'flex',
            flex: '0 1 auto',
            minWidth: 0,
            '& img': { display: 'block', maxWidth: '100%', maxHeight: 32 },
            [phoneWindow]: { display: 'none' },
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
      <div {...covered}>
        <SkipLink />
      </div>
      <Box
        component="header"
        {...covered}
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
          {tools}
          {dock && !isCompact && (
            <FrameButton
              label="Split screen"
              icon={<Columns2 size={iconSize} />}
              aria-pressed={dock.isOpen}
              onClick={() => dock.onOpenChange(!dock.isOpen)}
            />
          )}
          {!isCompact && infoTools}
        </Stack>
      </Box>
      {visitNotice && (
        <Stack
          role="note"
          direction="row"
          sx={{
            flex: 'none',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 24px',
            typography: 'body2',
            fontSize: '13px',
            lineHeight: '18px',
            backgroundColor: 'action.selected',
            borderBottom: '1px solid',
            borderColor: 'divider',
            '& svg': { flex: 'none' },
          }}
        >
          <FlaskConical size={16} aria-hidden="true" />
          {visitNotice}
        </Stack>
      )}
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {isRailVisible && (
          <Box
            {...covered}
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
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            minWidth: 0,
          }}
        >
          <Box sx={{ flex: 1, minHeight: 0 }}>
            <PanelGroup direction="horizontal">
              <Panel id="player-slide" order={1}>
                <Box
                  {...covered}
                  ref={contentRef}
                  data-testid="player-slide-content"
                  sx={{ height: '100%', overflow: 'auto' }}
                >
                  {children}
                </Box>
              </Panel>
              {dock?.isOpen && !isCompact && (
                <>
                  <Box
                    component={PanelResizeHandle}
                    {...covered}
                    aria-label={`Resize ${dock.label}`}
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
                    defaultSize={45}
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
          <Stack
            direction="row"
            sx={{
              flex: 'none',
              alignItems: 'center',
              boxSizing: 'border-box',
              // The height never changes. A message that made the slide shorter could
              // move its end out of sight, and the end must be seen to count as read.
              height: 66,
              gap: '16px',
              paddingInline: 'clamp(16px, 3vw, 44px)',
              borderTop: '1px solid',
              borderColor: 'divider',
              typography: 'body2',
              fontSize: '13px',
            }}
          >
            <Box
              sx={{
                flex: 'none',
                color: 'text.secondary',
                fontVariantNumeric: 'tabular-nums',
                // A phone has room for the count or for the message.
                ...(saveStatus && { [phoneWindow]: { display: 'none' } }),
              }}
            >
              {current
                ? `${activeIndex + 1} of ${slides.length}${
                    current.result ? ` · ${resultText[current.result]}` : ''
                  }`
                : 'Exit'}
            </Box>
            {/* The messages while the lesson is loaded are drawn into this element. */}
            <Box id="error-portal" sx={{ minWidth: 0, overflow: 'hidden' }} />
            <Stack
              direction="row"
              sx={{ flex: 1, minWidth: 0, alignItems: 'center', gap: '8px' }}
            >
              {saveStatus && (
                <Box
                  aria-hidden="true"
                  sx={{
                    display: 'flex',
                    flex: 'none',
                    color: saveStatus.isWarning
                      ? 'warning.main'
                      : 'success.main',
                  }}
                >
                  {saveStatus.isWarning ? (
                    <TriangleAlert size={18} />
                  ) : (
                    <CircleCheck size={18} />
                  )}
                </Box>
              )}
              {/* The region is on the page before its text, so a change is announced. */}
              <Box
                role="status"
                sx={{
                  minWidth: 0,
                  lineHeight: '17px',
                  display: '-webkit-box',
                  WebkitBoxOrient: 'vertical',
                  WebkitLineClamp: 3,
                  overflow: 'hidden',
                }}
              >
                {saveStatus?.text}
              </Box>
            </Stack>
            {slideControls && (
              <Box
                {...covered}
                sx={{
                  flex: 'none',
                  // The controls float over the slide on their own. Here they have a bar.
                  '& > [role="toolbar"]': {
                    position: 'static',
                    transform: 'none',
                    boxShadow: 'none',
                  },
                }}
              >
                {slideControls}
              </Box>
            )}
          </Stack>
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
