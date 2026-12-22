import { productTokens } from '@rapid-cmi5/ui/tokens';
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

    test(`keeps every ${mode} text readable and the spinner visible`, () => {
      const palette = colours[mode];
      for (const text of [palette.heading, palette.text, palette.muted]) {
        expect(contrast(text, palette.background)).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        contrast(palette.spinner, palette.background),
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrast(palette.badge, palette.background),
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
