import { ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Box,
  ButtonBase,
  LinearProgress,
  Typography,
  useTheme,
} from '@mui/material';
import {
  controlSizes,
  learnerLayout,
  productTokens,
  readingLayout,
} from '../../../../styles/theme';
import {
  Check,
  ClipboardCheck,
  ChevronDown,
  ChevronRight,
  Lock,
  LogOut,
  X,
} from 'lucide-react';

export interface SlideEntry {
  title: string;
  activityRequired?: boolean;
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
  canNavigate?: boolean;
  showExit?: boolean;
  onSelect: (index: number, destination?: 'exit') => void;
  /** Buttons that have no room in the header of a narrow window. */
  tools?: ReactNode;
}

const { markSize } = learnerLayout;
const iconSize = controlSizes.smallIcon;

export function progressLabel(slide: SlideEntry, current = false) {
  if (slide.result === 'failed')
    return current ? 'Review score' : 'Below passing score';
  if (slide.result === 'completed' || slide.result === 'passed')
    return 'Complete';
  if (slide.activityRequired) return 'Activity required';
  if (current) return 'Reading';
  return slide.result === 'viewed' ? 'Reading left' : 'Not viewed';
}

/** The name of a row for a screen reader. The marks in the row are only for the eye. */
function rowName(slide: SlideEntry) {
  const { title, result, lockedReason } = slide;
  const name = result
    ? `${title}, ${result === 'viewed' ? progressLabel(slide) : result}`
    : title;
  return lockedReason ? `${name}, locked. ${lockedReason}` : name;
}

