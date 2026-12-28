import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { NotificationsProvider } from '@toolpad/core';
import {
  checkGitAccount,
  type GitAccount,
  type GitUserConfig,
  type SavedGitAccounts,
  type SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';
import { keycloakUiReducer } from '@rapid-cmi5/keycloak';
import type { HostOptions, RapidCmi5Opts } from '@rapid-cmi5/react-editor';
import { commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
import { AppUiProvider } from '../contexts/AppUiContext';
import Auth from '../contexts/AuthContext';
import UserConfig from '../contexts/UserConfigContext';
import { RapidCmi5Wrapper } from '../RapidCmi5Wrapper';
import UserInfoBox from '../shared/navbar/UserInfoBox';
import { ShellThemeProvider } from '../styles/ShellThemeProvider';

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

// The editor is the other side of the boundary. The spec reads what it gets in
// each render, because one render with a wrong pair would already be too many.
let mockRenders: (RapidCmi5Opts & Partial<HostOptions>)[];
jest.mock('@rapid-cmi5/react-editor', () => ({
  ...jest.requireActual(
    '../../../../../packages/rapid-cmi5/src/lib/services/git/typedAccounts',
  ),
  RapidCmi5: (props: RapidCmi5Opts & Partial<HostOptions>) => {
    mockRenders.push(props);
    return null;
  },
  BrandWordmark: () => null,
}));
const host = () => mockRenders[mockRenders.length - 1];

const typedAccounts = jest.requireActual<{
  holdTypedAccount: (signIn: {
    repoUsername: string;
    repoPassword: string;
  }) => (remoteUrl: string) => void;
  typedAccountFor: (origin: string) => unknown;
  forgetTypedAccounts: () => void;
}>('../../../../../packages/rapid-cmi5/src/lib/services/git/typedAccounts');
const typedFor = 'https://git.example.com';
const typeAccount = (origin = typedFor) =>
  typedAccounts.holdTypedAccount({
    repoUsername: 'ada',
    repoPassword: 'typed',
  })(`${origin}/course.git`);

const authorKey = 'rapidcmi5.gitUser';
const author: GitUserConfig = {
  authorName: 'Ada',
  authorEmail: 'ada@example.com',
};
const account: GitAccount = {
  origin: 'https://git.example.com',
  username: 'ada',
  password: 'made-up',
};
const settings: SSOConfig = {
  ssoEnabled: true,
  keycloakUrl: 'https://sign-in.example.com/auth/',
  redirectUrl: 'https://app.example.com/callback',
  rangeRestApiUrl: 'https://service.example.com',
  quizBankApiUrl: '',
  keycloakRealm: 'realm',
  keycloakClientId: 'client',
  keycloakScope: 'profile',
};

/** A sign-in that ends after the given seconds. */
const signInOf = (name: string, seconds = 3600, email?: string) => ({
  access_token: `x.${btoa(
    JSON.stringify({ name, email, exp: Date.now() / 1000 + seconds }),
  )}.x`,
  refresh_token: 'renew',
  expires_in: seconds,
  refresh_expires_in: seconds,
  token_type: 'Bearer',
  scope: 'profile',
});

/** The desktop side of the bridge. It keeps its data over a new launch. */
function createDesktop() {
  const data = {
    author: null as GitUserConfig | null,
    accounts: [] as GitAccount[],
    hasOld: false,
    keptAfterRestart: true,
    signIn: null as SSOConfig | null,
  };
  const saved = (): SavedGitAccounts => ({
    accounts: [...data.accounts],
    unreadable: [],
    hasUnboundAccount: data.hasOld,
    keptAfterRestart: data.keptAfterRestart,
  });
  const put = (value: GitAccount) => {
    data.accounts = [
      ...data.accounts.filter(({ origin }) => origin !== value.origin),
      value,
    ];
  };
  const api = {
    getGitUserConfig: jest.fn(async () => data.author),
    setGitUserConfig: jest.fn(async (value: GitUserConfig) => {
      data.author = value;
      return value;
    }),
    getGitAccounts: jest.fn(async () => saved()),
    saveGitAccount: jest.fn(async (value: GitAccount) => {
      const checked = checkGitAccount(value);
      if ('problems' in checked) throw new Error('This sign-in is not valid.');
      put(checked.value);
      return saved();
    }),
    bindGitAccount: jest.fn(async (origin: string) => {
      put({ ...account, origin });
      // Without secure storage, the token of an earlier version stays as it is.
      data.hasOld = !data.keptAfterRestart;
      return saved();
    }),
    removeGitAccount: jest.fn(async (origin: string | null) => {
      if (origin === null) data.hasOld = false;
      data.accounts = data.accounts.filter((kept) => kept.origin !== origin);
      return saved();
    }),
    getSSOConfig: jest.fn(async () => data.signIn),
    setSSOConfig: jest.fn<
      ReturnType<Window['userSettingsApi']['setSSOConfig']>,
      [SSOConfig]
    >(async (value) => {
      data.signIn = value;
      return { saved: true };
    }),
    loginSSO: jest.fn<
      ReturnType<Window['userSettingsApi']['loginSSO']>,
      [boolean?]
    >(async () => signInOf('Ada')),
    renewSSO: jest.fn<ReturnType<Window['userSettingsApi']['renewSSO']>, []>(
      async () => signInOf('Ada'),
    ),
    logoutSSO: jest.fn(async () => undefined),
    listCerts: jest.fn(async () => []),
  };
  Object.assign(window, { fsApi: {}, userSettingsApi: api });
  return { data, api };
}

function launch() {
  mockRenders = [];
  const store = configureStore({
    reducer: combineReducers({
      keycloakUi: keycloakUiReducer,
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
    }),
  });
  return render(
    <Provider store={store}>
      <ShellThemeProvider readStored={async () => undefined}>
        <NotificationsProvider>
          <MemoryRouter>
            <UserConfig>
              <Auth>
                <AppUiProvider>
                  <UserInfoBox anchorEl={document.body} onClose={jest.fn()} />
                  <RapidCmi5Wrapper />
                </AppUiProvider>
              </Auth>
            </UserConfig>
          </MemoryRouter>
        </NotificationsProvider>
      </ShellThemeProvider>
    </Provider>,
  );
}

/** Lets the calls that are under way finish. */
const settle = () => act(async () => undefined);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await settle();
};
const field = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(label, { selector: 'input' });
const enter = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });

