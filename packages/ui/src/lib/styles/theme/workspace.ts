import { changeLayout } from './changes';
import { productTokens } from './tokens';
import { controlSizes, editorBar, terminalLayout } from './controls';
import { readingLayout } from './reading';

const panelHeading = {
  fontFamily: 'var(--rc-heading-font)',
  fontSize: 21,
  fontWeight: 'var(--rc-heading-weight)',
  lineHeight: 1.26,
  letterSpacing: '-0.034em',
  color: 'var(--rc-heading)',
};

/** The workspace headings share the measurements of the course outline. */
export const panelTitleLayout = {
  insetStart: 18,
  files: { marginInline: 12, marginBlock: 16, lineHeight: 1.52 },
  properties: { marginBlock: 8, '& h2': panelHeading },
  insetEnd: 11,
  insetBlock: 10,
  gap: 6,
  height: 34,
  text: 14,
  tracking: '-0.025em',
};

export const menuLayout = {
  paper: {
    width: 264,
    backgroundColor: 'var(--rc-field)',
    backgroundImage: 'none',
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-panel-radius)',
    boxShadow: 'var(--rc-popup-shadow)',
  },
  padding: '6px',
  searchWidth: 342,
  searchHeight: 430,
  searchRow: 37,
  searchRadius: 4,
  searchInset: '13px 9px 12px',
  searchGap: 4,
  searchLabel: {
    display: 'block',
    margin: '13px 10px 4px',
    fontSize: 10,
    fontWeight: productTokens.font.headingWeight,
    letterSpacing: '0.08em',
    lineHeight: 1.52,
    color: 'var(--rc-muted)',
    textTransform: 'uppercase',
  } as const,
  /** The text at the end of a menu. */
  note: {
    margin: '4px',
    padding: '8px 6px 2px',
    borderTop: '1px solid var(--rc-divider)',
    fontSize: 12,
    lineHeight: 1.5,
    color: 'var(--rc-muted)',
  },
  rowInset: 10,
  icon: 18,
  text: 14,
  weight: 500,
  detail: 12,
  groupInset: 9,
  border: 1,
};

