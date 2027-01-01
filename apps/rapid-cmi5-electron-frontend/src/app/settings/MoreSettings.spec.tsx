import '@testing-library/jest-dom';
import { useState } from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, useLocation } from 'react-router';
import type { CertIdentity, CertInfo } from '@rapid-cmi5/cmi5-build-common';
import type { HostOptions, RapidCmi5Opts } from '@rapid-cmi5/react-editor';
import { keycloakUiReducer } from '@rapid-cmi5/keycloak';
import {
  AppNotificationsProvider,
  commonAppReducer,
  commonAppTransReducer,
  setExpanded,
} from '@rapid-cmi5/ui';
import { AppUiProvider } from '../contexts/AppUiContext';
import Auth, { AuthContext } from '../contexts/AuthContext';
import UserConfig, { UserConfigContext } from '../contexts/UserConfigContext';
import { RapidCmi5Wrapper } from '../RapidCmi5Wrapper';
import { ShellThemeProvider } from '../styles/ShellThemeProvider';

// The shared UI barrel loads renderers that ship only as ES modules, which this
// project's Jest setup does not transform. None of them takes part here.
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
// Settings, as its header will, and hands the spec what the host passed. It also
// shows the text that is not saved, for as long as its project is open.
let mockHost: RapidCmi5Opts & Partial<HostOptions>;
let mockSetDraft: (text: string) => void;
const mockUseState = useState;
jest.mock('@rapid-cmi5/react-editor', () => ({
  ...jest.requireActual(
    '../../../../../packages/rapid-cmi5/src/lib/app/useEditorPreferences',
  ),
  ...jest.requireActual(
    '../../../../../packages/rapid-cmi5/src/lib/services/git/typedAccounts',
  ),
  RapidCmi5: (props: RapidCmi5Opts & Partial<HostOptions>) => {
    const [draft, setDraft] = mockUseState('');
    mockHost = props;
    mockSetDraft = setDraft;
    return (
      <>
        <button onClick={() => props.settings?.open('more')}>
          Open Settings
        </button>
        <output aria-label="session">
          {props.userAuth?.token ? 'signed in' : 'signed out'}
        </output>
        <output aria-label="draft">{draft}</output>
      </>
    );
  },
}));

const clearQuestion =
  'RapidCMI5 forgets the Git sign-ins you entered since it was opened, and goes back to the start screen. Your projects, settings and saved sign-ins are kept.';
const unsavedText = 'Typed before signing out';
const unsavedSentence =
  'Your unsaved text stays open, but it is still not saved.';

/** A configuration of the player with one address, and a field nobody knows. */
const player = (address: string) => ({
  colour: 'plain',
  locations: [
    { name: 'default', url: '*', config: { DEVOPS_API_URL: address } },
  ],
});
const firstServer = 'https://one.example.com';
const otherServer = 'https://two.example.com';

const identity: CertIdentity = {
  subject: 'CN=Test authority',
  issuer: 'CN=Root authority',
  validTo: '2099-06-15T12:00:00.000Z',
  fingerprint: 'AB:CD',
};

const encode = (part: object) => btoa(JSON.stringify(part));
const session = {
  access_token: [
    encode({ alg: 'none' }),
    encode({ name: 'Test Author', exp: Date.now() / 1000 + 3600 }),
    '',
  ].join('.'),
};

const certificate = (filename: string): CertInfo => ({
  id: filename,
  filename,
  addedAt: '2024-01-01T00:00:00.000Z',
});

/**
 * Stands in for the desktop process, which answers the window of the app. It
 * keeps the player configuration and says who is signed in.
 */
