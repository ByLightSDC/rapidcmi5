import '@testing-library/jest-dom';
import { webcrypto } from 'node:crypto';
import { StrictMode } from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { act, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { keycloakUiReducer, OpenSession } from '@rapid-cmi5/keycloak';

jest.mock('keycloak-js', () => ({
  __esModule: true,
  default: jest
    .requireActual<
      typeof import('../../../../test/signInClient')
    >('../../../../test/signInClient')
    .loadSignInClient(),
}));

const encode = (part: object) =>
  Buffer.from(JSON.stringify(part)).toString('base64url');

interface FirstAnswer {
  /** How long the sign-in lasts, in seconds. */
  lifetime: number;
  /** How long the service takes to answer, in milliseconds. */
  delay: number;
  isComplete: boolean;
}

function tokens({ lifetime, isComplete }: Omit<FirstAnswer, 'delay'>) {
  const now = Math.floor(Date.now() / 1000);
  const token = [
    encode({ alg: 'none' }),
    encode({
      name: 'Ann Author',
      nonce: 'nonce',
      iat: now,
      exp: now + lifetime,
    }),
    'signature',
  ].join('.');
  return {
    access_token: token,
    refresh_token: token,
    ...(isComplete && { id_token: token }),
  };
}

let firstAnswer: FirstAnswer;
let renewalAnswer: () => Promise<object>;
let renewals: number;

beforeEach(() => {
  jest.useFakeTimers();
  renewals = 0;
  firstAnswer = { lifetime: 60, delay: 0, isComplete: true };
  renewalAnswer = async () => ({ ok: false, status: 400 });
  Object.defineProperty(window, 'crypto', {
    configurable: true,
    value: webcrypto,
  });
  // The client only sets one header on it.
  Object.defineProperty(window, 'Headers', { configurable: true, value: Map });
  // Unless a case says otherwise, the service refuses every renewal.
  Object.defineProperty(window, 'fetch', {
    configurable: true,
    value: async (_url: string, { body }: { body: URLSearchParams }) => {
      if (body.get('grant_type') !== 'refresh_token') {
        jest.setSystemTime(Date.now() + firstAnswer.delay);
        return { ok: true, json: async () => tokens(firstAnswer) };
      }
      renewals += 1;
      return renewalAnswer();
    },
  });
  localStorage.setItem(
    'kc-callback-state',
    JSON.stringify({
      state: 'state',
      nonce: 'nonce',
      redirectUri: 'http://localhost/',
      expires: Date.now() + 60_000,
    }),
  );
  window.history.replaceState(null, '', '/#code=code&state=state');
});

afterEach(() => {
  jest.useRealTimers();
  localStorage.clear();
});

/** Opens the app for a person who comes back from the sign-in page. */
function returnToApp() {
  const store = configureStore({
    reducer: combineReducers({ keycloakUi: keycloakUiReducer }),
  });
  const { unmount } = render(
    <StrictMode>
      <Provider store={store}>
        <OpenSession
          url="https://sign-in.example.com"
          realm="example"
          clientId="editor"
          renderNotice={({ problem }) => <p>{problem}</p>}
        >
          <p>Editor</p>
        </OpenSession>
      </Provider>
    </StrictMode>,
  );
  return { session: () => store.getState().keycloakUi, unmount };
}

async function openApp() {
  const app = returnToApp();
  await waitFor(() => expect(app.session().isAuthenticated).toBe(true));
  return app;
}

const endSignIn = () => act(() => jest.advanceTimersByTimeAsync(61_000));

it('renews a sign-in at its end while the app is open', async () => {
  const { session } = await openApp();
  await endSignIn();

  expect(renewals).toBe(1);
  expect(session().isAuthenticated).toBe(false);
  expect(screen.getByText('signedOut')).toBeInTheDocument();
});

it('leaves the sign-in alone after the app was closed', async () => {
  const { session, unmount } = await openApp();
  unmount();
  await endSignIn();

  expect(renewals).toBe(0);
  expect(session().isAuthenticated).toBe(true);
});

// The client takes a sign-in for ended when its answer took more than twice its lifetime.
describe.each([
  { lifetime: 1, delay: 2_600 },
  { lifetime: 60, delay: 125_000 },
])(
  'a sign-in of $lifetime s that is answered after $delay ms',
  ({ lifetime, delay }) => {
    const renewed = async () => ({
      ok: true,
      json: async () => tokens({ lifetime: 60, isComplete: true }),
    });

    it('is not renewed when it is incomplete', async () => {
      firstAnswer = { lifetime, delay, isComplete: false };
      renewalAnswer = renewed;
      const { session } = returnToApp();
      expect(await screen.findByText('notSignedIn')).toBeInTheDocument();
      await endSignIn();

      expect(renewals).toBe(0);
      expect(session().isAuthenticated).toBe(false);
      expect(screen.getByText('notSignedIn')).toBeInTheDocument();
    });

    it('is renewed once when it is complete', async () => {
      firstAnswer = { lifetime, delay, isComplete: true };
      renewalAnswer = renewed;
      const { session } = await openApp();

      await waitFor(() => expect(renewals).toBe(1));
      expect(session().isAuthenticated).toBe(true);
      expect(screen.queryByText('notRenewed')).not.toBeInTheDocument();
    });

    it('is tried again when it is complete and the renewal fails', async () => {
      firstAnswer = { lifetime, delay, isComplete: true };
      renewalAnswer = async () => ({ ok: false, status: 500 });
      const { session } = await openApp();
      expect(await screen.findByText('notRenewed')).toBeInTheDocument();

      renewalAnswer = renewed;
      await act(() => jest.advanceTimersByTimeAsync(31_000));
      expect(renewals).toBe(2);
      expect(session().isAuthenticated).toBe(true);
      expect(screen.queryByText('notRenewed')).not.toBeInTheDocument();
    });
  },
);
