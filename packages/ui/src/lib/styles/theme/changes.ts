import { controlSizes } from './controls';
import { productTokens } from './tokens';

const lineWidth = 3;
const still = {
  '@media (prefers-reduced-motion: reduce)': {
    animation: 'none',
    transition: 'none',
  },
};
/** Reads out for a screen reader what the colour shows. */
const spoken = {
  position: 'absolute',
  clipPath: 'inset(50%)',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  whiteSpace: 'nowrap',
} as const;
const mark = {
  color: 'inherit',
  borderRadius: lineWidth,
  paddingBlock: 1,
  boxDecorationBreak: 'clone',
  WebkitBoxDecorationBreak: 'clone',
  '&[role=button]': { cursor: 'pointer' },
  '&[data-current=true]': {
    boxShadow:
      '0 0 0 1.5px color-mix(in srgb, var(--rc-link) 60%, var(--rc-canvas))',
  },
  '&:focus-visible': {
    outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    outlineOffset: 1,
  },
  '@media (forced-colors: active)': {
    outline: '1px solid Highlight',
    '&[data-current=true]': { outlineWidth: lineWidth },
  },
} as const;

/** How changed text looks, wherever two versions of it are shown together. */
export const changeLayout = {
  spoken,
  mark,
  added: { backgroundColor: 'var(--rc-added)' },
  removed: {
    backgroundColor: 'var(--rc-removed)',
    color: 'var(--rc-removed-text)',
    textDecoration: 'line-through',
  },
  different: { backgroundColor: 'var(--rc-different)' },
  /** Names a change that has no words of its own to mark. */
  label: {
    ...mark,
    font: 'inherit',
    fontSize: controlSizes.smallText,
    color: 'var(--rc-muted)',
    border: 0,
    background: 'none',
    paddingInline: 2,
  },
  /** The thin line left of a changed block. */
  block: {
    position: 'relative',
    '&::before': {
      content: '""',
      position: 'absolute',
      insetBlock: lineWidth,
      insetInlineStart: 'var(--rc-line-inset, -16px)',
      borderInlineStart: `${lineWidth}px solid`,
      borderRadius: lineWidth,
    },
    // A line inside a frame keeps clear of its border.
    '& &': { '--rc-line-inset': '-9px' },
  },
  line: {
    added: { '&::before': { borderColor: 'var(--rc-added-line)' } },
    removed: { '&::before': { borderColor: 'var(--rc-removed-line)' } },
    different: { '&::before': { borderColor: 'var(--rc-link)' } },
    moved: {
      '&::before': {
        borderColor: 'var(--rc-link)',
        borderInlineStartStyle: 'dotted',
        borderRadius: 0,
      },
    },
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--rc-gap)',
    maxWidth: 400,
    paddingBlock: '5px',
    paddingInline: 'var(--rc-row) 6px',
    color: 'var(--rc-muted)',
    backgroundColor: 'var(--rc-field)',
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-panel-radius)',
    boxShadow: 'var(--rc-popup-shadow)',
    fontFamily: 'var(--rc-ui)',
    fontSize: controlSizes.text,
    lineHeight: 1.4,
    overflowWrap: 'anywhere',
    '@keyframes change-bar': {
      from: { opacity: 0, transform: `translateY(-${lineWidth}px)` },
    },
    animation: 'change-bar 140ms',
    '& b': { color: 'var(--rc-heading)', fontWeight: 500 },
    ...still,
  },
  barLayer: { zIndex: 1 },
  barGap: 7,
  barInset: productTokens.space.small,
} as const;
