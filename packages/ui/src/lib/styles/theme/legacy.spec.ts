import type { Theme } from '@mui/material/styles';
import { lightTheme } from '../muiTheme';
import { darkTheme } from '../muiThemeDark';
import { drawerHeaderStyles } from '../typography';
import { createLegacyTheme, legacySections } from './legacy';
import { createProductTheme } from './ProductThemeProvider';
import { ProductMode, productTokens, ProductTokens } from './tokens';

const modes: ProductMode[] = ['light', 'dark'];
const shared: Record<ProductMode, Theme> = {
  light: lightTheme,
  dark: darkTheme,
};
const sectionNames = Object.keys(legacySections(productTokens, 'light'));

function luminance(hex: string) {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((start) => {
    const v = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

function tokenColours(t: ProductTokens) {
  const colours = new Set<string>();
  for (const mode of modes) {
    for (const [role, value] of Object.entries({
      ...t.surface[mode],
      ...t.accent[mode],
    })) {
      if (role !== 'shadow') colours.add(value.toUpperCase());
    }
  }
  return colours;
}

/** The data of a theme part, without the functions MUI builds anew each time. */
function data(value: unknown) {
  return JSON.parse(JSON.stringify(value));
}

type Leaf = { path: string; value: unknown };

function leaves(value: unknown, path: string, out: Leaf[] = []) {
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      leaves(child, path ? `${path}.${key}` : key, out);
    }
  } else {
    out.push({ path, value });
  }
  return out;
}

/** The rule of the filled primary button, which takes its colours from the merged theme. */
function filledButton(theme: Theme) {
  const rule = theme.components?.MuiButton?.styleOverrides?.containedPrimary;
  if (typeof rule !== 'function') throw new Error('The rule is no function.');
  return rule({ theme, ownerState: {} });
}

/** Everything the shared theme writes itself, leaving out what MUI adds. */
function written(theme: Theme) {
  const { palette, typography } = theme;
  const headings = (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const).map(
    (variant) => {
      const { fontFamily, fontSize, fontWeight, color } = typography[variant];
      return { variant, fontFamily, fontSize, fontWeight, color };
    },
  );
  // The shared theme adds two text colours that the palette type of MUI lacks.
  const text: typeof palette.text & { hint?: string; interactable?: string } =
    palette.text;
  return leaves(
    {
      sections: Object.fromEntries(
        sectionNames.map((name) => [name, Reflect.get(theme, name)]),
      ),
      components: theme.components,
      filledButton: filledButton(theme),
      palette: {
        primary: palette.primary.main,
        primaryText: palette.primary.contrastText,
        secondary: palette.secondary.main,
        secondaryText: palette.secondary.contrastText,
        text: {
          primary: palette.text.primary,
          secondary: palette.text.secondary,
          disabled: palette.text.disabled,
          hint: text.hint,
          interactable: text.interactable,
        },
        background: palette.background,
        divider: palette.divider,
        error: palette.error.main,
        info: palette.info.main,
        infoText: palette.info.contrastText,
        warning: palette.warning.main,
        success: palette.success.main,
        action: {
          hover: palette.action.hover,
          selected: palette.action.selected,
          disabledBackground: palette.action.disabledBackground,
        },
      },
      typography: { fontFamily: typography.fontFamily, headings },
      drawer: drawerHeaderStyles,
    },
    '',
  );
}

// Words that may stand alone in a style value because they name no colour.
const plainWords = new Set([
  '',
  'transparent',
  'none',
  'solid',
  'hidden',
  'auto',
  'uppercase',
  'pointer',
  'default',
  'primary.main',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

describe.each(modes)('the shared %s theme', (mode) => {
  const theme = shared[mode];
  const colours = tokenColours(productTokens);
  const fonts = [productTokens.font.ui, productTokens.font.heading];
  // The kit has no 36 pixel heading or 14 pixel tab label, so those keep their
  // old sizes and are the only sizes that are not token values.
  const sizes = [...Object.values(productTokens.font.size), 36, '14px'];
  const weights = [
    productTokens.font.headingWeight,
    productTokens.font.buttonWeight,
  ];

  it('carries exactly the custom keys that a screen still reads', () => {
    const keys = leaves(legacySections(productTokens, mode), '').map(
      ({ path }) => path,
    );
    expect(keys.sort()).toEqual([
      'activity.backgroundColor',
      'breadcrumbs.underline',
      'button.gradient',
      'button.iconColor',
      'form.backgroundColor',
      'gradients.background',
      'gradients.backgroundGradient',
      'gradients.backgroundHover',
      'gradients.backgroundPanel',
      'gradients.backgroundRadial',
      'header.buttonColor',
      'header.default',
      'header.hoverColor',
      'header.selColor',
      'header.title',
      'input.fill',
      'input.outlineColor',
      'nav.currentTabIndicator',
      'nav.deselectedTab',
      'nav.deselectedTabBorder',
      'nav.deselectedTabText',
      'nav.fill',
      'nav.icon',
      'nav.progressBar',
      'nav.progressBarFill',
      'nav.selectedTab',
      'nav.selectedTabBorder',
      'nav.selectedTabText',
      'nav.shouldColorTabIndicator',
      'nav.tabHover',
      'nav.tabPanel',
    ]);
  });

  it('has the colours and type of the product theme', () => {
    const product = createProductTheme(mode);
    expect(data(theme.palette)).toEqual(data(product.palette));
    expect(data(theme.typography)).toEqual(data(product.typography));
    for (const name of sectionNames) {
      expect(Reflect.get(theme, name)).toEqual(Reflect.get(product, name));
    }
  });

  it('keeps the older control sizes that the product theme replaces', () => {
    const product = createProductTheme(mode);
    const iconButton = (from: Theme) =>
      data(from.components?.MuiIconButton?.styleOverrides?.root);
    const button = (from: Theme) =>
      data(from.components?.MuiButton?.styleOverrides?.root ?? {});
    const tab = data(theme.components?.MuiTab?.styleOverrides?.root);

    expect(iconButton(theme)).not.toHaveProperty('minHeight');
    expect(iconButton(theme)).not.toHaveProperty('minWidth');
    expect(button(theme)).not.toHaveProperty('minHeight');
    expect(theme.shape.borderRadius).toBe(4);
    expect(tab).toMatchObject({
      height: '38px',
      minHeight: '38px',
      borderRadius: 4,
    });
    expect(iconButton(product)).toMatchObject({
      minHeight: productTokens.minHeight.control,
      minWidth: productTokens.minHeight.control,
    });
    expect(button(product)).toMatchObject({
      minHeight: productTokens.minHeight.control,
    });
    expect(product.shape.borderRadius).toBe(productTokens.radius.control);
    expect(
      data(product.components?.MuiTab?.styleOverrides?.root),
    ).toMatchObject({
      height: productTokens.minHeight.control,
      minHeight: productTokens.minHeight.control,
      borderRadius: productTokens.radius.control,
    });
  });

  it('writes no colour, font or size that is not a token value', () => {
    const found = written(theme);
    expect(found.length).toBeGreaterThan(100);
    for (const { path, value } of found) {
      if (typeof value === 'string') {
        const hexes = value.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
        for (const hex of hexes) {
          expect({
            path,
            colour: hex.toUpperCase(),
            token: colours.has(hex.toUpperCase()),
          }).toEqual({ path, colour: hex.toUpperCase(), token: true });
        }
        expect({ path, value: /\b(?:rgba?|hsla?)\(/i.test(value) }).toEqual({
          path,
          value: false,
        });
        if (hexes.length === 0 && /^[a-z.]*$/i.test(value)) {
          expect({ path, word: value, plain: plainWords.has(value) }).toEqual({
            path,
            word: value,
            plain: true,
          });
        }
      }
      if (/fontFamily$/.test(path)) expect(fonts).toContain(value);
      if (/fontSize$/.test(path)) expect(sizes).toContain(value);
      if (/fontWeight$/.test(path)) expect(weights).toContain(value);
    }
  });

  it('carries one changed token into header, nav and the primary colour', () => {
    const tokens = structuredClone(productTokens);
    tokens.accent[mode].interactive = '#4534A1';
    const next = createLegacyTheme(mode, tokens);

    expect(next.header.selColor).toBe('#4534A1');
    expect(next.nav.currentTabIndicator).toBe('#4534A1');
    expect(next.palette.primary.main).toBe('#4534A1');
    expect(theme.header.selColor).toBe(productTokens.accent[mode].interactive);
  });

  it('carries changed surface tokens into header, nav and input', () => {
    const tokens = structuredClone(productTokens);
    tokens.surface[mode].panel = '#4534A1';
    tokens.surface[mode].divider = '#4534A2';
    tokens.surface[mode].fieldBorder = '#4534A3';
    const next = createLegacyTheme(mode, tokens);

    expect(next.header.default).toBe('#4534A1');
    expect(next.nav.deselectedTabBorder).toBe('#4534A2');
    expect(next.input.outlineColor).toBe('#4534A3');
    expect(next.palette.divider).toBe('#4534A2');
    expect(theme.input.outlineColor).toBe(
      productTokens.surface[mode].fieldBorder,
    );
  });

  it('keeps text readable on every surface it is shown on', () => {
    const { palette } = theme;
    const surfaces = [
      palette.background.default,
      palette.background.paper,
      theme.form.backgroundColor,
      theme.input.fill,
      theme.header.default,
      theme.nav.deselectedTab,
      theme.nav.tabPanel,
    ];
    const inks = [
      palette.text.primary,
      palette.text.secondary,
      theme.header.title,
      theme.breadcrumbs.underline,
      theme.nav.deselectedTabText,
      palette.primary.main,
      palette.secondary.main,
      palette.error.main,
      palette.info.main,
      palette.warning.main,
      palette.success.main,
    ];
    for (const surface of surfaces) {
      for (const ink of inks) {
        expect(contrast(ink, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
    const filled: [string, string][] = [
      [palette.primary.contrastText, palette.primary.main],
      [palette.secondary.contrastText, palette.secondary.main],
      [palette.info.contrastText, palette.info.main],
      [theme.nav.selectedTabText, theme.nav.selectedTab],
      [palette.text.primary, theme.nav.tabHover],
      [palette.secondary.main, palette.action.selected],
    ];
    for (const [ink, surface] of filled) {
      expect(contrast(ink, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps controls and icons visible at 3 to 1', () => {
    const surfaces = [
      theme.palette.background.default,
      theme.palette.background.paper,
      theme.header.default,
      theme.input.fill,
    ];
    const controls = [
      theme.input.outlineColor,
      theme.button.iconColor,
      theme.header.buttonColor,
      theme.header.hoverColor,
      theme.header.selColor,
      theme.nav.icon,
      theme.nav.currentTabIndicator,
    ];
    for (const surface of surfaces) {
      for (const control of controls) {
        expect(contrast(control, surface)).toBeGreaterThanOrEqual(3);
      }
    }
    expect(
      contrast(theme.nav.progressBarFill, theme.nav.progressBar),
    ).toBeGreaterThanOrEqual(3);
  });
});

it.each(modes)(
  'separates both button icons from the label in %s mode',
  (mode) => {
    const icons = shared[mode].components?.MuiButton?.styleOverrides;
    expect(icons?.startIcon).toMatchObject({
      marginRight: productTokens.space.small,
    });
    expect(icons?.endIcon).toMatchObject({
      marginLeft: productTokens.space.small,
    });
  },
);
