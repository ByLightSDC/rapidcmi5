import { controlSizes } from './controls';
import { readingLayout } from './reading';
import { productTokens } from './tokens';
import { menuLayout, panelTitleLayout } from './workspace';

/** The content keeps a readable width when the chat has the whole window. */
const beside = (inset: number) => `max(${inset}px, (100% - 640px) / 2)`;
const selection = 'assistant-selection';
const unconfirmed = 'assistant-unconfirmed';
const inset = 18;
const rowInset = 10;
const stillMotion = '@media (prefers-reduced-motion: reduce)';

/** Quiet lines, such as what the assistant did and what the chat may do. */
const quiet = {
  margin: 0,
  color: 'var(--rc-inactive)',
  fontSize: controlSizes.smallText,
  lineHeight: 1.5,
};

/** A line that can be pressed. Its text starts where the text around it starts. */
const row = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  gap: '9px',
  width: `calc(100% + ${2 * rowInset}px)`,
  minHeight: readingLayout.rowHeight,
  marginInline: `-${rowInset}px`,
  padding: `6px ${rowInset}px`,
  borderRadius: 'var(--rc-control-radius)',
  color: 'var(--rc-text)',
  fontSize: controlSizes.actionText,
  fontWeight: 400,
  lineHeight: 1.5,
  textAlign: 'start',
  '&.MuiButtonBase-root:hover': {
    backgroundColor: 'var(--rc-tint)',
  },
  '@media (pointer: coarse)': { minHeight: controlSizes.touch },
} as const;