async function openIntegrations() {
  await settle();
  act(() => host().settings?.open('integrations'));
  await screen.findByRole('heading', { name: 'Integrations' });
}

async function start() {
  const view = launch();
  await openIntegrations();
  return view;
}

const settingsGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const dialogGone = (name: string) =>
  waitFor(() =>
    expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument(),
  );

let log: jest.SpyInstance;

beforeEach(() => {
  localStorage.clear();
  log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }),
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  Reflect.deleteProperty(window, 'fsApi');
  Reflect.deleteProperty(window, 'userSettingsApi');
});

/** Makes the browser refuse to store the author, as a full storage does. */
function refuseAuthor() {
  const setItem = Storage.prototype.setItem;
  return jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === authorKey) throw new Error('The quota has been exceeded.');
    setItem.call(this, key, value);
  });
}

describe('the commit author', () => {
  it('is saved without a token and is there after a reload', async () => {
    const view = await start();
    enter('Author name', ' Ada ');
    enter('Author email', 'ada@example.com');
    expect(host().userAuth?.userName).toBe('');

    await press('Apply settings');

    await settingsGone();
    expect(host().userAuth).toMatchObject({
      userName: 'Ada',
      userEmail: 'ada@example.com',
    });
    view.unmount();
    await start();
    expect(field('Author name')).toHaveValue('Ada');
  });

  it('is not saved by Cancel', async () => {
    await start();
    enter('Author name', 'Ada');
    await press('Cancel');
    await settingsGone();
    expect(localStorage.getItem(authorKey)).toBeNull();
    expect(host().userAuth?.userName).toBe('');
  });

  it('gets the focus at the half that is missing, from any section', async () => {
    await start();
    enter('Author name', 'Ada');
    await press('About');
    await press('Apply settings');

    expect(field('Author email')).toHaveFocus();
    expect(field('Author email')).toBeInvalid();
    expect(field('Author email')).toHaveAccessibleDescription(
      'This field is required.',
    );
    expect(localStorage.getItem(authorKey)).toBeNull();
  });

  it('stays in its fields when the browser cannot store it', async () => {
    await start();
    const storage = refuseAuthor();
    enter('Author name', 'Ada');
    enter('Author email', 'ada@example.com');
    await press('Apply settings');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not saved: Commit author. The quota has been exceeded.',
    );
    expect(field('Author name')).toHaveValue('Ada');
    expect(host().userAuth?.userName).toBe('');

    storage.mockRestore();
    await press('Apply settings');
    await settingsGone();
    expect(host().userAuth?.userName).toBe('Ada');
  });

  describe('of a new or cloned project', () => {
    const other = { authorName: 'Grace', authorEmail: 'grace@example.com' };
    /** Creates a project with this author, of which some fields were typed. */
    const create = (
      filled: GitUserConfig = other,
      typed: (keyof GitUserConfig)[] = ['authorName', 'authorEmail'],
    ) =>
      act(async () =>
        host().handleOverrideGlobalGitConfig?.(filled, undefined, typed),
      );

    it('is saved when none was', async () => {
      launch();
      await settle();
      await create();
      expect(JSON.parse(localStorage.getItem(authorKey) ?? '')).toEqual(other);
    });

    it.each([author, { authorName: '', authorEmail: 'ada@example.com' }])(
      'does not replace the saved one %j',
      async (saved) => {
        localStorage.setItem(authorKey, JSON.stringify(saved));
        launch();
        await settle();
        await create();
        expect(JSON.parse(localStorage.getItem(authorKey) ?? '')).toEqual(
          saved,
        );
      },
    );

    it('is saved when only the name of the sign-in was shown', async () => {
      const { data } = createDesktop();
      data.signIn = settings;
      launch();
      await waitFor(() => expect(host().userAuth?.userName).toBe('ada'));
      await create();
      expect(data.author).toEqual(other);
    });

    it.each([
      [
        'name and mail',
        { authorName: 'ada', authorEmail: 'ada@example.com' },
        [],
        null,
      ],
      [
        'mail',
        { authorName: 'Grace', authorEmail: 'ada@example.com' },
        ['authorName' as const],
        { authorName: 'Grace', authorEmail: '' },
      ],
      [
        'name',
        { authorName: 'ada', authorEmail: 'grace@example.com' },
        ['authorEmail' as const],
        { authorName: '', authorEmail: 'grace@example.com' },
      ],
    ])(
      'is saved without the %s of the sign-in',
      async (_, filled, typed, kept) => {
        const { api, data } = createDesktop();
        data.signIn = settings;
        api.loginSSO.mockResolvedValue(
          signInOf('Ada', 3600, 'Ada@example.com'),
        );
        launch();
        await waitFor(() =>
          expect(host().userAuth).toMatchObject({
            userName: 'ada',
            userEmail: 'ada@example.com',
          }),
        );
        await create(filled, typed);
        expect(data.author).toEqual(kept);
      },
    );

    it('is not saved while the saved one could not be read', async () => {
      const { api } = createDesktop();
      api.getGitUserConfig.mockRejectedValue(new Error('Locked'));
      launch();
      await settle();
      await create();
      expect(api.setGitUserConfig).not.toHaveBeenCalled();
    });

    it('is reported when it cannot be stored', async () => {
      launch();
      await settle();
      refuseAuthor();
      await create();
      expect(
        await screen.findByText(/its author was not saved for the next one/),
      ).toBeInTheDocument();
    });
  });
});

