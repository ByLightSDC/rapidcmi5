import type { Theme } from '@mui/material/styles';

export const dialogFieldGroup = { width: '100%' };
export const dialogField = {
  borderRadius: 0.5,
  width: '100%',
  mb: 1,
};

const compactFiles = '@container (max-width: 44rem)';

export const projectFiles = {
  popup: { border: 1, borderColor: 'divider' },
  nameWidth: 180,
  stageWidth: 60,
  pathWidth: 400,
  statusTable: {
    width: '100%',
    [compactFiles]: {
      display: 'block',
      '& thead': { display: 'none' },
      '& tbody': { display: 'block' },
    },
  },
  statusRow: {
    '&:last-child td': { borderBottom: 'none' },
    [compactFiles]: {
      display: 'grid',
      gridTemplateColumns: 'auto minmax(0, 1fr)',
      alignItems: 'start',
      p: 1,
      '&:not(:last-child)': {
        borderBottom: 1,
        borderColor: 'divider',
      },
      '& td': {
        gridColumn: 2,
        border: 0,
        py: 0.5,
        px: 1,
        textAlign: 'left',
      },
      '& td:has(input)': {
        gridColumn: 1,
        gridRow: '1 / span 3',
        p: 0,
      },
    },
  },
  statusGroup: {
    justifyContent: 'center',
    [compactFiles]: { justifyContent: 'start' },
  },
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
