import { createTheme } from '@mui/material/styles';
import { deepmerge } from '@mui/utils';
import {
  cssVariables,
  linkOnFill,
  muiOptions,
  readingColours,
  resolveMode,
} from './adapters';
import { ProductMode, productTokens } from './tokens';

const modes: ProductMode[] = ['light', 'dark'];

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

describe('resolveMode', () => {
  it('follows the device only while the preference is system', () => {
    expect(resolveMode('system', false)).toBe('light');
    expect(resolveMode('system', true)).toBe('dark');
    for (const mode of modes) {
      expect(resolveMode(mode, true)).toBe(mode);
      expect(resolveMode(mode, false)).toBe(mode);
    }
  });
});

describe('linkOnFill', () => {
  const stripes = ['#D6E4F7', '#FFFFFF'];
  const card = productTokens.surface.dark.panel;

  it('keeps a link readable on every fill', () => {
    const steps = ['00', '33', '66', '99', 'cc', 'ff'];
    const fills = steps.flatMap((red) =>
      steps.flatMap((green) => steps.map((blue) => `#${red}${green}${blue}`)),
    );
    const tooLow = [...fills, ...stripes, card].filter((fill) => {
      const link = linkOnFill(fill)['--rc-link-on-fill'] ?? '';
      return contrast(link, fill) < 4.5;
    });
    expect(tooLow).toEqual([]);
  });

  it('uses the link colours of the product where they are readable', () => {
    const { light, dark } = productTokens.accent;
    for (const fill of stripes) {
      expect(linkOnFill(fill)).toEqual({
        '--rc-link-on-fill': light.interactive,
      });
    }
    expect(linkOnFill(card)).toEqual({ '--rc-link-on-fill': dark.interactive });
  });

  it.each([
    undefined,
    'transparent',
    'background.default',
    'rgba(0, 0, 0, 0.5)',
  ])('leaves the link colour of the page on %s', (fill) => {
    expect(linkOnFill(fill)).toEqual({});
  });
});

describe.each(modes)('product roles in %s mode', (mode) => {
  const variables = cssVariables(productTokens, mode);
  const options = muiOptions(productTokens, mode);

  it('give the CSS variables and the MUI options the same values', () => {
    expect(options.palette.mode).toBe(mode);
    expect(variables['--rc-panel']).toBe(options.palette.background.paper);
    expect(variables['--rc-canvas']).toBe(options.palette.background.default);
    expect(variables['--rc-link']).toBe(options.palette.primary.main);
    expect(variables['--rc-divider']).toBe(options.palette.divider);
    expect(variables['--rc-ui']).toBe(options.typography.fontFamily);
    expect(variables['--rc-control-radius']).toBe(
      `${options.shape.borderRadius}px`,
    );
  });

  it('give code its own font, which always ends in a fixed width one', () => {
    expect(variables['--rc-mono']).toBe(productTokens.font.mono);
    expect(variables['--rc-mono']).toMatch(/, monospace$/);
  });

  it('keep text, states and focus readable on every surface', () => {
    const surfaces = ['panel', 'canvas', 'subtle', 'outline', 'field'] as const;
    const inks = [
      'text',
      'muted',
      'heading',
      'link',
      'critical',
      'success',
      'warning',
    ] as const;
    for (const surface of surfaces) {
      const background = variables[`--rc-${surface}`];
      for (const ink of inks) {
        expect(
          contrast(variables[`--rc-${ink}`], background),
        ).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        contrast(variables['--rc-field-border'], background),
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrast(variables['--rc-focus'], background),
      ).toBeGreaterThanOrEqual(3);
    }
    for (const surface of ['--rc-tint', '--rc-selected'] as const) {
      expect(
        contrast(variables['--rc-link'], variables[surface]),
      ).toBeGreaterThanOrEqual(4.5);
    }
    for (const state of [
      '--rc-action',
      '--rc-action-hover',
      '--rc-action-pressed',
    ] as const) {
      expect(
        contrast(variables['--rc-action-text'], variables[state]),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('carry a changed token into both outputs and leave the others alone', () => {
    const tokens = structuredClone(productTokens);
    tokens.radius.control = 15;
    tokens.accent[mode].fill = '#4534A1';
    const next = muiOptions(tokens, mode);
    const contained = next.components.MuiButton.styleOverrides.containedPrimary(
      {
        theme: createTheme(next),
      },
    )['&.MuiButton-contained.MuiButton-colorPrimary:not(.Mui-disabled)'];

    expect(contained.backgroundColor).toBe('#4534A1');
    expect(cssVariables(tokens, mode)['--rc-action']).toBe('#4534A1');
    expect(next.shape.borderRadius).toBe(15);
    expect(cssVariables(tokens, mode)['--rc-control-radius']).toBe('15px');
    expect(cssVariables(tokens, mode)['--rc-panel']).toBe(
      variables['--rc-panel'],
    );
  });

  it.each<[string, object]>([
    ['a number as the gradient', { button: { gradient: 5 } }],
    ['an object as the gradient', { button: { gradient: { from: 'red' } } }],
    ['a list as the gradient', { button: { gradient: ['#e4002b'] } }],
    ['a number as the primary colour', { palette: { primary: { main: 5 } } }],
  ])('keep the product button when a theme sets %s', (_case, overrides) => {
    const { containedPrimary } = options.components.MuiButton.styleOverrides;
    const theme = createTheme(options);

    expect(containedPrimary({ theme: deepmerge(theme, overrides) })).toEqual(
      containedPrimary({ theme }),
    );
  });
});

describe.each(modes)('reading colours in %s mode', (mode) => {
  it.each([
    ['#172238', 'dark'],
    ['#f7f3ed', 'light'],
  ] as const)('follows the paper %s', (paper, expected) => {
    const surface = productTokens.surface[expected];
    expect(readingColours(mode, paper)).toMatchObject({
      '--rc-divider': surface.divider,
      '--rc-subtle': surface.subtle,
      '--rc-heading': surface.heading,
      '--rc-text': surface.text,
      '--rc-muted': surface.muted,
      '--rc-link': productTokens.accent[expected].interactive,
    });
  });

  it.each(['#172238', '#f7f3ed', '#777777'])(
    'keeps all reading text legible on %s',
    (paper) => {
      const reading = readingColours(mode, paper);
      for (const role of [
        '--rc-heading',
        '--rc-text',
        '--rc-muted',
        '--rc-link',
      ] as const) {
        expect(contrast(reading?.[role] ?? '', paper)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    },
  );

  it('recognises CSS colour names on course paper', () => {
    expect(readingColours(mode, 'Navy')).toEqual(
      readingColours(mode, '#000080'),
    );
  });

  it('keeps explicit course ink even if the automatic choice would differ', () => {
    const text = { primary: '#baddee', secondary: '#decade' };
    expect(readingColours(mode, '#f7f3ed', text)).toMatchObject({
      '--rc-heading': text.primary,
      '--rc-text': text.primary,
      '--rc-muted': text.secondary,
    });
  });

  it('leaves the usual reading surface alone without an opaque course background', () => {
    expect(readingColours(mode)).toBeUndefined();
    expect(readingColours(mode, 'transparent')).toBeUndefined();
  });
});