describe('a sign-in that was typed for a Git action', () => {
  const other = 'https://other.example.com';
  const isHeld = (origin = typedFor) => !!typedAccounts.typedAccountFor(origin);
  beforeEach(() => {
    typeAccount();
    typeAccount(other);
  });
  afterEach(() => typedAccounts.forgetTypedAccounts());

  it.each(['web', 'desktop'])(
    'is forgotten on the %s when its server gets a token, and stays so without it',
    async (kind) => {
      if (kind === 'desktop') createDesktop();
      await start();
      await addAccount();
      await dialogGone('Add Git account');
      await press(`Remove token for ${typedFor}`);
      expect(host().userAuth?.gitAccounts).toEqual([]);
      expect(isHeld()).toBe(false);
      expect(isHeld(other)).toBe(true);
    },
  );

  it.each(['web', 'desktop'])(
    'is forgotten on the %s when the token of its server is removed',
    async (kind) => {
      if (kind === 'desktop') createDesktop();
      await start();
      await addAccount();
      await dialogGone('Add Git account');
      typeAccount();
      await press(`Remove token for ${typedFor}`);
      expect(isHeld()).toBe(false);
      expect(isHeld(other)).toBe(true);
    },
  );

  it('is forgotten when an earlier token gets its server', async () => {
    createDesktop().data.hasOld = true;
    await start();
    await press('Choose server');
    enter('Server address', `${typedFor}/team/course.git`);
    await press('Save');
    await dialogGone('Choose server');
    await press(`Remove token for ${typedFor}`);
    expect(isHeld()).toBe(false);
    expect(isHeld(other)).toBe(true);
  });

  it('stays when the token was not stored', async () => {
    createDesktop().api.saveGitAccount.mockRejectedValue(new Error('EACCES'));
    await start();
    await addAccount();
    expect(isHeld()).toBe(true);
  });
});

/** Fills the dialog for a token and saves it. */
async function addAccount({
  origin = 'https://git.example.com/team/course.git',
  username = account.username,
  password = account.password,
} = {}) {
  await press('Add Git account');
  enter('Server address', origin);
  enter('User name', username);
  enter('Token', password);
  await press('Save');
}

