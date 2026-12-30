import { readingLayout } from './reading';
import { productTokens } from './tokens';

const compactWidth = 919.95;

/** Size the reading column against the space left by navigation and the console. */
export const learnerLayout = {
  proseWidth: 796,
  body: { small: 15, default: 17, large: 20 },
  title: 'clamp(32px, 4.95cqw, 40px)',
  titleLeading: 1.18,
  columnInset: 89,
  topInset: readingLayout.headingGap,
  bylineHeight: 36,
  narrow: {
    query: '@container (max-width: 690px)',
    columnInset: 44,
    topInset: productTokens.space.panel,
    title: 31,
  },
  phone: {
    query: '@container (max-width: 450px)',
    columnInset: 26,
    topInset: productTokens.space.row,
    title: productTokens.font.size.xl,
    heading: '1.28em',
  },
  compactWidth,
  compactWindow: `(max-width: ${compactWidth}px)`,
  shortWindow: '(max-height: 320px)',
  phoneWindow: '(max-width: 740px)',
  smallWindow: '(max-width: 437px)',
  singlePanelWindow: '(max-width: 1309.95px)',
  header: 65,
  compactHeader: 56,
  brandWidth: 139,
  compactBrandWidth: 118,
  outlineWidth: 'clamp(268px, 20.6vw, 316px)',
  contentsWidth: 'clamp(288px, 23vw, 355px)',
  drawerWidth: 'min(100%, 450px)',
  logoHeight: 32,
  // Together the header and the usual footer reserve the original scroll allowance.
  footer: 66,
  footerInset: 'clamp(16px, 3vw, 44px)',
  actionWidth: 106,
  markSize: 22,
  rowHeight: 46,
  rowLeading: 1.42,
  groupTracking: '0.08em',
  progressHeight: 5,
  summaryWidth: 650,
  summaryMark: 66,
  summaryIcon: readingLayout.rowHeight,
  summaryRow: 57,
};

export const learnerVariables = {
  '--rc-learner-body': `${learnerLayout.body.default}px`,
  '--rc-learner-title': learnerLayout.title,
  '--rc-learner-title-leading': String(learnerLayout.titleLeading),
  '--rc-learner-tracking': '-0.014em',
  '--rc-learner-heading': '1.4em',
  '--rc-learner-heading-leading': '1.29',
  '--rc-learner-subheading': '1.18em',
  '--rc-learner-rule': '1px solid var(--rc-divider)',
  '--rc-learner-heading-inset': `${learnerLayout.header}px`,
};
