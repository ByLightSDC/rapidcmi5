import {
  auth,
  authError,
  authRefreshError,
  authToken,
  authIdToken,
  isAuthenticated,
  KeycloakUi,
  setIsLoggingOut,
} from '@rapid-cmi5/keycloak';
import { ModalDialog, resetPersistance, useToaster } from '@rapid-cmi5/ui';
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { detectIsElectron } from '../utils/appType';
import { useDispatch, useSelector } from 'react-redux';
import { UserConfigContext } from './UserConfigContext';
import type { SSOConfig, TokenResponse } from '@rapid-cmi5/cmi5-build-common';

import {
  type AppDispatch,
  forgetTypedAccounts,
} from '@rapid-cmi5/react-editor';
import { reasonOf } from '../settings/settingsChecks';

export interface AuthProps {
  children?: ReactNode;
}

/** Where the desktop sign-in stands. */
export type SignInStatus =
  | 'signed-in'
  | 'signing-in'
  | 'signed-out'
  | 'expired';

export interface AuthContextType {
  token?: string;
  idToken?: string;
  username?: string;
  roles?: string[];
  isAuthenticated: boolean;
  parsedUserToken?: Record<string, any>;
  login: () => Promise<void> | void;
  logout: () => Promise<void> | void;
  signInStatus: SignInStatus;
  authError?: { id?: string | null; error?: string | null };
}

export const AuthContext = createContext<AuthContextType>({
  token: undefined,
  idToken: undefined,
  username: undefined,
  roles: undefined,
  isAuthenticated: false,
  parsedUserToken: undefined,
  authError: undefined,
  signInStatus: 'signed-out',
  login: () => {
    return;
  },
  logout: () => {
    return;
  },
});

function parseJwtPayload(token: string): Record<string, any> | null {
  try {
    return JSON.parse(atob(token.split('.')[1]));
  } catch {
    return null;
  }
}

/** What the app reads from the tokens of a sign-in. */
function describeTokens({
  config,
  tokens,
}: {
  config: SSOConfig;
  tokens: TokenResponse;
}) {
  const parsed = parseJwtPayload(tokens.access_token);
  return {
    token: tokens.access_token,
    idToken: tokens.id_token,
    parsedUserToken: parsed ?? undefined,
    username: parsed
      ? parsed['name'] || parsed['preferred_username'] || 'Unknown'
      : undefined,
    roles:
      parsed?.['resource_access']?.[config.keycloakClientId]?.roles ??
      parsed?.['realm_access']?.roles ??
      [],
    expiresAt:
      typeof parsed?.['exp'] === 'number' ? parsed['exp'] * 1000 : undefined,
  };
}

