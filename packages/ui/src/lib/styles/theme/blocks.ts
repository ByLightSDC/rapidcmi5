import { learnerLayout } from './learner';
import { productTokens } from './tokens';
import { controlSizes } from './controls';

export const blockLayout = {
  sectionInset: '17px 22px 14px',
  tabPanelGap: '14px',
  tabGap: '6px',
  tabLabel: {
    height: 'auto',
    overflowWrap: 'anywhere',
    minHeight: controlSizes.target,
    minWidth: controlSizes.target,
    '@media (pointer: coarse)': {
      minWidth: controlSizes.touch,
      minHeight: controlSizes.touch,
    },
    fontSize: controlSizes.actionText,
    fontWeight: learnerLayout.tabWeight,
    lineHeight: learnerLayout.tabLeading,
    letterSpacing: '-0.112px',
  },
  tabTitle: {
    fontFamily: 'var(--rc-ui)',
    fontSize: productTokens.font.size.xs,
    lineHeight: 'var(--rc-prose-leading)',
    letterSpacing: '-0.112px',
  },
  languageListHeight: 320,
  language: {
    width: '11rem',
    maxWidth: '100%',
    m: 0,
    bgcolor: 'transparent',
    '&& .MuiOutlinedInput-root': {
      backgroundColor: 'transparent',
      fontSize: learnerLayout.detailText,
      color: 'var(--rc-text)',
      '&:not(.Mui-focused) fieldset': { border: 0 },
    },
    '&& .MuiFormControl-root': { m: 0 },
    '&& .MuiAutocomplete-endAdornment': {
      top: '50%',
      transform: 'translateY(-50%)',
    },
    '&& .MuiAutocomplete-input': {
      fontWeight: 500,
      textOverflow: 'ellipsis',
    },
  },
  codeTools: {
    '@media (pointer: fine)': {
      '& > button': {
        minWidth: controlSizes.compact,
        minHeight: controlSizes.compact,
      },
    },
  },
  tabWidth: 'min(360px, 100%)',
  tabInset: '8px 13px',
  tabRadius: 'var(--rc-control-radius) var(--rc-control-radius) 0 0',
  tabUnderline: 'var(--rc-focus-width) solid transparent',
  corner: {
    position: 'absolute',
    insetInlineEnd: productTokens.space.small,
    top: productTokens.space.small,
    zIndex: 2,
    borderRadius: 'var(--rc-control-radius)',
    backgroundColor: 'var(--rc-panel)',
  },
  cornerSpace: {
    paddingInlineEnd: '96px',
    '@container card (max-width: 460px)': {
      paddingInlineEnd: 'var(--rc-row)',
      paddingTop: '54px',
    },
  },
  stepGap: '15px',
  stepTrack: 5,
  cards: {
    gap: '12px',
    headerGap: '13px',
    inset: '17px 19px 19px',
    heading: '17px',
    text: '14.5px',
    leading: 1.68,
  },
  statement: {
    border: 'color-mix(in srgb, var(--rc-link) 18%, var(--rc-canvas))',
    text: '16px',
    iconOffset: '3px',
  },
  narrowColumns: '@container columns (max-width: 320px)',
  quote: {
    padding: '24px 26px',
    gap: '14px',
    authorGap: '6px',
    icon: 23,
    size: '22px',
    tracking: '-0.028em',
    leading: 1.32,
  },
  sectionTitle: productTokens.font.size.m,
  sectionTracking: '-0.022em',
  sectionLeading: 1.4,
  stepFooter: {
    '@container steps (max-width: 380px)': {
      '& > button > span': { display: 'none' },
      '& > div': { order: 1, width: '100%' },
    },
  },
  actions: {
    '& button > span': { fontSize: controlSizes.text, fontWeight: 500 },
    '@media (pointer: fine)': {
      '& button': {
        minHeight: controlSizes.compact,
        minWidth: controlSizes.compact,
      },
    },
  },
  padding: {
    none: '0px',
    small: `${productTokens.space.small}px`,
    medium: '32px',
    large: '64px',
  },
  minHeight: 60,
  tabHeight: `${controlSizes.target}px`,
  videoWidth: 640,
  videoRatio: '4 / 3',
  videoTools: '90px',
  calloutMinWidth: 100,
  avatar: { normal: 72, large: 160 },
  rule: { thin: 2, normal: 4, emphasis: 6 },
};

export const contentsLayout = {
  width: 240,
  maxWidth: 320,
  background: '#21212580',
  listMargin: '0 8px 4px 12px',
  edge: '0 6px 6px 0',
  rowPadding: '5px 8px',
  firstIndent: 10,
  toggle: 32,
  countSize: 12,
};

export const blockTools = {
  width: controlSizes.compact,
  height: controlSizes.compact,
  padding: 0,
  '& svg': { width: controlSizes.smallIcon, height: controlSizes.smallIcon },
  '@media (any-pointer: coarse)': {
    minWidth: controlSizes.touch,
    minHeight: controlSizes.touch,
  },
};

export const presetLayout = {
  thumbnail: { compact: '113px', wide: '220px', height: '54px' },
  text: {
    compact: '14px',
    body: `${productTokens.font.size.xs}px`,
    small: `${productTokens.font.size.s}px`,
    large: `${productTokens.font.size.l}px`,
    display: '32px',
  },
};

export const transcriptCue = {
  active: 'rgba(60, 132, 244, 0.15)',
  padding: '2px 4px',
};

/** The card preset has the same paper and type in the editor and the player. */
export const columnCard = {
  padding: blockLayout.cards.inset,
  backgroundColor: 'var(--rc-outline)',
  borderRadius: 'var(--rc-panel-radius)',
  '& > [data-lexical-editor]': {
    fontSize: blockLayout.cards.text,
    lineHeight: blockLayout.cards.leading,
    padding: 0,
    '& > h3': {
      fontSize: blockLayout.cards.heading,
      fontFamily: 'var(--rc-heading-font)',
      fontWeight: 'var(--rc-heading-weight)',
      margin: 0,
      mb: 1,
    },
    '& > p': { margin: 0 },
  },
} as const;
