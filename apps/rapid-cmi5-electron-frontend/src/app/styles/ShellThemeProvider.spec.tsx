import '@testing-library/jest-dom';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { PersistGate } from 'redux-persist/integration/react';
import { useTheme } from '@mui/material';
import {
  resetPersistance,
  initialCommonAppState,
  ProductMode,
  productTokens,
} from '@rapid-cmi5/ui';
import * as ui from '@rapid-cmi5/ui';
import AppUrlParams from '../AppUrlParams';
import UserInfoBox from '../shared/navbar/UserInfoBox';
import { ShellThemeProvider } from './ShellThemeProvider';

// The shared UI barrel loads renderers that ship only as ES modules, which this
// project's Jest setup does not transform. The ui package's own setup replaces
// them the same way, and none of them takes part in the shell's theme.
jest.mock('react-syntax-highlighter', () => ({ __esModule: true, Prism: {} }));
jest.mock('hastscript', () => ({ __esModule: true }));
jest.mock('micromark-extension-gfm-strikethrough', () => ({
  __esModule: true,
  gfmStrikethrough: jest.fn(),
}));
jest.mock('mdast-util-to-hast', () => ({
  __esModule: true,
  toHast: jest.fn(),
}));
jest.mock('hast-util-to-html', () => ({ __esModule: true, toHtml: jest.fn() }));
jest.mock('mdast-util-highlight-mark', () => ({ __esModule: true }));
jest.mock('mdast-util-gfm-table', () => ({
  __esModule: true,
  gfmTable: jest.fn(),
  gfmTableToMarkdown: jest.fn(),
}));

// The menu also loads the dialog of Clear Data, which needs this one function.
jest.mock('@rapid-cmi5/react-editor', () => ({
  forgetTypedAccounts: jest.fn(),
}));

const darkQuery = '(prefers-color-scheme: dark)';
const savedStateKey = 'persist:rapidCmi5FrontendRedux';

type DeviceListener = (event: { matches: boolean }) => void;

/**
 * Stands in for the browser colour scheme, which jsdom does not implement,
 * following the matchMedia replacement that the Jest documentation describes.
 */
function installDevice(dark: boolean) {
  let deviceDark = dark;
  const listeners = new Set<DeviceListener>();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return query === darkQuery && deviceDark;
      },
      media: query,
      onchange: null,
      addListener: (listener: DeviceListener) => listeners.add(listener),
      removeListener: (listener: DeviceListener) => listeners.delete(listener),
      addEventListener: (_type: string, listener: DeviceListener) =>
        listeners.add(listener),
      removeEventListener: (_type: string, listener: DeviceListener) =>
        listeners.delete(listener),
      dispatchEvent: () => false,
    }),
  });
  return {
    setDark(next: boolean) {
      deviceDark = next;
      act(() => {
        listeners.forEach((listener) => listener({ matches: next }));
      });
    },
  };
}

/**
 * Writes the state that the release before the appearance preference saved:
 * the shared slice without a preference, and the toggle's own record when the
 * author clicked it. A saved word stands for a preference that was written
 * later, which can be any text because the browser storage has no types.
 */
function saveReleaseProfile(
  savedMode: ProductMode,
  toggleRecord?: ProductMode,
  savedWord?: string,
) {
  window.localStorage.setItem(
    savedStateKey,
    JSON.stringify({
      commonApp: JSON.stringify({
        ...initialCommonAppState,
        themeColor: savedMode,
        themePreference: savedWord,
      }),
      _persist: JSON.stringify({ version: 0, rehydrated: true }),
    }),
  );
  if (toggleRecord) {
    window.localStorage.setItem('themeColor', toggleRecord);
  }
}

/** Reads the preference from the browser storage, as the next launch will. */
function storedPreference(): unknown {
  const saved = JSON.parse(window.localStorage.getItem(savedStateKey) ?? '{}');
  return JSON.parse(saved.commonApp ?? '{}').themePreference;
}

function ShellProbe() {
  const theme = useTheme();
  return <output aria-label="shell mode">{theme.palette.mode}</output>;
}

// A launch loads the store again, as a restart does, and with it the reducer that
// holds the theme, so only the storage carries a choice over. The rest of the UI
// package is slow to load and is taken from this file. If the package exports
// another reducer than its source file, each launch loads the real package.
const loadReducer = () =>
  jest.requireActual(
    '../../../../../packages/ui/src/lib/redux/commonAppReducer',
  ).commonAppReducer;
const exportsReducer = ui.commonAppReducer === loadReducer();
jest.doMock('@rapid-cmi5/ui', () =>
  exportsReducer
    ? { ...ui, commonAppReducer: loadReducer() }
    : jest.requireActual('@rapid-cmi5/ui'),
);

