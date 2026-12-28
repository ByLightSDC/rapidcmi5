import '@testing-library/jest-dom';
import { webcrypto } from 'node:crypto';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { render, screen, waitFor } from '@testing-library/react';
import type { KeycloakConfig } from 'keycloak-js';
import { Provider } from 'react-redux';
import { keycloakUiReducer } from '@rapid-cmi5/keycloak';
import Auth from './Auth';
import auReducer, { setIsConfigInitialized } from './redux/auReducer';

// The setup of this project replaces the sign-in client. This spec runs the real
// one, which ships only as an ES module, and answers its requests to the service.
jest.mock('keycloak-js', () => {
  const { readFileSync } =
    jest.requireActual<typeof import('node:fs')>('node:fs');
  const { ModuleKind, ScriptTarget, transpileModule } =
    jest.requireActual<typeof import('typescript')>('typescript');
  const { outputText } = transpileModule(
    readFileSync('node_modules/keycloak-js/lib/keycloak.js', 'utf8'),
    {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2022,
      },
    },
  );
  const client: { exports: Partial<typeof import('keycloak-js')> } = {
    exports: {},
  };
  new Function('module', 'exports', outputText)(client, client.exports);
  const Keycloak = client.exports.default;
  if (!Keycloak) throw new Error('The sign-in client did not load.');
  return {
    __esModule: true,
    default: class extends Keycloak {
      constructor(options: KeycloakConfig) {
        super(options);
        // The provider leaves a failed renewal unhandled, which ends a Jest test.
        const renew = this.updateToken;
        this.updateToken = (minValidity) => {
          const renewal = renew(minValidity);
          renewal.catch(() => undefined);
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
  jest.spyOn(console, 'error').mockImplementation((error) => {
    if (String(error).includes('Not implemented: navigation')) {
      attemptsToLeave += 1;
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
  expect(screen.getByText('Lesson')).toBeInTheDocument();
});

it('shows the sign-in error over the lesson when the renewal fails', async () => {
  const renewals = openLesson(500);

  const dialog = await screen.findByRole('dialog', {}, { timeout: 5_000 });
  expect(dialog).toHaveTextContent('Login Error');
  expect(screen.getByText('Lesson')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(renewals).toHaveLength(1);
  expect(attemptsToLeave).toBe(0);
});
