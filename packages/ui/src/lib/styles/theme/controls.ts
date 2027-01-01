import { productTokens } from './tokens';

export const smallWindow = '(max-width: 437px)';

/** Shared icon and action sizes for the shell, compact lists and toolbars. */
export const controlSizes = {
  icon: productTokens.font.size.m,
  headerIcon: productTokens.font.size.s,
  toolbarIcon: 17,
  stroke: 1.85,
  text: productTokens.font.size.tip,
  smallText: 12,
  leading: 1.35,
  tracking: '-0.168px',
  buttonGap: 7,
  smallIcon: productTokens.font.size.xs,
  target: productTokens.minHeight.control,
  compact: 28,
  codeLine: 22,
  touch: productTokens.minHeight.touch,
  focus: 3,
  disabledOpacity: 0.46,
  actionText: 13.5,
  badgeText: 11,
};

/** The workspace measures its own available width beside docked tools. */
export const editorBar = {
  headerHeight: 64,
  headerInset: 22,
  headerGap: 10,
  headerDivider: 21,
  headerLabels: 1100,
  headerCompact: 730,
  headerMark: 32,
  wordmark: 36,
  contentsDefault: 1144,
  height: 54,
  inset: 15,
  gap: 1,
  separatorHeight: 20,
  separatorInset: 8.5,
  controlInset: 11,
  blockWidth: 125,
  compactBlockWidth: 108,
  blockChevron: 14,
  showLabels: 1200,
  showLists: 950,
  showFormatting: 830,
  showBlockType: 640,
  showInsertLabel: 520,
};

export const scrollbarStyles = {
  // The list of block types hides its scrollbar unless a closer rule shows it.
  '*, [role=presentation][data-radix-select-viewport]': {
    scrollbarWidth: 'thin',
    scrollbarColor: 'var(--rc-scrollbar) transparent',
    '@media (forced-colors: active)': {
      scrollbarWidth: 'auto',
      scrollbarColor: 'auto',
    },
  },
} as const;

export const railLayout = {
  gap: '6px',
  paddingBlock: '16px 14px',
  paddingInline: 'var(--rc-gap)',
  overflowY: 'auto',
  backgroundColor: 'var(--rc-panel)',
  borderInlineEnd: '1px solid var(--rc-seam)',
};

/** Shell output retains a dark canvas so ANSI text stays legible in either theme. */
export const terminalLayout = {
  background: productTokens.surface.dark.panel,
  foreground: productTokens.surface.dark.text,
  fontFamily: productTokens.font.mono,
  fontSize: productTokens.font.size.tip,
  statusSize: 6,
  outputInset: 4,
  minimumOutput: 120,
  floatingHeight: 320,
  floatingOffset: 60,
};
