import { createTheme } from '@mui/material/styles';
import { darkTheme, lightTheme } from '@rapid-cmi5/ui';

/*
 * The look of the learner player, layered over the shared themes.
 *
 * The shared light and dark themes are also used by the course editor, so the
 * player's own choices live here and the editor is left as it is. An organisation
 * or course theme is still merged on top of these, exactly as before.
 *
 * The values are the RapidCMI5 brand ones: a cobalt accent, navy ink, cool grey
 * surfaces and borders, Inter for text and Manrope for headings.
 */

const textFont = "'Inter', 'Helvetica', 'Arial', sans-serif";
const headingFont = "'Manrope', 'Inter', 'Helvetica', 'Arial', sans-serif";

// Every text style names its font. Setting only the theme's top-level font would
// not reach them, because the shared theme has already worked each style out.
const typographyOverrides = {
  fontFamily: textFont,
  h1: { fontFamily: headingFont, fontWeight: 600, letterSpacing: '-0.02em' },
  h2: { fontFamily: headingFont, fontWeight: 600, letterSpacing: '-0.02em' },
  h3: { fontFamily: headingFont, fontWeight: 600, letterSpacing: '-0.02em' },
  h4: { fontFamily: headingFont, fontWeight: 600, letterSpacing: '-0.02em' },
  h5: { fontFamily: headingFont, fontWeight: 600, letterSpacing: '-0.02em' },
  h6: { fontFamily: headingFont, fontWeight: 600, letterSpacing: '-0.02em' },
  subtitle1: { fontFamily: textFont },
  subtitle2: { fontFamily: textFont },
  body1: { fontFamily: textFont },
  body2: { fontFamily: textFont },
  button: { fontFamily: textFont },
  caption: { fontFamily: textFont },
  overline: { fontFamily: textFont },
};

// One soft shadow for cards and panels, in place of the heavier default ones.
const lightCardShadow = '0 2px 8px rgb(11 23 40 / 0.07)';
const darkCardShadow = '0 2px 8px rgb(0 0 0 / 0.25)';

// Buttons read as plain labels: sentence case, medium weight, a soft corner and
// no drop shadow.
const buttonRoot = {
  textTransform: 'none',
  fontWeight: 500,
  borderRadius: '8px',
  boxShadow: 'none',
  '&:hover': { boxShadow: 'none' },
};

// The shared themes write their own blue straight into several components
// (icon buttons, list icons, the select arrow). These overrides replace it with
// the accent, so one blue is used throughout the player.
const lightComponents = {
  MuiButton: { styleOverrides: { root: buttonRoot } },
  MuiIconButton: {
    styleOverrides: {
      root: {
        color: '#2563EB',
        '&:hover': { backgroundColor: '#E5EEFC' },
      },
    },
  },
  MuiListItemIcon: { styleOverrides: { root: { color: '#2563EB' } } },
  // Tooltips are a small dark label, in place of the shared theme's blue one.
  MuiTooltip: {
    styleOverrides: {
      tooltip: {
        backgroundColor: '#0B1728',
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: 500,
        borderRadius: '6px',
        padding: '6px 10px',
      },
      arrow: { '&:before': { color: '#0B1728' } },
    },
  },
};

// On dark surfaces the accent is too dim for small icons, so they use the paler
// blue the dark theme uses for links.
const darkComponents = {
  MuiButton: { styleOverrides: { root: buttonRoot } },
  MuiIconButton: {
    styleOverrides: {
      root: {
        color: '#93C5FD',
        '&:hover': { color: '#93C5FD', backgroundColor: '#223A5B' },
      },
    },
  },
  MuiListItemIcon: {
    styleOverrides: {
      root: { color: '#93C5FD', '&:hover': { color: '#93C5FD' } },
    },
  },
  MuiSelect: { styleOverrides: { icon: { color: '#93C5FD' } } },
  MuiTooltip: {
    styleOverrides: {
      tooltip: {
        backgroundColor: '#223A5B',
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: 500,
        borderRadius: '6px',
        padding: '6px 10px',
      },
      arrow: { '&:before': { color: '#223A5B' } },
    },
  },
};