export const dialogLayout = {
  compact: 444,
  tray: 334,
  exportWidth: 850,
  exportWindow: {
    '& > :first-child': {
      borderBlockEnd: '1px solid var(--rc-seam)',
      padding: '18px 26px',
    },
  },
  exportColumns: {
    display: 'grid',
    gridTemplateColumns: {
      xs: 'minmax(0, 1fr)',
      sm: 'minmax(0, 1.25fr) minmax(0, 1fr)',
    },
    gap: '30px',
  },
  exportSection: {
    ...panelHeading,
    fontSize: 17,
    fontWeight: 650,
    letterSpacing: '-0.027em',
  },
  exportDetail: {
    fontSize: controlSizes.text,
    color: 'var(--rc-muted)',
    lineHeight: 1.52,
    letterSpacing: controlSizes.tracking,
  },
  exportLabel: {
    fontSize: controlSizes.text,
    fontWeight: 550,
    color: 'var(--rc-heading)',
    lineHeight: 1.52,
  },
  exportCount: {
    fontSize: controlSizes.smallText,
    color: 'var(--rc-muted)',
    fontWeight: 450,
    marginInlineStart: 'auto',
  },
  exportHeading: {
    ...panelHeading,
    fontWeight: 650,
    lineHeight: 1.3,
    gap: '13px',
  },
  exportIcon: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    borderRadius: '12px',
    width: controlSizes.touch,
    height: controlSizes.touch,
    color: 'var(--rc-link)',
    backgroundColor: 'var(--rc-tint)',
  },
  exportGlyph: 23,
  exportForm: {
    margin: 0,
    padding: 0,
    '& .form-fields-container': {
      padding: `${productTokens.space.page}px 28px`,
      '@media (max-width: 805px)': { padding: '18px' },
      '@media (max-width: 680px)': { padding: '15px' },
      '& > .MuiGrid2-root': { paddingTop: 0 },
    },
    '& .button-container-right:not(:empty)': {
      borderBlockStart: '1px solid var(--rc-seam)',
      padding: '16px 26px',
      '& .MuiButton-text': { fontWeight: 500, paddingInline: 'var(--rc-row)' },
      backgroundColor: 'var(--rc-outline)',
    },
  },
  exportRow: {
    display: 'flex',
    justifyContent: 'flex-start',
    textAlign: 'start',
    padding: '8px 11px',
    minHeight: controlSizes.target,
    backgroundColor: 'var(--rc-outline)',
    color: 'var(--rc-text)',
    fontSize: controlSizes.text,
    fontWeight: 600,
    '& .MuiButton-startIcon': { marginInlineStart: 0 },
    '& .MuiButton-endIcon': { marginInlineEnd: 0 },
    lineHeight: 1.4,
    borderRadius: 'var(--rc-control-radius)',
  },
  exportLab: {
    border: '1px solid var(--rc-seam)',
    '& .MuiButton-startIcon': { color: 'var(--rc-link)' },
  },
  exportChecks: { minHeight: 45 },
  exportCheckAction: {
    fontSize: controlSizes.smallText,
    fontWeight: 500,
    marginInlineStart: 'auto',
  },
  exportLesson: {
    gap: 1,
    minHeight: controlSizes.target,
    paddingInline: 'var(--rc-row)',
    '& .MuiTypography-root:first-child': {
      fontSize: controlSizes.text,
      flex: 1,
      overflowWrap: 'anywhere',
    },
  },
  passed: {
    backgroundColor: 'var(--rc-success-fill)',
    color: 'var(--rc-success)',
  },
  review: {
    backgroundColor:
      'color-mix(in srgb, var(--rc-warning) 10%, var(--rc-panel))',
    color: 'var(--rc-warning)',
  },
  fileName: {
    '& .MuiOutlinedInput-root': {
      paddingInlineEnd: 0,
      height: 'var(--rc-control-height)',
    },
    '& .MuiInputBase-input': {
      padding: '8px 11px',
      color: 'var(--rc-heading)',
    },
    '& .MuiOutlinedInput-root, & .MuiInputAdornment-root .MuiTypography-root': {
      fontSize: panelTitleLayout.text,
      fontWeight: 450,
    },
    '& .MuiInputAdornment-root': {
      maxHeight: 'none',
      height: 'var(--rc-control-height)',
      paddingInline: '13px',
      borderStartEndRadius: 'var(--rc-control-radius)',
      borderEndEndRadius: 'var(--rc-control-radius)',
      borderInlineStart: '1px solid var(--rc-divider)',
      backgroundColor: 'var(--rc-outline)',
    },
  },
  exportCard: {
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-panel-radius)',
    overflow: 'hidden',
  },
  playerAction: {
    padding: '13px 17px',
    borderRadius: 0,
    flex: { xs: 1, sm: 'none' },
    minWidth: 0,
    color: 'var(--rc-heading)',
    fontSize: panelTitleLayout.text,
    '& .MuiButton-endIcon': { alignSelf: 'flex-start', marginTop: '5px' },
  },
  playerLabel: {
    minHeight: 26,
    gap: 1,
    alignItems: 'center',
  },
  playerDescription: {
    fontSize: 12.5,
    color: 'var(--rc-muted)',
    lineHeight: 1.52,
  },
  title: 22,
  leading: 1.3,
  tracking: '-0.025em',
  buttonInset: 16,
  backdrop: '#0b162c5c',
  shortcut: {
    display: 'inline-block',
    fontFamily: 'var(--rc-ui)',
    fontSize: controlSizes.smallText,
    fontWeight: 500,
    lineHeight: 'normal',
    padding: '1px 4px',
    backgroundColor: 'var(--rc-subtle)',
    border: '1px solid var(--rc-divider)',
    borderRadius: '4px',
    color: 'var(--rc-text)',
  },
  border: 1,
};

export const messageLayout = {
  inset: 16,
  padding: 10,
  line: 14,
  radius: 9,
  shadow: {
    light: '0 8px 35px #192c4d20, 0 1px 4px #0b172816',
    dark: '0 12px 32px #0006',
  },
};

export const searchLayout = {
  border: 1,
  radius: 9,
  text: 14,
  height: 44,
  icon: 18,
  hint: 22,
  inset: 14,
  gap: 10,
  orderWidth: 127,
  shadow: '0 1px 2px #192f5506',
};

