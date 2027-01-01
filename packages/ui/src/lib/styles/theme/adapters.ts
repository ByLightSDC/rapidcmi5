import { controlSizes } from './controls';
import { deepmerge } from '@mui/utils';
import { fieldLayout, menuLayout, messageLayout } from './workspace';
import { learnerVariables } from './learner';
import { namedColours } from './namedColours';
import { blockVariables } from './editorBlocks';
import { readingVariables } from './reading';
// Pure mappings from the product tokens. They accept resolved modes only and hold
// no React state, storage, course data or DOM writes.
import type { PaletteOptions, Theme, ThemeOptions } from '@mui/material';
import { decomposeColor, getContrastRatio } from '@mui/system/colorManipulator';
import {
  productTokens,
  type ProductMode,
  type ProductPreference,
  type ProductTokens,
} from './tokens';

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
    ...readingVariables,
    ...blockVariables,
    ...learnerVariables,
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
    '--rc-suggestion-width': '3px',
    '--rc-success-fill': c.successFill,
    '--rc-critical': c.critical,
    '--rc-warning': c.warning,
    '--rc-added': c.added,
    '--rc-added-line': c.addedLine,
    '--rc-removed': c.removed,
    '--rc-removed-line': c.removedLine,
    '--rc-removed-text': c.removedText,
    '--rc-different': c.different,
    '--rc-scrollbar': c.scrollbar,
    '--rc-ui': t.font.ui,
    '--rc-tool-text': `${t.font.size.tip}px`,
    '--rc-heading-font': t.font.heading,
    '--rc-mono': t.font.mono,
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
    '--rc-menu-width': `${menuLayout.paper.width}px`,
    '--rc-menu-padding': menuLayout.padding,
    '--rc-menu-weight': String(menuLayout.weight),
    '--rc-popup-shadow': messageLayout.shadow[mode],
  };
}

const colourPattern = /#[\da-f]+\b|(?:rgb|hsl)a?\([^()]*\)/gi;
const gradientWord =
  /^(?:(?:repeating-)?(?:linear|radial|conic)-gradient|to|from|at|top|right|bottom|left|center|circle|ellipse|(?:closest|farthest)-(?:side|corner)|-?[\d.]+(?:%|deg|turn|g?rad|px|r?em)?)$/i;

function isSolidColour(colour: string) {
  try {
    const { type, values } = decomposeColor(colour);
    return (
      values.length >= 3 &&
      values.every(Number.isFinite) &&
      (values[3] ?? 1) === 1 &&
      !(type.startsWith('rgb') && colour.includes('%'))
    );
  } catch {
    return false;
  }
}

/** A theme value, or nothing when the theme holds something other than text there. */
const asText = (value: unknown) =>
  typeof value === 'string' ? value : undefined;

/** Every colour of a solid fill or gradient, or none when one of them cannot be read. */
export function fillColours(fill: string): string[] {
  const colours = fill.match(colourPattern) ?? [];
  const isRead =
    colours.every(isSolidColour) &&
    fill
      .replace(colourPattern, ' ')
      .split(/[\s,()]+/)
      .every((word) => !word || gradientWord.test(word));
  return isRead ? colours : [];
}

const lowestContrast = (text: string, colours: string[]) =>
  isSolidColour(text)
    ? Math.min(...colours.map((colour) => getContrastRatio(text, colour)))
    : 0;

export function surfaceMode(
  surface: string,
  fallback: ProductMode,
): ProductMode {
  const colours = fillColours(surface);
  if (!colours.length) return fallback;
  const { light, dark } = productTokens.surface;
  return lowestContrast(dark.wordmark, colours) >
    lowestContrast(light.wordmark, colours)
    ? 'dark'
    : 'light';
}

const monochrome = ['#FFFFFF', '#000000'];

/** The first text colour that reads at least 4.5:1 on every colour, or else the best one. */
const mostReadable = (texts: string[], colours: string[]) =>
  texts.find((text) => lowestContrast(text, colours) >= 4.5) ??
  texts.reduce((best, text) =>
    lowestContrast(text, colours) > lowestContrast(best, colours) ? text : best,
  );

/** A course may supply either the frame background or just the paper. */
export function courseReading(mode: ProductMode, palette?: PaletteOptions) {
  const paper = palette?.background?.default ?? palette?.background?.paper;
  const reading = readingColours(mode, paper, palette?.text);
  return { reading, paper: reading && paper };
}

