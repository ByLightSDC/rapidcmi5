import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, render, renderHook, screen } from '@testing-library/react';
import {
  CoursePresentationProvider,
  useCoursePresentation,
} from '@rapid-cmi5/ui';
import CourseLogo from '../components/Menu/CourseLogo';
import { useOverrideConfigs } from '../hooks/useOverrideConfig';
import auReducer from '../redux/auReducer';

// The package entry loads every editor plugin, which Jest cannot parse. The theme
// files and the way a logo is chosen are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../packages/ui/src/lib';
  return {
    ...jest.requireActual(`${lib}/cmi5/mdx/contexts/PresentationContext`),
    ...jest.requireActual(`${lib}/styles/theme`),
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

const modes = [
  ['light', 'wordmark.svg'],
  ['dark', 'wordmark-dark.svg'],
] as const;

function Logo() {
  return <CourseLogo path={useCoursePresentation().logoPath ?? ''} />;
}

/** Reads the configuration as the player does and draws the logo of the header. */
async function showLogo(themeMode: 'light' | 'dark') {
  const store = configureStore({
    reducer: { au: auReducer },
  });
  const { result } = renderHook(() => useOverrideConfigs(), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  });
  await act(() => result.current.loadOverrides('./cfg.json', false));

  render(
    <Provider store={store}>
      <CoursePresentationProvider
        themeMode={themeMode}
        orgTheme={store.getState().au.orgTheme}
      >
        <Logo />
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

  it('loads the About wordmark beside the player scripts before configuration', () => {
    const base = 'https://example.com/package/';
    Object.defineProperty(globalThis, '__webpack_public_path__', {
      configurable: true,
      value: base,
    });
    try {
      render(<CourseLogo />);
      expect(
        screen.getByRole('img', { name: 'RapidCMI5' }).getAttribute('src'),
      ).toBe(base + 'assets/bylight/RapidCMI5_Wordmark_Light.svg');
    } finally {
      Reflect.deleteProperty(globalThis, '__webpack_public_path__');
    }
  });

  it.each(modes)('is the approved artwork in %s mode', async (mode, master) => {
    await showLogo(mode);

    const logo = screen.getByRole('img', { name: 'Course or Logo' });
    const source = logo.getAttribute('src') ?? '';
    expect(source).toMatch(/^\.\/assets\//);
    expect(readFileSync(resolve(sourceFolder, source), 'utf8')).toBe(
      readFileSync(resolve(brandFolder, master), 'utf8'),
    );
    expect(getComputedStyle(logo).height).toBe('32px');
  });
});
