import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTheme } from '@mui/material/styles';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import type { HostOptions, RapidCmi5Opts } from '@rapid-cmi5/react-editor';
import { RC5_VERSION } from '@rapid-cmi5/cmi5-build-common';
import {
  initialCommonAppState,
  setThemePreference,
  type ProductMode,
  type ProductPreference,
} from '@rapid-cmi5/ui';
import * as ui from '@rapid-cmi5/ui';
import { AppUiProvider } from '../contexts/AppUiContext';
import { RapidCmi5Wrapper } from '../RapidCmi5Wrapper';
import { ShellThemeProvider } from '../styles/ShellThemeProvider';
import { projects } from './test/projects';

// The shared UI barrel loads renderers that ship only as ES modules, which this
// project's Jest setup does not transform. None of them takes part here.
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

// The editor is the other side of the boundary. It shows the control that opens
// Settings, as its header does, and hands the spec what the host passed.
// It also shows the mode of the theme it is drawn with, which does not depend on
// the mode that the host reports.
let mockHost: RapidCmi5Opts & Partial<HostOptions>;
const mockUseTheme = useTheme;
jest.mock('@rapid-cmi5/react-editor', () => ({
  ...jest.requireActual(
    '../../../../../packages/rapid-cmi5/src/lib/app/useEditorPreferences',
  ),
  ...jest.requireActual(
    '../../../../../packages/rapid-cmi5/src/lib/services/git/typedAccounts',
  ),
  ...jest.requireActual(
    '../../../../../packages/rapid-cmi5/src/lib/app/projectLocationText',
  ),
  ...jest.requireActual(
    '../../../../../packages/rapid-cmi5/src/lib/app/BrandArtwork',
  ),
  RapidCmi5: (props: RapidCmi5Opts & Partial<HostOptions>) => {
    mockHost = props;
    const mode = mockUseTheme().palette.mode;
    return (
      <>
        <button onClick={() => props.settings?.open()}>Open Settings</button>
        <output aria-label="rendered mode">{mode}</output>
      </>
    );
  },
}));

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

const savedStateKey = 'persist:rapidCmi5FrontendRedux';
const openLaunches = new Set<() => Promise<void>>();
let device: { dark: boolean; narrow: boolean };
let deviceListeners: Set<() => void>;

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('style');
  Reflect.deleteProperty(window, 'fsApi');
  device = { dark: false, narrow: false };
  deviceListeners = new Set();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      get matches() {
        return (
          (device.dark && query === '(prefers-color-scheme: dark)') ||
          (device.narrow && query.includes('max-width'))
        );
      },
      media: query,
      addEventListener: (_type: string, run: () => void) =>
        deviceListeners.add(run),
      removeEventListener: (_type: string, run: () => void) =>
        deviceListeners.delete(run),
      addListener: (run: () => void) => deviceListeners.add(run),
      removeListener: (run: () => void) => deviceListeners.delete(run),
    }),
  });
});

// A store left open would still save its state after the next case has cleared
// the storage.
afterEach(async () => {
  await Promise.allSettled([body]);
  jest.restoreAllMocks();
  for (const close of openLaunches) await close();
});

/** Writes what an earlier release saved, with the record its toggle left on a click. */
function saveOldProfile(savedMode: ProductMode, toggleRecord?: ProductMode) {
  localStorage.setItem(
    savedStateKey,
    JSON.stringify({
      commonApp: JSON.stringify({
        ...initialCommonAppState,
        themeColor: savedMode,
      }),
      _persist: JSON.stringify({ version: 0, rehydrated: true }),
    }),
  );
  if (toggleRecord) localStorage.setItem('themeColor', toggleRecord);
}

