import { Box, Typography } from '@mui/material';
import { reviewLayout, ToolButton } from '@rapid-cmi5/ui';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { type ReactNode } from 'react';

/** Where the two arrows lead. A direction without a goal has no function. */
export interface Steps {
  onPrevious?: () => void;
  onNext?: () => void;
}

/** Leads through the changes of a slide and then on to its neighbours. */
export function stepsOf({
  length,
  current,
  select,
  onPreviousSlide,
  onNextSlide,
}: {
  length: number;
  current?: number;
  select: (number: number) => void;
  onPreviousSlide?: () => void;
  onNextSlide?: () => void;
}): Steps {
  const next = current === undefined ? 0 : current + 1;
  return {
    onPrevious: current ? () => select(current - 1) : onPreviousSlide,
    onNext: next < length ? () => select(next) : onNextSlide,
  };
}

/** The arrows with "3 changes", or "1 of 3" once the author is at one of them. */
export function ChangeSteps({
  length,
  current,
  onPrevious,
  onNext,
  description,
}: Steps & {
  length: number;
  current?: number;
  /** Where the arrows have led, for a screen reader. */
  description?: ReactNode;
}) {
  if (!onPrevious && !onNext && !length) return null;
  const arrow = {
    compact: true,
    // The focus stays on the arrow when it has led to the last change.
    keepFocusable: true,
  };
  return (
    <Box role="group" aria-label="Changes" sx={reviewLayout.steps}>
      <ToolButton
        {...arrow}
        label="Previous change"
        Icon={ChevronUp}
        disabled={!onPrevious}
        onClick={onPrevious}
      />
      <Typography component="span" role="status" sx={reviewLayout.stepText}>
        {!!length &&
          (current === undefined
            ? length === 1
              ? '1 change'
              : length + ' changes'
            : `${current + 1} of ${length}`)}
        {description && (
          <Box component="span" sx={reviewLayout.spoken}>
            {!!length && '. '}
            {description}
          </Box>
        )}
      </Typography>
      <ToolButton
        {...arrow}
        label="Next change"
        Icon={ChevronDown}
        disabled={!onNext}
        onClick={onNext}
      />
    </Box>
  );
}
