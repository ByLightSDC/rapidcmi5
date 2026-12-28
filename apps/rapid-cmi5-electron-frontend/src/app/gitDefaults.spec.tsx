import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { act, render, waitFor } from '@testing-library/react';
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
let person: string | undefined;
let session: React.ContextType<typeof AuthContext>;

function Session() {
  session = useContext(AuthContext);
  return null;
}

const encode = (part: object) => btoa(JSON.stringify(part));

beforeEach(async () => {
  stored = { authorName: '', authorEmail: '' };
  person = 'Ann Author';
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
      loginSSO: async () => {
        if (!person) throw new Error('Login cancelled');
        const claims = {
          name: person,
          email: `${person.split(' ')[0]}@example.com`,
          exp: Date.now() / 1000 + 3600,
        };
        return { access_token: `${encode({})}.${encode(claims)}.` };
      },
      logoutSSO: async () => undefined,
    },
  });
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
  await waitFor(() => expectDefaults(ann, ann.authorEmail));
});

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  Reflect.deleteProperty(window, 'userSettingsApi');
});

function expectDefaults(author: typeof stored, apiUser?: string) {
  expect({
    authorName: mockPassed.userAuth?.userName,
    authorEmail: mockPassed.userAuth?.userEmail,
  }).toEqual(author);
  expect(mockPassed.userAuth?.apiUser).toBe(apiUser);
}

async function signOut() {
  person = undefined;
  await act(async () => session.logout());
  expect(session.isAuthenticated).toBe(false);
}

const createProject = (author: typeof stored) =>
  act(async () => mockPassed.handleOverrideGlobalGitConfig?.(author));

const nobody = { authorName: '', authorEmail: '' };

it('names nobody as the author after a sign-out', async () => {
  await signOut();
  expectDefaults(nobody);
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
  await createProject(ann);
  expectDefaults(ann, ann.authorEmail);

  await signOut();
  expectDefaults(nobody);
  expect(stored).toEqual(nobody);
});

it('does not keep the name when the form was filled in before the sign-out', async () => {
  await signOut();
  await createProject(ann);
  expectDefaults(nobody);
  expect(stored).toEqual(nobody);
});

it('keeps an author that was typed for a project', async () => {
  await createProject(typed);
  await signOut();
  expectDefaults(typed);
  expect(stored).toEqual(typed);
});

it('keeps only the part of the author that was typed', async () => {
  await createProject({ ...ann, authorName: typed.authorName });
  await signOut();
  expectDefaults({ ...nobody, authorName: typed.authorName });
});

it('keeps the first typed author when a later project has another one', async () => {
  await createProject(typed);
  await createProject(ann);
  await signOut();
  expectDefaults(typed);
});

it('does not keep the name of a person who signed in before the last one', async () => {
  await signOut();
  person = 'Ben Builder';
  await act(async () => session.login());
  await createProject(ann);
  await signOut();
  expectDefaults(nobody);
  expect(stored).toEqual(nobody);
});
