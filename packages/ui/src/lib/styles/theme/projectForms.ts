import { alpha } from '@mui/material/styles';
import type { Theme } from '@mui/material/styles';

export const dialogFieldGroup = { mx: 3, width: '90%' };
export const dialogField = {
  borderRadius: 0.5,
  width: '100%',
  mb: 1,
};

export const projectFiles = {
  popup: { border: 1, borderColor: '#333' },
  nameWidth: 180,
  stageWidth: 60,
  pathWidth: 400,
  logRow: { borderBottom: 1, borderColor: alpha('#000', 0.12) },
  loader: {
    backgroundColor: alpha('#000', 0.7),
    backdropFilter: (theme: Theme) => `blur(${theme.spacing(0.5)})`,
  },
};

export const projectOverlay = {
  shade: {
    background: alpha('#0a0e27', 0.95),
    backdropFilter: (theme: Theme) => `blur(${theme.spacing(1)})`,
  },
  message: { minWidth: 320, maxWidth: 480 },
  glow: (color: string) => `0 8px 32px ${alpha(color, 0.2)}`,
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