function installDesktop({ signOn = false, signedIn = false } = {}) {
  const desktop = {
    playerConfig: player(firstServer) as Record<string, unknown>,
    writes: 0,
    writePlayerConfig: async (text: string) => {
      desktop.writes += 1;
      desktop.playerConfig = JSON.parse(text);
    },
    readPlayerConfig: async () => desktop.playerConfig,
    // The app asks for a session by itself when it starts without one.
    signIn: async () => {
      if (!signedIn) throw new Error('Login cancelled');
      return session;
    },
    signedOut: 0,
    certs: [] as CertInfo[],
    listCerts: async () => desktop.certs,
    readCert: async (): Promise<CertIdentity[]> => [identity],
  };
  Object.defineProperty(window, 'fsApi', {
    configurable: true,
    value: {
      readPlayerConfig: () => desktop.readPlayerConfig(),
      writePlayerConfig: (text: string) => desktop.writePlayerConfig(text),
    },
  });
  Object.defineProperty(window, 'userSettingsApi', {
    configurable: true,
    value: {
      getGitUserConfig: async () => ({ authorName: '', authorEmail: '' }),
      getGitAccounts: async () => ({
        accounts: [],
        unreadable: [],
        hasUnboundAccount: false,
        keptAfterRestart: true,
      }),
      getSSOConfig: async () => ({ ssoEnabled: signOn }),
      listCerts: () => desktop.listCerts(),
      readCert: () => desktop.readCert(),
      addCert: async (filename: string) => {
        desktop.certs = [
          ...desktop.certs,
          { ...certificate(filename), identities: [identity] },
        ];
      },
      removeCert: async (id: string) => {
        desktop.certs = desktop.certs.filter((cert) => cert.id !== id);
      },
      loginSSO: () => desktop.signIn(),
      logoutSSO: async () => {
        desktop.signedOut += 1;
      },
    },
  });
  return desktop;
}

function Address() {
  return <output aria-label="address">{useLocation().pathname}</output>;
}

/** Starts the app around the editor. */
async function launch(content = <RapidCmi5Wrapper />) {
  const store = configureStore({
    reducer: combineReducers({
      keycloakUi: keycloakUiReducer,
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
    }),
  });
  render(
    <Provider store={store}>
      <ShellThemeProvider readStored={async () => undefined}>
        <AppNotificationsProvider>
          <MemoryRouter initialEntries={['/course']}>
            <Address />
            <UserConfig>
              <Auth>
                <AppUiProvider>{content}</AppUiProvider>
              </Auth>
            </UserConfig>
          </MemoryRouter>
        </AppNotificationsProvider>
      </ShellThemeProvider>
    </Provider>,
  );
  // The settings of the desktop app arrive after the first drawing.
  await act(async () => undefined);
  act(() => {
    store.dispatch(setExpanded({ key: 'panel', value: true }));
  });
  return {
    /** Whether the app still holds the data that Clear Data resets. */
    holdsData: () => store.getState().commonApp.expanded['panel'] === true,
    mode: () => store.getState().commonApp.themeColor,
  };
}

const button = (name: string) => screen.getByRole('button', { name });

async function openMore() {
  await userEvent.click(button('Open Settings'));
  return screen.findByRole('region', { name: 'More settings' });
}

const itemsOf = (pane: HTMLElement) =>
  within(pane)
    .getAllByRole('button')
    .map((item) => item.textContent);

/** Waits until Settings has faded out and gives the dialog that is left. */
async function dialogAfterSettings() {
  await waitFor(() =>
    expect(screen.queryByTestId('settings-dialog')).not.toBeInTheDocument(),
  );
  return screen.getByRole('dialog');
}

const dialogsGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

const openProject = (
  closeRisk: { safe: true } | { safe: false; what: string },
) =>
  act(() => {
    mockSetDraft(closeRisk.safe ? '' : unsavedText);
    mockHost.onEditorActionsChange?.({
      backupAction: null,
      closeProject: async () => {
        mockSetDraft('');
        return { closed: true };
      },
      closeRisk: () => closeRisk,
    });
  });

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    }),
  });
});

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  Reflect.deleteProperty(window, 'userSettingsApi');
  localStorage.clear();
});

