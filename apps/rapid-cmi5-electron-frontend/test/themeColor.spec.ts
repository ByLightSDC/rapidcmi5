import { readFileSync } from 'fs';
import { join } from 'path';
import { productTokens } from '@rapid-cmi5/ui/tokens';

const pages = {
  'web and desktop editor': join(__dirname, '../src/index.html'),
  'course player': join(__dirname, '../../cc-cmi5-player/src/index.html'),
};

function parse(file: string): Document {
  return new DOMParser().parseFromString(
    readFileSync(file, 'utf-8'),
    'text/html',
  );
}

function themeColors(file: string): Record<string, string | null> {
  const metas = parse(file).querySelectorAll('meta[name="theme-color"]');
  return Object.fromEntries(
    Array.from(metas, (meta) => [
      meta.getAttribute('media') ?? '',
      meta.getAttribute('content'),
    ]),
  );
}

describe.each(Object.entries(pages))(
  'the %s page gives the browser bar the surface of the top bar',
  (_name, file) => {
    it('in light and dark, as the device asks', () => {
      expect(themeColors(file)).toEqual({
        '(prefers-color-scheme: light)': productTokens.surface.light.panel,
        '(prefers-color-scheme: dark)': productTokens.surface.dark.panel,
      });
    });
  },
);

describe('the icon and manifest links', () => {
  const manifestHref = (file: string) =>
    parse(file).querySelector('link[rel="manifest"]')?.getAttribute('href');

  it('link the web manifest from the editor', () => {
    expect(manifestHref(pages['web and desktop editor'])).toBe(
      'site.webmanifest',
    );
  });

  it('give the editor an icon that follows the device', () => {
    const icon = parse(pages['web and desktop editor']).querySelector(
      'link[rel="icon"][type="image/svg+xml"]',
    );
    expect(icon?.getAttribute('href')).toBe('favicon.svg');
  });

  // Chrome shows an ICO declared for any size in place of the SVG.
  it('keep the ICO as a sized fallback', () => {
    const icon = parse(pages['web and desktop editor']).querySelector(
      'link[rel="icon"][href="favicon.ico"]',
    );
    expect(icon?.getAttribute('sizes')).toBe('32x32');
  });

  // An exported player runs in an LMS frame, where browsers ignore a manifest.
  it('leave the web manifest out of the course player', () => {
    expect(manifestHref(pages['course player'])).toBeUndefined();
  });
});
