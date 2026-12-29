import { ReactNode, useLayoutEffect, useRef } from 'react';
import {
  Box,
  ButtonBase,
  LinearProgress,
  Typography,
  useTheme,
} from '@mui/material';
import { Check, Eye, Lock, LogOut, X } from 'lucide-react';

export interface SlideEntry {
  title: string;
  /** The result of the slide. Leave it out while there is none. */
  result?: 'passed' | 'failed' | 'completed' | 'viewed';
  /** Why the slide cannot be opened yet. Leave it out for an open slide. */
  lockedReason?: string;
}

export interface ContentsListProps {
  lessonTitle: string;
  slides: SlideEntry[];
  /** The index of the current slide. The number of slides stands for the exit page. */
  activeIndex: number;
  /** The progress of the lesson in percent. */
  progress: number;
  onSelect: (index: number) => void;
  /** Buttons that have no room in the header of a narrow window. */
  tools?: ReactNode;
}

const markSize = 22;
const iconSize = 14;

/** The name of a row for a screen reader. The marks in the row are only for the eye. */
function rowName({ title, result, lockedReason }: SlideEntry) {
  const name = result
    ? `${title}, ${result === 'viewed' ? 'viewed, not done' : result}`
    : title;
  return lockedReason ? `${name}, locked. ${lockedReason}` : name;
}

export const marks = {
  viewed: <Eye size={iconSize} />,
  completed: <Check size={iconSize} strokeWidth={2.4} />,
  passed: <Check size={iconSize} strokeWidth={2.4} />,
  failed: <X size={iconSize} strokeWidth={2.4} />,
};