describe('the items', () => {
  const desktopOnly =
    'cfg.json and TLS certificates: Available in the desktop app';

  it('offers Clear Data on the web, and says what the desktop app has', async () => {
    await launch();
    const pane = await openMore();
    expect(itemsOf(pane)).toEqual(['Clear Data']);
    expect(pane).toHaveTextContent(desktopOnly);
  });

  it('offers no sign-in item to a signed in author on the web', async () => {
    const auth = { isAuthenticated: true, token: 'token' };
    await launch(
      <UserConfigContext.Consumer>
        {(config) => (
          <UserConfigContext.Provider
            value={{
              ...config,
              ssoConfig: config.ssoConfig && {
                ...config.ssoConfig,
                ssoEnabled: true,
              },
            }}
          >
            <AuthContext.Provider
              value={{
                ...auth,
                signInStatus: 'signed-in',
                login: () => {},
                logout: () => {},
              }}
            >
              <RapidCmi5Wrapper />
            </AuthContext.Provider>
          </UserConfigContext.Provider>
        )}
      </UserConfigContext.Consumer>,
    );
    expect(screen.getByLabelText('session')).toHaveTextContent('signed in');
    expect(itemsOf(await openMore())).toEqual(['Clear Data']);
  });

  it.each([
    { state: 'without sign-on', options: {} },
    { state: 'with sign-on and signed out', options: { signOn: true } },
    {
      state: 'with sign-on and signed in',
      options: { signOn: true, signedIn: true },
    },
  ])('offers every desktop item $state', async ({ options }) => {
    installDesktop(options);
    await launch();
    const pane = await openMore();
    expect(itemsOf(pane)).toEqual([
      'Edit cfg.json',
      'TLS Certificates',
      'Clear Data',
    ]);
    expect(pane).not.toHaveTextContent(desktopOnly);
  });
});

describe('a dialog opened from More settings', () => {
  it.each([
    { item: 'Edit cfg.json', text: 'cmi5 Player Config', leave: 'Cancel' },
    {
      item: 'TLS Certificates',
      text: 'No custom certificates installed.',
      leave: 'Close',
    },
    { item: 'Clear Data', text: clearQuestion, leave: 'Cancel' },
  ])(
    'replaces Settings and gives the focus back: $item',
    async ({ item, text, leave }) => {
      installDesktop();
      await launch();
      await openMore();

      await userEvent.click(button(item));

      const dialog = await dialogAfterSettings();
      expect(dialog).toHaveTextContent(text);
      await userEvent.click(
        within(dialog).getByRole('button', { name: leave }),
      );
      await dialogsGone();
      expect(button('Open Settings')).toHaveFocus();
    },
  );

  describe.each([
    { item: 'Edit cfg.json', text: 'cmi5 Player Config' },
    { item: 'TLS Certificates', text: 'No custom certificates installed.' },
    { item: 'Clear Data', text: clearQuestion },
  ])('after text that was not applied: $item', ({ item, text }) => {
    it.each(['Author name', 'Realm'])(
      'asks before it drops the %s',
      async (label) => {
        installDesktop();
        await launch();
        await openMore();
        await userEvent.click(button('Integrations'));
        await userEvent.type(screen.getByLabelText(label), 'Typed');
        await userEvent.click(button('More settings'));

        await userEvent.click(button(item));
        const question = await screen.findByRole('dialog', {
          name: 'Drop your changes?',
        });
        expect(screen.queryByText(text)).toBeNull();
        await userEvent.click(
          within(question).getByRole('button', { name: 'Keep editing' }),
        );
        await waitFor(() => expect(question).not.toBeInTheDocument());
        await userEvent.click(button('Integrations'));
        expect(screen.getByLabelText(label)).toHaveValue('Typed');

        await userEvent.click(button('More settings'));
        await userEvent.click(button(item));
        await userEvent.click(
          await screen.findByRole('button', { name: 'Drop changes' }),
        );
        expect(await dialogAfterSettings()).toHaveTextContent(text);
      },
    );
  });

  it('drops a theme that was not applied', async () => {
    const app = await launch();
    await openMore();
    await userEvent.click(button('Appearance'));
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(app.mode()).toBe('dark');
    await userEvent.click(button('More settings'));

    await userEvent.click(button('Clear Data'));

    await dialogAfterSettings();
    expect(app.mode()).toBe('light');
  });
});