// Jest does not stop a case that runs out of time. Its body is kept here, so that
// the cleanup can wait for it, within its own limit, and a late step of the body
// changes nothing in the next case. Timers of the libraries are not waited for.
let body: Promise<void> | undefined;
const keepBody = <Add extends (...args: never[]) => unknown>(add: Add) =>
  new Proxy(add, {
    apply: (target, self, [name, run, ...limit]) =>
      Reflect.apply(target, self, [
        name,
        (...args: unknown[]) => (body = run(...args)),
        ...limit,
      ]),
  });
const it = new Proxy(keepBody(test), {
  get: (add, key) =>
    key === 'each'
      ? (table: readonly unknown[]) => keepBody(add.each(table))
      : Reflect.get(add, key),
});

const openLaunches = new Set<() => Promise<void>>();

/**
 * Starts the shell as the app does: a new store that rehydrates from the
 * browser storage, the URL reader, and the theme around the workspace.
 */
async function launch(url = '/', withMenu = false) {
  window.history.replaceState(null, '', url);
  let loaded: typeof import('../redux/store') | undefined;
  await jest.isolateModulesAsync(async () => {
    loaded = await import('../redux/store');
  });
  if (!loaded) throw new Error('The store module did not load.');
  const { store, persistor, storedThemePreference } = loaded;
  const view = render(
    <Provider store={store}>
      <AppUrlParams />
      <PersistGate loading={null} persistor={persistor}>
        <MemoryRouter>
          <ShellThemeProvider readStored={storedThemePreference}>
            <ShellProbe />
            {withMenu && (
              <UserInfoBox anchorEl={document.body} onClose={() => undefined} />
            )}
          </ShellThemeProvider>
        </MemoryRouter>
      </PersistGate>
    </Provider>,
  );
  const close = async () => {
    openLaunches.delete(close);
    await act(() => persistor.flush());
    persistor.pause();
    view.unmount();
    view.container.remove();
  };
  openLaunches.add(close);
  await screen.findByLabelText('shell mode');
  return {
    store,
    mode: () => screen.getByLabelText('shell mode').textContent,
    commonApp: () => store.getState().commonApp,
    close,
  };
}

function rootVariable(name: string) {
  return document.documentElement.style.getPropertyValue(name);
}

