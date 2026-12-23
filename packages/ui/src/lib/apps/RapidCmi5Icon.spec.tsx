import { render } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { lightTheme } from '../styles/muiTheme';
import { darkTheme } from '../styles/muiThemeDark';
import { productTokens } from '../styles/theme/tokens';
import { RapidCmi5Icon } from './RapidCmi5Icon';

// The desktop shell header stays this dark grey in both modes.
const shellHeader = '#282B30';

function luminance(hex: string) {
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

describe.each([
  ['light', lightTheme],
  ['dark', darkTheme],
])('RapidCmi5Icon in the %s theme', (_mode, theme) => {
  it('draws the dark only icon in the wordmark colour, readable on the shell header', () => {
    const { container } = render(
      <ThemeProvider theme={theme}>
        <RapidCmi5Icon isDarkThemeOnly />
      </ThemeProvider>,
    );
    const fill = container.querySelector('svg')?.getAttribute('fill') ?? '';

    expect(fill).toBe(productTokens.surface.dark.wordmark);
    expect(contrast(fill, shellHeader)).toBeGreaterThanOrEqual(3);
  });

  it('keeps an explicit colour and the ordinary primary icon', () => {
    const { container, rerender } = render(
      <ThemeProvider theme={theme}>
        <RapidCmi5Icon isDarkThemeOnly overrideColor="#123456" />
      </ThemeProvider>,
    );
    expect(container.querySelector('svg')?.getAttribute('fill')).toBe(
      '#123456',
    );

    rerender(
      <ThemeProvider theme={theme}>
        <RapidCmi5Icon />
      </ThemeProvider>,
    );
    expect(container.querySelector('svg')?.getAttribute('fill')).toBe(
      theme.palette.primary.main,
    );
  });
});
