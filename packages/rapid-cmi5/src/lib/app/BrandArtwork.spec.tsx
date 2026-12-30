import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { cssVariables, productTokens } from '@rapid-cmi5/ui';
import { BrandMark } from '../shared/BrandMark';
import { BrandWordmark, SparkleIcon } from './BrandArtwork';

const brandFolder = resolve(__dirname, '../../../../../assets/brand');

function shapes(svg: Element | null) {
  return Array.from(svg?.querySelectorAll('path') ?? []).map((path) => ({
    d: path.getAttribute('d'),
    transform: path.getAttribute('transform'),
    fillRule: path.getAttribute('fill-rule'),
  }));
}

function master(file: string) {
  const text = readFileSync(resolve(brandFolder, file), 'utf8');
  return new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
}

function drawn(element: JSX.Element) {
  return render(element).container.querySelector('svg');
}

/** The colour that a role has in one mode, for a fill written as var(--role). */
function resolved(fill: string | null, mode: 'light' | 'dark') {
  const role = /^var\((.+)\)$/.exec(fill ?? '')?.[1];
  const values: Record<string, string> = cssVariables(productTokens, mode);
  return role ? values[role] : fill;
}

describe('the artwork of the shell', () => {
  it.each([
    ['the mark', 'identity/mark.svg', <BrandMark size={32} />],
    ['the wordmark', 'identity/wordmark.svg', <BrandWordmark height={36} />],
    ['the sparkle', 'ui/sparkles.svg', <SparkleIcon />],
  ])('draws %s exactly as its master file', (_name, file, element) => {
    const original = master(file);
    const svg = drawn(element);
    expect(shapes(svg).length).toBeGreaterThan(0);
    expect(shapes(svg)).toEqual(shapes(original));
    expect(svg?.getAttribute('viewBox')).toBe(original.getAttribute('viewBox'));
  });

  it.each([
    ['light', 'identity/wordmark.svg'],
    ['dark', 'identity/wordmark-dark.svg'],
  ] as const)('takes the approved %s colours', (mode, file) => {
    const fills = (svg: Element | null) =>
      Array.from(svg?.querySelectorAll('path') ?? []).map((path) =>
        path.getAttribute('fill'),
      );
    const ours = fills(drawn(<BrandWordmark height={36} />)).map((fill) =>
      resolved(fill, mode)?.toUpperCase(),
    );
    expect(ours).toEqual(
      fills(master(file)).map((fill) => fill?.toUpperCase()),
    );
  });
});
