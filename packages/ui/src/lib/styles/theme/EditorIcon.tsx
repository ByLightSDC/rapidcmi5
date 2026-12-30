import { styled } from '@mui/material/styles';

/** The inset keeps the control and its hit area steady when the glyph changes. */
export const EditorIcon = styled('svg', {
  shouldForwardProp: (prop) =>
    !['as', 'sx', 'small', 'theme', 'ownerState'].includes(String(prop)),
})<{ small?: boolean }>(({ small, theme }) => ({
  display: 'inline-block',
  flexShrink: 0,
  boxSizing: 'border-box',
  width: '1em',
  height: '1em',
  fontSize: theme.spacing(small ? 2.5 : 3),
  padding: theme.spacing(0.25),
  userSelect: 'none',
}));
