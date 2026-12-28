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

/** A sign-in that ends after a minute. */
function tokens() {
  const now = Math.floor(Date.now() / 1000);
  const token = [
    encode({ alg: 'none' }),
    encode({ name: 'Ann Author', nonce: 'nonce', iat: now, exp: now + 60 }),
    'signature',
  ].join('.');
  return { access_token: token, refresh_token: token, id_token: token };
}

let renewals: number;

beforeEach(() => {
  jest.useFakeTimers();
  renewals = 0;
  Object.defineProperty(window, 'crypto', {
    configurable: true,
    value: webcrypto,
  });
  // The client only sets one header on it.
  Object.defineProperty(window, 'Headers', { configurable: true, value: Map });
  // The service signs the person in once and refuses every renewal.
  Object.defineProperty(window, 'fetch', {
    configurable: true,
    value: async (_url: string, { body }: { body: URLSearchParams }) => {
      if (body.get('grant_type') !== 'refresh_token') {
        return { ok: true, json: async () => tokens() };
      }
      renewals += 1;
      return { ok: false, status: 400 };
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
async function openApp() {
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
  const session = () => store.getState().keycloakUi;
  await waitFor(() => expect(session().isAuthenticated).toBe(true));
  return { session, unmount };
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
