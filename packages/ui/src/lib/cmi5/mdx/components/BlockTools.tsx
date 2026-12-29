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
  padding: '1px',
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.background.paper,
  '& .MuiIconButton-root': {
    width: '28px',
    height: '28px',
    padding: 0,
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
    fontSize: '18px',
  },
}));

/**
 * An empty row for BlockTools above a block that has something else to click at
 * the start of its first row. It has no height unless the block is below 360px
 * wide. The percentage of a padding is that of the width.
 */
export const NarrowBlockToolsRow = styled('div')({
  paddingTop: 'clamp(0px, (360px - 100%) * 999, 40px)',
});

/**
 * The right padding that keeps the first row of a block clear of its
 * BlockTools. In a narrow block those are in NarrowBlockToolsRow, so the row
 * needs no room. It is measured inside the frame, a few pixels narrower.
 */
export const BLOCK_TOOLS_ROOM = 'clamp(16px, (100% - 350px) * 999, 170px)';
