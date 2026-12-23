import { ThemeProvider } from '@mui/material';
import { ProductMode, productTokens } from '@rapid-cmi5/ui';
import { render, screen } from '@testing-library/react';
import AppRoutes from './AppRoutes';
import { playerDarkTheme, playerLightTheme } from './styles/playerTheme';

// The package entry loads every editor plugin, which Jest cannot parse. The theme
// files behind it are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const styles = '../../../../packages/ui/src/lib/styles';
  return {
    ...jest.requireActual(`${styles}/theme`),
    lightTheme: jest.requireActual(`${styles}/muiTheme`).lightTheme,
    darkTheme: jest.requireActual(`${styles}/muiThemeDark`).darkTheme,
    config: { PLAYER_PUBLIC_PATH: '/course/' },
  };
});

// The lesson needs a course and an LMS session. Only the frame around it is tested here.
jest.mock('./session/AuManager', () => ({
  __esModule: true,
  default: () => <p>Lesson</p>,
}));
jest.mock('./session/NoAuManager', () => ({
  __esModule: true,
  default: () => <p>Console</p>,
}));

jest.mock('./components/UnitResultDialog', () => () => null);
jest.mock('./components/ProgressToaster', () => () => null);

const rootVariable = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const frame = (mode: ProductMode) => (
  <ThemeProvider theme={mode === 'dark' ? playerDarkTheme : playerLightTheme}>
    <AppRoutes />
  </ThemeProvider>
);

describe('AppRoutes', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it.each([
    ['the lesson', '/', 'Lesson'],
    ['a console tab', '/?console=1', 'Console'],
  ])('sets the product variables on the root for %s', (_, url, content) => {
    window.history.replaceState(null, '', url);
    const { rerender } = render(frame('light'));

    expect(screen.getByText(content)).toBeTruthy();
    expect(rootVariable('--rc-action')).toBe(productTokens.accent.light.fill);

    rerender(frame('dark'));
    expect(rootVariable('--rc-action')).toBe(productTokens.accent.dark.fill);
    expect(rootVariable('--rc-canvas')).toBe(productTokens.surface.dark.canvas);
  });
});
