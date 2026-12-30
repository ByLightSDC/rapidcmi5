import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { useContext } from 'react';
import { Provider } from 'react-redux';
import type { RapidCmi5Opts } from '@rapid-cmi5/react-editor';
import { keycloakUiReducer } from '@rapid-cmi5/keycloak';
import {
  AppNotificationsProvider,
  commonAppReducer,
  commonAppTransReducer,
} from '@rapid-cmi5/ui';
import { AppUiProvider } from './contexts/AppUiContext';
import Auth, { AuthContext } from './contexts/AuthContext';
import UserConfig from './contexts/UserConfigContext';
import { RapidCmi5Wrapper } from './RapidCmi5Wrapper';
import { ShellThemeProvider } from './styles/ShellThemeProvider';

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

// The editor is the other side of the boundary, so the spec reads what it gets.
let mockPassed: RapidCmi5Opts;
jest.mock('@rapid-cmi5/react-editor', () => ({
  ...jest.requireActual(
    '../../../../packages/rapid-cmi5/src/lib/app/useEditorPreferences',
  ),
  forgetTypedAccounts: jest.fn(),
  RapidCmi5: (props: RapidCmi5Opts) => {
    mockPassed = props;
    return null;
  },
}));

const ann = { authorName: 'ann author', authorEmail: 'ann@example.com' };
const typed = { authorName: 'Pen Name', authorEmail: 'pen@example.com' };

/** The desktop process keeps the general Git default and signs people in. */
let stored = { authorName: '', authorEmail: '' };
let person: string;
/** How the desktop process answers a sign-in, a renewal and a sign-out. */
let answerSignIn: () => Promise<{ access_token: string }>;
let answerRenewal: () => Promise<{ access_token: string }>;
let answerSignOut: () => Promise<void>;
/** Whether the desktop process waits for a chosen sign-in after a sign-out. */
let signedOut: boolean;
let session: React.ContextType<typeof AuthContext>;

function Session() {
  session = useContext(AuthContext);
  return null;
}

const encode = (part: object) => btoa(JSON.stringify(part));

/** A token for the person, which the app renews one minute before its end. */
function tokenFor(name: string, lifetime = 3600) {
  const claims = {
    name,
    email: `${name.split(' ')[0]}@example.com`,
    exp: Date.now() / 1000 + lifetime,
  };
  return { access_token: `${encode({})}.${encode(claims)}.` };
}

beforeEach(async () => {
  stored = { authorName: '', authorEmail: '' };
  person = 'Ann Author';
  signedOut = false;
  answerSignIn = async () => tokenFor(person);
  answerRenewal = async () => tokenFor(person);
  answerSignOut = async () => undefined;
  Object.defineProperty(window, 'fsApi', { configurable: true, value: {} });
  Object.defineProperty(window, 'userSettingsApi', {
    configurable: true,
    value: {
      getGitUserConfig: async () => stored,
      setGitUserConfig: async (config: typeof stored) => {
        stored = config;
        return config;
      },
      getGitAccounts: async () => ({
        accounts: [],
        unreadable: [],
        hasUnboundAccount: false,
        keptAfterRestart: true,
      }),
      getSSOConfig: async () => ({ ssoEnabled: true }),
      listCerts: async () => [],
      loginSSO: async (byItself?: boolean) => {
        if (signedOut && byItself) return null;
        signedOut = false;
        return answerSignIn();
      },
      renewSSO: () => answerRenewal(),
      logoutSSO: () => {
        signedOut = true;
        return answerSignOut();
      },
    },
  });
  openWindow();
  await waitFor(() => expectDefaults(ann, ann.authorEmail));
});

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  Reflect.deleteProperty(window, 'userSettingsApi');
});

function openWindow() {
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
          <UserConfig>
            <Auth>
              <Session />
              <AppUiProvider>
                <RapidCmi5Wrapper />
              </AppUiProvider>
            </Auth>
          </UserConfig>
        </AppNotificationsProvider>
      </ShellThemeProvider>
    </Provider>,
  );
}

function expectDefaults(author: typeof stored, apiUser?: string) {
  expect({
    authorName: mockPassed.userAuth?.userName,
    authorEmail: mockPassed.userAuth?.userEmail,
  }).toEqual(author);
  expect(mockPassed.userAuth?.apiUser).toBe(apiUser);
}

async function signOut() {
  // The app signs out at once and does not wait for the desktop process.
  await act(async () => Promise.race([session.logout(), Promise.resolve()]));
  expect(session.isAuthenticated).toBe(false);
}

/** Signs Ann in with a token that is renewed at once, and holds the answer. */
async function startRenewal() {
  let resolve: (token: { access_token: string }) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const held = new Promise<{ access_token: string }>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  const asked = jest.fn(() => held);
  answerRenewal = asked;
  answerSignIn = async () => tokenFor('Ann Author', 60);
  await act(async () => session.login());
  await waitFor(() => expect(asked).toHaveBeenCalled());
  return { resolve, reject };
}

