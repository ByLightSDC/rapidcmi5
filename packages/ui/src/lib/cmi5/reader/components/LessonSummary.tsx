import type { ReactNode } from 'react';
import { Box, ListItemButton, Stack, Typography } from '@mui/material';
import { ChevronRight, Circle, ClipboardList, Play } from 'lucide-react';
import { progressLabel, marks, type SlideEntry } from './frame/ContentsList';
import {
  readingLayout,
  controlSizes,
  learnerLayout,
} from '../../../styles/theme';
import { ToolbarButton } from '../../../inputs/buttons/ToolButton';

interface SummaryProps {
  slides: SlideEntry[];
  onSelect?: (index: number) => void;
  canNavigate?: boolean;
  hasEnded?: boolean;
  status?: ReactNode;
  alerts?: ReactNode;
  exit?: ReactNode;
  note?: ReactNode;
}

export function LessonSummary({
  slides,
  onSelect,
  canNavigate = true,
  hasEnded = false,
  status,
  alerts,
  exit,
  note,
}: SummaryProps) {
  const isFinished = (slide: SlideEntry) =>
    slide.result === 'completed' || slide.result === 'passed';
  const resume = slides.findIndex(
    (slide) => !isFinished(slide) && !slide.lockedReason,
  );
  const completed = slides.filter(isFinished).length;
  return (
    <Box
      data-testid="player-exit-slide"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: hasEnded ? 'center' : 'flex-start',
        minHeight: '100%',
        gap: 3,
        boxSizing: 'border-box',
        width: `min(${learnerLayout.summaryWidth}px, calc(100% - ${learnerLayout.columnInset}px))`,
        mx: 'auto',
        pt: `${learnerLayout.summaryTop}px`,
        pb: 2.25,
        [learnerLayout.narrow.query]: {
          width: `calc(100% - ${learnerLayout.narrow.columnInset}px)`,
        },
        [learnerLayout.phone.query]: {
          pt: `${learnerLayout.summaryPhoneTop}px`,
          width: `calc(100% - ${learnerLayout.phone.columnInset}px)`,
        },
      }}
    >
      {status}
      {!hasEnded && (
        <Stack alignItems="center" gap={1.75} width="100%">
          <Box
            sx={{
              display: 'grid',
              placeItems: 'center',
              width: learnerLayout.summaryMark,
              height: learnerLayout.summaryMark,
              bgcolor: 'var(--rc-tint)',
              color: 'var(--rc-link)',
              borderRadius: '50%',
              mb: 0.75,
            }}
          >
            <ClipboardList
              size={learnerLayout.summaryIcon}
              strokeWidth={controlSizes.stroke}
              aria-hidden
            />
          </Box>
          <Typography
            component="h1"
            align="center"
            sx={{
              fontFamily: 'var(--rc-heading-font)',
              color: 'var(--rc-heading)',
              fontWeight: 'var(--rc-heading-weight)',
              width: '100%',
              fontSize: learnerLayout.title,
              letterSpacing: learnerLayout.titleTracking,
              lineHeight: learnerLayout.titleLeading,
              [`@media ${learnerLayout.phoneWindow}`]: {
                fontSize: learnerLayout.phone.title,
              },
            }}
          >
            Lesson summary
          </Typography>
          {slides.length > 0 && (
            <Typography
              color="var(--rc-text)"
              fontSize="var(--rc-learner-body)"
              lineHeight={readingLayout.leading}
              letterSpacing="var(--rc-learner-tracking)"
              align="center"
            >
              {completed} of {slides.length} slides complete. Select a slide to
              return to it.
            </Typography>
          )}
        </Stack>
      )}
      {!hasEnded && slides.length > 0 && (
        <Box
          component="ol"
          role="list"
          aria-label="Slide progress"
          sx={{
            width: '100%',
            listStyle: 'none',
            m: 0,
            p: 0,
          }}
        >
          {slides.map((slide, index) => (
            <Box component="li" key={index}>
              <ListItemButton
                component="button"
                type="button"
                disabled={
                  !onSelect || Boolean(slide.lockedReason) || !canNavigate
                }
                onClick={() => onSelect?.(index)}
                sx={{
                  width: '100%',
                  gap: 1.5,
                  p: 1.5,
                  minHeight: learnerLayout.summaryRow,
                  borderBottom: 1,
                  borderColor: 'divider',
                  borderRadius: 0,
                  color: 'var(--rc-text)',
                  fontSize: controlSizes.actionText,
                  fontWeight: 500,
                  lineHeight: controlSizes.leading,
                  letterSpacing: 'var(--rc-learner-tracking)',
                  '& svg': {
                    width: controlSizes.headerIcon,
                    height: controlSizes.headerIcon,
                    strokeWidth: controlSizes.stroke,
                  },
                  [`@media ${learnerLayout.phoneWindow}`]: {
                    display: 'grid',
                    gridTemplateColumns: 'auto 1fr auto',
                    rowGap: 0.75,
                    '& > svg': { gridColumn: 3, gridRow: '1 / span 2' },
                  },
                  textAlign: 'start',
                }}
              >
                <Box
                  component="span"
                  aria-hidden
                  sx={{
                    display: 'grid',
                    placeItems: 'center',
                    color: isFinished(slide)
                      ? 'success.main'
                      : slide.result === 'failed'
                        ? 'error.main'
                        : 'text.secondary',
                  }}
                >
                  {slide.result && slide.result !== 'viewed' ? (
                    marks[slide.result]
                  ) : (
                    <Circle size={controlSizes.smallIcon} />
                  )}
                </Box>
                <Box
                  component="span"
                  sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}
                >
                  {slide.title}
                </Box>
                <Typography
                  component="span"
                  variant="caption"
                  color={isFinished(slide) ? 'success.main' : 'text.secondary'}
                  sx={{
                    maxWidth: '40%',
                    overflowWrap: 'anywhere',
                    fontSize: controlSizes.smallText,
                    fontWeight: 500,
                    lineHeight: controlSizes.leading,
                    [`@media ${learnerLayout.phoneWindow}`]: {
                      gridColumn: 2,
                      maxWidth: '100%',
                    },
                  }}
                >
                  {slide.lockedReason || progressLabel(slide)}
                </Typography>
                <ChevronRight aria-hidden size={controlSizes.smallIcon} />
              </ListItemButton>
            </Box>
          ))}
        </Box>
      )}
      {alerts}
      {!hasEnded && (
        <Stack
          direction="row"
          flexWrap="wrap"
          useFlexGap
          gap={2}
          justifyContent="center"
          sx={{
            // Wrapped actions would cover the focused row at high zoom.
            position: 'sticky',
            [`@media ${learnerLayout.shortWindow} and ${learnerLayout.smallWindow}`]:
              { position: 'static' },
            bottom: 0,
            bgcolor: 'background.default',
            py: 0,
            width: '100%',
          }}
        >
          {resume >= 0 && onSelect && canNavigate && (
            <ToolbarButton
              variant="contained"
              Icon={Play}
              label="Continue lesson"
              onClick={() => onSelect(resume)}
            />
          )}
          {exit}
        </Stack>
      )}
      {note}
    </Box>
  );
}