describe('cfg.json', () => {
  const openConfig = async () => {
    await launch();
    await openMore();
    await userEvent.click(button('Edit cfg.json'));
    return dialogAfterSettings();
  };
  const field = (dialog: HTMLElement) =>
    within(dialog).getByRole('textbox', { name: /JSON/ });
  const enter = async (dialog: HTMLElement, text: string) => {
    await userEvent.clear(field(dialog));
    await userEvent.click(field(dialog));
    await userEvent.paste(text);
  };
  const saveButton = (dialog: HTMLElement) =>
    within(dialog).getByRole('button', { name: 'Save' });
  const colour = (value: string) =>
    JSON.stringify({ ...player(firstServer), colour: value });

  it('keeps unsaved config text until the author agrees to drop it', async () => {
    const desktop = installDesktop();
    const dialog = await openConfig();
    const text = colour('bright');
    await enter(dialog, text);
    await userEvent.keyboard('{Escape}');
    const question = () =>
      screen.findByRole('dialog', { name: 'Drop your changes?' });
    await userEvent.click(
      within(await question()).getByRole('button', { name: 'Keep editing' }),
    );
    expect(field(dialog)).toHaveValue(text);
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );
    await userEvent.click(
      within(await question()).getByRole('button', { name: 'Drop changes' }),
    );
    await dialogsGone();
    expect(desktop.writes).toBe(0);
  });

  it('shows what the file holds and writes a change once', async () => {
    const desktop = installDesktop();
    const dialog = await openConfig();
    expect(field(dialog)).toHaveValue(
      JSON.stringify(player(firstServer), null, 2) + '\n',
    );

    await enter(dialog, colour('bright'));
    await userEvent.click(saveButton(dialog));

    // The dialog stays open after a save, so that the author can go on.
    expect(await screen.findByText('JSON saved')).toBeInTheDocument();
    expect(desktop.playerConfig['colour']).toBe('bright');
    expect(desktop.writes).toBe(1);
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );
    await dialogsGone();
  });

  it.each([
    {
      what: 'text that is no JSON',
      text: '{\n  "locations": [],\n  "colour":\n}',
      reason: 'Invalid JSON. See line 4.',
    },
    {
      what: 'JSON of another shape',
      text: '7',
      reason: 'The file must hold a list named "locations".',
    },
    {
      what: 'an http address',
      text: JSON.stringify(player('http://new.example.com'), null, 2),
      reason: 'Must start with https:// See line 8.',
    },
  ])('refuses $what and says where', async ({ text, reason }) => {
    const desktop = installDesktop();
    const dialog = await openConfig();
    await enter(dialog, text);
    await waitFor(() => expect(dialog).toHaveTextContent(reason));
    expect(saveButton(dialog)).toBeDisabled();
    expect(desktop.writes).toBe(0);
  });

  it('keeps the text and gives the reason when it was not written', async () => {
    const desktop = installDesktop();
    const write = desktop.writePlayerConfig;
    desktop.writePlayerConfig = async () => {
      throw new Error(
        "Error invoking remote method 'fs:writePlayerConfig': Error: EACCES",
      );
    };
    const dialog = await openConfig();
    await enter(dialog, colour('bright'));
    await userEvent.click(saveButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Not saved. Your text is still here. EACCES',
    );
    expect(screen.queryByText('JSON saved')).toBeNull();
    expect(field(dialog)).toHaveValue(colour('bright'));

    desktop.writePlayerConfig = write;
    await userEvent.click(saveButton(dialog));
    expect(await screen.findByText('JSON saved')).toBeInTheDocument();
    expect(desktop.playerConfig['colour']).toBe('bright');
  });

  it('asks before an address changes', async () => {
    const desktop = installDesktop();
    const dialog = await openConfig();
    const text = JSON.stringify(player(otherServer));
    await enter(dialog, text);
    const askedFor = async () => {
      await userEvent.click(saveButton(dialog));
      return screen.findByRole('dialog', { name: 'Use these addresses?' });
    };

    let question = await askedFor();
    expect(question).toHaveTextContent('DEVOPS_API_URL of default (*)');
    expect(question).toHaveTextContent(`New: ${otherServer}`);
    expect(question).toHaveTextContent(`Before: ${firstServer}`);
    await userEvent.click(
      within(question).getByRole('button', { name: 'Cancel' }),
    );
    await waitFor(() => expect(question).not.toBeInTheDocument());
    expect(desktop.writes).toBe(0);
    expect(screen.queryByText('JSON saved')).toBeNull();
    expect(field(dialog)).toHaveValue(text);

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Close' }),
    );
    const drop = await screen.findByRole('dialog', {
      name: 'Drop your changes?',
    });
    await userEvent.click(
      within(drop).getByRole('button', { name: 'Keep editing' }),
    );
    expect(field(dialog)).toHaveValue(text);
    question = await askedFor();
    await userEvent.click(
      within(question).getByRole('button', { name: 'Use addresses' }),
    );
    expect(await screen.findByText('JSON saved')).toBeInTheDocument();
    expect(desktop.playerConfig).toEqual(player(otherServer));

    // The address is the saved one now, so the next save does not ask.
    await userEvent.click(saveButton(dialog));
    await waitFor(() => expect(desktop.writes).toBe(2));
  });

  it('says that the file is being read until its dialog opens', async () => {
    const desktop = installDesktop();
    let answer: (config: Record<string, unknown>) => void = () => undefined;
    desktop.readPlayerConfig = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await launch();
    const pane = await openMore();
    await userEvent.click(button('Edit cfg.json'));

    expect(
      within(pane).getByRole('button', { name: 'Reading cfg.json…' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(within(pane).queryByText('Edit cfg.json')).toBeNull();

    await act(async () => answer(player(firstServer)));
    expect(await dialogAfterSettings()).toHaveTextContent('cmi5 Player Config');
  });

  it('stays in Settings and says so when the file cannot be read', async () => {
    const desktop = installDesktop();
    const read = desktop.readPlayerConfig;
    desktop.readPlayerConfig = async () => {
      throw new Error('No such file');
    };
    await launch();
    const pane = await openMore();
    await userEvent.click(button('Edit cfg.json'));
    expect(await within(pane).findByRole('alert')).toHaveTextContent(
      'cfg.json could not be read',
    );
    expect(button('Edit cfg.json')).toHaveFocus();

    desktop.readPlayerConfig = read;
    await userEvent.click(button('Edit cfg.json'));
    expect(await dialogAfterSettings()).toHaveTextContent('cmi5 Player Config');
  });

  it.each([
    { way: 'Settings was closed', leave: 'Done' },
    { way: 'another section was chosen', leave: 'Appearance' },
  ])('does not open when it was read after $way', async ({ leave }) => {
    const desktop = installDesktop();
    let answer: (config: Record<string, unknown>) => void = () => undefined;
    desktop.readPlayerConfig = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await launch();
    await openMore();
    await userEvent.click(button('Edit cfg.json'));
    await userEvent.click(button(leave));

    await act(async () => answer({}));

    expect(screen.queryByText('cmi5 Player Config')).not.toBeInTheDocument();
  });
});

describe('TLS Certificates', () => {
  const none = 'No custom certificates installed.';
  const failure = async () => {
    throw new Error('EACCES');
  };
  const openCertificates = async () => {
    await launch();
    await openMore();
    await userEvent.click(button('TLS Certificates'));
    return dialogAfterSettings();
  };
  const upload = (dialog: HTMLElement, name: string) =>
    act(async () => {
      const input = dialog.querySelector('input[type="file"]');
      if (!input) throw new Error('There is no field for a file.');
      fireEvent.change(input, {
        target: { files: [{ name, text: async () => 'PEM' }] },
      });
    });

  it('says that the list is being read', async () => {
    const desktop = installDesktop();
    let answer: (certs: CertInfo[]) => void = () => undefined;
    desktop.listCerts = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    const dialog = await openCertificates();
    expect(
      within(dialog).getByRole('progressbar', { name: 'Reading certificates' }),
    ).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(none);

    await act(async () => answer([]));
    expect(dialog).toHaveTextContent(none);
    expect(within(dialog).queryByRole('progressbar')).toBeNull();
  });

  it('says why the list could not be read, and reads it again', async () => {
    const desktop = installDesktop();
    desktop.certs = [certificate('own.pem')];
    const read = desktop.listCerts;
    desktop.listCerts = failure;
    const dialog = await openCertificates();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'This could not be read. EACCES',
    );
    expect(dialog).not.toHaveTextContent(none);

    desktop.listCerts = read;
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Try again' }),
    );
    expect(dialog).toHaveTextContent('own.pem');
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('shows whom a certificate belongs to before it is added', async () => {
    const desktop = installDesktop();
    const dialog = await openCertificates();
    await upload(dialog, 'a.pem');

    const check = within(dialog).getByRole('region', {
      name: 'Trust this certificate?',
    });
    expect(within(check).getByRole('heading')).toHaveFocus();
    expect(check).toHaveTextContent('Belongs toCN=Test authority');
    expect(check).toHaveTextContent('Issued byCN=Root authority');
    expect(check).toHaveTextContent(/Valid until .*2099/);
    expect(check).toHaveTextContent('SHA-256 fingerprintAB:CD');
    await userEvent.click(
      within(check).getByRole('button', { name: 'Cancel' }),
    );
    expect(check).not.toBeInTheDocument();
    expect(button('Upload Certificate')).toHaveFocus();
    expect(desktop.certs).toEqual([]);
    expect(dialog).toHaveTextContent(none);

    await upload(dialog, 'a.pem');
    await userEvent.click(button('Add certificate'));
    expect(
      within(dialog).queryByRole('region', { name: 'Trust this certificate?' }),
    ).toBeNull();
    const row = within(dialog).getByRole('listitem');
    expect(row).toHaveTextContent('CN=Test authority');
    expect(row).toHaveTextContent(/Valid until .*2099 · a\.pem/);
    expect(button('Upload Certificate')).toHaveFocus();
  });

  it('says why a file cannot be added, and offers no way to add it', async () => {
    const desktop = installDesktop();
    desktop.readCert = async () => {
      throw new Error(
        "Error invoking remote method 'userSettingsApi:readCert': Error: Choose a .pem, .crt or .cer file.",
      );
    };
    const dialog = await openCertificates();
    await upload(dialog, 'a.txt');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /^Choose a \.pem, \.crt or \.cer file\.$/,
    );
    expect(within(dialog).queryByText('Add certificate')).toBeNull();
    expect(desktop.certs).toEqual([]);
  });

  it('says that a certificate has expired', async () => {
    const desktop = installDesktop();
    const expired = { ...identity, validTo: '2001-06-15T12:00:00.000Z' };
    desktop.certs = [{ ...certificate('old.pem'), identities: [expired] }];
    expect(await openCertificates()).toHaveTextContent(/Expired on .*2001/);
  });

  it('shows the whole list after a certificate was added', async () => {
    const desktop = installDesktop();
    desktop.certs = [certificate('own.pem')];
    const read = desktop.listCerts;
    desktop.listCerts = failure;
    const dialog = await openCertificates();
    desktop.listCerts = read;
    await upload(dialog, 'new.pem');
    await userEvent.click(button('Add certificate'));
    expect(dialog).toHaveTextContent('own.pem');
    expect(dialog).toHaveTextContent('new.pem');
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('shows no list that could not be read after a removal', async () => {
    const desktop = installDesktop();
    desktop.certs = [certificate('own.pem'), certificate('other.pem')];
    const dialog = await openCertificates();
    desktop.listCerts = failure;
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Delete own.pem' }),
    );
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'This could not be read. EACCES',
    );
    expect(dialog).not.toHaveTextContent('own.pem');
  });
});