/** Scope these variables to the reading page so the surrounding controls keep their own mode. */
export function readingColours(
  mode: ProductMode,
  paper?: string,
  text?: { primary?: string; secondary?: string },
) {
  if (typeof paper !== 'string') return undefined;
  const fill = namedColours.get(paper.toLowerCase()) ?? paper;
  if (!isSolidColour(fill)) return undefined;
  const c = roles(productTokens, surfaceMode(fill, mode));
  const readable = (ink: string) => mostReadable([ink, ...monochrome], [fill]);
  const link = readable(c.interactive);
  return {
    '--rc-heading': asText(text?.primary) ?? readable(c.heading),
    '--rc-text': asText(text?.primary) ?? readable(c.text),
    '--rc-muted': asText(text?.secondary) ?? readable(c.muted),
    '--rc-divider': c.divider,
    '--rc-scrollbar': c.scrollbar,
    '--rc-learner-rule': learnerVariables['--rc-learner-rule'],
    '--rc-subtle': c.subtle,
    '--rc-tint': c.tint,
    '--rc-link': link,
    '--rc-focus': link,
  };
}

/**
 * An activity can be dark on a light slide or light on a dark slide. Scope the
 * palette and the CSS variables together so labels in both renderers follow
 * the same surface. The normal panel keeps the course's existing theme.
 */
export function activityPresentation(theme: Theme, fill?: string) {
  const t = productTokens;
  const panel = t.surface[theme.palette.mode].panel;
  if (!fill || !isSolidColour(fill)) return { theme, variables: {} };
  if (fill === panel) {
    // A normal activity card may sit on a page that uses the opposite reading colours.
    const { background, mode } = theme.palette;
    const customPage =
      background.default !== t.surface[mode].canvas ||
      background.paper !== panel;
    return { theme, variables: customPage ? readingColours(mode, panel) : {} };
  }

  const { black, white } = theme.palette.common;
  const mode =
    getContrastRatio(fill, white) > getContrastRatio(fill, black)
      ? 'dark'
      : 'light';
  const c = roles(t, mode);
  const fallback = mode === 'light' ? black : white;
  // MUI rounds both luminances to three decimals. Leave room for that rounding
  // so the unrounded contrast still reaches 4.5 on the activity background.
  const readable = (ink: string) =>
    getContrastRatio(ink, fill) >= 4.56 ? ink : fallback;
  const text = readable(c.text);
  const muted = readable(c.muted);
  const heading = readable(c.heading);
  const link = readable(c.interactive);
  const divider = readable(c.fieldBorder);
  const success = readable(c.success);
  const critical = readable(c.critical);
  const warning = readable(c.warning);

  return {
    variables: {
      ...cssVariables(t, mode),
      '--rc-panel': fill,
      '--rc-heading': heading,
      '--rc-text': text,
      '--rc-muted': muted,
      '--rc-link': link,
      '--rc-focus': link,
      '--rc-divider': divider,
      '--rc-field-border': divider,
      '--rc-success': success,
      '--rc-critical': critical,
      '--rc-warning': warning,
      color: text,
      borderColor: divider,
    },
    theme: deepmerge(theme, {
      palette: {
        mode,
        text: { primary: text, secondary: muted, disabled: muted },
        background: { paper: fill },
        primary: { main: link },
        success: { main: success },
        error: { main: critical },
        warning: { main: warning },
        divider,
        action: {
          disabled: muted,
          disabledBackground: c.subtle,
          hover: c.tint,
          selected: c.selected,
        },
      },
      typography: {
        h2: { color: heading },
        h3: { color: heading },
        h4: { color: heading },
        h5: { color: heading },
      },
    }),
  };
}

/** The link colour for a surface that shows all of these solid colours. */
export function linkOnColours(colours: string[]) {
  const { light, dark } = productTokens.accent;
  return mostReadable(
    [light.interactive, dark.interactive, ...monochrome],
    colours,
  );
}

/**
 * The colour of the links on a surface that has a fill of its own, as a CSS variable
 * for that surface. It is the first link colour of the product that reads at least
 * 4.5:1 on the fill, or else white or black. The elements inside the surface inherit
 * it, so a surface inside another one needs a value for its own fill. A fill that is
 * not one solid colour gets no variable.
 */
export function linkOnFill(fill?: string): { '--rc-link-on-fill'?: string } {
  if (!fill || !isSolidColour(fill)) return {};
  return { '--rc-link-on-fill': linkOnColours([fill]) };
}

/**
 * The colours of a filled primary button. An organisation or course theme is
 * merged on top of the product theme, so this reads the merged theme when a
 * button is drawn. Such a theme can set a button gradient or a primary colour,
 * and its values are not checked. The label is the first one that reads at least
 * 4.5:1 on the whole fill. On a fill whose colours cannot be read it stays the
 * product label.
 */