export const fieldLayout = {
  minimum: 180,
  labelGap: 5,
  height: 45,
  text: 14,
  insetInline: 13,
  hintWeight: 400,
};

/** Insets of the slide settings beside the writing area. */
export const propertiesLayout = {
  fieldLabel: {
    color: 'var(--rc-muted)',
    fontSize: controlSizes.text,
    fontWeight: 400,
    lineHeight: 1.52,
    letterSpacing: controlSizes.tracking,
  },
  eyebrow: {
    paddingTop: 'var(--rc-gap)',
    color: 'var(--rc-muted)',
    fontSize: controlSizes.badgeText,
    lineHeight: 1.52,
    letterSpacing: '0.085em',
    fontWeight: 600,
    textTransform: 'uppercase',
    paddingInlineStart: '14px',
  },
  entry: {
    justifyContent: 'flex-start',
    textAlign: 'start',
    fontWeight: 500,
    lineHeight: 1.4,
    overflowWrap: 'anywhere',
    color: 'var(--rc-text)',
    paddingInline: 'var(--rc-row)',
    '& .MuiButton-startIcon': { marginInlineStart: 0 },
  },
  selectionInset: '0 -5px',
  selectionRadius: 9,
  selectionOpacity: 0.75,
  top: 48,
  end: 23,
  bottom: 35,
  start: 8,
};

function assistantOutput(mode: 'light' | 'dark') {
  const surface = productTokens.surface[mode];
  return {
    background: surface.subtle,
    foreground: surface.text,
    cursor: surface.heading,
    cursorAccent: surface.canvas,
    selectionBackground: productTokens.accent[mode].selected,
  };
}

const aiPanelInsets = `${propertiesLayout.start}px ${propertiesLayout.end}px`;

const shortPanel = '@container (max-height: 360px) and (min-width: 360px)';
const narrowPanel = '@container (max-width: 150px)';

export const aiPanelLayout = {
  width: 432,
  defaultShare: 30,
  lineSize: controlSizes.smallText,
  minimumChanges: 36,
  outputInset: terminalLayout.outputInset,
  minShare: 16,
  maxShare: 55,
  panel: {
    containerType: 'size',
    boxSizing: 'border-box',
    backgroundColor: 'var(--rc-canvas)',
    paddingBottom: `${propertiesLayout.bottom}px`,
    '@media (max-height: 540px)': { paddingBottom: 'var(--rc-gap)' },
  },
  top: {
    flexShrink: 0,
    [shortPanel]: { display: 'flex', alignItems: 'center' },
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
    boxSizing: 'border-box',
    height: editorBar.headerHeight,
    [shortPanel]: {
      height: 'auto',
      minHeight: panelTitleLayout.height,
      borderBottom: 0,
    },
    [narrowPanel]: { paddingInline: 0, '& h2 svg': { display: 'none' } },
    paddingInline: aiPanelInsets,
    borderBottom: '1px solid var(--rc-seam)',
  },
  caption: {
    ...propertiesLayout.eyebrow,
    display: 'flex',
    alignItems: 'center',
    paddingTop: 0,
    gap: 'var(--rc-gap)',
    letterSpacing: readingLayout.captionTracking,
    '& svg': { color: 'var(--rc-link)' },
  },
  heading: {
    ...panelHeading,
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--rc-gap)',
    letterSpacing: readingLayout.headingTracking,
  },
  actions: {
    marginInline: aiPanelInsets,
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    flexShrink: 0,
    marginBlock: 'var(--rc-gap) var(--rc-row)',
    [shortPanel]: { flex: 1, marginBlock: 0 },
    [narrowPanel]: {
      marginInline: 0,
      '& h3': { fontSize: panelTitleLayout.text },
      '& button': { maxWidth: '100%' },
    },
    '& .MuiButton-root': {
      fontSize: panelTitleLayout.text,
      lineHeight: controlSizes.leading,
      letterSpacing: controlSizes.tracking,
      fontWeight: 500,
      color: 'var(--rc-text)',
      minHeight: controlSizes.target,
      '&[aria-pressed="true"]': {
        color: 'var(--rc-link)',
        backgroundColor: 'var(--rc-tint)',
      },
    },
  },
  card: {
    marginInline: aiPanelInsets,
    backgroundColor: 'transparent',
    marginBottom: '14px',
    [shortPanel]: { marginBottom: 0 },
    color: 'var(--rc-text)',
    '& [role="status"]': {
      fontSize: panelTitleLayout.text,
      fontWeight: 400,
      lineHeight: 1.6,
      letterSpacing: controlSizes.tracking,
      color: 'var(--rc-muted)',
    },
  },
  sample: {
    padding: 'var(--rc-row)',
    backgroundColor: 'var(--rc-subtle)',
    borderRadius: '9px',
  },
  output: {
    marginInline: aiPanelInsets,
    flex: 1,
    minHeight: terminalLayout.minimumOutput,
    position: 'relative',
    backgroundColor: 'var(--rc-subtle)',
    borderRadius: '9px',
    overflow: 'hidden',
  },
  colours: { light: assistantOutput('light'), dark: assistantOutput('dark') },
};

