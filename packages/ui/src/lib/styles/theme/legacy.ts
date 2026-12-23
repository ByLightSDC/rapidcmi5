// Maps the product tokens to the theme keys and component overrides that older
// screens still read. Each key goes when the last screen that reads it is rebuilt
// on the token roles. A spacing that is not a token value is written as a share
// of the small space, so a change to the tokens still reaches it.
import { createTheme } from '@mui/material/styles';
import type { ThemeOptions, TypeText } from '@mui/material/styles';
import { deepmerge } from '@mui/utils';
import { muiColourOptions } from './adapters';
import { productTokens } from './tokens';
import type { ProductMode, ProductTokens } from './tokens';

/**
 * The custom sections of the shared theme. Most keys are read by older screens.
 * The keys under accordion, and those marked below, are read by nothing: the
 * theme types of the editor and the player require them, so they stay until
 * those type copies are removed.
 */
export interface LegacySections {
  accordion: {
    backgroundColor: string;
    borderBottom: string;
    borderColor: string;
    titleBackgroundColor: string;
  };
  activity: { backgroundColor: string };
  breadcrumbs: { default: string; underline: string };
  button: {
    disabledBackgroundColor: string;
    disabledColor: string;
    iconColor: string;
    gradient: string;
    // Required only by the theme types.
    minorBackgroundColor: string;
    indicatorColor: string;
  };
  card: {
    formInstructionsColor: string;
    // Required only by the theme types.
    default: string;
    defaultHover: string;
    borderColor: string;
    instructionsColor: string;
    titleColor: string;
  };
  form: { backgroundColor: string };
  gradients: {
    background: string;
    backgroundHover: string;
    backgroundGradient: string;
    backgroundPanel: string;
    backgroundRadial: string;
  };
  header: {
    buttonColor: string;
    dark: string;
    default: string;
    hoverColor: string;
    selColor: string;
    title: string;
    // Required only by the theme types.
    border: string;
    light: string;
  };
  input: {
    outlineColor: string;
    fill: string;
    disabledFill: string;
    disabledOutlineColor: string;
  };
  nav: {
    fill: string;
    icon: string;
    currentTabIndicator: string;
    deselectedTab: string;
    deselectedTabText: string;
    deselectedTabBorder: string;
    selectedTab: string;
    selectedTabBorder: string;
    selectedTabText: string;
    shouldColorTabIndicator: boolean;
    progressBar: string;
    progressBarFill: string;
    tabHover: string;
    tabPanel: string;
    // Required only by the theme types.
    fillSelected: string;
    iconSelected: string;
    border: string;
    borderSelected: string;
    currentTabIndicatorText: string;
  };
}

function roles(t: ProductTokens, mode: ProductMode) {
  return { ...t.surface[mode], ...t.accent[mode] };
}

export function legacySections(
  t: ProductTokens,
  mode: ProductMode,
): LegacySections {
  const c = roles(t, mode);
  return {
    accordion: {
      backgroundColor: c.canvas,
      borderBottom: `1px solid ${c.divider}`,
      borderColor: c.divider,
      titleBackgroundColor: c.canvas,
    },
    // Activities keep their dark card in both modes until quiz, code and lab
    // surfaces have been compared, so they take the dark panel.
    activity: { backgroundColor: t.surface.dark.panel },
    breadcrumbs: { default: c.muted, underline: c.interactive },
    button: {
      disabledBackgroundColor: c.subtle,
      disabledColor: c.inactive,
      iconColor: c.fill,
      gradient: c.fill,
      minorBackgroundColor: c.fill,
      indicatorColor: c.interactive,
    },
    card: {
      formInstructionsColor: c.tint,
      default: c.fill,
      defaultHover: c.hover,
      borderColor: c.divider,
      instructionsColor: c.warning,
      titleColor: c.onFill,
    },
    form: { backgroundColor: c.canvas },
    gradients: {
      background: c.tint,
      backgroundHover: c.selected,
      backgroundGradient: c.canvas,
      backgroundPanel: c.panel,
      backgroundRadial: `radial-gradient(circle at 20% 30%, ${c.glow} 0%, transparent 70%), radial-gradient(circle at 80% 70%, ${c.glow} 0%, transparent 60%)`,
    },
    header: {
      buttonColor: c.fill,
      dark: c.subtle,
      default: c.panel,
      hoverColor: c.hover,
      selColor: c.interactive,
      title: c.heading,
      border: c.divider,
      light: c.interactive,
    },
    input: {
      outlineColor: c.fieldBorder,
      fill: c.field,
      disabledFill: c.subtle,
      disabledOutlineColor: c.divider,
    },
    nav: {
      // An empty fill leaves the button its own background, as before.
      fill: '',
      icon: c.fill,
      currentTabIndicator: c.interactive,
      deselectedTab: c.panel,
      deselectedTabText: c.text,
      deselectedTabBorder: c.divider,
      selectedTab: c.fill,
      selectedTabBorder: c.fill,
      selectedTabText: c.onFill,
      shouldColorTabIndicator: true,
      progressBar: c.divider,
      progressBarFill: c.interactive,
      tabHover: c.tint,
      tabPanel: c.panel,
      fillSelected: c.selected,
      iconSelected: c.interactive,
      border: c.divider,
      borderSelected: c.interactive,
      currentTabIndicatorText: c.onFill,
    },
  };
}