describe('a Git account on the web', () => {
  it('is kept for its server in this tab only, and says so', async () => {
    const view = await start();
    expect(screen.getByText('No Git account yet')).toBeInTheDocument();
    await press('Add Git account');
    expect(
      screen.getByRole('dialog', { name: 'Add Git account' }),
    ).toHaveTextContent(/in this tab only and are gone after a reload/);
    await press('Cancel');
    await dialogGone('Add Git account');
    await addAccount();
    await dialogGone('Add Git account');

    expect(
      screen.getByText('A token is saved for https://git.example.com'),
    ).toBeInTheDocument();
    expect(screen.getByText('User name: ada')).toBeInTheDocument();
    expect(host().userAuth?.gitAccounts).toEqual([account]);
    expect(document.body.innerHTML).not.toContain(account.password);
    expect(JSON.stringify({ ...localStorage })).not.toContain(account.password);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(
      account.password,
    );

    view.unmount();
    await start();
    expect(screen.getByText('No Git account yet')).toBeInTheDocument();
    expect(host().userAuth?.gitAccounts).toEqual([]);
  });

  it('is saved by Enter, and once by two presses', async () => {
    const { api } = createDesktop();
    await start();
    await press('Add Git account');
    enter('Server address', account.origin);
    enter('User name', 'ada');
    enter('Token', 'made-up');
    const form = field('Token').form;
    if (!form) throw new Error('The dialog has no form.');
    fireEvent.submit(form);
    fireEvent.submit(form);
    await dialogGone('Add Git account');
    expect(api.saveGitAccount).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Server address', { origin: 'http://git.example.com' }, /https/],
    ['Server address', { origin: 'https://ann@git.example.com' }, /user name/],
    ['User name', { username: '' }, /required/],
    ['Token', { password: '' }, /required/],
  ])('shows a problem at %s: %j', async (label, change, problem) => {
    await start();
    await addAccount(change);
    expect(field(label)).toHaveFocus();
    expect(field(label)).toHaveAccessibleDescription(problem);
    expect(host().userAuth?.gitAccounts).toEqual([]);
  });

  it('is not replaced by adding its server again', async () => {
    await start();
    await addAccount();
    await dialogGone('Add Git account');
    await addAccount({ password: 'newer' });
    expect(field('Server address')).toHaveAccessibleDescription(
      /already saved for https:\/\/git\.example\.com/,
    );
    expect(host().userAuth?.gitAccounts).toEqual([account]);
  });

  it('is replaced without showing the old token', async () => {
    await start();
    await addAccount();
    await dialogGone('Add Git account');
    await press('Replace token for https://git.example.com');
    expect(field('Token')).toHaveValue('');
    expect(field('Token')).toHaveFocus();
    expect(field('User name')).toHaveValue('ada');
    enter('Token', 'newer');
    await press('Save');
    await dialogGone('Replace token');
    expect(host().userAuth?.gitAccounts).toEqual([
      { ...account, password: 'newer' },
    ]);
  });

  it('gives the focus to the next row when it is removed, and then to Add', async () => {
    await start();
    for (const name of ['a', 'b', 'c']) {
      await addAccount({ origin: `https://${name}.example.com` });
      await dialogGone('Add Git account');
    }
    await press('Remove token for https://b.example.com');
    expect(button('Remove token for https://c.example.com')).toHaveFocus();
    await press('Remove token for https://c.example.com');
    expect(button('Remove token for https://a.example.com')).toHaveFocus();
    await press('Remove token for https://a.example.com');
    expect(button('Add Git account')).toHaveFocus();
    expect(
      screen.getByText('The token for https://a.example.com was removed.'),
    ).toBeInTheDocument();
    expect(host().userAuth?.gitAccounts).toEqual([]);
  });
});