/** Device and course settings share one two-column dialog. */
export const settingsLayout = {
  seam: '1px solid var(--rc-seam)',
  width: 884,
  height: 642,
  navigation: '226px',
  inset: '34px',
  top: '29px',
  navInset: '14px',
  navGap: '2px',
  row: 38,
  icon: 17,
  actionWidth: 88,
  closeInset: 18,
  sectionGap: '25px',
  themePicture: {
    position: 'relative',
    height: 95,
    padding: '13px 14px',
  },
  themeFrame: {
    position: 'relative',
    height: '100%',
    borderRadius: '5px',
    overflow: 'hidden',
    boxShadow: 'var(--rc-shadow)',
  },
  themeLabel: { fontSize: 12.5, lineHeight: 1.52 },
  themeSelection: 'inset 0 0 0 1px var(--rc-link)',
  cardGap: '13px',
  labelGap: '11px',
  labelRow: {
    minHeight: controlSizes.target,
    justifyContent: 'space-between',
    paddingInlineStart: { xs: '2px', sm: '12px' },
    paddingInlineEnd: '2px',
    '& .MuiRadio-root': { padding: '6px' },
    '& .MuiTypography-root': {
      fontSize: controlSizes.text,
      lineHeight: 1.3,
      fontWeight: 500,
    },
    '&:has(:checked) .MuiTypography-root': {
      fontWeight: 600,
      color: 'var(--rc-link)',
    },
  },
  navigationTitle: {
    display: 'flex',
    gap: 'var(--rc-gap)',
    alignItems: 'center',
    paddingInlineStart: '11px',
    paddingBlockStart: '10px',
    fontSize: productTokens.font.size.m,
    lineHeight: 1.4,
  },
  heading: {
    fontFamily: 'var(--rc-heading-font)',
    fontWeight: 'var(--rc-heading-weight)',
    color: 'var(--rc-heading)',
  },
  navigationStyle: {
    backgroundColor: 'var(--rc-outline)',
    borderInlineEnd: '1px solid var(--rc-seam)',
  },
  groupLabel: {
    textTransform: 'uppercase',
    color: 'var(--rc-muted)',
    fontWeight: 650,
    fontSize: 10.5,
    lineHeight: 1.45,
    paddingInline: '12px',
  },
  item: {
    lineHeight: controlSizes.leading,
    color: 'var(--rc-text)',
    fontWeight: 500,
    '&:hover': { backgroundColor: 'var(--rc-tint)' },
    '&[aria-current]': {
      fontWeight: 600,
      color: 'var(--rc-link)',
      backgroundColor: 'var(--rc-selected)',
    },
  },
};

/** The commit form is about as tall as five controls. */
const reviewMessageBottom = productTokens.space.page + 5 * controlSizes.target;

/** The room left of a slide holds the lines of its changed blocks. */
const pageInset = '32px';
const smallAction = 32;
const stacked = '@media (max-width: 704px)';

/** The parts that a slide has from its text, without those of a component in it. */
const ownParts = (names: string) => `& :is(${names}):not([class*=Mui])`;