/** Starts the app around the editor on the real store, which reads the browser storage. */
async function launch(url = '/') {
  window.history.replaceState(null, '', url);
  let loaded: typeof import('../redux/store') | undefined;
  await jest.isolateModulesAsync(async () => {
    loaded = await import('../redux/store');
  });
  if (!loaded) throw new Error('The store module did not load.');
  const { store, persistor, storedThemePreference } = loaded;
  const saves = jest.spyOn(store, 'dispatch');
  const app = (withEditor: boolean) => (
    <Provider store={store}>
      <PersistGate loading={null} persistor={persistor}>
        <ShellThemeProvider readStored={storedThemePreference}>
          <AppUiProvider>{withEditor && <RapidCmi5Wrapper />}</AppUiProvider>
        </ShellThemeProvider>
      </PersistGate>
    </Provider>
  );
  const view = render(app(true));
  const close = async () => {
    openLaunches.delete(close);
    await act(() => persistor.flush());
    persistor.pause();
    view.unmount();
    view.container.remove();
  };
  openLaunches.add(close);
  await screen.findByLabelText('rendered mode');
  return {
    close,
    saved: () => store.getState().commonApp.themePreference,
    /** The mode on screen, which the host has to report as well. */
    shown: () => {
      const mode = screen.getByLabelText('rendered mode').textContent;
      expect(mockHost.appearance?.resolvedMode).toBe(mode);
      expect(store.getState().commonApp.themeColor).toBe(mode);
      return mode;
    },
    flush: () => act(() => persistor.flush()),
    /** Keeps the next write waiting until the function that it returns is called. */
    holdWrite: () => {
      const flush = persistor.flush;
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      jest.spyOn(persistor, 'flush').mockImplementationOnce(async () => {
        await held;
        return flush();
      });
      return () => act(async () => release());
    },
    reported: () => store.getState().commonApp.themeColor,
    timesSaved: () =>
      saves.mock.calls.filter(([action]) => setThemePreference.match(action))
        .length,
    removeEditor: () => view.rerender(app(false)),
  };
}

const button = (name: string) => screen.getByRole('button', { name });
const radio = (name: string) => screen.getByRole('radio', { name });

async function openSettings() {
  await userEvent.click(button('Open Settings'));
  return screen.findByRole('dialog', { name: 'Settings' });
}

const settingsGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('the theme option of the host', () => {
  it.each<{
    choice: ProductPreference;
    before: ProductPreference;
    mode: ProductMode;
  }>([
    { choice: 'system', before: 'light', mode: 'dark' },
    { choice: 'light', before: 'system', mode: 'light' },
    { choice: 'dark', before: 'light', mode: 'dark' },
  ])(
    'shows $choice at once and after a restart',
    async ({ choice, before, mode }) => {
      // Dark is told from System on a light device, the others on a dark one.
      device.dark = choice !== 'dark';
      const first = await launch();
      act(() => mockHost.appearance?.setPreference(before));
      expect(first.saved()).toBe(before);
      act(() => mockHost.appearance?.setPreference(choice));
      expect(first.shown()).toBe(mode);
      expect(mockHost.appearance).toMatchObject({
        preference: choice,
        resolvedMode: mode,
      });
      await first.close();

      const second = await launch();

      expect(second.saved()).toBe(choice);
      expect(second.shown()).toBe(mode);
      expect(mockHost.appearance?.preference).toBe(choice);
    },
  );
});

