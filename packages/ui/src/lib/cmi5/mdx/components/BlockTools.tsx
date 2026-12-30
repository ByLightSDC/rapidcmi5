import { blockTools } from '../../../styles/theme/blocks';
import { productTokens } from '../../../styles/theme/tokens';
import { styled } from '@mui/material/styles';

/**
 * The frame around the small buttons that lie on a block in the editor.
 *
 * It starts at the top right corner of the nearest positioned element, and the
 * block moves it with sx. All buttons inside have the same size and colour.
 */
export const BlockTools = styled('div')(({ theme }) => ({
  position: 'absolute',
  top: 0,
  right: 0,
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  padding: 1,
  border: 'solid',
  borderWidth: 1,
  borderColor: theme.palette.divider,
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.background.paper,
  '& .MuiIconButton-root': {
    ...blockTools,
    borderRadius: theme.shape.borderRadius,
    '&:hover': { backgroundColor: theme.palette.action.hover },
  },
  '& .MuiIconButton-root:not(.MuiIconButton-colorPrimary):not(.Mui-disabled)': {
    color: theme.palette.text.secondary,
    '&:hover, &.Mui-focusVisible': { color: theme.palette.text.primary },
    '&[aria-label="delete"]:hover, &[aria-label="delete"].Mui-focusVisible': {
      color: theme.palette.error.main,
    },
  },
  // The colour of the button also reaches an icon that brings its own.
  '& .MuiIconButton-root .MuiSvgIcon-root': {
    color: 'inherit',
    fontSize: productTokens.font.size.s,
  },
}));