describe('shell appearance', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('style');
  });

  // A store left open would still save its state after the next case has
  // cleared the storage.
  afterEach(async () => {
    await Promise.allSettled([body]);
    for (const close of openLaunches) await close();
  });

  it('starts a new profile dark on a dark device and saves System', async () => {
    installDevice(true);
    const shell = await launch();

    expect(shell.mode()).toBe('dark');
    await waitFor(() => expect(shell.commonApp().themeColor).toBe('dark'));
    expect(shell.commonApp().themePreference).toBe('system');
  });

  it('keeps an old Light the author chose on a dark device', async () => {
    saveReleaseProfile('light', 'light');
    installDevice(true);
    const shell = await launch();

    expect(shell.mode()).toBe('light');
    await waitFor(() =>
      expect(shell.commonApp().themePreference).toBe('light'),
    );
  });

  it('keeps an old Dark the author chose on a light device', async () => {
    saveReleaseProfile('dark', 'dark');
    installDevice(false);
    const shell = await launch();

    expect(shell.mode()).toBe('dark');
    await waitFor(() => expect(shell.commonApp().themePreference).toBe('dark'));
  });

  it('does not take the old default Light as a choice', async () => {
    saveReleaseProfile('light');
    installDevice(true);
    const shell = await launch();

    expect(shell.mode()).toBe('dark');
    await waitFor(() =>
      expect(shell.commonApp().themePreference).toBe('system'),
    );
  });

  it('keeps an old Dark saved without a toggle record on a light device', async () => {
    saveReleaseProfile('dark');
    installDevice(false);
    const shell = await launch();

    expect(shell.mode()).toBe('dark');
    await waitFor(() => expect(shell.commonApp().themePreference).toBe('dark'));
  });

  it('takes the toggle record over an old mode that a theme parameter saved', async () => {
    saveReleaseProfile('dark', 'light');
    installDevice(true);
    const shell = await launch();

    expect(shell.mode()).toBe('light');
    await waitFor(() =>
      expect(shell.commonApp().themePreference).toBe('light'),
    );
  });

  it.each([
    { record: undefined, repaired: 'system', mode: 'dark' },
    { record: 'light', repaired: 'light', mode: 'light' },
  ] as const)(
    'replaces a saved preference it does not know with $repaired',
    async ({ record, repaired, mode }) => {
      saveReleaseProfile('light', record, 'blue');
      installDevice(true);
      const first = await launch();
      expect(first.mode()).toBe(mode);
      await first.close();
      expect(storedPreference()).toBe(repaired);

      const second = await launch();

      expect(second.mode()).toBe(mode);
      expect(second.commonApp().themePreference).toBe(repaired);
    },
  );

  it('keeps a saved System over the record of the old toggle', async () => {
    saveReleaseProfile('light', 'light', 'system');
    installDevice(true);
    const shell = await launch();

    expect(shell.mode()).toBe('dark');
    expect(shell.commonApp().themePreference).toBe('system');
  });

  it('keeps the chosen mode when the author clears the app data', async () => {
    installDevice(false);
    const shell = await launch('/', true);
    const menu = await screen.findByRole('menu');
    act(() => {
      within(menu).getByRole('menuitemradio', { name: 'Dark theme' }).click();
    });

    act(() => {
      shell.store.dispatch(resetPersistance());
    });

    expect(shell.mode()).toBe('dark');
    expect(shell.commonApp().themePreference).toBe('dark');
  });

  it('follows a device change live while the preference is System', async () => {
    const device = installDevice(false);
    const shell = await launch();
    expect(shell.mode()).toBe('light');

    device.setDark(true);

    expect(shell.mode()).toBe('dark');
    await waitFor(() => expect(shell.commonApp().themeColor).toBe('dark'));
  });

  it('keeps an explicit mode when the device changes', async () => {
    saveReleaseProfile('light', 'light');
    const device = installDevice(false);
    const shell = await launch();

    device.setDark(true);

    expect(shell.mode()).toBe('light');
    expect(shell.commonApp().themeColor).toBe('light');
  });

  it('applies the theme parameter to its own launch only', async () => {
    installDevice(false);
    const first = await launch('/?theme=dark');
    expect(first.mode()).toBe('dark');
    await first.close();

    const second = await launch('/');

    expect(second.mode()).toBe('light');
    expect(second.commonApp().themePreference).toBe('system');
  });

  it('keeps the saved choice under a theme parameter', async () => {
    saveReleaseProfile('light', 'light');
    installDevice(false);
    const shell = await launch('/?theme=dark');

    expect(shell.mode()).toBe('dark');
    await waitFor(() =>
      expect(shell.commonApp().themePreference).toBe('light'),
    );
  });

  it('ignores a theme parameter that names no mode', async () => {
    installDevice(true);
    const shell = await launch('/?theme=blue');

    expect(shell.mode()).toBe('dark');
  });

  it('sets the icon and divider colours from the product theme of the mode', async () => {
    const device = installDevice(false);
    const shell = await launch();
    await waitFor(() =>
      expect(shell.commonApp().iconColor).toBe(
        productTokens.accent.light.interactive,
      ),
    );
    expect(shell.commonApp().dividerColor).toBe(
      productTokens.accent.light.interactive,
    );

    device.setDark(true);

    await waitFor(() =>
      expect(shell.commonApp().iconColor).toBe(
        productTokens.accent.dark.interactive,
      ),
    );
    expect(shell.commonApp().dividerColor).toBe(
      productTokens.accent.dark.interactive,
    );
  });

  it('puts the variables of the current mode on the document root', async () => {
    const device = installDevice(false);
    await launch();
    await waitFor(() =>
      expect(rootVariable('--rc-action')).toBe(productTokens.accent.light.fill),
    );

    device.setDark(true);

    await waitFor(() =>
      expect(rootVariable('--rc-action')).toBe(productTokens.accent.dark.fill),
    );
  });

  it('saves the mode chosen in the menu and ends the launch override', async () => {
    installDevice(false);
    const shell = await launch('/?theme=dark', true);
    const menu = await screen.findByRole('menu');

    act(() => {
      within(menu).getByRole('menuitemradio', { name: 'Light theme' }).click();
    });

    expect(shell.mode()).toBe('light');
    await waitFor(() =>
      expect(shell.commonApp().themePreference).toBe('light'),
    );
  });

  it.each(['light', 'dark'] as const)(
    'writes the menu labels in the text colour of the %s mode',
    async (mode) => {
      saveReleaseProfile(mode, mode);
      installDevice(false);
      await launch('/', true);
      const label = await screen.findByText('Clear Data');
      const sample = document.createElement('i');
      sample.style.color = productTokens.surface[mode].text;

      expect(getComputedStyle(label).color).toBe(sample.style.color);
    },
  );

  it('offers System, Light and Dark in the menu and marks the current one', async () => {
    saveReleaseProfile('dark', 'dark');
    installDevice(false);
    await launch('/', true);
    const menu = await screen.findByRole('menu');

    const checked = within(menu)
      .getAllByRole('menuitemradio')
      .map((item) => [item.textContent, item.getAttribute('aria-checked')]);

    expect(checked).toEqual([
      ['System theme', 'false'],
      ['Light theme', 'false'],
      ['Dark theme', 'true'],
    ]);
  });
});