describe('signing in and out in Integrations', () => {
  it('signs in at once', async () => {
    const desktop = installDesktop({ signOn: true });
    await launch();
    await openMore();
    await userEvent.click(button('Integrations'));
    desktop.signIn = async () => session;

    await userEvent.click(button('Sign in'));

    expect(screen.getByLabelText('session')).toHaveTextContent('signed in');
  });

  it('signs out at once and keeps the project open', async () => {
    const desktop = installDesktop({ signOn: true, signedIn: true });
    await launch();
    expect(screen.getByLabelText('session')).toHaveTextContent('signed in');
    openProject({ safe: false, what: 'A slide' });
    await openMore();
    await userEvent.click(button('Integrations'));

    await userEvent.click(button('Sign out'));

    expect(screen.getByLabelText('session')).toHaveTextContent('signed out');
    expect(desktop.signedOut).toBe(1);
    expect(screen.getByLabelText('draft')).toHaveTextContent(unsavedText);
  });
});

const typedAccounts = jest.requireActual<{
  holdTypedAccount: (signIn: {
    repoUsername: string;
    repoPassword: string;
  }) => (remoteUrl: string) => void;
  typedAccountFor: (origin: string) => unknown;
}>('../../../../../packages/rapid-cmi5/src/lib/services/git/typedAccounts');
const typedFor = 'https://git.example.com';
const typeAccount = () =>
  typedAccounts.holdTypedAccount({
    repoUsername: 'ada',
    repoPassword: 'typed',
  })(`${typedFor}/course.git`);

