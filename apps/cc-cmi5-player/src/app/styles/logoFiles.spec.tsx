import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, render, renderHook, screen } from '@testing-library/react';
import { CoursePresentationProvider } from '@rapid-cmi5/ui';
import TabPanel from '../components/TabPanel';
import { useOverrideConfigs } from '../hooks/useOverrideConfig';
import auReducer, { initialState } from '../redux/auReducer';
import navigationReducer from '../redux/navigationReducer';
import { defaultCourseAuData } from '../session/constants';
import { initializeCourseAUProgress } from '../utils/CourseAUProgressHelpers';
import { playerDarkTheme, playerLightTheme } from './playerTheme';

// The package entry loads every editor plugin, which Jest cannot parse. The theme
// files and the way a logo is chosen are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../packages/ui/src/lib';
  return {
    ...jest.requireActual(`${lib}/cmi5/mdx/contexts/PresentationContext`),
    ...jest.requireActual(`${lib}/styles/theme`),
    lightTheme: jest.requireActual(`${lib}/styles/muiTheme`).lightTheme,
    darkTheme: jest.requireActual(`${lib}/styles/muiThemeDark`).darkTheme,
    config: {},
  };
});
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('@rapid-cmi5/range-api-client', () => ({
  overrideDevOpsApiClient: jest.fn(),
}));

const brandFolder = resolve(__dirname, '../../../../../assets/brand/identity');
const sourceFolder = resolve(__dirname, '../..');
const fetchBefore = global.fetch;

const auJson = defaultCourseAuData;
const modes = [
  ['light', 'wordmark.svg'],
  ['dark', 'wordmark-dark.svg'],
] as const;

/** Reads the configuration as the player does and draws the panel with its logo. */
async function showPanel(themeMode: 'light' | 'dark') {
  const store = configureStore({
    reducer: { au: auReducer, navigation: navigationReducer },
    preloadedState: {
      au: {
        ...initialState,
        auJson,
        courseAUProgress: initializeCourseAUProgress({ auJson }),
      },
    },
  });
  const { result } = renderHook(() => useOverrideConfigs(), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  });
  await act(() => result.current.loadOverrides('./cfg.json', false));

  render(
    <Provider store={store}>
      <CoursePresentationProvider
        themeMode={themeMode}
        baseLightTheme={playerLightTheme}
        baseDarkTheme={playerDarkTheme}
        orgTheme={store.getState().au.orgTheme}
      >
        <TabPanel />
      </CoursePresentationProvider>
    </Provider>,
  );
}

describe('the default logo of the player', () => {
  beforeEach(() => {
    global.fetch = jest.fn(async (path) => ({
      ok: true,
      json: async () =>
        JSON.parse(readFileSync(resolve(sourceFolder, String(path)), 'utf8')),
    })) as jest.Mock;
  });

  afterEach(() => {
    global.fetch = fetchBefore;
  });

  it.each(modes)('is the approved artwork in %s mode', async (mode, master) => {
    await showPanel(mode);

    const logo = screen.getByRole('img', { name: 'Course or Logo' });
    const source = logo.getAttribute('src') ?? '';
    expect(source).toMatch(/^\.\/assets\//);
    expect(readFileSync(resolve(sourceFolder, source), 'utf8')).toBe(
      readFileSync(resolve(brandFolder, master), 'utf8'),
    );
    expect(getComputedStyle(logo).height).toBe('32px');
  });
});
