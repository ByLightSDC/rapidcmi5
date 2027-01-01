import { styled } from '@mui/material/styles';
import { readingLayout } from './reading';

// Only the paper should intercept the pointer when a persistent drawer is open.
const drawerLayer = 1400;
export const toolDrawer = (open: boolean) => ({
  position: 'absolute',
  zIndex: drawerLayer,
  pointerEvents: 'none',
  '& .MuiDrawer-paper': {
    top: 'var(--rc-toolbar-bottom, 0)',
    bottom: 0,
    height: 'auto',
    pointerEvents: open ? 'auto' : 'none',
  },
});

/** A pinned drawer takes a place beside the slide, as Properties does. */
export const pinnedToolDrawer = {
  width: readingLayout.contentsWidth,
  '& .MuiDrawer-paper': {
    position: 'relative',
    width: '100%',
    zIndex: 'auto',
    border: 0,
    backgroundColor: 'transparent',
  },
};

export const toolPaper = {
  width: 360,
  maxWidth: '90vw',
  zIndex: drawerLayer,
};
export const compactToolHeight = 30;
export const diagramPane = '1 1 320px';

const activityDivider = '1px solid #92cef5';
export const ActivityTable = styled('table')(({ theme }) => ({
  borderCollapse: 'separate',
  '& col:first-of-type': { minWidth: 180 },
  '& th, & tr:not(:last-child) td': {
    borderBottom: activityDivider,
    boxSizing: 'border-box',
  },
  '& th:first-of-type, & td:first-of-type': { borderRight: activityDivider },
  '& td + td': { padding: theme.spacing(0.75) },
  '& svg': {
    marginRight: theme.spacing(0.75),
    verticalAlign: 'middle',
    color: '#0288d1',
  },
}));
