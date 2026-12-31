import { controlSizes } from './controls';
import { productTokens } from './tokens';

/** The table preview and the table saved in a lesson use identical defaults. */
export const tableDefaults = {
  border: '#000000',
  odd: '#d6e4f7',
  even: '#ffffff',
};

export const tablePreview = {
  width: '200px',
  minHeight: 150,
  cell: productTokens.space.small,
  divider: '1px solid #ddd',
};

// On a wide table the block controls share the bottom row with Add row.
export const tableHeaderLayout = {
  '@container editing-table (min-width: 400px)': {
    position: 'absolute',
    insetInlineEnd: 0,
    insetBlockEnd: 0,
    zIndex: 2,
    width: 'fit-content',
  },
} as const;

export const tableVariables = {
  '--rc-table-copy-size': '0.853em',
  '--rc-table-header-size': '0.735em',
  '--rc-table-leading': '1.58',
  '--rc-table-tool-size': `${controlSizes.compact}px`,
  '--rc-table-cell-inset': '2px',
  '--rc-table-trigger-radius': '4px',
  '--rc-table-popover-radius': '6px',
  '--rc-table-popover-inset': '4px',
  '--rc-table-popover-shadow': '0 4px 16px rgba(0,0,0,0.15)',
  '--rc-table-edge': '#ddd',
  '--rc-table-paper': productTokens.surface.light.panel,
};

export const markdownTable = {
  border: '1px solid #374151',
  radius: '6px',
};