/** The chat with the assistant beside the slide. Only its message box has a frame. */
export const chatLayout = {
  width: 352,
  minShare: 18,
  maxShare: 55,
  /** The selected text of the slide while the author writes in the chat. */
  selection,
  unconfirmed,
  selectionStyle: {
    [`::highlight(${unconfirmed})`]: {
      textDecoration: 'underline dotted var(--rc-warning)',
    },
    [`::highlight(${selection})`]: { backgroundColor: 'var(--rc-selected)' },
  },
  panel: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: 'var(--rc-canvas)',
    color: 'var(--rc-text)',
    fontSize: panelTitleLayout.text,
    lineHeight: 1.55,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    flex: 'none',
    height: controlSizes.touch,
    paddingInlineStart: beside(inset),
    paddingInlineEnd: beside(rowInset),
  },
  title: {
    flex: 1,
    margin: 0,
    fontFamily: 'var(--rc-ui)',
    fontSize: controlSizes.text,
    fontWeight: 400,
    color: 'var(--rc-muted)',
  },
  /** The text fades out above the message box. */
  log: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    paddingBlock: '8px 30px',
    paddingInline: beside(inset),
    maskImage: 'linear-gradient(to top, transparent, #000 28px)',
    '&:focus-visible': {
      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
      outlineOffset: 'calc(-1 * var(--rc-focus-width))',
    },
  },
  start: {
    marginBlockStart: 'auto',
    paddingBlockStart: 'var(--rc-panel-pad)',
  },
  missing: { marginBlock: 'auto' },
  choices: { display: 'flex', flexWrap: 'wrap', gap: 'var(--rc-gap)' },
  help: {
    marginBlockStart: '14px',
    // A long command goes on in a second line, and the name in it stays whole.
    '& pre': { margin: '0 0 4px', whiteSpace: 'pre-wrap' },
    '& pre code': { padding: 0, backgroundColor: 'transparent' },
    '& pre span': { whiteSpace: 'nowrap' },
  },
  heading: {
    margin: '0 0 4px',
    fontSize: productTokens.font.size.s,
    lineHeight: 1.3,
    letterSpacing: '-0.027em',
  },
  hint: {
    margin: '0 0 14px',
    color: 'var(--rc-muted)',
    fontSize: controlSizes.text,
  },
  row,
  planRow: {
    ...row,
    alignItems: 'flex-start',
    overflowWrap: 'anywhere',
    '& > span, & button > span, & > div > div': {
      ...quiet,
      color: 'var(--rc-muted)',
      display: 'block',
    },
    '& button': {
      display: 'inline',
      font: 'inherit',
      color: 'inherit',
      textAlign: 'start',
      verticalAlign: 'baseline',
    },
    '& > span': { minWidth: controlSizes.smallText },
    '& > div > button': { display: 'block', width: '100%' },
    '&:hover': { backgroundColor: 'var(--rc-tint)' },
  },
  limits: { ...quiet, marginBlockStart: '14px' },
  message: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    margin: '14px 0',
    padding: '8px 13px',
    borderRadius: 'var(--rc-panel-radius)',
    backgroundColor: 'var(--rc-subtle)',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    ':first-of-type > &': { marginBlockStart: '2px' },
  },
  turn: { display: 'flex', flexDirection: 'column' },
  /** One line for what the assistant does, and for how long it took. */
  activity: {
    ...quiet,
    display: 'inline-flex',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: '5px',
    marginBlockEnd: 'var(--rc-gap)',
    fontWeight: 400,
    borderRadius: 'var(--rc-control-radius)',
    '[data-answer] + &': { marginBlockStart: 'var(--rc-gap)' },
    '&.MuiButtonBase-root:hover': { color: 'var(--rc-text)' },
    '& svg': { transition: 'transform 0.15s' },
    '&[aria-expanded="true"] svg': { transform: 'rotate(90deg)' },
    [stillMotion]: { '& svg': { transition: 'none' } },
  },
  chevron: 12,
  working: {
    background:
      'linear-gradient(90deg, var(--rc-inactive) 35%, var(--rc-heading) 50%, var(--rc-inactive) 65%) 0 0 / 250% 100%',
    backgroundClip: 'text',
    color: 'transparent',
    animation: 'chat-sweep 2.2s linear infinite',
    '@keyframes chat-sweep': {
      from: { backgroundPosition: '120% 0' },
      to: { backgroundPosition: '-40% 0' },
    },
    [`${stillMotion}, (forced-colors: active)`]: {
      animation: 'none',
      background: 'none',
      color: 'inherit',
    },
  },
  steps: {
    margin: '-2px 0 10px',
    padding: 0,
    listStyle: 'none',
    color: 'var(--rc-muted)',
    fontSize: controlSizes.smallText,
    lineHeight: 1.75,
  },
  answer: {
    position: 'relative',
    overflowWrap: 'anywhere',
    '& p, & ul, & ol, & pre, & blockquote, & table': { margin: '0 0 10px' },
    '& > :first-of-type > :last-child': { marginBlockEnd: 0 },
    '& ul, & ol': { paddingInlineStart: '22px' },
    '& li > p': { marginBlockEnd: '4px' },
    '& strong': { fontWeight: 600 },
    '& code': {
      fontFamily: 'var(--rc-mono)',
      fontSize: controlSizes.smallText,
      backgroundColor: 'var(--rc-subtle)',
      borderRadius: '4px',
      padding: '1px 4px',
    },
    '& pre': {
      padding: '10px 13px',
      overflowX: 'auto',
      backgroundColor: 'var(--rc-subtle)',
      borderRadius: 'var(--rc-control-radius)',
      lineHeight: 1.6,
    },
    '& pre code': { padding: 0, overflowWrap: 'normal' },
    '& blockquote': {
      paddingInlineStart: 'var(--rc-row)',
      color: 'var(--rc-muted)',
    },
    '& hr': {
      border: 0,
      margin: '0 0 10px',
    },
    '& table': {
      display: 'block',
      overflowX: 'auto',
      borderSpacing: 0,
      fontSize: controlSizes.text,
    },
    '& th, & td': {
      padding: '4px 14px 4px 0',
      textAlign: 'start',
      verticalAlign: 'top',
      overflowWrap: 'normal',
    },
    '&:hover [data-copy], & [data-copy]:focus-within': { opacity: 1 },
  },
  /** An answer that cannot be formatted. */
  plain: { whiteSpace: 'pre-wrap' },
  /** New words of an answer appear softly. */
  arriving: {
    '& span': { animation: 'chat-arrive 0.28s both' },
    '@keyframes chat-arrive': { from: { opacity: 0 } },
    [stillMotion]: { '& span': { animation: 'none' } },
  },
  copy: {
    position: 'absolute',
    insetInlineEnd: '-6px',
    insetBlockStart: '-31px',
    opacity: 0,
    '@media (hover: none)': { opacity: 1 },
  },
  slideLink: {
    font: 'inherit',
    verticalAlign: 'baseline',
    color: 'var(--rc-link)',
    textDecoration: 'underline',
  },
  suggestion: {
    ...row,
    marginBlockStart: '4px',
    '&::before': {
      content: '""',
      flex: 'none',
      width: 'var(--rc-suggestion-width)',
      height: '16px',
      borderRadius: '3px',
      backgroundColor: 'var(--rc-success)',
      '@media (forced-colors: active)': { backgroundColor: 'CanvasText' },
    },
    '& > :first-child': {
      flex: 1,
      minWidth: 0,
      overflowWrap: 'anywhere',
      fontWeight: 400,
    },
    '& > button': {
      flex: 'none',
      minWidth: 0,
      paddingInline: 0,
      fontWeight: 400,
    },
    '& > :last-child, & > button': {
      color: 'var(--rc-muted)',
      fontSize: controlSizes.smallText,
    },
    '&[data-settled]': {
      color: 'var(--rc-muted)',
      '&::before': { backgroundColor: 'var(--rc-divider)' },
    },
  },
  notice: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '10px',
    '[data-answer] + &': { marginBlockStart: '10px' },
  },
  box: {
    flex: 'none',
    marginBlockEnd: 'var(--rc-row)',
    marginInline: beside(productTokens.space.row),
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-panel-radius)',
    backgroundColor: 'var(--rc-field)',
    '&:focus-within': { borderColor: 'var(--rc-field-border)' },
  },
  input: {
    display: 'flex',
    padding: '11px 14px 2px',
    color: 'var(--rc-text)',
    fontSize: panelTitleLayout.text,
    lineHeight: 1.5,
    '& textarea::placeholder': { color: 'var(--rc-inactive)', opacity: 1 },
  },
  inputRows: 6,
  stopIcon: 11,
  tools: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '0 7px 0 14px',
    minHeight: controlSizes.target,
  },
  context: {
    flex: 1,
    color: 'var(--rc-muted)',
    fontSize: controlSizes.smallText,
    '&[data-selected]': { color: 'var(--rc-link)', fontWeight: 500 },
  },
};

