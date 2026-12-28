import type Keycloak from 'keycloak-js';
import type { tKeycloakUiState } from './reducer';

/** Reads who is signed in from the token that the client holds. */
export function readAuth(
  keycloak: Keycloak,
  clientId: string,
): tKeycloakUiState['auth'] {
  return {
    username:
      keycloak.tokenParsed?.['name'] ||
      (keycloak.tokenParsed?.['preferred_username'] ?? 'Unknown'),
    role: 'Infrastructure',
    roles: keycloak.resourceAccess?.[clientId]?.roles ?? [],
    //tokenParsed contains handy info about user like name
    parsedUserToken: keycloak.tokenParsed,
  };
}
