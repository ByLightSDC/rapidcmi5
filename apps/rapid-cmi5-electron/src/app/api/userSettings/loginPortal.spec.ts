import { productTokens } from '@rapid-cmi5/ui/tokens';
import postcss, { AtRule } from 'postcss';
import {
  buildSplashHtml,
  SignInPalette,
  signInColoursFrom,
  standardSplash,
} from './loginPortal';

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  return (light + 0.05) / (dark + 0.05);
}

const colours = signInColoursFrom(productTokens);

type Mode = 'light' | 'dark';

/**
 * Reads the stylesheet of a sign-in page as a browser in the given mode would:
 * custom properties from :root, overridden by the dark block in dark mode, then
 * substituted into each rule. Returns each selector's resolved declarations.
 */
function resolvedRules(
  html: string,
  mode: Mode,
): Record<string, Record<string, string>> {
  const css = html.split('<style>')[1].split('</style>')[0];
  const variables: Record<string, string> = {};
  const rules: Record<string, Record<string, string>> = {};
  postcss.parse(css).walkRules((rule) => {
    const parent = rule.parent;
    const inDarkBlock =
      parent?.type === 'atrule' &&
      (parent as AtRule).params.includes('prefers-color-scheme: dark');
    if (rule.selector === ':root') {
      if (!inDarkBlock || mode === 'dark') {
        rule.walkDecls((decl) => {
          variables[decl.prop] = decl.value;
        });
      }
      return;
    }
    rule.walkDecls((decl) => {
      rules[rule.selector] = {
        ...rules[rule.selector],
        [decl.prop]: decl.value,
      };
    });
  });
  const substitute = (value: string) =>
    value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => variables[name]);
  return Object.fromEntries(
    Object.entries(rules).map(([selector, declarations]) => [
      selector,
      Object.fromEntries(
        Object.entries(declarations).map(([prop, value]) => [
          prop,
          substitute(value),
        ]),
      ),
    ]),
  );
}

describe('sign-in colours from the product tokens', () => {
  for (const mode of ['light', 'dark'] as const) {
    test(`uses the ${mode} token roles for the page`, () => {
      expect(colours[mode]).toEqual({
        background: productTokens.surface[mode].canvas,
        heading: productTokens.surface[mode].heading,
        text: productTokens.surface[mode].text,
        muted: productTokens.surface[mode].muted,
        badge: productTokens.accent[mode].fill,
        spinner: productTokens.accent[mode].interactive,
        spinnerTrack: productTokens.surface[mode].divider,
        shadow: productTokens.surface[mode].shadow,
      });
    });

    test(`shows every ${mode} text readably on the page it is drawn on`, () => {
      const rules = resolvedRules(standardSplash(colours), mode);
      const page = rules['body'].background;
      expect(page).toBe(productTokens.surface[mode].canvas);
      for (const [selector, role] of [
        ['.message', 'heading'],
        ['.detail', 'text'],
        ['.spinner-label', 'muted'],
      ] as const) {
        expect(rules[selector].color).toBe(productTokens.surface[mode][role]);
        expect(contrast(rules[selector].color, page)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
      expect(
        contrast(rules['.spinner']['border-top-color'], page),
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrast(rules['.shield'].background, page),
      ).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('the sign-in page', () => {
  const light: SignInPalette = {
    background: '#000001',
    heading: '#000002',
    text: '#000003',
    muted: '#000004',
    badge: '#000005',
    spinner: '#000006',
    spinnerTrack: '#000007',
    shadow: 'none',
  };
  const dark: SignInPalette = {
    background: '#100001',
    heading: '#100002',
    text: '#100003',
    muted: '#100004',
    badge: '#100005',
    spinner: '#100006',
    spinnerTrack: '#100007',
    shadow: '0 0 1px black',
  };

  const html = buildSplashHtml('Signing In', 'Wait here.', { light, dark });
  const [beforeDark, darkBlock] = html.split(
    '@media (prefers-color-scheme: dark)',
  );

  test('declares both appearances so the page follows the device', () => {
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    for (const value of Object.values(light)) {
      expect(beforeDark).toContain(value);
    }
    for (const value of Object.values(dark)) {
      expect(darkBlock.split('body {')[0]).toContain(value);
    }
  });

  test('writes no colour of its own outside the two palettes', () => {
    const declared = new Set([...Object.values(light), ...Object.values(dark)]);
    const literals = Array.from(
      html.matchAll(/#[0-9a-fA-F]{3,8}\b/g),
      (match) => match[0],
    );
    expect(literals.filter((value) => !declared.has(value))).toEqual([]);
  });

  test('shows the message and its detail', () => {
    expect(html).toContain('<div class="message">Signing In</div>');
    expect(html).toContain('<div class="detail">Wait here.</div>');
  });

  test('builds the standard page from the colours it is given', () => {
    expect(standardSplash({ light, dark })).toContain(light.background);
    expect(standardSplash({ light, dark })).toContain(dark.background);
  });
});