/** A slide with the marks of a suggestion, which lies over the slide itself. */
export const suggestedSlideLayout = {
  cover: {
    position: 'absolute',
    inset: 0,
    // The controls of the slide below have layers of their own.
    zIndex: 'drawer',
    backgroundColor: 'var(--rc-canvas)',
  },
  page: {
    height: '100%',
    overflow: 'auto',
    // The last words can be scrolled out from under the bar.
    '& > .slide-body': { paddingBlockEnd: '84px' },
    '&:focus-visible': {
      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
      outlineOffset: 'calc(-1 * var(--rc-focus-width))',
    },
  },
  /** The words stand where they stand on the slide, and in the same size. */
  text: {
    maxWidth: 'var(--rc-reading-width)',
    marginInline: 'auto',
    '& > div': { maxWidth: 'none', padding: 0 },
    '& section[aria-label] h1': {
      ...readingLayout.preview['& > h1'],
      marginBlock: 'var(--rc-gap) var(--rc-learner-title-gap)',
    },
    '& section > h1:first-of-type': {
      '& + p, & + [data-change-line] > p': {
        ...readingLayout.preview[
          '& > h1:first-of-type + p:not(:has(img, video, audio))'
        ],
        marginBlockEnd: 'var(--rc-lead-gap)',
        paddingBlockEnd: 'var(--rc-row)',
        borderBlockEnd: '1px solid var(--rc-divider)',
      },
    },
    '& li::marker': { color: 'var(--rc-link)' },
  },
} as const;

/** The bar at the bottom of a slide that decides about a suggested change. */
export const suggestionBarLayout = {
  place: {
    position: 'absolute',
    insetInline: 0,
    insetBlockEnd: 'var(--rc-panel-pad)',
    display: 'flex',
    justifyContent: 'center',
    paddingInline: 'var(--rc-row)',
    pointerEvents: 'none',
    outline: 'none',
  },
  bar: {
    ...menuLayout.paper,
    width: 'auto',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '7px 8px 7px 15px',
    pointerEvents: 'auto',
    color: 'var(--rc-text)',
    fontSize: controlSizes.text,
    '& > :first-of-type': {
      marginInlineEnd: 'var(--rc-gap)',
      maxWidth: `${readingLayout.contentsWidth * 2}px`,
    },
    '&:focus-visible': {
      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
      outlineOffset: 'var(--rc-focus-width)',
    },
  },
} as const;
