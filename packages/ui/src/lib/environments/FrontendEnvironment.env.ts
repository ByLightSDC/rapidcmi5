import yn from 'yn';
import { readEnv } from './readEnv';

declare global {
  interface Window {
    _env_?: {
      NX_PUBLIC_AUTH_URL?: string;
      NX_PUBLIC_CLIENT_LOG?: boolean;
      NX_PUBLIC_CMI5_SSO_ENABLED?: boolean;
      NX_PUBLIC_DEVOPS_API_URL?: string;
      NX_PUBLIC_QUIZBANK_API_URL?: string;
      NX_PUBLIC_DEVOPS_GQL_URL?: string;
      NX_PUBLIC_DEVOPS_GQL_SUBSCRIPTIONS_URL?: string;
      NX_PUBLIC_KEYCLOAK_URL?: string;
      NX_PUBLIC_KEYCLOAK_REALM?: string;
      NX_PUBLIC_KEYCLOAK_CLIENT_ID?: string;
      NX_PUBLIC_KEYCLOAK_SCOPE?: string;
      NX_PUBLIC_MSW_MOCK?: boolean;
      NX_PUBLIC_PLAYER_PUBLIC_PATH?: string;
      /**
       * E2E-only. When true, the player ignores restored LRS progress when
       * choosing the resume slide and always starts on slide 0. Progress data
       * itself is still loaded — only the resume-target choice is overridden.
       * Read in `AuUtils.tsx` (buildAuProgress). Leave unset in production.
       */
      NX_PUBLIC_E2E_FORCE_FRESH_LAUNCH?: boolean;
    };
  }
}

// overloaded function which will throw error at runtime if environment variable is not defined
function checkEnv(
  type: string | undefined,
  description: string,
): string | never;
function checkEnv(
  type: boolean | undefined,
  description: string,
): boolean | never;
function checkEnv(env: string | boolean | undefined, description: string) {
  if (env === undefined) {
    console.log(`You must specify ${description}`);
    //TEMP process.exit(1);
  }
  return env;
}

let AUTH_URL =
  window._env_?.NX_PUBLIC_AUTH_URL ||
  readEnv(() => process.env['NX_PUBLIC_AUTH_URL']);
AUTH_URL = checkEnv(AUTH_URL, 'NX_PUBLIC_AUTH_URL');

let CMI5_SSO_ENABLED =
  window._env_?.NX_PUBLIC_CMI5_SSO_ENABLED ||
  yn(
    readEnv(() => process.env['NX_PUBLIC_CMI5_SSO_ENABLED']),
    { default: false },
  );
CMI5_SSO_ENABLED = checkEnv(CMI5_SSO_ENABLED, 'NX_PUBLIC_CMI5_SSO_ENABLED');

// db api settings
let DEVOPS_API_URL =
  window._env_?.NX_PUBLIC_DEVOPS_API_URL ||
  readEnv(() => process.env['NX_PUBLIC_DEVOPS_API_URL']);
DEVOPS_API_URL = checkEnv(DEVOPS_API_URL, 'NX_PUBLIC_DEVOPS_API_URL');

let QUIZBANK_API_URL =
  window._env_?.NX_PUBLIC_QUIZBANK_API_URL ||
  readEnv(() => process.env['NX_PUBLIC_QUIZBANK_API_URL']);
QUIZBANK_API_URL = checkEnv(QUIZBANK_API_URL, 'NX_PUBLIC_QUIZBANK_API_URL');

let CLIENT_LOG =
  window._env_?.NX_PUBLIC_CLIENT_LOG ||
  yn(
    readEnv(() => process.env['NX_PUBLIC_CLIENT_LOG']),
    { default: false },
  );
CLIENT_LOG = checkEnv(CLIENT_LOG, 'NX_PUBLIC_CLIENT_LOG');

// keycloak settings
let KEYCLOAK_URL =
  window._env_?.NX_PUBLIC_KEYCLOAK_URL ||
  readEnv(() => process.env['NX_PUBLIC_KEYCLOAK_URL']);
