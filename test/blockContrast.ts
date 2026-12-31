import type { Locator } from '@playwright/test';

const fills = [
  '#10243f',
  '#ffffff',
  '#000000',
  '#fff3ce',
  '#818181',
  '#757575',
  '#305c36',
  '#743970',
  '#ffd966',
  '#2e91bc',
];

export const contrastSlide =
  fills
    .map((fill, i) =>
      [
        '::::steps{backgroundColor="' + fill + '"}',
        ':::stepContent{title="First"}',
        'Read `code` and [a link](https://example.com).',
        '',
        '> Quoted text',
        '',
        ':::',
        ':::stepContent{title="Next"}',
        'Next',
        ':::',
        '::::',
        '',
        '::::tabs{backgroundColor="' + fill + '"}',
        ':::tabContent{title="Tab ' + i + '"}',
        'Press <kbd>Enter</kbd> or <mark>Return</mark>.',
        ':::',
        '::::',
        '',
        '<table><thead><tr><th style="background-color: ' +
          fill +
          ';">Head</th></tr></thead><tbody><tr><td style="background-color: ' +
          fill +
          ';">Cell</td></tr></tbody></table>',
      ].join('\n'),
    )
    .join('\n\n') + '\n\nOutro';

/** Measure the painted text and icons, including partially transparent controls. */
export async function contrastFailures(root: Locator) {
  return root.evaluate((slide) => {
    const parse = (colour: string) =>
      (colour.match(/[\d.]+/g) ?? []).map(Number);
    const blend = (front: number[], back: number[], alpha = 1) => {
      const amount = alpha * (front[3] ?? 1);
      return back
        .slice(0, 3)
        .map((c, i) => amount * front[i] + (1 - amount) * c);
    };
    const brightness = (rgb: number[]) =>
      rgb
        .map((value) => value / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0) + 0.05;
    const failures = new Set<string>();
    const blocks = slide.querySelectorAll(
      '[data-block-surface][data-bgcolor], th, td',
    );
    const nodes = new Set(
      Array.from(blocks).flatMap((block) => [
        block,
        ...Array.from(block.querySelectorAll('*')),
      ]),
    );
    let count = 0;
    for (const el of nodes) {
      const icon = el.matches('svg');
      if (
        !icon &&
        !el.matches('input,textarea') &&
        !Array.from(el.childNodes).some(
          (n) => n.nodeType === 3 && n.textContent?.trim(),
        )
      )
        continue;
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
        continue;
      const style = getComputedStyle(el);
      const layers = [];
      for (let a: Element | null = el; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        layers.unshift([parse(s.backgroundColor), Number(s.opacity)] as const);
      }
      let paper = [255, 255, 255],
        opacity = 1;
      for (const [bg, alpha] of layers) {
        opacity *= alpha;
        paper = blend(bg, paper, opacity);
      }
      const ink = blend(
        parse(
          el.matches('input,textarea')
            ? style.webkitTextFillColor
            : style.color,
        ),
        paper,
        opacity,
      );
      const ratio = brightness(ink) / brightness(paper);
      const size = parseFloat(style.fontSize);
      const required =
        icon || size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
          ? 3
          : 4.5;
      count++;
      if (Math.max(ratio, 1 / ratio) < required)
        failures.add(
          [
            el.tagName,
            icon
              ? el.parentElement?.getAttribute('aria-label')
              : el.textContent?.slice(0, 16),
            ink.map(Math.round),
            paper.map(Math.round),
            Math.max(ratio, 1 / ratio).toFixed(2),
          ].join(' '),
        );
    }
    return { count, failures: [...failures] };
  });
}
