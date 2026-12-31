import { productTokens } from './tokens';

export const selectionDialog = {
  width: 'min(620px, calc(100vw - 26px))',
  maxWidth: 620,
};

export const selectionList = {
  mt: 1,
  maxHeight: 'min(42dvh, 360px)',
  overflowY: 'auto',
};

export const selectionRow = (selected: boolean) => ({
  cursor: 'pointer',
  borderRadius: `${productTokens.radius.control}px`,
  padding: '14px 3px',
  bgcolor: selected ? 'action.selected' : 'transparent',
  '&:not(:first-child)': { borderTop: 1, borderColor: 'divider' },
  '&:hover': { bgcolor: selected ? 'action.selected' : 'action.hover' },
});

export const swatch = {
  size: 18,
  gap: productTokens.space.small,
  margin: productTokens.space.panel,
  radius: 3,
  columns: 'repeat(9, 20px)',
  border: '1px solid rgba(0,0,0,0.2)',
  selected: '2px solid #1976d2',
  empty: productTokens.surface.light.panel,
  slash:
    'linear-gradient(135deg, transparent 45%, rgba(220,0,0,0.9) 45%, rgba(220,0,0,0.9) 55%, transparent 55%)',
};
