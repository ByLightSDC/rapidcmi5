import { Box, styled } from '@mui/material';
import { activityLayout } from '../../styles/theme/activities';
import { controlSizes } from '../../styles/theme/controls';

const Choice = styled('label')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1),
  minHeight: activityLayout.choiceHeight,
  boxSizing: 'border-box',
  padding: theme.spacing(0.75, 2),
  fontSize: activityLayout.choiceText,
  border: 'var(--rc-learner-rule)',
  borderRadius: 'var(--rc-control-radius)',
  color: 'var(--rc-heading)',
  '&:has(input:enabled)': { cursor: 'pointer' },
  '&:has(input:enabled):hover, &:has(input:enabled:checked)': {
    color: 'var(--rc-link)',
    backgroundColor: 'var(--rc-tint)',
    borderColor: 'var(--rc-link)',
  },
  '&:has(input:focus-visible)': {
    outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    outlineOffset: theme.spacing(0.25),
  },
  '&[data-result]': {
    color: 'var(--rc-success)',
    borderColor: 'currentColor',
    backgroundColor: 'color-mix(in srgb, currentColor 10%, var(--rc-panel))',
  },
  '&[data-result="wrong"]': { color: 'var(--rc-critical)' },
  '& input': {
    margin: 0,
    width: controlSizes.smallIcon,
    height: controlSizes.smallIcon,
    flexShrink: 0,
    accentColor: 'var(--rc-link)',
    colorScheme: theme.palette.mode,
  },
}));

export function QuizChoice({
  type,
  name,
  checked,
  disabled,
  correct,
  onChange,
  text,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  checked: boolean;
  disabled: boolean;
  correct?: boolean;
  onChange: () => void;
  text: string;
}) {
  const result =
    correct === undefined || !disabled
      ? undefined
      : correct
        ? 'right'
        : checked
          ? 'wrong'
          : undefined;
  return (
    <Choice data-result={result}>
      <input
        type={type}
        name={name}
        value={text}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <Box component="span" flex={1}>
        {text}
      </Box>
      {result && (
        <Box component="strong" typography="caption" fontWeight="bold">
          {correct ? (checked ? 'Correct' : 'Missed') : 'Your answer'}
        </Box>
      )}
    </Choice>
  );
}
