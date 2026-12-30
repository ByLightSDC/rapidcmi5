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