describe('a Git account on the desktop', () => {
  it('is there after a restart until it is removed', async () => {
    createDesktop();
    const first = await start();
    expect(
      screen.getByText(/kept encrypted on this computer/),
    ).toBeInTheDocument();
    await addAccount();
    first.unmount();
    const second = await start();
    expect(host().userAuth?.gitAccounts).toEqual([account]);
    await press('Remove token for https://git.example.com');
    expect(host().userAuth?.gitAccounts).toEqual([]);
    second.unmount();
    await start();
    expect(screen.getByText('No Git account yet')).toBeInTheDocument();
  });

  it('says when this computer keeps it for the session only', async () => {
    createDesktop().data.keptAfterRestart = false;
    await start();
    await press('Add Git account');
    expect(
      screen.getByRole('dialog', { name: 'Add Git account' }),
    ).toHaveTextContent(/no secure storage.*for this session only/);
  });

  it('keeps the dialog and its fields when the token is not stored', async () => {
    const { api } = createDesktop();
    api.saveGitAccount.mockRejectedValueOnce(new Error('EACCES'));
    await start();
    await addAccount();
    const dialog = screen.getByRole('dialog', { name: 'Add Git account' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'The token was not saved. EACCES',
    );
    expect(field('Token')).toHaveValue('made-up');
    expect(screen.queryByText(/token is saved for/)).toBeNull();
    expect(host().userAuth?.gitAccounts).toEqual([]);

    await press('Save');
    await dialogGone('Add Git account');
    expect(host().userAuth?.gitAccounts).toEqual([account]);
  });

  it('stays when it could not be removed', async () => {
    const { api, data } = createDesktop();
    data.accounts = [account];
    api.removeGitAccount.mockRejectedValueOnce(new Error('EACCES'));
    await start();
    await press('Remove token for https://git.example.com');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The token was not removed. EACCES',
    );
    expect(host().userAuth?.gitAccounts).toEqual([account]);
  });

  it('of an earlier version is used only after its server is named', async () => {
    const { data } = createDesktop();
    data.hasOld = true;
    await start();
    expect(
      screen.getByText(
        'A saved token has no server yet. Choose the server it belongs to.',
      ),
    ).toBeInTheDocument();
    expect(host().userAuth?.gitAccounts).toEqual([]);

    await press('Choose server');
    enter('Server address', 'https://git.example.com/team/course.git');
    await press('Save');
    await dialogGone('Choose server');
    expect(host().userAuth?.gitAccounts).toEqual([account]);
    expect(screen.queryByText(/has no server yet/)).toBeNull();
  });

  it('of an earlier version says when its server is for the session only', async () => {
    const { data } = createDesktop();
    Object.assign(data, { hasOld: true, keptAfterRestart: false });
    await start();
    const original =
      'A token of an earlier version stays saved without a server. The server you choose for it is used until the app closes.';
    expect(screen.getByText(original)).toBeInTheDocument();
    await press('Choose server');
    const dialog = screen.getByRole('dialog', { name: 'Choose server' });
    expect(dialog).toHaveTextContent(
      /no secure storage, so this server is used until the app closes\. The token stays saved as it is/,
    );
    expect(dialog).not.toHaveTextContent(/are gone/);

    enter('Server address', 'https://git.example.com');
    await press('Save');
    await dialogGone('Choose server');
    expect(
      screen.getByText(
        'The token is used for https://git.example.com until the app closes. It also stays saved without a server.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(original)).toBeInTheDocument();
    expect(
      screen.getByText(
        'A token is used for https://git.example.com until the app closes.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/token is saved for/)).toBeNull();
    expect(screen.getByText(/are gone when the app closes/)).toHaveTextContent(
      'Only the token without a server stays saved.',
    );
  });

  it('is said to last until the app closes when it does', async () => {
    createDesktop().data.keptAfterRestart = false;
    await start();
    await addAccount();
    await dialogGone('Add Git account');
    expect(
      screen.getByText(
        'The token is used for https://git.example.com until the app closes.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/stays saved/)).toBeNull();
  });
});

describe('the desktop sign-in', () => {
  const importFile = async (text: string) => {
    fireEvent.change(screen.getByLabelText('Sign-in settings file'), {
      target: { files: [{ size: text.length, text: async () => text }] },
    });
    await settle();
  };
  const tokenPairs = () =>
    mockRenders.map(({ userAuth, apiUrls }) => ({
      hasToken: !!userAuth?.token,
      rangeUrl: apiUrls?.rangeUrl,
    }));

  it('is available in the desktop app only', async () => {
    await start();
    const part = screen.getByRole('region', { name: 'Desktop sign-in' });
    expect(part).toHaveTextContent('Available in the desktop app');
    expect(within(part).queryByRole('button')).toBeNull();
  });

  it('fills the fields from a file and saves them after the addresses are confirmed', async () => {
    const { api } = createDesktop();
    await start();
    await importFile(JSON.stringify({ ...settings, colour: 'red' }));
    expect(screen.getByText(/The fields are filled in/)).toHaveTextContent(
      'Not used: colour.',
    );
    expect(field('Realm')).toHaveValue('realm');
    expect(api.setSSOConfig).not.toHaveBeenCalled();

    await press('Apply settings');
    const review = screen.getByRole('dialog', { name: 'Use these addresses?' });
    for (const text of [
      settings.keycloakUrl,
      settings.redirectUrl,
      settings.rangeRestApiUrl,
    ]) {
      expect(review).toHaveTextContent(text);
    }
    expect(review).not.toHaveTextContent('Quiz Bank');
    await press('Cancel');
    await dialogGone('Use these addresses?');
    expect(api.setSSOConfig).not.toHaveBeenCalled();
    expect(field('Realm')).toHaveValue('realm');

    await press('Apply settings');
    const confirm = button('Use addresses');
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await settingsGone();
    expect(api.setSSOConfig).toHaveBeenCalledTimes(1);
    expect(api.setSSOConfig).toHaveBeenCalledWith(settings);
  });

  describe('while a file is still being read', () => {
    const chooseSlowFile = (values: Partial<SSOConfig>) => {
      let finish: () => void = () => undefined;
      const read = new Promise<string>((resolve) => {
        finish = () => resolve(JSON.stringify(values));
      });
      fireEvent.change(screen.getByLabelText('Sign-in settings file'), {
        target: { files: [{ size: 1, text: () => read }] },
      });
      return () => act(async () => finish());
    };
    const other = 'https://other.example.com/auth/';

    it('asks again when the file changes what is being confirmed', async () => {
      const { api, data } = createDesktop();
      data.signIn = settings;
      await start();
      const finish = chooseSlowFile({ keycloakUrl: other });
      enter('Range REST API URL', 'https://new.example.com');
      await press('Apply settings');
      expect(
        screen.getByRole('dialog', { name: 'Use these addresses?' }),
      ).not.toHaveTextContent(other);

      await finish();
      await dialogGone('Use these addresses?');
      expect(api.setSSOConfig).not.toHaveBeenCalled();
      expect(field('Keycloak URL')).toHaveValue(other);

      await press('Apply settings');
      expect(
        screen.getByRole('dialog', { name: 'Use these addresses?' }),
      ).toHaveTextContent(other);
      await press('Use addresses');
      await settingsGone();
      expect(data.signIn).toMatchObject({
        keycloakUrl: other,
        rangeRestApiUrl: 'https://new.example.com',
      });
    });

    it('uses only the file that was chosen last', async () => {
      createDesktop().data.signIn = settings;
      await start();
      const finish = chooseSlowFile({ keycloakUrl: other });
      await importFile(JSON.stringify({ keycloakRealm: 'chosen last' }));
      await finish();
      expect(field('Realm')).toHaveValue('chosen last');
      expect(field('Keycloak URL')).toHaveValue(settings.keycloakUrl);
    });

    it('drops the file when the author leaves the section', async () => {
      createDesktop().data.signIn = settings;
      await start();
      const finish = chooseSlowFile({ keycloakUrl: other });
      await press('About');
      await finish();
      await press('Integrations');
      expect(field('Keycloak URL')).toHaveValue(settings.keycloakUrl);
    });
  });

  describe('with one other address', () => {
    const next = 'https://other.example.com/path';
    const before = { ...settings, quizBankApiUrl: 'https://quiz.example.com' };
    const ways = {
      typed: async (label: string) => enter(label, next),
      imported: (_label: string, name: string) =>
        importFile(JSON.stringify({ ...before, [name]: next })),
    };

    it.each([
      ['Keycloak URL', 'keycloakUrl', 'typed'],
      ['Keycloak URL', 'keycloakUrl', 'imported'],
      ['Redirect URL', 'redirectUrl', 'typed'],
      ['Redirect URL', 'redirectUrl', 'imported'],
      ['Range REST API URL', 'rangeRestApiUrl', 'typed'],
      ['Range REST API URL', 'rangeRestApiUrl', 'imported'],
      ['Quiz Bank API URL', 'quizBankApiUrl', 'typed'],
      ['Quiz Bank API URL', 'quizBankApiUrl', 'imported'],
    ] as const)(
      'shows the old and the new %s before it is saved: %s %s',
      async (label, name, way) => {
        const { api, data } = createDesktop();
        data.signIn = before;
        await start();
        await ways[way](label, name);
        await press('Apply settings');

        const review = screen.getByRole('dialog', {
          name: 'Use these addresses?',
        });
        expect(
          within(review)
            .getAllByRole('term')
            .map((term) => term.textContent),
        ).toEqual([label]);
        expect(
          within(review)
            .getAllByRole('definition')
            .map((definition) => definition.textContent),
        ).toEqual([`New: ${next}`, `Before: ${before[name]}`]);
        expect(api.setSSOConfig).not.toHaveBeenCalled();

        await press('Use addresses');
        await settingsGone();
        expect(data.signIn).toEqual({ ...before, [name]: next });
      },
    );
  });

  it('applies to settings from before the Quiz Bank address existed', async () => {
    const { data } = createDesktop();
    const { quizBankApiUrl: _none, ...old } = settings;
    data.signIn = old as SSOConfig;
    await start();
    enter('Realm', 'other');
    await press('Apply settings');
    await settingsGone();
    expect(data.signIn).toEqual({ ...settings, keycloakRealm: 'other' });
  });

  it.each(['stored', 'imported'])(
    'reads null in %s settings as no address',
    async (from) => {
      const { data } = createDesktop();
      const old = { ...settings, quizBankApiUrl: null };
      data.signIn = from === 'stored' ? JSON.parse(JSON.stringify(old)) : null;
      await start();
      if (from === 'imported') await importFile(JSON.stringify(old));
      enter('Realm', 'other');
      await press('Apply settings');
      if (from === 'imported') await press('Use addresses');
      await settingsGone();
      expect(data.signIn).toEqual({ ...settings, keycloakRealm: 'other' });
    },
  );

  it('takes a file without a scope and asks for the profile then', async () => {
    const { data } = createDesktop();
    await start();
    const { keycloakScope: _none, ...file } = settings;
    await importFile(JSON.stringify(file));
    await press('Apply settings');
    await press('Use addresses');
    await settingsGone();
    expect(data.signIn).toEqual({ ...settings, keycloakScope: 'profile' });
  });

  it.each([
    ['no JSON', 'realm=x', /not valid JSON/],
    ['an array', '[]', /one JSON object/],
    ['a wrong type', '{"keycloakRealm":1}', /Realm: Must be text/],
    ['too much text', `"${'a'.repeat(70_000)}"`, /too large/],
  ])('keeps its fields when a file has %s', async (_label, text, problem) => {
    createDesktop().data.signIn = settings;
    await start();
    enter('Realm', 'typed');
    await importFile(text);
    expect(screen.getByRole('alert')).toHaveTextContent(problem);
    expect(field('Realm')).toHaveValue('typed');
    expect(field('Keycloak URL')).toHaveValue(settings.keycloakUrl);
  });

  it('asks for the fields that are missing once SSO is on', async () => {
    const { api } = createDesktop();
    await start();
    fireEvent.click(screen.getByLabelText('Enable SSO'));
    await press('Apply settings');
    expect(field('Keycloak URL')).toHaveFocus();
    expect(field('Redirect URL')).toBeInvalid();
    expect(field('Quiz Bank API URL')).toBeValid();
    expect(api.setSSOConfig).not.toHaveBeenCalled();
  });

  it('keeps an old http address until it is changed', async () => {
    const { api, data } = createDesktop();
    data.signIn = { ...settings, rangeRestApiUrl: 'http://old.example.com' };
    await start();
    enter('Range REST API URL', 'http://new.example.com');
    enter('Realm', 'other');
    await press('Apply settings');
    expect(field('Range REST API URL')).toHaveFocus();
    expect(field('Range REST API URL')).toHaveAccessibleDescription(/https/);
    expect(api.setSSOConfig).not.toHaveBeenCalled();

    enter('Range REST API URL', 'http://old.example.com');
    await press('Apply settings');
    await settingsGone();
    expect(data.signIn).toMatchObject({
      rangeRestApiUrl: 'http://old.example.com',
      keycloakRealm: 'other',
    });
  });

  it('shows the reason of the desktop app at the field', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    api.setSSOConfig.mockResolvedValue({
      saved: false,
      problems: { redirectUrl: 'This address may not be used.' },
    });
    await start();
    enter('Redirect URL', 'https://other.example.com/callback');
    await press('Apply settings');
    await press('Use addresses');
    await dialogGone('Use these addresses?');
    expect(field('Redirect URL')).toHaveAccessibleDescription(
      'This address may not be used.',
    );
    await waitFor(() => expect(field('Redirect URL')).toHaveFocus());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not saved: Desktop sign-in',
    );
    expect(data.signIn).toBe(settings);
  });

  it('names what was saved and what was not', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    api.setSSOConfig.mockRejectedValueOnce(new Error('EACCES'));
    await start();
    enter('Author name', 'Ada');
    enter('Author email', 'ada@example.com');
    enter('Realm', 'other');
    await press('Apply settings');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Saved: Commit author.Not saved: Desktop sign-in. EACCES',
    );
    expect(field('Realm')).toHaveValue('other');

    await press('Apply settings');
    await settingsGone();
    expect(api.setGitUserConfig).toHaveBeenCalledTimes(1);
    expect(data.signIn).toMatchObject({ keycloakRealm: 'other' });
  });

  it('signs in at the start, and Sign out and Sign in act at once', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    await start();
    expect(api.loginSSO).toHaveBeenLastCalledWith(true);
    expect(host().userAuth?.token).toBeDefined();
    const part = screen.getByRole('region', { name: 'Desktop sign-in' });
    expect(part).toHaveTextContent(/Sign in and Sign out act at once/);

    api.loginSSO.mockClear();
    typeAccount();
    expect(typedAccounts.typedAccountFor(typedFor)).toBeDefined();
    await press('Sign out');
    expect(typedAccounts.typedAccountFor(typedFor)).toBeUndefined();
    expect(api.logoutSSO).toHaveBeenCalledTimes(1);
    expect(host().userAuth?.token).toBeUndefined();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: 'Settings' }),
    ).toBeInTheDocument();
    expect(api.loginSSO).not.toHaveBeenCalled();

    await press('Sign in');
    expect(api.loginSSO).toHaveBeenCalledWith(false);
    expect(screen.getByText('Signed in')).toBeInTheDocument();
  });

  it('stays signed out when the desktop app does not sign in by itself', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    api.loginSSO.mockResolvedValue(null);
    await start();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(host().userAuth?.token).toBeUndefined();
    expect(screen.queryByText('SSO Login Failed')).toBeNull();
  });

  it('reports a sign-out that could not be stored', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    api.logoutSSO.mockRejectedValue(new Error('EACCES'));
    await start();
    await press('Sign out');
    expect(host().userAuth?.token).toBeUndefined();
    expect(
      await screen.findByText(/signed out, but this could not be stored/),
    ).toBeInTheDocument();
  });

  it('reports a failed sign-in and changes nothing after a cancelled one', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    api.loginSSO.mockRejectedValueOnce(new Error('invalid_grant'));
    await start();
    expect(screen.getByText(/The sign-in failed/)).toHaveTextContent(
      'invalid_grant',
    );
    api.loginSSO.mockResolvedValueOnce(null);
    await press('Sign in');
    expect(screen.getByText('Signed out')).toBeInTheDocument();
  });

  it('gives new addresses no sign-in from before', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    await start();
    expect(host().userAuth?.token).toBeDefined();
    api.loginSSO.mockResolvedValue(null);
    enter('Range REST API URL', 'https://new.example.com');
    await press('Apply settings');
    await press('Use addresses');
    await settingsGone();

    const pairs = tokenPairs();
    expect(pairs).toContainEqual({
      hasToken: true,
      rangeUrl: settings.rangeRestApiUrl,
    });
    expect(pairs).toContainEqual({
      hasToken: false,
      rangeUrl: 'https://new.example.com',
    });
    expect(pairs).not.toContainEqual({
      hasToken: true,
      rangeUrl: 'https://new.example.com',
    });
  });

  it('drops a sign-in that finishes after the addresses changed', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    let answer: (tokens: ReturnType<typeof signInOf>) => void = () => undefined;
    api.loginSSO.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await start();
    expect(screen.getByText('Signing in…')).toBeInTheDocument();
    api.loginSSO.mockResolvedValue(signInOf('New'));
    enter('Realm', 'other');
    await press('Apply settings');
    await settingsGone();
    await act(async () => answer(signInOf('Late')));
    expect(host().userAuth?.token).toBeDefined();
    expect(host().userAuth?.userName).toBe('new');
  });

  describe('that is about to end', () => {
    beforeEach(() => jest.useFakeTimers());
    // The open menu looks at the focus every 50 ms, so the time passes in one step.
    const pass = (seconds: number) =>
      act(async () => {
        jest.advanceTimersByTime(seconds * 1000);
      });

    it('is renewed without a window', async () => {
      const { api, data } = createDesktop();
      data.signIn = settings;
      api.loginSSO.mockResolvedValue(signInOf('Ada', 300));
      api.renewSSO.mockImplementation(async () => signInOf('Renewed', 300));
      launch();
      // The sign-in is there before the time passes.
      await settle();
      await pass(200);
      expect(api.renewSSO).not.toHaveBeenCalled();
      await pass(50);
      expect(api.renewSSO).toHaveBeenCalledTimes(1);
      expect(host().userAuth?.userName).toBe('renewed');
      expect(api.loginSSO).toHaveBeenCalledTimes(1);
      await pass(250);
      expect(api.renewSSO).toHaveBeenCalledTimes(2);
    });

    it('says that it expired when it cannot be renewed', async () => {
      const { api, data } = createDesktop();
      data.signIn = settings;
      api.loginSSO.mockResolvedValue(signInOf('Ada', 300));
      api.renewSSO.mockRejectedValue(new Error('invalid_grant'));
      launch();
      // The sign-in is there before the time passes.
      await settle();
      await pass(250);
      expect(api.renewSSO).toHaveBeenCalledTimes(1);
      expect(host().userAuth?.token).toBeDefined();
      await pass(60);
      expect(host().userAuth?.token).toBeUndefined();
      expect(api.loginSSO).toHaveBeenCalledTimes(1);

      jest.useRealTimers();
      await openIntegrations();
      expect(
        screen.getByText('Signed out: session expired'),
      ).toBeInTheDocument();
      api.loginSSO.mockResolvedValue(signInOf('Ada'));
      await press('Sign in');
      expect(screen.getByText('Signed in')).toBeInTheDocument();
    });
  });
});