describe('Clear Data', () => {
  it.each([
    { state: 'no project is open', risk: undefined },
    { state: 'everything is saved', risk: { safe: true } as const },
  ])('asks without a word on unsaved text when $state', async ({ risk }) => {
    await launch();
    if (risk) openProject(risk);
    await openMore();
    await userEvent.click(button('Clear Data'));

    const dialog = await dialogAfterSettings();
    expect(dialog).toHaveTextContent(clearQuestion);
    expect(dialog).not.toHaveTextContent('unsaved');
  });

  it('says what happens to text that is not saved', async () => {
    await launch();
    openProject({ safe: false, what: 'A slide' });
    await openMore();
    await userEvent.click(button('Clear Data'));

    expect(await dialogAfterSettings()).toHaveTextContent(
      `${clearQuestion} ${unsavedSentence}`,
    );
  });

  it.each([
    { answer: 'Clear Data', holds: false, address: '/' },
    { answer: 'Cancel', holds: true, address: '/course' },
  ])('$answer decides about the data', async ({ answer, holds, address }) => {
    const app = await launch();
    await openMore();
    await userEvent.click(button('Clear Data'));
    const dialog = await dialogAfterSettings();

    typeAccount();
    await userEvent.click(within(dialog).getByRole('button', { name: answer }));

    await dialogsGone();
    expect(app.holdsData()).toBe(holds);
    expect(!!typedAccounts.typedAccountFor(typedFor)).toBe(holds);
    expect(screen.getByLabelText('address')).toHaveTextContent(
      new RegExp(`^${address}$`),
    );
  });
});