function filledButton(
  theme: Theme & { button?: { gradient?: string } },
  t: ProductTokens,
  mode: ProductMode,
) {
  const c = roles(t, mode);
  const { primary } = theme.palette;
  const gradient = asText(theme.button?.gradient);
  const main = asText(primary.main);
  const ownPrimary = main === c.interactive ? undefined : main;
  const fill =
    gradient && !['transparent', 'none', c.fill].includes(gradient)
      ? gradient
      : ownPrimary;
  if (!fill) {
    return {
      color: c.onFill,
      backgroundColor: c.fill,
      '&:hover': { backgroundColor: c.hover },
      '&:active': { backgroundColor: c.pressed },
    };
  }

  const colours = fillColours(fill);
  const label = colours.length
    ? mostReadable([primary.contrastText, ...monochrome], colours)
    : c.onFill;
  const hover =
    ownPrimary &&
    isSolidColour(ownPrimary) &&
    lowestContrast(label, [ownPrimary]) >= 4.5
      ? ownPrimary
      : fill;
  return {
    color: label,
    // The product fill shows when the browser cannot use the fill of the theme.
    backgroundColor: c.fill,
    background: fill,
    '&:hover': { background: hover },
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
  const insetFocus = {
    '&.Mui-focusVisible': { ...focus, outlineOffset: -t.focusWidth },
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
      // The brand has no ripple. The focus ring and the hover colour are the feedback.
      MuiButtonBase: {
        defaultProps: { disableRipple: true },
        styleOverrides: {
          root: {
            // A native button without a font of its own would use the browser font.
            fontFamily: t.font.ui,
            '&.Mui-focusVisible': focus,
          },
        },
      },
      MuiTypography: {
        styleOverrides: {
          body1: {
            // Plain paragraphs use the dialog text size. Explicit sizes on other content take precedence.
            '&:where(.MuiDialogContent-root[data-inset=true] p)': {
              fontSize: `${fieldLayout.text}px`,
            },
          },
        },
      },
      MuiCardActionArea: {
        styleOverrides: {
          root: { ...insetFocus, borderRadius: t.radius.control },
        },
      },
      MuiRadio: { styleOverrides: { root: insetFocus } },
      MuiTab: { styleOverrides: { root: insetFocus } },
      MuiSlider: {
        styleOverrides: {
          thumb: { '&.Mui-focusVisible': { ...focus, boxShadow: 'none' } },
        },
      },
      // Checkbox supplies its own ripple default before ButtonBase sees it.
      MuiCheckbox: { defaultProps: { disableRipple: true } },
      MuiSwitch: {
        styleOverrides: {
          track: {
            backgroundColor: c.text,
            opacity: controlSizes.disabledOpacity,
          },
          switchBase: {
            '&.Mui-focusVisible': { outlineOffset: -t.focusWidth },
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          startIcon: { marginRight: t.space.small },
          endIcon: { marginLeft: t.space.small },
          // A theme that sets the root styles is merged over them, which would
          // replace a function there, so this one has a key of its own.
          containedPrimary: ({ theme }: { theme: Theme }) => ({
            '&.MuiButton-contained.MuiButton-colorPrimary:not(.Mui-disabled)':
              filledButton(theme, t, mode),
          }),
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          notchedOutline: { borderColor: c.fieldBorder },
          root: {
            '&.Mui-focused:not(.Mui-error) .MuiOutlinedInput-notchedOutline': {
              borderColor: c.interactive,
            },
            // Input that the author can correct is amber. Red is for failures.
            '&.Mui-error .MuiOutlinedInput-notchedOutline': {
              borderColor: c.warning,
            },
          },
        },
      },
      MuiFormHelperText: {
        styleOverrides: { root: { '&.Mui-error': { color: c.warning } } },
      },
      MuiFormLabel: {
        styleOverrides: {
          root: {
            '&.Mui-error, & .MuiFormLabel-asterisk.Mui-error': {
              color: c.warning,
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
      // Portals open outside the element that carries the product variables.
      MuiPopover: { styleOverrides: { root: cssVariables(t, mode) } },
      MuiDialog: { styleOverrides: { root: cssVariables(t, mode) } },
      MuiDrawer: { styleOverrides: { root: cssVariables(t, mode) } },
      MuiButton: {
        styleOverrides: {
          ...colour.components.MuiButton.styleOverrides,
          root: target,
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
            ...colour.components.MuiTab.styleOverrides.root,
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