/*
  This context exists to bridge the gap between the web applications auth and the
  electron (Desktop) auth flow.
  This should be focused on SSO and not something such as git interactions.
*/
export default function Auth(props: AuthProps) {
  const isElectron = detectIsElectron();
  const dispatch: AppDispatch = useDispatch();

  const { ssoConfig } = useContext(UserConfigContext);
  const toaster = useToaster();

  // The desktop sign-in, with the settings that it was made with.
  const [session, setSession] = useState<{
    config: SSOConfig;
    tokens: TokenResponse;
  }>();
  const [isExpired, setIsExpired] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [electronError, setElectronError] = useState<{
    id: string;
    error: string;
  }>();
  // Counts what the author and the app ask for, so that a late answer to an
  // earlier request changes nothing.
  const request = useRef(0);

  // This is decided while rendering. An effect would come after the clients
  // below had been given the old sign-in together with the new addresses.
  const desktop = useMemo(
    () => (session?.config === ssoConfig ? describeTokens(session) : undefined),
    [session, ssoConfig],
  );

  // Web auth state (from Redux/Keycloak)
  const webAppToken = useSelector(authToken);
  const webAppIdToken = useSelector(authIdToken);
  const webAppAuthError = useSelector(authError);
  const webAppAuth = useSelector(auth);

  const webAppIsAuthenticated = useSelector(isAuthenticated);

  // Unified values
  const token = isElectron ? desktop?.token : webAppToken;
  const idToken = isElectron ? desktop?.idToken : webAppIdToken;
  const error = isElectron ? electronError : webAppAuthError;
  const username = isElectron ? desktop?.username : webAppAuth?.username;
  const roles = isElectron ? desktop?.roles : webAppAuth?.roles;
  const authenticated = isElectron ? !!desktop : webAppIsAuthenticated;

  const parsedUserToken = isElectron
    ? desktop?.parsedUserToken
    : webAppAuth.parsedUserToken;

  /**
   * Signs in on the desktop. The app also does this by itself, and then nothing
   * happens for an author who has signed out.
   */
  const signIn = useCallback(
    async (byItself: boolean) => {
      const current = ++request.current;
      setIsSigningIn(true);
      try {
        const tokens = await window.userSettingsApi.loginSSO(byItself);
        // Without an answer nothing changes, as after a cancelled sign-in.
        if (current !== request.current || !tokens) return;
        setSession({ config: ssoConfig, tokens });
        setIsExpired(false);
        setElectronError(undefined);
        toaster({
          message: 'SSO Login Success',
          severity: 'success',
          autoHideDuration: 4,
        });
      } catch (error) {
        if (current !== request.current) return;
        setElectronError({ error: reasonOf(error), id: '0' });
        toaster({
          message: 'SSO Login Failed',
          severity: 'error',
          autoHideDuration: 8,
        });
      } finally {
        if (current === request.current) setIsSigningIn(false);
      }
    },
    [ssoConfig, toaster],
  );

  // Login for the web app is taken care of through another library
  const login = useCallback(async () => {
    if (!isElectron) {
      throw Error('loginElectron called in non-Electron environment');
    }
    await signIn(false);
  }, [isElectron, signIn]);

  const logout = useCallback(async () => {
    forgetTypedAccounts();
    if (!isElectron) {
      dispatch(setIsLoggingOut(true));
      dispatch(resetPersistance());
      return;
    }
    request.current += 1;
    setSession(undefined);
    setIsExpired(false);
    setIsSigningIn(false);
    setElectronError(undefined);
    dispatch(resetPersistance());
    try {
      await window.userSettingsApi.logoutSSO();
    } catch (error) {
      console.error('Could not store the sign-out:', error);
      toaster({
        message:
          'You are signed out, but this could not be stored. The app may sign in again when it starts.',
        severity: 'error',
      });
    }
  }, [dispatch, isElectron, toaster]);

  // The app signs in by itself when it starts and after new settings.
  const latestSignIn = useRef(signIn);
  useLayoutEffect(() => {
    latestSignIn.current = signIn;
  }, [signIn]);
  useEffect(() => {
    if (!isElectron) return;
    // An answer for the settings from before is not wanted any more.
    request.current += 1;
    setIsExpired(false);
    setIsSigningIn(false);
    setElectronError(undefined);
    if (ssoConfig.ssoEnabled) latestSignIn.current(true);
  }, [isElectron, ssoConfig]);

  // Renews the desktop sign-in shortly before it ends, without a window.
  const expiresAt = desktop?.expiresAt;
  useEffect(() => {
    if (!isElectron || !expiresAt) return;
    let timer: ReturnType<typeof setTimeout>;
    let isCurrent = true;
    const expire = () => {
      setSession(undefined);
      setIsExpired(true);
    };
    const renew = async () => {
      try {
        const tokens = await window.userSettingsApi.renewSSO();
        if (!isCurrent || !tokens) return;
        setSession(
          (before) =>
            before && { ...before, tokens: { ...before.tokens, ...tokens } },
        );
      } catch (error) {
        console.error('The sign-in could not be renewed:', error);
        if (!isCurrent) return;
        // It stays valid until its own end.
        timer = setTimeout(expire, Math.max(expiresAt - Date.now(), 0));
      }
    };
    timer = setTimeout(renew, Math.max(expiresAt - Date.now() - 60_000, 0));
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [expiresAt, isElectron, session]);

  let signInStatus: SignInStatus = 'signed-out';
  if (authenticated) signInStatus = 'signed-in';
  else if (isSigningIn) signInStatus = 'signing-in';
  else if (isExpired) signInStatus = 'expired';

  return (
    <AuthContext.Provider
      value={{
        authError: error,
        login,
        logout,
        signInStatus,
        token,
        idToken,
        username,
        roles,
        isAuthenticated: authenticated,
        parsedUserToken,
      }}
    >
      {!isElectron ? <WebAuth>{props.children}</WebAuth> : props.children}
    </AuthContext.Provider>
  );
}

function WebAuth(props: AuthProps) {
  const { ssoConfig } = useContext(UserConfigContext);
  const authRefreshErrorSel = useSelector(authRefreshError);
  const authErrorSel = useSelector(authError);
  const hasError = !!(authErrorSel.error || authRefreshErrorSel.error);
  const ssoNotEnabled = !ssoConfig || !ssoConfig.ssoEnabled;

  if (hasError || ssoNotEnabled) {
    return props.children;
  }

  return (
    <KeycloakUi
      url={ssoConfig.keycloakUrl}
      realm={ssoConfig.keycloakRealm}
      clientId={ssoConfig.keycloakClientId}
      scope={ssoConfig.keycloakScope}
      renderError={(message) => (
        <ModalDialog
          dialogProps={{ open: true }}
          message={message}
          title="Login Error"
        />
      )}
    >
      {props.children}
    </KeycloakUi>
  );
}
