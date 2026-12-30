import type { Theme } from '@mui/material/styles';
import { fieldLayout } from './workspace';
import { productTokens } from './tokens';

/** Dimensions shared by form fields, lists and their actions. */
export const formLayout = {
  fieldRadius: '4px',
  groupRadius: '6px',
  panelRadius: `${productTokens.radius.control}px`,
  dividerRadius: '2px',
  controlHeight: 32,
  shortControlHeight: 30,
  selectHeight: 36,
  helpWidth: 480,
  helpHeight: 64,
  minHeight: 120,
  menuRow: 24,
  labelSize: 14,
  captionSize: 12,
  progressWidth: 52,
  selectorWidth: 90,
  upload: { height: 200, width: 300, namesHeight: 100 },
  stepper: {
    horizontal: '880px',
    vertical: '180px',
    step: 160,
    connector: 10,
  },
};

export const listLayout = {
  row: 38,
  overscan: '100px',
  shortRow: 18,
  column: '28px',
  indent: `${productTokens.space.small * 2}px`,
  gap: `${productTokens.space.small}px`,
  actionInset: `${productTokens.space.page}px`,
};

/** Read-only fields and selectors fill the frame supplied by the form. */
export const fieldFrame = {
  '& .MuiOutlinedInput-root': { width: 'inherit', height: 'inherit' },
};

export const stackedField = (theme: Theme) => ({
  marginInline: 0,
  '& .MuiInputLabel-root': {
    position: 'static' as const,
    transform: 'none',
    maxWidth: '100%',
    whiteSpace: 'normal' as const,
    marginBottom: fieldLayout.labelGap,
    '&:not(.Mui-error)': { color: theme.palette.text.primary },
    fontSize: productTokens.font.size.tip,
    fontWeight: productTokens.font.headingWeight,
    '& span[data-optional]': {
      marginInlineStart: productTokens.space.small,
      fontWeight: fieldLayout.hintWeight,
      color: theme.palette.text.secondary,
    },
  },
  '& .MuiOutlinedInput-root': {
    fontSize: fieldLayout.text,
    minHeight: fieldLayout.height,
    color: productTokens.surface[theme.palette.mode].heading,
    borderRadius: productTokens.radius.control,
  },
  '& .MuiOutlinedInput-notchedOutline legend': { maxWidth: 0 },
  '& input': { paddingInline: fieldLayout.insetInline },
  '& input::-webkit-input-placeholder, & input::-moz-placeholder': {
    color: theme.palette.text.secondary,
    opacity: 1,
  },
  '& .MuiFormHelperText-root': { marginInline: 0 },
});

// The label and validation message can wrap independently of the input.
export const stackedHelpRow = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  columnGap: fieldLayout.labelGap,
  '& .MuiAutocomplete-root, & .MuiTextField-root': {
    display: 'grid',
    gridColumn: 1,
    gridRow: '1 / span 3',
    gridTemplateRows: 'subgrid',
    minWidth: 0,
  },
  '& [data-field-help]': {
    gridColumn: 2,
    gridRow: 2,
    alignSelf: 'center',
    justifyContent: 'center',
  },
};
