import { useTheme } from '@mui/material';
import { CustomTheme } from '../styles/createPalette';
import { useMemo } from 'react';

export const useTabStyles = (
  activeTab: number,
  getSlideStatus: (slideIndex: number) => {
    viewed: boolean;
    completed: boolean;
    passed: boolean;
    failed: boolean;
  },
) => {
  const currentTheme: CustomTheme = useTheme();

  const selectedColor = useMemo(
    () => currentTheme.nav.selectedTab,
    [currentTheme.nav.selectedTab],
  );

  const deselectedColor = useMemo(
    () => currentTheme.nav.deselectedTab,
    [currentTheme.nav.deselectedTab],
  );

  const selectedTextIconColor = useMemo(
    () => currentTheme.nav.selectedTabText,
    [currentTheme.nav.selectedTabText],
  );

  const deselectedTextIconColor = useMemo(
    () => currentTheme.nav.deselectedTabText,
    [currentTheme.nav.deselectedTabText],
  );

  // Helper function to get the color for the active tab indicator (overrides MUI default)
  const getActiveTabIndicatorColor = () => {
    if (!currentTheme.nav.shouldColorTabIndicator) {
      return currentTheme.nav.currentTabIndicator;
    }

    const status = getSlideStatus(activeTab);

    let color;
    if (status.failed) {
      color = currentTheme.palette.error.main; // Red indicator for failed active slide
    } else if (status.passed && !status.failed) {
      color = currentTheme.palette.success.main; // Green indicator for passed active slide (MUI success color)
    } else {
      color = currentTheme.palette.primary.main; //'#007bff'; // Blue indicator for active slide with no status
    }

    return color;
  };

  const baseTabsStyle = {
    width: '100%',
    // Rows sit directly on the panel colour. Only the current slide and the row
    // under the pointer are filled, so the list reads as a list and not as a
    // stack of buttons.
    backgroundColor: 'transparent',
    bgcolor: 'transparent',
    color: 'white',
    // The current slide is shown by its filled row, and pass or fail by the mark
    // at the start of the row, so the bar down the edge of the list is not drawn.
    '& .MuiTabs-indicator': {
      backgroundColor: getActiveTabIndicatorColor(),
      width: '0px',
    },
    '& .MuiTab-root': {
      minHeight: '40px',
      padding: '8px 12px',
      textTransform: 'none',
      fontSize: '14px',
      fontWeight: 'normal',
      lineHeight: '1.3',
      backgroundColor: 'transparent',
      borderStyle: 'none',
      borderRadius: '6px',
    },
    '& .MuiTab-root.Mui-selected': {
      fontWeight: 'bold',
      backgroundColor: selectedColor,
      borderStyle: 'none',
      borderColor: currentTheme.nav.selectedTabBorder,
    },
  };

  const baseTabStyle = {
    // Each row is inset from the panel edges and rounded, so the filled current
    // row reads as a highlighted item and not as a bar across the panel.
    width: 'calc(100% - 16px)',
    maxWidth: 'none',
    margin: '1px 8px',
    position: 'relative',
    // The shared MUI theme pins MuiTab to a fixed height; let slide tabs grow
    // with their (clamped) title instead of clipping it.
    height: 'auto',
    minHeight: '40px',
    alignItems: 'center',
    justifyContent: 'flex-start',
    textAlign: 'left',
    display: 'flex',
    opacity: 1,
    backgroundColor: 'transparent',
    borderStyle: 'none',
    // The shared dark theme gives every selected tab its own fill and a 2px
    // border. The slide list sets both here so the current slide looks the same
    // in light and dark.
    '&.Mui-selected': {
      backgroundColor: selectedColor,
      border: 'none',
      '&:hover': {
        backgroundColor: selectedColor,
        border: 'none',
      },
    },
    '&:hover': {
      border: 'none',
      backgroundColor: currentTheme.nav.tabHover,
      cursor: 'pointer',
      '&:not(.Mui-selected)': {
        opacity: 1,
      },
    },
  };

  return {
    baseTabStyle,
    baseTabsStyle,
    selectedColor,
    deselectedColor,
    selectedTextIconColor,
    deselectedTextIconColor,
  };
};
