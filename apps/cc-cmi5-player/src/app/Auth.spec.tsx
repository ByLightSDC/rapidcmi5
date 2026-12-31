import '@testing-library/jest-dom';
import { webcrypto } from 'node:crypto';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { render, screen, waitFor } from '@testing-library/react';
import type { KeycloakConfig } from 'keycloak-js';
import { Provider } from 'react-redux';
import { keycloakUiReducer } from '@rapid-cmi5/keycloak';
import Auth from './Auth';
import auReducer, { setIsConfigInitialized } from './redux/auReducer';

/** The renewals that the service did not grant. */
const mockFailedRenewals: unknown[] = [];

jest.mock('keycloak-js', () => {
  const Keycloak = jest
    .requireActual<
      typeof import('../../../../test/signInClient')
    >('../../../../test/signInClient')
    .loadSignInClient();
  return {
    __esModule: true,
    default: class extends Keycloak {
      constructor(options: KeycloakConfig) {
        super(options);
        // The provider leaves a failed renewal unhandled, which ends a Jest
        // test, so each case checks the failure that is recorded here.
        const renew = this.updateToken;
        this.updateToken = (minValidity) => {
          const renewal = renew(minValidity);
          renewal.catch((error) => mockFailedRenewals.push(error));
          return renewal;
        };
      }
    },
  };
});
jest.mock('@react-keycloak/web', () =>
  jest.requireActual('@react-keycloak/web'),
);

// The shared UI barrel loads renderers that ship only as ES modules. This spec
// needs the settings of the service and the dialog that shows an error.
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('../../../../packages/ui/src/lib/modals/ModalDialog'),
  config: {
    CMI5_SSO_ENABLED: true,
    KEYCLOAK_URL: 'https://sign-in.example.com',
    KEYCLOAK_REALM: 'example',
    KEYCLOAK_CLIENT_ID: 'player',
    KEYCLOAK_SCOPE: 'openid',
  },
}));

const encode = (part: object) =>
  Buffer.from(JSON.stringify(part)).toString('base64url');

/** A token that ends at once, so that the client renews it right away. */
function shortToken() {
  const now = Math.floor(Date.now() / 1000);
  return [
    encode({ alg: 'none' }),
    encode({ sub: 'learner', nonce: 'nonce', iat: now, exp: now + 1 }),
    '',
  ].join('.');
}

/** Opens a lesson for a learner who comes back from the sign-in page. */
function openLesson(renewalStatus: number) {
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
  const renewals: unknown[] = [];
  Object.defineProperty(window, 'fetch', {
    configurable: true,
    value: async (_url: string, { body }: { body: URLSearchParams }) => {
      if (body.get('grant_type') === 'refresh_token') {
        renewals.push(body);
        return { ok: false, status: renewalStatus };
      }
      const token = shortToken();
      return {
        ok: true,
        json: async () => ({
          access_token: token,
          refresh_token: token,
          id_token: token,
        }),
      };
    },
  });
  const store = configureStore({
    reducer: combineReducers({ au: auReducer, keycloakUi: keycloakUiReducer }),
  });
  store.dispatch(setIsConfigInitialized(true));
  render(
    <Provider store={store}>
      <Auth>
        <p>Lesson</p>
      </Auth>
    </Provider>,
  );
  return renewals;
}

/** The test page cannot leave, so it reports each attempt as an error. */
let attemptsToLeave: number;

beforeEach(() => {
  Object.defineProperty(window, 'crypto', {
    configurable: true,
    value: webcrypto,
  });
  // The client only sets one header on it.
  Object.defineProperty(window, 'Headers', { configurable: true, value: Map });
  attemptsToLeave = 0;
  mockFailedRenewals.length = 0;
  const report = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    if (String(args[0]).includes('Not implemented: navigation')) {
      attemptsToLeave += 1;
    } else {
      report(...args);
    }
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  localStorage.clear();
});

it('goes to the sign-in page when the service refuses to renew the sign-in', async () => {
  openLesson(400);

  await waitFor(() => expect(attemptsToLeave).toBe(1), { timeout: 5_000 });
  expect(mockFailedRenewals).toEqual([
    expect.objectContaining({ response: { ok: false, status: 400 } }),
  ]);
  expect(screen.getByText('Lesson')).toBeInTheDocument();
});

it('shows the sign-in error over the lesson when the renewal fails', async () => {
  const renewals = openLesson(500);

  const dialog = await screen.findByRole('dialog', {}, { timeout: 5_000 });
  expect(dialog).toHaveTextContent('We couldn’t renew your sign-in');
  expect(dialog).toHaveTextContent('Reopen the lesson');
  expect(dialog).not.toHaveTextContent('onInitError');
  expect(screen.getByText('Lesson')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(renewals).toHaveLength(1);
  expect(mockFailedRenewals).toEqual([
    expect.objectContaining({ response: { ok: false, status: 500 } }),
  ]);
  expect(attemptsToLeave).toBe(0);
});