/**
 * Builds the shared theme options that the product options do not cover: the
 * custom sections, the secondary colour, the heading sizes and the component
 * overrides that older screens rely on.
 */
export function legacyOptions(t: ProductTokens, mode: ProductMode) {
  const c = roles(t, mode);
  const unit = t.space.small;
  const text: Partial<TypeText> & { hint: string; interactable: string } = {
    disabled: c.inactive,
    hint: c.muted,
    interactable: c.text,
  };
  const iconMargin = {
    marginLeft: unit / 4,
    marginRight: unit / 4,
    marginTop: -unit / 4,
  };
  const indicator = { color: c.fill, bottom: '6px' };
  const underline = { borderBottom: `1px solid ${c.divider}` };
  const mui = {
    palette: {
      // Secondary marks the selected tab of a tabs block, so it takes the
      // interactive role like the primary colour.
      secondary: { main: c.interactive, contrastText: c.onFill },
      // Info alerts take the interactive role too.
      info: { main: c.interactive, contrastText: c.onFill },
      text,
    },
    typography: {
      // The kit has no 36 pixel size, so the first heading keeps its old size.
      h1: { fontSize: 36 },
      h2: { fontSize: t.font.size.xl },
      h3: { fontSize: t.font.size.l },
      h4: { fontSize: t.font.size.m },
      h5: { fontSize: t.font.size.s },
      h6: { fontSize: t.font.size.xs },
    },
    components: {
      MuiAlert: {
        styleOverrides: {
          root: { border: '1px solid' },
          standardWarning: { borderColor: c.warning },
          standardError: { borderColor: c.critical },
          standardSuccess: { borderColor: c.success },
          standardInfo: { borderColor: c.interactive },
        },
      },
      MuiAutocomplete: {
        styleOverrides: {
          root: {
            '& .MuiAutocomplete-popupIndicator': indicator,
            '& .MuiAutocomplete-clearIndicator': indicator,
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paperWidthSm: {
            minWidth: 480,
            ...(mode === 'dark' && {
              borderStyle: 'solid',
              borderColor: c.divider,
            }),
          },
          paperWidthMd: { overflow: 'hidden', padding: 0, width: 'auto' },
        },
      },
      MuiFilledInput: {
        styleOverrides: {
          underline: { '&&&:before': underline, '&&:after': underline },
        },
      },
      MuiListItemIcon: {
        styleOverrides: {
          root: {
            color: c.fill,
            minWidth: 32,
            fontSize: 24,
            '&:hover': { color: c.hover, cursor: 'pointer' },
          },
        },
      },
      MuiListItemText: {
        styleOverrides: {
          root: {
            color: c.text,
            fontWeight: t.font.buttonWeight,
            textTransform: 'uppercase',
          },
          primary: { fontWeight: t.font.buttonWeight },
        },
      },
      MuiButton: {
        styleOverrides: { endIcon: iconMargin, startIcon: iconMargin },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            padding: unit / 2,
            color: c.fill,
            '&:hover': { backgroundColor: c.tint, cursor: 'pointer' },
          },
        },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiSelect: { styleOverrides: { icon: { color: c.fill } } },
      MuiTab: {
        styleOverrides: {
          root: {
            // The tab sizes are the old ones, which the kit does not define.
            height: '38px',
            minHeight: '38px',
            minWidth: 144,
            borderRadius: 4,
            fontSize: '14px',
            color: c.text,
            backgroundColor: c.panel,
            border: `1px solid ${c.divider}`,
            '&:hover': { backgroundColor: c.tint, cursor: 'pointer' },
            '&.Mui-selected': {
              color: c.interactive,
              backgroundColor: c.selected,
              borderColor: c.selected,
              '&:hover': { backgroundColor: c.selected, cursor: 'default' },
            },
          },
        },
      },
      // MUI derives a line from the divider colour that is almost the colour of
      // the surface, so the lines of a table take the divider itself.
      MuiTableCell: {
        styleOverrides: { root: { borderBottomColor: c.divider } },
      },
      MuiTooltip: {
        styleOverrides: {
          arrow: { color: c.fill },
          tooltip: {
            fontSize: t.font.size.tip,
            fontWeight: t.font.buttonWeight,
            color: c.onFill,
            backgroundColor: c.fill,
            padding: `${unit / 2}px ${unit * 2}px`,
          },
        },
      },
    },
  } satisfies Pick<ThemeOptions, 'palette' | 'typography' | 'components'>;
  return { ...legacySections(t, mode), ...mui };
}

/**
 * Builds the shared light or dark theme. It takes its colours and type from the
 * tokens but keeps the older control sizes, so the screens laid out for them keep
 * their layout. The product theme adds the product sizes on top.
 */
export function createLegacyTheme(
  mode: ProductMode,
  tokens: ProductTokens = productTokens,
) {
  return createTheme(
    deepmerge(legacyOptions(tokens, mode), muiColourOptions(tokens, mode)),
  );
}
