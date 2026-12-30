import type { Theme } from '@mui/material/styles';

export const dialogFieldGroup = { width: '100%' };
export const dialogField = {
  borderRadius: 0.5,
  width: '100%',
  mb: 1,
};

export const projectFiles = {
  popup: { border: 1, borderColor: 'divider' },
  nameWidth: 180,
  stageWidth: 60,
  pathWidth: 400,
  logRow: { borderBottom: 1, borderColor: 'divider' },
  loader: { backgroundColor: 'background.default', color: 'text.primary' },
};

export const storageNotice = {
  heading: (theme: Theme) => theme.typography.pxToRem(18),
  body: 14,
};

/** Input that is missing or can be corrected is amber. Red is for what failed. */
export const needsInputSx = {
  '& .MuiFormHelperText-root.Mui-error': { color: 'warning.main' },
  '& .MuiFormLabel-root.Mui-error, & .MuiFormLabel-asterisk.Mui-error': {
    color: 'warning.main',
  },
  // The class of the root makes this rule stronger than the red one of MUI.
  '& .MuiOutlinedInput-root.Mui-error .MuiOutlinedInput-notchedOutline': {
    borderColor: 'warning.main',
  },
};
