import type { ComponentPropsWithoutRef } from 'react';
import { styled } from '@mui/material';
import { Check, Circle, CircleDot } from 'lucide-react';
import { activityLayout } from '../../styles/theme/activities';
import { controlSizes } from '../../styles/theme/controls';

// The input owns the hit area and keyboard focus. In forced colours the system draws it.
const Mark = styled('span')({
  display: 'inline-grid',
  verticalAlign: 'middle',
  placeItems: 'center',
  flexShrink: 0,
  '& input, & svg': { gridArea: '1 / 1' },
  '& input': {
    margin: 0,
    width: controlSizes.headerIcon,
    height: controlSizes.headerIcon,
    cursor: 'inherit',
  },
  '& svg': { pointerEvents: 'none', display: 'none' },
  '@media (forced-colors: none)': {
    '& input': { appearance: 'none' },
    '& input:checked ~ svg:last-child': { display: 'block' },
    '& :where(input[type=radio]:not(:checked)) + svg': {
      display: 'block',
      color: 'var(--rc-muted)',
    },
    '& :where(input[type=radio]:checked) ~ svg': { color: 'var(--rc-link)' },
    '& input[type=checkbox]': {
      printColorAdjust: 'exact',
      color: 'inherit',
      width: controlSizes.smallIcon,
      height: controlSizes.smallIcon,
      border: activityLayout.checkboxBorder,
      borderRadius: activityLayout.checkboxRadius,
      '&:checked': { backgroundColor: 'currentColor' },
      '& + svg': { color: 'var(--rc-field)' },
    },
  },
});

const ring = {
  size: controlSizes.headerIcon,
  strokeWidth: controlSizes.stroke,
};

export function QuizMark(props: ComponentPropsWithoutRef<'input'>) {
  return (
    <Mark>
      <input {...props} />
      {props.type === 'radio' ? (
        <>
          <Circle aria-hidden {...ring} />
          <CircleDot aria-hidden {...ring} />
        </>
      ) : (
        <Check
          aria-hidden
          size={controlSizes.text}
          strokeWidth={activityLayout.tickStroke}
        />
      )}
    </Mark>
  );
}