describe('Appearance', () => {
  it('opens with focus on the title and returns it to the control that opened it', async () => {
    await launch();
    await openSettings();
    expect(screen.getByRole('heading', { name: 'Appearance' })).toHaveFocus();

    await userEvent.click(button('Done'));

    await settingsGone();
    expect(button('Open Settings')).toHaveFocus();
  });

  it.each([
    ['Cancel', () => userEvent.click(button('Cancel'))],
    ['Close', () => userEvent.click(button('Close settings'))],
    ['Escape', () => userEvent.keyboard('{Escape}')],
  ])(
    'shows a choice before it is saved, and %s reverts it',
    async (_, leave) => {
      const shell = await launch();
      act(() => mockHost.appearance?.setPreference('light'));
      await openSettings();
      await userEvent.click(radio('Dark'));
      expect(shell.shown()).toBe('dark');
      expect(shell.saved()).toBe('light');

      await leave();

      await settingsGone();
      expect(button('Open Settings')).toHaveFocus();
      expect(shell.shown()).toBe('light');
      expect(shell.saved()).toBe('light');
    },
  );

  it('brings back the theme of the launch address on Cancel, without saving it', async () => {
    const first = await launch('/?theme=dark');
    expect(first.saved()).toBe('system');
    await openSettings();
    await userEvent.click(radio('Light'));
    expect(first.shown()).toBe('light');

    await userEvent.click(button('Cancel'));

    expect(first.shown()).toBe('dark');
    expect(first.saved()).toBe('system');
    await first.close();
    const second = await launch('/');
    expect(second.shown()).toBe('light');
    expect(second.saved()).toBe('system');
  });

  it('saves a choice once when Apply is pressed twice', async () => {
    const first = await launch();
    await openSettings();
    await userEvent.click(radio('Dark'));
    const before = first.timesSaved();

    await userEvent.dblClick(button('Apply settings'));

    await settingsGone();
    expect(first.timesSaved()).toBe(before + 1);
    expect(first.shown()).toBe('dark');
    await first.close();
    const second = await launch();
    expect(second.shown()).toBe('dark');
    expect(second.saved()).toBe('dark');
  });

  it('ignores input while a choice is being written', async () => {
    const first = await launch();
    await openSettings();
    await userEvent.click(radio('Dark'));
    const before = first.timesSaved();
    const finishWrite = first.holdWrite();
    await userEvent.click(button('Apply settings'));

    await userEvent.click(button('Apply settings'));
    // The press is on the label, because jsdom does not give the mark back to the
    // other radio after a press on the radio itself was refused, as browsers do.
    await userEvent.click(screen.getByText('Light'));
    await userEvent.click(button('Cancel'));
    await userEvent.click(button('Close settings'));
    await userEvent.keyboard('{Escape}');

    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    expect(radio('Dark')).toBeChecked();
    expect(first.shown()).toBe('dark');
    expect(button('Apply settings')).toHaveFocus();

    await finishWrite();

    await settingsGone();
    expect(first.timesSaved()).toBe(before + 1);
    await first.close();
    const second = await launch();
    expect(second.saved()).toBe('dark');
    expect(second.shown()).toBe('dark');
  });

  it('leaves the theme button of the header working after Apply', async () => {
    const shell = await launch();
    await openSettings();
    await userEvent.click(radio('Dark'));
    await userEvent.click(button('Apply settings'));
    await settingsGone();

    act(() => mockHost.appearance?.setPreference('light'));

    expect(shell.shown()).toBe('light');
  });

  it('offers Cancel and Apply only while something changed', async () => {
    await launch();
    await openSettings();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    await userEvent.click(radio('Dark'));
    expect(button('Cancel')).toBeEnabled();
    expect(button('Apply settings')).toBeEnabled();

    await userEvent.click(radio('Follow device'));
    expect(button('Done')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it.each([
    { profile: 'an old Light the author chose', record: 'light' as const },
    { profile: 'the old default', record: undefined },
  ])('shows $profile after the upgrade', async ({ record }) => {
    saveOldProfile('light', record);
    device.dark = true;
    const shell = await launch();
    await openSettings();

    expect(radio(record ? 'Light' : 'Follow device')).toBeChecked();
    expect(shell.shown()).toBe(record ? 'light' : 'dark');
  });

  it('names the choices as one group', async () => {
    await launch();
    await openSettings();
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toContainElement(
      radio('Dark'),
    );
    expect(screen.getAllByText('Theme')).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Theme' })).toBeNull();
  });

  it('follows the device while Settings is open, and says so', async () => {
    const shell = await launch();
    await openSettings();
    expect(shell.shown()).toBe('light');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Your device is in light mode.');
    expect(button('Done').parentElement).toContainElement(status);
    expect(button('Done').parentElement).toContainElement(
      screen.getByText('This device'),
    );

    device.dark = true;
    act(() => deviceListeners.forEach((run) => run()));

    expect(shell.shown()).toBe('dark');
    expect(radio('Follow device')).toBeChecked();
    // A screen reader speaks a change only in an element that stays in place.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('Your device is in dark mode.');

    await userEvent.click(radio('Light'));
    expect(status).toBeEmptyDOMElement();
  });

  it('ends the preview when the editor goes away without an answer', async () => {
    const shell = await launch();
    await openSettings();
    await userEvent.click(radio('Dark'));
    expect(shell.shown()).toBe('dark');

    shell.removeEditor();

    expect(shell.reported()).toBe('light');
    expect(shell.saved()).toBe('system');
  });
});

describe('a theme that cannot be saved', () => {
  /** Makes the browser storage refuse an entry of the app with more characters. */
  function limitStorage(room: number) {
    const setItem = Storage.prototype.setItem;
    const limited = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key === savedStateKey && value.length > room) {
          throw new DOMException('The quota is used up.', 'QuotaExceededError');
        }
        setItem.call(this, key, value);
      });
    return () => limited.mockRestore();
  }
  const roomNow = () => localStorage.getItem(savedStateKey)?.length ?? 0;

  /** Chooses Follow device over a saved Light on a dark device, with no room to save it. */
  async function applyWithoutRoom(room: () => number) {
    device.dark = true;
    const shell = await launch();
    act(() => mockHost.appearance?.setPreference('light'));
    await openSettings();
    await userEvent.click(radio('Follow device'));
    expect(shell.shown()).toBe('dark');
    await shell.flush();
    const makeRoom = limitStorage(room());
    // The write itself logs its failure outside production.
    const log = jest.spyOn(console, 'error').mockReturnValue(undefined);
    return {
      shell,
      makeRoom: () => {
        makeRoom();
        log.mockRestore();
      },
    };
  }

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['has no room for a longer entry', roomNow],
    ['takes nothing', () => 0],
  ])(
    'keeps Settings open and the saved theme when the storage %s',
    async (_, room) => {
      const { shell, makeRoom } = await applyWithoutRoom(room);

      await userEvent.click(button('Apply settings'));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /could not be saved/,
      );
      expect(shell.shown()).toBe('light');
      expect(shell.saved()).toBe('light');
      // The choice is kept, so the author can try again.
      expect(radio('Follow device')).toBeChecked();
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(button('Apply settings')).toBeEnabled();
      expect(button('Apply settings')).toHaveFocus();
      makeRoom();
      await shell.close();
      const next = await launch();
      expect(next.saved()).toBe('light');
      expect(next.shown()).toBe('light');
    },
  );

  it('saves the same choice when Apply is pressed again with room', async () => {
    const { shell, makeRoom } = await applyWithoutRoom(roomNow);
    await userEvent.click(button('About'));
    await userEvent.click(button('Apply settings'));
    expect(await screen.findByRole('alert')).toBeVisible();

    makeRoom();
    await userEvent.click(button('Apply settings'));

    await settingsGone();
    expect(shell.shown()).toBe('dark');
    await shell.close();
    const next = await launch();
    expect(next.saved()).toBe('system');
    expect(next.shown()).toBe('dark');
  });

  it('goes back to the theme of the launch address', async () => {
    const shell = await launch('/?theme=dark');
    await openSettings();
    await userEvent.click(radio('Light'));
    await shell.flush();
    limitStorage(0);
    jest.spyOn(console, 'error').mockReturnValue(undefined);

    await userEvent.click(button('Apply settings'));

    expect(await screen.findByRole('alert')).toBeVisible();
    expect(shell.shown()).toBe('dark');
    expect(shell.saved()).toBe('system');
  });

  it('drops the refused choice and its alert on Cancel', async () => {
    const { shell } = await applyWithoutRoom(roomNow);
    await userEvent.click(button('Apply settings'));
    await screen.findByRole('alert');

    await userEvent.click(button('Cancel'));

    await settingsGone();
    expect(shell.shown()).toBe('light');
    await openSettings();
    expect(radio('Light')).toBeChecked();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('previews the next choice after a refused one', async () => {
    const { shell } = await applyWithoutRoom(roomNow);
    await userEvent.click(button('Apply settings'));
    await screen.findByRole('alert');

    await userEvent.click(radio('Dark'));

    expect(shell.shown()).toBe('dark');
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(radio('Light'));
    expect(shell.shown()).toBe('light');
    expect(button('Done')).toBeEnabled();
  });
});