type AuthorField = keyof typeof stored;
const both: AuthorField[] = ['authorName', 'authorEmail'];

/**
 * Creates a project with the author of its form, of which some was typed.
 * Without the typed fields the person asked to keep this author.
 */
const createProject = (author: typeof stored, typedFields?: AuthorField[]) =>
  act(async () =>
    mockPassed.handleOverrideGlobalGitConfig?.(author, undefined, typedFields),
  );

const nobody = { authorName: '', authorEmail: '' };

it('names nobody as the author after a sign-out', async () => {
  await signOut();
  expectDefaults(nobody);
});

it('stays signed out while the service has not ended the session yet', async () => {
  answerSignOut = () => new Promise(() => undefined);
  await signOut();
  expectDefaults(nobody);
});

it('stays signed out in a window that is opened again until Login is chosen', async () => {
  answerSignOut = () => new Promise(() => undefined);
  await signOut();
  cleanup();

  const asked = jest.spyOn(window.userSettingsApi, 'loginSSO');
  openWindow();
  await waitFor(() => expect(asked).toHaveBeenCalled());
  await act(async () => undefined);
  expect(session.isAuthenticated).toBe(false);
  expect(session.authError).toBeUndefined();
  expectDefaults(nobody);

  person = 'Ben Builder';
  await act(async () => session.login());
  expectDefaults(
    { authorName: 'ben builder', authorEmail: 'ben@example.com' },
    'ben@example.com',
  );
});

it.each(['succeeds', 'fails'])(
  'stays signed out when a renewal from before %s',
  async (result) => {
    const renewal = await startRenewal();
    await signOut();

    await act(async () =>
      result === 'succeeds'
        ? renewal.resolve(tokenFor('Ann Author'))
        : renewal.reject(new Error('The service does not answer')),
    );

    expect(session.isAuthenticated).toBe(false);
    expect(session.authError).toBeUndefined();
    expectDefaults(nobody);
  },
);

it('keeps the next person when an earlier renewal is answered', async () => {
  const renewal = await startRenewal();
  await signOut();
  answerSignIn = async () => tokenFor('Ben Builder');
  await act(async () => session.login());

  await act(async () => renewal.resolve(tokenFor('Ann Author')));

  expectDefaults(
    { authorName: 'ben builder', authorEmail: 'ben@example.com' },
    'ben@example.com',
  );
});

it('names the next person who signs in', async () => {
  await signOut();
  person = 'Ben Builder';
  await act(async () => session.login());
  expectDefaults(
    { authorName: 'ben builder', authorEmail: 'ben@example.com' },
    'ben@example.com',
  );
});

it('does not keep the name of the sign-in after a project was created with it', async () => {
  await createProject(ann, []);
  expectDefaults(ann, ann.authorEmail);

  await signOut();
  expectDefaults(nobody);
  expect(stored).toEqual(nobody);
});

it('does not keep the name when the form was filled in before the sign-out', async () => {
  await signOut();
  await createProject(ann, []);
  expectDefaults(nobody);
  expect(stored).toEqual(nobody);
});

it('does not keep an earlier name of the sign-in', async () => {
  // The creation began with the first name and ends after a renewal.
  answerSignIn = async () => tokenFor('Ann Married');
  await act(async () => session.login());
  await createProject(ann, []);
  await signOut();
  expectDefaults(nobody);
  expect(stored).toEqual(nobody);
});

it('keeps an author that was typed for a project', async () => {
  await createProject(typed, both);
  await signOut();
  expectDefaults(typed);
  expect(stored).toEqual(typed);
});

it('keeps a typed value that the sign-in had before', async () => {
  answerSignIn = async () => tokenFor('New Author');
  await act(async () => session.login());
  await signOut();
  const author = { ...typed, authorEmail: ann.authorEmail };
  await createProject(author, both);
  expectDefaults(author);
  expect(stored).toEqual(author);
});

it('keeps only the part of the author that was typed', async () => {
  await createProject({ ...ann, authorName: typed.authorName }, ['authorName']);
  await signOut();
  expectDefaults({ ...nobody, authorName: typed.authorName });
});

it('keeps a typed author that is the same as the sign-in', async () => {
  await createProject(ann, both);
  await signOut();
  expectDefaults(ann);
  expect(stored).toEqual(ann);
});

it('keeps the first typed author when a later project has another one', async () => {
  await createProject(typed, both);
  await createProject(ann, both);
  await signOut();
  expectDefaults(typed);
});

it('keeps the author that a person asked to keep, also over an earlier one', async () => {
  await createProject(typed, both);
  await createProject(ann);
  await signOut();
  expectDefaults(ann);
  expect(stored).toEqual(ann);
});

it('does not keep the name of a person who signed in before the last one', async () => {
  await signOut();
  person = 'Ben Builder';
  await act(async () => session.login());
  await createProject(ann, []);
  await signOut();
  expectDefaults(nobody);
  expect(stored).toEqual(nobody);
});