KEYCLOAK_URL = checkEnv(KEYCLOAK_URL, 'NX_PUBLIC_KEYCLOAK_URL');

let KEYCLOAK_REALM =
  window._env_?.NX_PUBLIC_KEYCLOAK_REALM ||
  readEnv(() => process.env['NX_PUBLIC_KEYCLOAK_REALM']);
KEYCLOAK_REALM = checkEnv(KEYCLOAK_REALM, 'NX_PUBLIC_KEYCLOAK_REALM');

let KEYCLOAK_CLIENT_ID =
  window._env_?.NX_PUBLIC_KEYCLOAK_CLIENT_ID ||
  readEnv(() => process.env['NX_PUBLIC_KEYCLOAK_CLIENT_ID']);
KEYCLOAK_CLIENT_ID = checkEnv(
  KEYCLOAK_CLIENT_ID,
  'NX_PUBLIC_KEYCLOAK_CLIENT_ID',
);

let KEYCLOAK_SCOPE =
  window._env_?.NX_PUBLIC_KEYCLOAK_SCOPE ||
  readEnv(() => process.env['NX_PUBLIC_KEYCLOAK_SCOPE']);
KEYCLOAK_SCOPE = checkEnv(KEYCLOAK_SCOPE, 'NX_PUBLIC_KEYCLOAK_SCOPE');

let DEVOPS_GQL_SUBSCRIPTIONS_URL =
  window._env_?.NX_PUBLIC_DEVOPS_GQL_SUBSCRIPTIONS_URL ||
  readEnv(() => process.env['NX_PUBLIC_DEVOPS_GQL_SUBSCRIPTIONS_URL']);
DEVOPS_GQL_SUBSCRIPTIONS_URL = checkEnv(
  DEVOPS_GQL_SUBSCRIPTIONS_URL,
  'NX_PUBLIC_DEVOPS_GQL_SUBSCRIPTIONS_URL',
);

let DEVOPS_GQL_URL =
  window._env_?.NX_PUBLIC_DEVOPS_GQL_URL ||
  readEnv(() => process.env['NX_PUBLIC_DEVOPS_GQL_URL']);
DEVOPS_GQL_URL = checkEnv(DEVOPS_GQL_URL, 'NX_PUBLIC_DEVOPS_GQL_URL');

let MSW_MOCK =
  window._env_?.NX_PUBLIC_MSW_MOCK ||
  yn(
    readEnv(() => process.env['NX_PUBLIC_MSW_MOCK']),
    { default: false },
  );
MSW_MOCK = checkEnv(MSW_MOCK, 'NX_PUBLIC_MSW_MOCK');

const PLAYER_PUBLIC_PATH =
  window._env_?.NX_PUBLIC_PLAYER_PUBLIC_PATH ||
  readEnv(() => process.env['NX_PUBLIC_PLAYER_PUBLIC_PATH']) ||
  '/course/blocks/name/au/';

//Static
const DEVOPS_API_CMI_VERSION = '/v1/cmi5';
const DEVOPS_API_CONTENT_VERSION = '/v1/content';
const DEVOPS_API_DESIGN_VERSION = '/v1/design';

export const config = {
  AUTH_URL,
  CLIENT_LOG,
  DEVOPS_API_CMI_VERSION,
  DEVOPS_API_CONTENT_VERSION,
  DEVOPS_API_DESIGN_VERSION,
  DEVOPS_API_URL,
  QUIZBANK_API_URL,
  KEYCLOAK_URL,
  KEYCLOAK_REALM,
  KEYCLOAK_CLIENT_ID,
  KEYCLOAK_SCOPE,
  DEVOPS_GQL_SUBSCRIPTIONS_URL,
  DEVOPS_GQL_URL,
  CMI5_SSO_ENABLED,
  MSW_MOCK,
  PLAYER_PUBLIC_PATH,
};