describe('closing', () => {
  const stillFading = () => screen.queryByTestId('settings-dialog');

  afterEach(() => jest.useRealTimers());

  it.each([
    ['Escape', () => fireEvent.keyDown(radio('Dark'), { key: 'Escape' })],
    ['Cancel', () => fireEvent.click(button('Cancel'))],
  ])(
    'ignores a click on the dialog while it fades out after %s',
    async (_, leave) => {
      const shell = await launch();
      await openSettings();
      await userEvent.click(radio('Dark'));
      const dark = radio('Dark');
      const about = button('About');

      // Nothing here waits, so all of these events fall within the fade.
      leave();
      const pressed = [dark, about].map((control) => {
        const focusMoves = fireEvent.mouseDown(control);
        fireEvent.click(control);
        return focusMoves;
      });
      expect(stillFading()).toBeInTheDocument();
      expect(shell.shown()).toBe('light');
      // A press that moved focus into the dialog would lose it with the dialog.
      expect(pressed).toEqual([false, false]);

      await settingsGone();
      expect(shell.shown()).toBe('light');
      expect(shell.saved()).toBe('system');
      expect(button('Open Settings')).toHaveFocus();
    },
  );

  it('starts anew when it is opened again before it has faded out', async () => {
    const shell = await launch();
    await openSettings();
    await userEvent.click(radio('Dark'));
    await userEvent.click(button('About'));

    // The fade runs on a timer, so it is held here until the case lets it run
    // out. A busy machine could otherwise end it before the next step.
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.keyboard('{Escape}');
    expect(stillFading()).toBeInTheDocument();
    await user.keyboard('{Enter}');

    const title = screen.getByRole('heading', { name: 'Appearance' });
    expect(title).toHaveFocus();
    expect(radio('Follow device')).toBeChecked();
    expect(button('Done')).toBeEnabled();
    expect(shell.shown()).toBe('light');

    // The fade that was under way must not take the new dialog with it.
    act(() => {
      jest.advanceTimersByTime(450);
    });
    jest.useRealTimers();
    expect(title).toHaveFocus();
    await userEvent.click(radio('Dark'));
    expect(shell.shown()).toBe('dark');
    await userEvent.keyboard('{Escape}');
    await settingsGone();
    expect(shell.shown()).toBe('light');
    expect(button('Open Settings')).toHaveFocus();
  });
});