export const marks = {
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
  canNavigate = true,
  showExit = true,
  onSelect,
  tools,
}: ContentsListProps) {
  const { nav, palette } = useTheme();
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const percent = Math.round(progress);
  const group = useId();
  const [foldedAt, setFoldedAt] = useState<number>();
  const expanded = foldedAt !== activeIndex;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  useLayoutEffect(() => setFoldedAt(undefined), [activeIndex]);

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
  }, [activeIndex, expanded]);

  const row = (isCurrent: boolean) => ({
    width: '100%',
    minHeight: learnerLayout.rowHeight,
    [`@media ${learnerLayout.phoneWindow}`]: { minHeight: controlSizes.touch },
    justifyContent: 'flex-start',
    gap: `${learnerLayout.rowGap}px`,
    py: 1.25,
    px: 1.5,
    borderRadius: `${learnerLayout.rowRadius}px`,
    letterSpacing: controlSizes.tracking,
    textAlign: 'left',
    fontFamily: 'inherit',
    fontSize: readingLayout.courseText,
    fontWeight: 500,
    lineHeight: learnerLayout.rowLeading,
    overflowWrap: 'anywhere',
    color: isCurrent ? nav.selectedTabText : nav.deselectedTabText,
    backgroundColor: isCurrent ? nav.selectedTab : 'transparent',
    boxShadow: isCurrent ? learnerLayout.currentShadow : 'none',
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
      fontSize: readingLayout.caption,
      fontWeight: 500,
      fontVariantNumeric: 'tabular-nums',
      ...(isCurrent
        ? { color: nav.selectedTab, backgroundColor: nav.selectedTabText }
        : {
            color: fill ? onFill : palette.text.secondary,
            backgroundColor: fill ?? palette.background.default,
            border: 1,
            borderColor: fill ?? nav.deselectedTabBorder,
          }),
    };
  };

  const endRow = (selected: boolean) => ({
    ...row(selected),
    minHeight: learnerLayout.actionHeight,
    fontSize: controlSizes.text,
    lineHeight: controlSizes.leading,
    gap: 1.5,
    py: 0.75,
    borderRadius: 1,
    '@media (pointer: coarse)': { minHeight: controlSizes.touch },
  });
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
        sx={{ flex: 'none', p: 3, pt: 3.5 }}
      >
        <Box
          aria-hidden="true"
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            mb: 1.375,
            letterSpacing: controlSizes.tracking,
            lineHeight: learnerLayout.courseLeading,
            fontSize: productTokens.font.size.tip,
            fontWeight: 500,
          }}
        >
          <span>Lesson progress</span>
          <Box
            component="span"
            data-testid="player-progress-label"
            sx={{
              fontWeight: productTokens.font.buttonWeight,
              color: 'primary.main',
            }}
          >{`${percent}%`}</Box>
        </Box>
        <LinearProgress
          variant="determinate"
          aria-label="Lesson progress"
          aria-description="Includes slides and required activities."
          title="Includes slides and required activities."
          value={percent}
          sx={{
            height: learnerLayout.progressHeight,
            borderRadius: 1,
            backgroundColor: nav.progressBar,
            '& .MuiLinearProgress-bar': {
              borderRadius: 1,
              backgroundColor: nav.progressBarFill,
            },
          }}
        />
      </Box>
      {/* The list keeps room for two rows. In a very low window the whole panel scrolls. */}
      <Box
        ref={listRef}
        sx={{
          flex: 1,
          minHeight: learnerLayout.rowHeight * 2,
          overflowY: 'auto',
          pt: 0.25,
          [`@media ${learnerLayout.phoneWindow}`]: { pt: 1.375 },
          pb: 2.5,
          px: 1.5,
        }}
      >
        <Typography component="h2" color={nav.deselectedTabText}>
          <ButtonBase
            aria-controls={group}
            aria-expanded={expanded}
            onClick={() => setFoldedAt(expanded ? activeIndex : undefined)}
            sx={{
              width: '100%',
              minHeight: controlSizes.target,
              my: -0.25,
              lineHeight: controlSizes.leading,
              '@media (pointer: coarse)': {
                minHeight: controlSizes.touch,
                my: 0,
              },
              px: 1.5,
              py: 0.75,
              justifyContent: 'space-between',
              gap: 1,
              textAlign: 'left',
              borderRadius: 1,
              fontFamily: 'var(--rc-ui)',
              fontSize: controlSizes.badgeText,
              fontWeight: productTokens.font.buttonWeight,
              letterSpacing: learnerLayout.groupTracking,
              textTransform: 'uppercase',
              overflowWrap: 'anywhere',
              '&:hover': { backgroundColor: nav.tabHover },
              '& svg': { flex: 'none' },
            }}
          >
            {lessonTitle}
            <Chevron
              size={iconSize}
              strokeWidth={controlSizes.stroke}
              aria-hidden
            />
          </ButtonBase>
        </Typography>
        <Box
          component="ul"
          hidden={!expanded}
          id={group}
          role="list"
          data-testid="player-slide-nav"
          sx={{ listStyle: 'none', margin: 0, padding: 0 }}
        >
          {slides.map((slide, index) => {
            const { title, result, lockedReason } = slide;
            const isCurrent = index === activeIndex;
            return (
              // The slides of a lesson keep their order, and titles can repeat.
              <Box
                component="li"
                key={index}
                sx={{ mt: 0.25, '& + &': { mt: 0.5 } }}
              >
                {/* A locked row stays in the focus order, so its reason can be read. */}
                <ButtonBase
                  ref={isCurrent ? currentRef : undefined}
                  data-testid={`player-slide-tab-${index}`}
                  disabled={!canNavigate}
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
                    {result && result !== 'viewed' ? marks[result] : index + 1}
                  </Box>
                  <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                    {title}
                    {lockedReason && (
                      <Box
                        component="span"
                        sx={{
                          display: 'block',
                          fontSize: readingLayout.caption,
                        }}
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
          py: 1.5,
          px: 1.75,
          borderTop: 1,
          borderColor: nav.deselectedTabBorder,
        }}
      >
        {tools && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', mb: 0.5 }}>{tools}</Box>
        )}
        <ButtonBase
          data-testid="player-summary-tab"
          aria-current={isExit ? 'page' : undefined}
          onClick={() => onSelect(slides.length)}
          sx={endRow(isExit)}
        >
          <ClipboardCheck
            size={controlSizes.toolbarIcon}
            strokeWidth={controlSizes.stroke}
            aria-hidden
          />
          Lesson summary
        </ButtonBase>
        {showExit && (
          <ButtonBase
            data-testid="player-exit-tab"
            onClick={() => onSelect(slides.length, 'exit')}
            sx={endRow(false)}
          >
            <LogOut
              size={controlSizes.toolbarIcon}
              strokeWidth={controlSizes.stroke}
              aria-hidden
            />
            Exit lesson
          </ButtonBase>
        )}
      </Box>
    </Box>
  );
}