/** The text of a slide file, with a line beside what differs. */
const slideText = {
  '& summary + *': { paddingBlockStart: 'var(--rc-gap)' },
  '& pre': { whiteSpace: 'pre-wrap', fontFamily: 'var(--rc-mono)' },
  '& mark, & em': {
    display: 'block',
    borderInlineStart: '3px solid var(--rc-link)',
    paddingInlineStart: 'var(--rc-gap)',
  },
  '& mark': { backgroundColor: 'var(--rc-different)', color: 'inherit' },
  '& em': {
    color: 'var(--rc-muted)',
    borderColor: 'var(--rc-divider)',
    userSelect: 'none',
  },
};

/** Comparison pages leave room for two versions of the same slide. */
export const reviewLayout = {
  panel: {
    '& #workspace-side-panel-title': { flex: 'none' },
    '& #workspace-side-panel-title + div': { flex: 1 },
    '& #workspace-side-panel-title + div button': { marginInlineStart: 'auto' },
  },
  comparisonMinWidth: 784,
  reviewList: {
    '&:not(:empty)': { height: '100%' },
    '&:not(:empty) + div': { display: 'none' },
  },
  count: {
    padding: '2px var(--rc-gap)',
    borderRadius: 'var(--rc-control-radius)',
    backgroundColor: 'var(--rc-selected)',
    color: 'var(--rc-link)',
    fontSize: controlSizes.smallText,
    fontWeight: 600,
  },
  label: {
    color: 'var(--rc-muted)',
    fontSize: controlSizes.smallText,
    fontWeight: 600,
    marginInline: panelTitleLayout.insetStart + 'px',
    paddingBlock: 'var(--rc-gap)',
    overflowWrap: 'anywhere',
  },
  notices: { paddingInline: panelTitleLayout.insetStart + 'px' },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    textAlign: 'left',
    width: '100%',
    gap: 1,
    marginInline: 'var(--rc-gap)',
    padding: 'var(--rc-gap) var(--rc-row)',
    fontFamily: 'var(--rc-ui)',
    fontSize: controlSizes.text,
    minHeight: controlSizes.target,
    lineHeight: controlSizes.leading,
    borderRadius: 'var(--rc-control-radius)',
    overflowWrap: 'anywhere',
    '& > span:last-of-type': { flexShrink: 0, fontWeight: 400 },
    '&:hover': { backgroundColor: 'var(--rc-seam)' },
    '&[aria-current]': {
      backgroundColor: 'var(--rc-selected)',
      color: 'var(--rc-link)',
      fontWeight: 600,
    },
    '&:focus-visible': {
      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    },
  },
  footer: {
    // Messages stay above the actions when the list fills the window.
    'body:has(&[data-covers=true])': {
      '--rc-message-bottom': `${reviewMessageBottom}px`,
    },
    padding: 'var(--rc-row)',
    borderBlockStart: '1px solid var(--rc-divider)',
    backgroundColor: 'var(--rc-panel)',
    overflowWrap: 'anywhere',
  },
  /** Everything about one change: messages, then a header above the slide. */
  detail: {
    height: '100%',
    minHeight: 0,
    minWidth: 0,
    position: 'relative',
    overflowWrap: 'anywhere',
  },
  /** Messages or a review take the page when nothing else is on it. */
  notes: {
    flex: 'none',
    maxHeight: '40%',
    overflowY: 'auto',
    padding: 'var(--rc-row) var(--rc-panel-pad)',
    '&:empty': { display: 'none' },
  },
  onlyNotes: { flex: 1, maxHeight: 'none' },
  review: {
    flex: 'none',
    maxHeight: '40%',
    overflow: 'auto',
    '&:empty': { display: 'none' },
  },
  reviewBody: { padding: 'var(--rc-row) var(--rc-panel-pad)' },
  /** The common start of two versions, above the choice between them. */
  original: {
    paddingBlockEnd: 'var(--rc-panel-pad)',
    borderBlockEnd: '1px solid var(--rc-seam)',
  },
  item: { flex: 1, minHeight: 0, minWidth: 0 },
  header: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    flex: 'none',
    gap: 'var(--rc-gap) var(--rc-row)',
    minHeight: editorBar.height,
    padding: 'var(--rc-gap) var(--rc-panel-pad)',
    borderBlockEnd: '1px solid var(--rc-seam)',
    backgroundColor: 'var(--rc-canvas)',
    '& .MuiButton-root': { minHeight: smallAction, paddingBlock: '3px' },
  },
  /** Stays in view above a page that scrolls as a whole. */
  fixedHeader: { position: 'sticky', insetBlockStart: 0, zIndex: 2 },
  title: {
    ...panelHeading,
    fontSize: productTokens.font.size.xs,
    letterSpacing: panelTitleLayout.tracking,
    flex: 1,
    minWidth: 72,
    overflowWrap: 'anywhere',
  },
  ownRow: { flexBasis: '100%' },
  facts: { padding: 'var(--rc-panel-pad) var(--rc-panel-pad) 0' },
  back: {
    fontWeight: 600,
    marginInlineStart: 'calc(-1 * var(--rc-gap))',
    marginInlineEnd: 'auto',
  },
  view: {
    '& .MuiToggleButton-root': {
      padding: '3px 10px',
      minHeight: smallAction,
      fontSize: controlSizes.text,
      textTransform: 'none',
    },
  },
  steps: {
    display: 'inline-flex',
    alignItems: 'center',
    color: 'var(--rc-muted)',
  },
  stepText: {
    fontSize: controlSizes.text,
    minWidth: 58,
    textAlign: 'center',
    whiteSpace: 'nowrap',
    '&:empty': { minWidth: 0 },
  },
  spoken: changeLayout.spoken,
  /** How far a change keeps from the edges, with room for its bar below. */
  stepMargin: { top: editorBar.height + 16, bottom: 72 },
  frame: { position: 'relative', flex: 1, minHeight: 0 },
  scroller: { height: '100%', overflow: 'auto' },
  scrollMarks: {
    position: 'absolute',
    insetBlock: 2,
    width: 3,
    marginInlineEnd: '1px',
    pointerEvents: 'none',
    '& > i': {
      position: 'absolute',
      insetInline: 0,
      minHeight: 6,
      borderRadius: 3,
    },
  },
  scrollMark: {
    added: { backgroundColor: 'var(--rc-added-line)' },
    removed: { backgroundColor: 'var(--rc-removed-line)' },
    moved: { backgroundColor: 'var(--rc-link)' },
    different: { backgroundColor: 'var(--rc-link)' },
  },
  /** One slide stands as wide as in the editor. */
  pageOfOne: {
    position: 'relative',
    boxSizing: 'border-box',
    maxWidth: `calc(var(--rc-prose-width) + 2 * ${pageInset})`,
    marginInline: 'auto',
    padding: `var(--rc-panel-pad) ${pageInset} 40px`,
  },
  pageOfTwo: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    minHeight: '100%',
    '& > details:first-of-type': { marginBlockStart: 'var(--rc-panel-pad)' },
  },
  /** Two versions share their rows, with a line between them down to the end. */
  sides: {
    flex: 1,
    display: 'grid',
    alignContent: 'start',
    gridAutoRows: 'max-content',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
    background:
      'linear-gradient(var(--rc-seam), var(--rc-seam)) center / 1px 100% no-repeat',
    '& > section': { paddingInline: 'calc(var(--rc-panel-pad) + 6px)' },
    [stacked]: {
      background: 'none',
      gridTemplateColumns: 'minmax(0, 1fr)',
      '& > section': { padding: '0 var(--rc-page-pad) var(--rc-row)' },
      '& > section + section': { borderBlockStart: '1px solid var(--rc-seam)' },
    },
  },
  /** What stands above and below two versions keeps their inset. */
  besideSides: { marginInline: 'calc(var(--rc-panel-pad) + 6px)' },
  missing: {
    paddingBlock: '18vh',
    color: 'var(--rc-muted)',
    fontSize: panelTitleLayout.text,
    textAlign: 'center',
  },
  caption: {
    fontSize: controlSizes.smallText,
    fontWeight: 400,
    lineHeight: controlSizes.leading,
    color: 'var(--rc-muted)',
    paddingBlock: 'var(--rc-row)',
  },
  slide: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontFamily: 'var(--rc-ui)',
    fontSize: 'var(--rc-learner-body)',
    lineHeight: 'var(--rc-prose-leading)',
    letterSpacing: 'var(--rc-learner-tracking)',
    color: 'var(--rc-text)',
    [ownParts('p, ul, ol, pre, table, blockquote')]: {
      marginBlock: '0 var(--rc-prose-gap)',
    },
    [ownParts('h1, h2, h3, h4, h5, h6')]: {
      fontFamily: 'var(--rc-heading-font)',
      fontWeight: 'var(--rc-heading-weight)',
      lineHeight: 'var(--rc-learner-heading-leading)',
      letterSpacing: 'var(--rc-prose-heading-tracking)',
      color: 'var(--rc-heading)',
      marginBlock: '1.4em var(--rc-prose-after-heading)',
    },
    [ownParts('h1')]: {
      fontSize: productTokens.font.size.xl,
      lineHeight: 'var(--rc-learner-title-leading)',
      marginBlock: '0 var(--rc-prose-gap)',
    },
    [ownParts('h2')]: { fontSize: 'var(--rc-learner-heading)' },
    [ownParts('h3')]: { fontSize: 'var(--rc-learner-subheading)' },
    [ownParts('pre')]: {
      border: '1px solid var(--rc-divider)',
      whiteSpace: 'pre-wrap',
      padding: 'var(--rc-row)',
      borderRadius: 'var(--rc-control-radius)',
      backgroundColor: 'var(--rc-subtle)',
      fontFamily: 'var(--rc-mono)',
      fontSize: controlSizes.text,
    },
    [ownParts('table')]: { borderCollapse: 'collapse', width: '100%' },
    [ownParts('th')]: { textAlign: 'start' },
    // The frame of a component keeps its own distance.
    '& [class*=Mui] > :last-child, & [class*=Mui] > [data-change-line]:last-child > :last-child':
      { marginBlockEnd: 0 },
    [ownParts('th, td')]: {
      border: '1px solid var(--rc-divider)',
      padding: 'var(--rc-gap)',
    },
    '& .slide-link': { color: 'var(--rc-link)', textDecoration: 'underline' },
    // The line of a changed part stands left of the text of its message.
    '& .MuiAlert-message': { overflow: 'visible' },
  } as const,
  /** What differs and cannot be seen, in one line with the text behind it. */
  note: {
    marginBlockEnd: 'var(--rc-panel-pad)',
    padding: 'var(--rc-gap) var(--rc-row)',
    fontSize: controlSizes.text,
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-control-radius)',
    backgroundColor: 'var(--rc-outline)',
    color: 'var(--rc-text)',
    '& summary': {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 'var(--rc-row)',
      cursor: 'pointer',
      listStyle: 'none',
      '&::-webkit-details-marker': { display: 'none' },
      '& > span:last-child': {
        flex: 'none',
        color: 'var(--rc-link)',
        fontWeight: 600,
      },
    },
    ...slideText,
  },
  source: {
    fontSize: controlSizes.smallText,
    marginBlockStart: 'var(--rc-panel-pad)',
    '& summary': {
      cursor: 'pointer',
      color: 'var(--rc-muted)',
      paddingBlock: 'var(--rc-gap)',
    },
    ...slideText,
  },
  sourceSide: { minWidth: 0 },
  sourceLines: {
    left: {
      '& mark': {
        backgroundColor: 'var(--rc-removed)',
        borderColor: 'var(--rc-removed-line)',
      },
    },
    right: {
      '& mark': {
        backgroundColor: 'var(--rc-added)',
        borderColor: 'var(--rc-added-line)',
      },
    },
  },
  barAction: {
    minWidth: 0,
    minHeight: controlSizes.compact,
    paddingBlock: 0,
    fontWeight: 600,
    color: 'var(--rc-heading)',
  },
  diagramAction: {
    marginBlockEnd: 'var(--rc-prose-gap)',
    minHeight: controlSizes.compact,
    paddingBlock: 0,
  },
  option: {
    m: 0,
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-control-radius)',
    pr: 1.5,
    '&:has(:checked)': {
      borderColor: 'var(--rc-link)',
      backgroundColor: 'var(--rc-selected)',
    },
    '&:has(:focus-visible)': {
      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    },
  },
  fold: {
    borderBlockStart: '1px dashed var(--rc-divider)',
    color: 'text.secondary',
  },
  choices: {
    display: 'grid',
    alignContent: 'start',
    gridAutoRows: 'max-content',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))',
    gap: 2,
  },
};
