import { QuizMark } from './QuizMark';
import { Box, styled } from '@mui/material';
import { activityLayout } from '../../styles/theme/activities';
import { learnerLayout } from '../../styles/theme/learner';
import { controlSizes } from '../../styles/theme/controls';

const Choice = styled('label')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1),
  minHeight: activityLayout.choiceHeight,
  boxSizing: 'border-box',
  padding: theme.spacing(0.75, 1.875),
  lineHeight: controlSizes.leading,
  fontSize: activityLayout.choiceText,
  [learnerLayout.phone.query]: {
    fontSize: controlSizes.actionText,
    minHeight: controlSizes.touch,
  },
  border: 'var(--rc-learner-rule)',
  borderRadius: activityLayout.choiceRadius,
  color: 'var(--rc-heading)',
  '&:has(input:enabled)': { cursor: 'pointer' },
  '&:has(input:enabled):hover, &:has(input:enabled:checked)': {
    color: 'var(--rc-link)',
    backgroundColor: 'var(--rc-tint)',
  },
  '&:has(input:enabled:checked)': { borderColor: 'currentColor' },
  '&:focus-within': {
    outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    outlineOffset: theme.spacing(0.125),
  },
  '&[data-result="right"]': {
    color: 'var(--rc-success)',
    borderColor: 'color-mix(in srgb, currentColor 60%, var(--rc-field))',
    backgroundColor: 'var(--rc-success-fill)',
  },
  '&[data-result="wrong"]': {
    color: 'var(--rc-critical)',
    borderColor: 'currentColor',
    backgroundColor: activityLayout.wrongFill[theme.palette.mode],
  },
  '& input': { outline: 'none' },
  '&[data-result="right"] input[type=radio] ~ svg': { color: 'inherit' },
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
      <QuizMark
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
      {result && (type === 'checkbox' || !correct || !checked) && (
        <Box component="strong" typography="caption" fontWeight="bold">
          {correct ? (checked ? 'Correct' : 'Missed') : 'Your answer'}
        </Box>
      )}
    </Choice>
  );
}
