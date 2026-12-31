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

/** Comparison pages leave room for two versions of the same slide. */
export const reviewLayout = {
  panel: {
    '& #workspace-side-panel-title': { flex: 'none' },
    '& #workspace-side-panel-title + div': { flex: 1 },
    '& #workspace-side-panel-title + div button': { marginInlineStart: 'auto' },
  },
  comparisonMinWidth: 736,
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
  heading: panelHeading,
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
  card: {
    minWidth: 0,
    backgroundColor: 'var(--rc-panel)',
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-panel-radius)',
    padding: 'var(--rc-row)',
  },
  detail: {
    minHeight: '100%',
    padding: { xs: 1.5, sm: 3 },
    overflowWrap: 'anywhere',
  },
  slide: {
    overflow: 'auto',
    overflowWrap: 'anywhere',
    '& > :is(div,p,h1,h2,h3,pre,table,ul,ol,article)': {
      minWidth: 0,
      marginBlock: 'var(--rc-gap)',
    },
    '& .changed-block :is(h1,h2,h3,p,pre)': { marginBlock: 0 },
    '& pre': { whiteSpace: 'pre-wrap' },
    '& th, & td': { border: 1, borderColor: 'divider', p: 1 },
    '& table': { borderCollapse: 'collapse', width: '100%' },
    '& h1': panelHeading,
    '& h2': { ...panelHeading, fontSize: productTokens.font.size.s },
    '& .mixed': { '--change-color': 'var(--rc-link)' },
    '& .changed-block': {
      backgroundColor:
        'color-mix(in srgb,var(--change-color) 15%, transparent)',
      borderInlineStart: '3px solid var(--change-color)',
      padding: 'var(--rc-gap)',
      borderRadius: '0 var(--rc-control-radius) var(--rc-control-radius) 0',
    },

    '& .changed-block mark': {
      backgroundColor: 'color-mix(in srgb,var(--rc-success) 34%, transparent)',
      color: 'inherit',
      textDecoration: 'underline',
    },
    '& .changed-block del': {
      backgroundColor: 'color-mix(in srgb,var(--rc-critical) 34%, transparent)',
    },
    '& .change-label': {
      position: 'absolute',
      clipPath: 'inset(50%)',
      height: '1px',
      width: '1px',
      overflow: 'hidden',
    },
  },
  source: {
    fontSize: controlSizes.smallText,
    overflowWrap: 'anywhere',
    '& pre': { whiteSpace: 'pre-wrap' },
    '& summary': {
      cursor: 'pointer',
      color: 'text.secondary',
      paddingBlock: 'var(--rc-gap)',
    },
    '& mark,& em': {
      display: 'block',
      borderLeft: 3,
      borderColor: 'warning.main',
      pl: 1,
    },
    '& mark': { bgcolor: 'action.selected', color: 'inherit' },
    '& em': { color: 'text.secondary', userSelect: 'none' },
  },
  removed: { '--change-color': 'var(--rc-critical)' },
  added: { '--change-color': 'var(--rc-success)' },
  option: {
    m: 0,
    border: '1px solid var(--rc-divider)',
    borderRadius: 'var(--rc-control-radius)',
    pr: 1.5,
    '&:has(:checked)': { borderColor: 'var(--rc-link)' },
    '&:has(:focus-visible)': {
      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    },
  },
  candidate: {
    '--change-color': 'var(--rc-success)',
    '& .changed-block del': {
      backgroundColor: 'color-mix(in srgb,var(--rc-success) 34%, transparent)',
      textDecoration: 'underline',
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
  selected: {
    borderRadius: 'var(--rc-control-radius)',
    backgroundColor: 'var(--rc-selected)',
    color: 'var(--rc-link)',
  },
};
