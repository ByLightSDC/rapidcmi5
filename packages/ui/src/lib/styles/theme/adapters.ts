// Pure mappings from the product tokens. They accept resolved modes only and hold
// no React state, storage, course data or DOM writes.
import type { ThemeOptions } from '@mui/material';
import type { ProductMode, ProductPreference, ProductTokens } from './tokens';

export function resolveMode(
  preference: ProductPreference,
  deviceDark: boolean,
): ProductMode {
  return preference === 'system' ? (deviceDark ? 'dark' : 'light') : preference;
}

function roles(t: ProductTokens, mode: ProductMode) {
  return { ...t.surface[mode], ...t.accent[mode] };
}

export function cssVariables(t: ProductTokens, mode: ProductMode) {
  const c = roles(t, mode);
  return {
    '--rc-canvas': c.canvas,
    '--rc-panel': c.panel,
    '--rc-outline': c.outline,
    '--rc-field': c.field,
    '--rc-wordmark': c.wordmark,
    '--rc-seam': c.seam,
    '--rc-inactive': c.inactive,
    '--rc-glow': c.glow,
    '--rc-subtle': c.subtle,
    '--rc-heading': c.heading,
    '--rc-text': c.text,
    '--rc-muted': c.muted,
    '--rc-divider': c.divider,
    '--rc-field-border': c.fieldBorder,
    '--rc-link': c.interactive,
    '--rc-focus': c.interactive,
    '--rc-tint': c.tint,
    '--rc-selected': c.selected,
    '--rc-action': c.fill,
    '--rc-action-text': c.onFill,
    '--rc-action-hover': c.hover,
    '--rc-action-pressed': c.pressed,
    '--rc-success': c.success,
    '--rc-critical': c.critical,
    '--rc-warning': c.warning,
    '--rc-ui': t.font.ui,
    '--rc-heading-font': t.font.heading,
    '--rc-heading-weight': String(t.font.headingWeight),
    '--rc-control-radius': `${t.radius.control}px`,
    '--rc-panel-radius': `${t.radius.panel}px`,
    '--rc-control-height': `${t.minHeight.control}px`,
    '--rc-touch-height': `${t.minHeight.touch}px`,
    '--rc-focus-width': `${t.focusWidth}px`,
    '--rc-gap': `${t.space.small}px`,
    '--rc-row': `${t.space.row}px`,
    '--rc-panel-pad': `${t.space.panel}px`,
    '--rc-page-pad': `${t.space.page}px`,
    '--rc-shadow': c.shadow,
  };
}

// The colours and type of the product theme, with no control sizes, so screens built
// for the older sizes can take the product colours without changing their layout.
export function muiColourOptions(t: ProductTokens, mode: ProductMode) {
  const c = roles(t, mode);
  const heading = {
    fontFamily: t.font.heading,
    fontWeight: t.font.headingWeight,
    color: c.heading,
  };
  const focus = {
    outline: `${t.focusWidth}px solid ${c.interactive}`,
    outlineOffset: t.focusWidth,
  };
  return {
    palette: {
      mode,
      primary: {
        main: c.interactive,
        contrastText: c.onFill,
      },
      success: { main: c.success },
      error: { main: c.critical },
      warning: { main: c.warning },
      background: { default: c.canvas, paper: c.panel },
      text: { primary: c.text, secondary: c.muted },
      divider: c.divider,
      action: {
        hover: c.tint,
        selected: c.selected,
        disabledBackground: c.subtle,
      },
    },
    typography: {
      fontFamily: t.font.ui,
      h1: heading,
      h2: heading,
      h3: heading,
      h4: heading,
      h5: heading,
      h6: heading,
      button: { textTransform: 'none', fontWeight: t.font.buttonWeight },
    },
    components: {
      MuiButtonBase: {
        styleOverrides: { root: { '&.Mui-focusVisible': focus } },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            '&.MuiButton-contained.MuiButton-colorPrimary:not(.Mui-disabled)': {
              color: c.onFill,
              backgroundColor: c.fill,
              '&:hover': { backgroundColor: c.hover },
              '&:active': { backgroundColor: c.pressed },
            },
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          notchedOutline: { borderColor: c.fieldBorder },
          root: {
            '&.Mui-focused:not(.Mui-error) .MuiOutlinedInput-notchedOutline': {
              borderColor: c.interactive,
            },
          },
        },
      },
      MuiLink: {
        styleOverrides: {
          root: {
            '&:focus-visible': focus,
            '&.MuiLink-root': { textUnderlineOffset: '0.16em' },
          },
        },
      },
    },
  } satisfies Pick<ThemeOptions, 'palette' | 'typography' | 'components'>;
}

// An options fragment that is merged into the raw theme options before createTheme.
// It adds the product control sizes and corner radius to the colours and type.
export function muiOptions(t: ProductTokens, mode: ProductMode) {
  const colour = muiColourOptions(t, mode);
  const target = {
    minHeight: t.minHeight.control,
    '@media (pointer: coarse)': { minHeight: t.minHeight.touch },
  };
  return {
    ...colour,
    shape: { borderRadius: t.radius.control },
    components: {
      ...colour.components,
      MuiButton: {
        styleOverrides: {
          root: {
            ...target,
            ...colour.components.MuiButton.styleOverrides.root,
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            ...target,
            minWidth: t.minHeight.control,
            '@media (pointer: coarse)': {
              minWidth: t.minHeight.touch,
              minHeight: t.minHeight.touch,
            },
          },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            height: t.minHeight.control,
            minHeight: t.minHeight.control,
            borderRadius: t.radius.control,
          },
        },
      },
    },
  } satisfies Pick<
    ThemeOptions,
    'palette' | 'shape' | 'typography' | 'components'
  >;
}
