import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Theme } from '@mui/material/styles';
import { cssVariables, ProductMode, productTokens } from '@rapid-cmi5/ui';

// The package entry loads every editor plugin, which Jest cannot parse. The theme
// files behind it are the real ones.
jest.mock('@rapid-cmi5/ui', () =>
  jest.requireActual('../../../../../packages/ui/src/lib/styles/theme'),
);

// The course themes are not part of the public entry, so they come from their file.
const { courseDarkTheme, courseLightTheme } = jest.requireActual<
  Record<'courseDarkTheme' | 'courseLightTheme', Theme>
>('../../../../../packages/ui/src/lib/styles/theme/courseThemes');

const modes: ProductMode[] = ['light', 'dark'];
const themes = { light: courseLightTheme, dark: courseDarkTheme };
const source = join(__dirname, '../..');
const readingSheet =
  '../../../packages/ui/src/lib/cmi5/mdx/contexts/reading.css';
const read = (file: string) => readFileSync(join(source, file), 'utf8');

function channels(hex: string) {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** The colour seen when text of the given opacity is drawn over a surface. */
function faded(text: string, surface: string, opacity: number) {
  const under = channels(surface);
  const mixed = channels(text).map((c, i) =>
    Math.round(c * opacity + under[i] * (1 - opacity)),
  );
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** The pairs below their target, so a failure names each of them. */
function tooLow(pairs: Record<string, [string, string]>, target: number) {
  return Object.entries(pairs)
    .map(([name, [front, back]]) => ({ name, ratio: contrast(front, back) }))
    .filter(({ ratio }) => ratio < target);
}

describe.each(modes)('the %s player theme', (mode) => {
  const theme = themes[mode];
  const { palette, nav, button, header, activity } = theme;
  const variables = cssVariables(productTokens, mode);

  it('takes its colours, fonts and shadow from the tokens', () => {
    const surface = productTokens.surface[mode];
    const accent = productTokens.accent[mode];

    expect(palette.mode).toBe(mode);
    expect(palette.background).toEqual({
      default: surface.canvas,
      paper: surface.panel,
    });
    expect(palette.primary.main).toBe(accent.interactive);
    expect(nav.tabPanel).toBe(surface.outline);
    expect(nav.selectedTab).toBe(accent.fill);
    expect(theme.typography.h1.fontFamily).toBe(productTokens.font.heading);
    expect(theme.typography.body1.fontFamily).toBe(productTokens.font.ui);
    expect(theme.typography.button.fontWeight).toBe(
      productTokens.font.buttonWeight,
    );
    expect(theme.shadows.slice(0, 4)).toEqual([
      'none',
      surface.shadow,
      surface.shadow,
      surface.shadow,
    ]);
  });

  it('keeps chrome text readable on its surface', () => {
    const pairs: Record<string, [string, string]> = {
      'text on the page': [palette.text.primary, palette.background.default],
      'muted text on the page': [
        palette.text.secondary,
        palette.background.default,
      ],
      'text on a panel': [palette.text.primary, palette.background.paper],
      'muted text on a panel': [
        palette.text.secondary,
        palette.background.paper,
      ],
      'text on an activity': [palette.text.primary, activity.backgroundColor],
      'muted text on an activity': [
        palette.text.secondary,
        activity.backgroundColor,
      ],
      'a slide row': [nav.deselectedTabText, nav.tabPanel],
      'a slide row under the pointer': [nav.deselectedTabText, nav.tabHover],
      'the current slide row': [nav.selectedTabText, nav.selectedTab],
      // The progress caption is drawn at three quarters of the row text colour.
      'the progress caption': [
        faded(nav.deselectedTabText, nav.tabPanel, 0.75),
        nav.tabPanel,
      ],
      'a disabled button': [
        palette.action.disabled,
        palette.action.disabledBackground,
      ],
      'the console title': [header.title, header.default],
      // A quote callout is filled with mid grey at three quarters strength.
      'text in a quote callout': [
        palette.text.primary,
        faded('#808080', palette.background.default, 0.75),
      ],
      'a link on the page': [variables['--rc-link'], variables['--rc-canvas']],
      'a link on a panel': [variables['--rc-link'], variables['--rc-panel']],
      'a link under the pointer': [
        variables['--rc-action-hover'],
        variables['--rc-canvas'],
      ],
      'the skip link': [
        variables['--rc-action-text'],
        variables['--rc-action'],
      ],
    };
    for (const status of ['success', 'warning', 'error', 'info'] as const) {
      pairs[`${status} text on the page`] = [
        palette[status].main,
        palette.background.default,
      ];
      pairs[`${status} text on an activity`] = [
        palette[status].main,
        activity.backgroundColor,
      ];
    }

    expect(tooLow(pairs, 4.5)).toEqual([]);
  });

  it('keeps controls, marks and the focus ring visible', () => {
    const surfaces = {
      page: palette.background.default,
      panel: palette.background.paper,
      'slide list': nav.tabPanel,
      activity: activity.backgroundColor,
    };
    const pairs: Record<string, [string, string]> = {
      'the current slide fill': [nav.selectedTab, nav.tabPanel],
    };
    for (const [name, surface] of Object.entries(surfaces)) {
      pairs[`an icon on the ${name}`] = [button.iconColor, surface];
      pairs[`a disabled icon on the ${name}`] = [
        palette.action.disabled,
        surface,
      ];
      pairs[`the focus ring on the ${name}`] = [
        variables['--rc-focus'],
        surface,
      ];
      pairs[`a passed mark on the ${name}`] = [palette.success.main, surface];
      pairs[`a failed mark on the ${name}`] = [palette.error.main, surface];
    }

    expect(tooLow(pairs, 3)).toEqual([]);
  });
});

const headings = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
const kitSpacing = {
  h1: '-0.048em',
  h2: '-0.035em',
  h3: '-0.035em',
  h4: '-0.035em',
  h5: '-0.035em',
  h6: '-0.035em',
};

describe('the letter spacing of headings', () => {
  it.each(modes)('is that of the brand kit in the %s theme', (mode) => {
    const { typography } = themes[mode];
    expect(
      Object.fromEntries(headings.map((h) => [h, typography[h].letterSpacing])),
    ).toEqual(kitSpacing);
  });

  // The style sheet of a slide wins over the theme, so it has to agree with it.
  it('is that of the brand kit on a slide', () => {
    // The page of the test cannot read the whole file, so it gets these rules only.
    const variables = cssVariables(productTokens, 'light');
    const css = read(readingSheet)
      .replace(
        /var\((--rc-[a-z-]+)\)/g,
        (value, name: string) =>
          Object.entries(variables).find(([key]) => key === name)?.[1] ?? value,
      )
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .match(/[^{}]+\{[^{}]*letter-spacing:[^{}]*\}/g);
    const style = document.createElement('style');
    style.textContent = (css ?? []).join('\n');
    const slide = document.createElement('div');
    slide.className = 'mdxeditor-root-contenteditable';
    slide.append(...headings.map((h) => document.createElement(h)));
    document.head.append(style);
    document.body.append(slide);

    const spacing = Object.fromEntries(
      Array.from(slide.children, (heading) => [
        heading.localName,
        getComputedStyle(heading).letterSpacing,
      ]),
    );
    style.remove();
    slide.remove();

    expect(spacing).toEqual(kitSpacing);
  });
});

describe('the player style sheets', () => {
  it.each([
    'styles.css',
    '../../../packages/ui/src/lib/cmi5/reader/components/player/rc5-styles.css',
    readingSheet,
    'app/components/scenario/console/virtual-keyboard/osk.css',
  ])('read only product variables that exist in %s', (file) => {
    const known = Object.keys(cssVariables(productTokens, 'light'));
    const used = read(file).match(/--rc-[a-z-]+/g) ?? [];

    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((name) => !known.includes(name))).toEqual([]);
  });

  it('load every font of the tokens from files in the package', () => {
    const css = read('assets/fonts/stylesheet.css');
    const files = [...css.matchAll(/url\('([^']+)'\)/g)].map(([, url]) => url);
    const families = [...css.matchAll(/font-family: '([^']+)'/g)].map(
      ([, family]) => family,
    );

    expect(new Set(families)).toEqual(new Set(['Inter', 'Manrope']));
    expect(files).toHaveLength(families.length);
    // An address starts at the player root, where the built main.css is.
    expect(
      files.filter(
        (url) => !url.startsWith('./assets/') || !existsSync(join(source, url)),
      ),
    ).toEqual([]);
  });
});