it('shows the other settings when one cannot be read, and reads it again', async () => {
  const { api, data } = createDesktop();
  data.author = author;
  data.signIn = { ...settings, ssoEnabled: false };
  data.accounts = [account];
  api.getGitAccounts.mockRejectedValueOnce(new Error('Locked'));
  await start();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This could not be read. Locked',
  );
  expect(field('Author name')).toHaveValue('Ada');
  expect(field('Realm')).toHaveValue('realm');
  expect(screen.queryByText('No Git account yet')).toBeNull();

  await press('Try again');
  expect(
    screen.getByText('A token is saved for https://git.example.com'),
  ).toBeInTheDocument();
  expect(log).toHaveBeenCalled();
});

describe('the user menu', () => {
  const item = (name: string) =>
    screen.queryByRole('menuitem', { name, hidden: true });

  it('opens Settings at Integrations', async () => {
    createDesktop();
    launch();
    await settle();
    for (const name of ['Git Config', 'SSO Config']) {
      const entry = item(name);
      if (!entry) throw new Error(`The menu has no ${name}.`);
      fireEvent.click(entry);
      expect(
        await screen.findByRole('heading', { name: 'Integrations' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Editing & saving' }),
      ).toBeNull();
      await press('Done');
      await settingsGone();
    }
  });

  it('has no sign-in of the desktop on the web', async () => {
    launch();
    await settle();
    expect(item('Git Config')).toBeInTheDocument();
    expect(item('SSO Config')).toBeNull();
    expect(item('Login')).toBeNull();
  });

  it('signs in and out as Settings does', async () => {
    const { api, data } = createDesktop();
    data.signIn = settings;
    launch();
    await waitFor(() => expect(item('Logout')).toBeInTheDocument());
    fireEvent.click(item('Logout') as HTMLElement);
    await settle();
    expect(api.logoutSSO).toHaveBeenCalledTimes(1);
    fireEvent.click(item('Login') as HTMLElement);
    await settle();
    expect(api.loginSSO).toHaveBeenLastCalledWith(false);
    expect(item('Logout')).toBeInTheDocument();
  });
});
