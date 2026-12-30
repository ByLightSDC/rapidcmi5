import { alpha, type Theme } from '@mui/material/styles';
import { productTokens } from './tokens';

export const selectionDialog = {
  width: { xs: '95vw', sm: '80vw', md: 700, lg: 800 },
  maxHeight: 900,
  height: '85vh',
  borderRadius: 3,
  bgcolor: 'background.default',
  backgroundImage: 'none',
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
};

const liftedShadow = (theme: Theme, opacity: number) =>
  `0 4px 12px ${alpha(theme.palette.primary.main, opacity)}`;

export const selectionRow = (selected: boolean) => (theme: Theme) => ({
  position: 'relative',
  border: 1,
  borderColor: selected ? 'primary.main' : 'divider',
  borderRadius: 2,
  bgcolor: selected ? 'action.selected' : 'background.paper',
  cursor: 'pointer',
  transition: 'all 0.15s ease',
  overflow: 'hidden',
  '&:hover': {
    borderColor: selected ? 'primary.main' : 'text.disabled',
    bgcolor: selected ? 'action.selected' : 'action.hover',
    transform: 'translateY(-1px)',
    boxShadow: selected ? liftedShadow(theme, 0.15) : 1,
  },
  '&:active': { transform: 'translateY(0)' },
});

export const selectionAction = (theme: Theme) => ({
  borderRadius: 2,
  textTransform: 'none',
  fontWeight: 600,
  px: 3,
  boxShadow: 'none',
  '&:hover': { boxShadow: liftedShadow(theme, 0.3) },
  '&:disabled': {
    bgcolor: 'action.disabledBackground',
    color: 'text.secondary',
  },
});

export const swatch = {
  size: 18,
  radius: 3,
  columns: 'repeat(9, 20px)',
  border: '1px solid rgba(0,0,0,0.2)',
  selected: '2px solid #1976d2',
  empty: productTokens.surface.light.panel,
  slash:
    'linear-gradient(135deg, transparent 45%, rgba(220,0,0,0.9) 45%, rgba(220,0,0,0.9) 55%, transparent 55%)',
};