/** The slides of a lesson with their results, the progress and the way out. */
export default function ContentsList({
  lessonTitle,
  slides,
  activeIndex,
  progress,
  onSelect,
  tools,
}: ContentsListProps) {
  const { nav, palette } = useTheme();
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const percent = Math.round(progress);

  // Only the list scrolls. The browser's own way would also move the panel around it.
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = currentRef.current;
    if (!list || !row) return;
    const listBox = list.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    if (rowBox.top < listBox.top) {
      list.scrollTop -= listBox.top - rowBox.top + markSize;
    } else if (rowBox.bottom > listBox.bottom) {
      list.scrollTop += rowBox.bottom - listBox.bottom + markSize;
    }
  }, [activeIndex]);

  const row = (isCurrent: boolean) => ({
    width: '100%',
    minHeight: 46,
    justifyContent: 'flex-start',
    gap: '11px',
    padding: '10px 11px',
    borderRadius: '9px',
    textAlign: 'left',
    fontFamily: 'inherit',
    fontSize: '13.5px',
    fontWeight: isCurrent ? 600 : 500,
    lineHeight: 1.42,
    overflowWrap: 'anywhere',
    color: isCurrent ? nav.selectedTabText : nav.deselectedTabText,
    backgroundColor: isCurrent ? nav.selectedTab : 'transparent',
    '&:hover': { backgroundColor: isCurrent ? nav.selectedTab : nav.tabHover },
    // The focus ring of a row lies over the rows beside it.
    '&:focus-visible': { zIndex: 1 },
    '&[aria-disabled="true"]': {
      cursor: 'not-allowed',
      backgroundColor: 'transparent',
    },
  });

  const mark = (isCurrent: boolean, result: SlideEntry['result']) => {
    // A theme can ask for marks without the colours for passed and failed.
    const hasColors = nav.shouldColorTabIndicator;
    const colors = result === 'failed' ? palette.error : palette.success;
    const fill =
      result && result !== 'viewed'
        ? hasColors
          ? colors.main
          : nav.deselectedTabText
        : undefined;
    const onFill = hasColors
      ? palette.background.paper
      : palette.primary.contrastText;
    return {
      display: 'grid',
      placeItems: 'center',
      flex: 'none',
      boxSizing: 'border-box',
      width: markSize,
      height: markSize,
      borderRadius: '50%',
      fontSize: '11.5px',
      fontVariantNumeric: 'tabular-nums',
      ...(isCurrent
        ? { color: nav.selectedTab, backgroundColor: nav.selectedTabText }
        : {
            color: fill ? onFill : palette.text.secondary,
            backgroundColor: fill ?? palette.background.default,
            border: `1px solid ${fill ?? nav.deselectedTabBorder}`,
          }),
    };
  };

  const isExit = activeIndex === slides.length;

  return (
    <Box
      component="nav"
      aria-label="Slides"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        typography: 'body2',
        color: nav.deselectedTabText,
        backgroundColor: nav.tabPanel,
      }}
    >
      <Box
        data-testid="player-progress-bar"
        data-progress={String(percent)}
        sx={{ flex: 'none', padding: '28px 24px 24px' }}
      >
        <Box
          aria-hidden="true"
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            marginBottom: '11px',
            fontSize: '13px',
            fontWeight: 500,
          }}
        >
          <span>Slide progress</span>
          <Box
            component="span"
            data-testid="player-progress-label"
            sx={{ fontWeight: 600 }}
          >{`${percent}%`}</Box>
        </Box>
        <LinearProgress
          variant="determinate"
          aria-label="Slide progress"
          value={percent}
          sx={{
            height: 5,
            borderRadius: '10px',
            backgroundColor: nav.progressBar,
            '& .MuiLinearProgress-bar': {
              borderRadius: '10px',
              backgroundColor: nav.progressBarFill,
            },
          }}
        />
      </Box>
      {/* The list keeps room for two rows. In a very low window the whole panel scrolls. */}
      <Box
        ref={listRef}
        sx={{ flex: 1, minHeight: 112, overflowY: 'auto', padding: '6px 12px' }}
      >
        <Typography
          component="h2"
          sx={{
            padding: '7px 11px',
            fontFamily: 'inherit',
            fontSize: '11px',
            fontWeight: 600,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            overflowWrap: 'anywhere',
          }}
        >
          {lessonTitle}
        </Typography>
        <Box
          component="ul"
          role="list"
          data-testid="player-slide-nav"
          sx={{ listStyle: 'none', margin: 0, padding: 0 }}
        >
          {slides.map((slide, index) => {
            const { title, result, lockedReason } = slide;
            const isCurrent = index === activeIndex;
            return (
              // The slides of a lesson keep their order, and titles can repeat.
              <Box component="li" key={index} sx={{ marginBlock: '2px' }}>
                {/* A locked row stays in the focus order, so its reason can be read. */}
                <ButtonBase
                  ref={isCurrent ? currentRef : undefined}
                  disableRipple
                  data-testid={`player-slide-tab-${index}`}
                  aria-label={rowName(slide)}
                  aria-current={isCurrent ? 'page' : undefined}
                  aria-disabled={lockedReason ? true : undefined}
                  onClick={() => {
                    if (!lockedReason) onSelect(index);
                  }}
                  sx={row(isCurrent)}
                >
                  <Box
                    component="span"
                    aria-hidden="true"
                    sx={mark(isCurrent, result)}
                  >
                    {result ? marks[result] : index + 1}
                  </Box>
                  <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                    {title}
                    {lockedReason && (
                      <Box
                        component="span"
                        sx={{ display: 'block', fontSize: '12px' }}
                      >
                        {lockedReason}
                      </Box>
                    )}
                  </Box>
                  {lockedReason && <Lock size={iconSize} aria-hidden="true" />}
                </ButtonBase>
              </Box>
            );
          })}
        </Box>
      </Box>
      <Box
        sx={{
          flex: 'none',
          padding: '12px',
          borderTop: `1px solid ${nav.deselectedTabBorder}`,
        }}
      >
        {tools && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', marginBottom: '4px' }}>
            {tools}
          </Box>
        )}
        <ButtonBase
          disableRipple
          data-testid="player-exit-tab"
          aria-current={isExit ? 'page' : undefined}
          onClick={() => onSelect(slides.length)}
          sx={row(isExit)}
        >
          <Box component="span" sx={{ display: 'grid', width: markSize }}>
            <LogOut
              size={17}
              aria-hidden="true"
              style={{ justifySelf: 'center' }}
            />
          </Box>
          Exit
        </ButtonBase>
      </Box>
    </Box>
  );
}