export const playerLightTheme = createTheme(lightTheme, {
  palette: {
    primary: {
      main: '#2563EB',
      light: '#3B82F6',
      dark: '#1D4ED8',
      contrastText: '#FFFFFF',
    },
    text: {
      primary: '#172033',
      secondary: '#526074',
    },
    background: {
      paper: '#FFFFFF',
      default: '#F5F7FA',
    },
    divider: '#DCE2EA',
    // Status colours. Each is dark enough to read as text on a light surface.
    info: { main: '#2563EB', contrastText: '#FFFFFF' },
    success: { main: '#065F46', contrastText: '#FFFFFF' },
    warning: { main: '#78350F', contrastText: '#FFFFFF' },
    error: { main: '#991B1B', contrastText: '#FFFFFF' },
    action: {
      hover: '#E5EEFC',
      disabledBackground: '#EEF1F5',
      disabled: '#526074',
    },
  },
  // Quizzes and other activities are a white card on the grey page.
  activity: { backgroundColor: '#FFFFFF' },
  // The slide list is a pale blue tinted panel with its own blue border, so it
  // reads as a separate surface from the grey page. Rows are muted text; the
  // current slide is a solid accent row with white text.
  nav: {
    deselectedTabText: '#526074',
    deselectedTabBorder: '#BFDBFE',
    selectedTab: '#2563EB',
    selectedTabBorder: '#2563EB',
    selectedTabText: '#FFFFFF',
    progressBar: '#BFDBFE',
    progressBarFill: '#2563EB',
    tabHover: '#DBEAFE',
    tabPanel: '#EFF6FF',
  },
  // Colours the shared theme keeps outside the palette for icons and markers.
  button: {
    minorBackgroundColor: '#2563EB',
    indicatorColor: '#2563EB',
    iconColor: '#2563EB',
  },
  breadcrumbs: { underline: '#2563EB' },
  typography: typographyOverrides,
  components: lightComponents,
  shape: { borderRadius: 8 },
  // The first three shadow levels are the ones cards and panels use.
  shadows: lightTheme.shadows.map((shadow, level) =>
    level >= 1 && level <= 3 ? lightCardShadow : shadow,
  ),
});

export const playerDarkTheme = createTheme(darkTheme, {
  palette: {
    primary: {
      main: '#2563EB',
      light: '#93C5FD',
      dark: '#1D4ED8',
      contrastText: '#FFFFFF',
    },
    text: {
      primary: '#EAF0F8',
      secondary: '#9BAABF',
    },
    background: {
      paper: '#131B29',
      default: '#0C111B',
    },
    divider: '#2A3749',
    // Status colours. Each is light enough to read as text on a dark surface.
    info: { main: '#93C5FD', contrastText: '#0C111B' },
    success: { main: '#6EE7B7', contrastText: '#0C111B' },
    warning: { main: '#FCD34D', contrastText: '#0C111B' },
    error: { main: '#FCA5A5', contrastText: '#0C111B' },
    action: {
      hover: '#223A5B',
      disabledBackground: '#202C3D',
      disabled: '#9BAABF',
    },
  },
  activity: { backgroundColor: '#131B29' },
  // The same slide list on the dark blue tinted surface.
  nav: {
    deselectedTabText: '#B4C2D6',
    deselectedTabBorder: '#254B72',
    selectedTab: '#2563EB',
    selectedTabBorder: '#2563EB',
    selectedTabText: '#FFFFFF',
    progressBar: '#254B72',
    progressBarFill: '#93C5FD',
    tabHover: '#223A5B',
    tabPanel: '#172B46',
  },
  button: {
    indicatorColor: '#93C5FD',
    iconColor: '#93C5FD',
  },
  breadcrumbs: { underline: '#93C5FD' },
  typography: typographyOverrides,
  components: darkComponents,
  shape: { borderRadius: 8 },
  shadows: darkTheme.shadows.map((shadow, level) =>
    level >= 1 && level <= 3 ? darkCardShadow : shadow,
  ),
});