describe('the sections', () => {
  it('moves to a section and puts focus on its title', async () => {
    await launch();
    await openSettings();
    const list = screen.getByRole('navigation', { name: 'Settings sections' });
    const about = within(list).getByRole('button', { name: 'About' });

    await userEvent.click(about);

    expect(screen.getByRole('heading', { name: 'About' })).toHaveFocus();
    expect(about).toHaveAttribute('aria-current', 'page');
    expect(
      within(list).getByRole('button', { name: 'Appearance' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('keeps a choice that is not applied yet while the section changes', async () => {
    const shell = await launch();
    await openSettings();
    await userEvent.click(radio('Dark'));
    await userEvent.click(button('About'));
    await userEvent.click(button('Apply settings'));
    expect(shell.saved()).toBe('dark');
  });

  it('offers the sections in a select in a narrow window', async () => {
    device.narrow = true;
    await launch();
    await openSettings();
    expect(screen.queryByRole('navigation')).toBeNull();

    const select = screen.getByRole('combobox', { name: /Settings section/ });
    expect(select).toHaveTextContent('Appearance');
    await userEvent.click(select);
    expect(
      screen.getByRole('option', { name: 'Editing & saving' }),
    ).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole('option', { name: 'Integrations' }),
    );

    // The title can be found by its role only after the menu has closed.
    expect(
      await screen.findByRole('heading', { name: 'Integrations' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(select).toHaveTextContent('Integrations');
  });

  it('opens at the section the editor asks for, and at Appearance for one it does not have', async () => {
    await launch();
    act(() => mockHost.settings?.open('about'));
    expect(
      await screen.findByRole('heading', { name: 'About' }),
    ).toBeInTheDocument();
    await userEvent.click(button('Done'));
    await settingsGone();

    act(() => mockHost.settings?.open('this-device'));
    expect(
      await screen.findByRole('heading', { name: 'Appearance' }),
    ).toBeInTheDocument();
  });
});

describe('Developer tools', () => {
  it('keeps developer tools off until applied and explains the browser limit', async () => {
    await launch();
    expect(mockHost.developerTools).toBe(false);
    const openTools = async () => {
      act(() => mockHost.settings?.open('developer-tools'));
      return screen.findByRole('switch', { name: 'Developer tools' });
    };
    const toggle = await openTools();
    expect(toggle).not.toBeChecked();
    expect(
      screen.getByText(/Source Control lets you stage files/),
    ).toHaveTextContent(
      /review commit history, discard changes to one file, go back to an earlier commit, restore a stash and finish a merge with Merge Changes/,
    );
    expect(screen.getByText(/Terminal requires the desktop app/)).toBeVisible();
    await userEvent.click(toggle);
    await userEvent.click(button('Cancel'));
    await settingsGone();
    expect(mockHost.developerTools).toBe(false);
    await userEvent.click(await openTools());
    await userEvent.click(button('Apply settings'));
    await settingsGone();
    expect(mockHost.developerTools).toBe(true);
    expect(await openTools()).toBeChecked();
  });
});

describe('Editing & saving', () => {
  const openSaving = async () => {
    act(() => mockHost.settings?.open('editing-saving'));
    return screen.findByRole('region', { name: 'Editing & saving' });
  };

  it('saves formatting on selection only when applied, even without a project', async () => {
    await launch();
    const toggle = () =>
      screen.getByRole('switch', { name: 'Show formatting on selection' });
    await openSettings();
    await userEvent.click(button('Editing & saving'));
    expect(toggle()).toBeChecked();
    await userEvent.click(toggle());
    await userEvent.click(button('Cancel'));
    await settingsGone();
    await openSaving();
    expect(toggle()).toBeChecked();
    await userEvent.click(toggle());
    await userEvent.click(button('Appearance'));
    await userEvent.click(button('Apply settings'));
    await settingsGone();
    await openSaving();
    expect(toggle()).not.toBeChecked();
  });

  it('asks for a project while none is open, and again after it is closed', async () => {
    await launch();
    const pane = await openSaving();
    expect(pane).toHaveTextContent('Open a project to see where it saves.');

    act(() => mockHost.onProjectChange?.(projects.folder));
    expect(pane).toHaveTextContent('Folder · network');

    act(() => mockHost.onProjectChange?.(null));
    expect(pane).toHaveTextContent('Open a project to see where it saves.');
  });

  it.each(Object.entries(projects))(
    'says where a project saves: %s',
    async (kind, project) => {
      await launch();
      act(() => mockHost.onProjectChange?.(project));
      const pane = await openSaving();

      expect(pane).toHaveTextContent(project.chipText);
      expect(pane).toHaveTextContent(project.sentence);
      expect(pane).toHaveTextContent('Changes are saved when you press Save.');
      expect(pane).toHaveTextContent('Saving never commits your work to Git.');
      const lastCopy = 'Backup requested 3 days ago';
      const note = 'This browser may clear the project when space runs low.';
      if (kind === 'browser') {
        expect(pane).toHaveTextContent(lastCopy);
        expect(pane).toHaveTextContent(note);
      } else {
        expect(pane).not.toHaveTextContent('Backup requested');
      }
    },
  );

  it('speaks a change of the backup or the storage while it is open', async () => {
    await launch();
    act(() => mockHost.onProjectChange?.(projects.browser));
    await openSaving();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Backup requested 3 days ago');

    act(() =>
      mockHost.onProjectChange?.({
        ...projects.browser,
        lastBackup: null,
        storageNote: undefined,
      }),
    );

    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent(/^No backup yet$/);
    // Only the line that changed is spoken, and the fixed text never is.
    expect(status).toHaveAttribute('aria-atomic', 'false');
  });

  it('says how automatic saving works', async () => {
    await launch();
    act(() =>
      mockHost.onProjectChange?.({ ...projects.folder, saving: 'automatic' }),
    );
    expect(await openSaving()).toHaveTextContent(
      'Changes are saved a moment after you stop typing. Saving never commits your work to Git.',
    );
  });

  it('offers a backup only while the project can be backed up', async () => {
    const run = jest.fn();
    const offer = (backup: { available: boolean } | null) =>
      act(() =>
        mockHost.onEditorActionsChange?.({
          backupAction: backup && { projectId: 'project-1', run, ...backup },
          closeProject: async () => ({ closed: true }),
          closeRisk: () => ({ safe: true }),
        }),
      );
    const download = () =>
      screen.queryByRole('button', { name: 'Download backup' });
    await launch();
    act(() => mockHost.onProjectChange?.(projects.folder));
    offer(null);
    const pane = await openSaving();
    expect(download()).toBeNull();
    expect(pane).not.toHaveTextContent('Download a backup');

    offer({ available: false });
    expect(download()).toBeNull();

    offer({ available: true });
    await userEvent.click(button('Download backup'));
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('About', () => {
  it('shows the version and where to get the desktop app on the web', async () => {
    await launch();
    act(() => mockHost.settings?.open('about'));
    const pane = await screen.findByRole('region', { name: 'About' });

    const logo = within(pane).getByRole('img', { name: 'RapidCMI5' });
    expect(logo).toBeVisible();
    // The approved artwork, whose shapes the editor compares with the brand files.
    expect(logo.querySelector('svg')).toHaveAttribute(
      'data-artwork',
      'wordmark',
    );
    expect(pane).toHaveTextContent(`Version ${RC5_VERSION}`);
    const link = within(pane).getByRole('link', {
      name: 'Get the desktop app',
    });
    expect(link).toHaveAttribute(
      'href',
      'https://github.com/ByLightSDC/rapidcmi5/releases',
    );
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('shows the version and no link in the desktop app', async () => {
    Object.defineProperty(window, 'fsApi', { configurable: true, value: {} });
    await launch();
    act(() => mockHost.settings?.open('about'));
    const pane = await screen.findByRole('region', { name: 'About' });

    expect(pane).toHaveTextContent(`Version ${RC5_VERSION}`);
    expect(within(pane).queryByRole('link')).toBeNull();
  });
});
