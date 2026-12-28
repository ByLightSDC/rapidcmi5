import {
  auth,
  authError,
  authToken,
  authIdToken,
  isAuthenticated,
  OpenSession,
  setIsLoggingOut,
} from '@rapid-cmi5/keycloak';
import { resetPersistance, useToaster } from '@rapid-cmi5/ui';
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { detectIsElectron } from '../utils/appType';
import { useDispatch, useSelector } from 'react-redux';
import { UserConfigContext } from './UserConfigContext';
import { SignInNoticeBar } from './SignInNoticeBar';
import { Credentials } from '@rapid-cmi5/cmi5-build-common';

import { AppDispatch } from '@rapid-cmi5/react-editor';

export interface AuthProps {
  children?: ReactNode;
}

interface AuthContextType {
  token?: string;
  idToken?: string;
  username?: string;
  roles?: string[];
  isAuthenticated: boolean;
  parsedUserToken?: Record<string, any>;
  login: () => void;
  logout: () => void;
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

  // Electron auth state
  const [electronToken, setElectronToken] = useState<string>();
  const [electronIdToken, setElectronIdToken] = useState<string>();
  const [electronError, setElectronError] = useState<{
    id: string;
    error: string;
  }>();
  const [electronUsername, setElectronUsername] = useState<string>();
  const [electronRoles, setElectronRoles] = useState<string[]>([]);
  const [electronIsAuthenticated, setElectronIsAuthenticated] = useState(false);
  const [electronParsedUserToken, setElectronParsedUserToken] = useState<any>();

  // Identifies the desktop session that a sign-in belongs to. It is empty after
  // a sign-out until the person signs in again, and no earlier answer matches it.
  const electronSession = useRef<object | undefined>({});

  // Web auth state (from Redux/Keycloak)
  const webAppToken = useSelector(authToken);
  const webAppIdToken = useSelector(authIdToken);
  const webAppAuthError = useSelector(authError);
  const webAppAuth = useSelector(auth);

  const webAppIsAuthenticated = useSelector(isAuthenticated);

  // Unified values
  const token = isElectron ? electronToken : webAppToken;
  const idToken = isElectron ? electronIdToken : webAppIdToken;
  const error = isElectron ? electronError : webAppAuthError;
  const username = isElectron ? electronUsername : webAppAuth?.username;
  const roles = isElectron ? electronRoles : webAppAuth?.roles;
  const authenticated = isElectron
    ? electronIsAuthenticated
    : webAppIsAuthenticated;

  const parsedUserToken = isElectron
    ? electronParsedUserToken
    : webAppAuth.parsedUserToken;

  const processTokenResponse = useCallback(
    (tokenResponse: { access_token: string; id_token?: string }) => {
      const accessToken = tokenResponse.access_token;
      const idToken = tokenResponse.id_token;

      setElectronToken(accessToken);
      setElectronIdToken(idToken);
      setElectronError(undefined);
      setElectronIsAuthenticated(true);

      const parsed = parseJwtPayload(accessToken);
      setElectronParsedUserToken(parsed);

      if (parsed) {
        setElectronUsername(
          parsed['name'] || parsed['preferred_username'] || 'Unknown',
        );

        // Extract roles from resource_access using the client ID
        const clientId = ssoConfig?.keycloakClientId;
        if (clientId && parsed['resource_access']?.[clientId]?.roles) {
          setElectronRoles(parsed['resource_access'][clientId].roles);
        } else if (parsed['realm_access']?.roles) {
          setElectronRoles(parsed['realm_access'].roles);
        } else {
          setElectronRoles([]);
        }
      }
    },
    [ssoConfig?.keycloakClientId],
  );

  const clearElectronAuth = useCallback(() => {
    setElectronToken(undefined);
    setElectronIdToken(undefined);
    setElectronError(undefined);
    setElectronUsername(undefined);
    setElectronRoles([]);
    setElectronIsAuthenticated(false);
    setElectronParsedUserToken(undefined);
  }, []);

  // Login for the web app is taken care of through another library
  const signIn = useCallback(
    async (chosen: boolean) => {
      if (isElectron) {
        const session = (electronSession.current ??= {});
        try {
          const tokenResponse = await window.userSettingsApi.loginSSO(
            true,
            chosen,
          );
          if (electronSession.current !== session) return;
          // The person signed out, perhaps in a window that is closed now.
          if (!tokenResponse) return;
          processTokenResponse(tokenResponse);
          toaster({
            message: 'SSO Login Success',
            severity: 'success',
            autoHideDuration: 4,
          });
        } catch (err: any) {
          if (electronSession.current !== session) return;
          setElectronError({ error: err?.message ?? String(err), id: '0' });
          setElectronIsAuthenticated(false);
          toaster({
            message: 'SSO Login Failed',
            severity: 'error',
            autoHideDuration: 8,
          });
        }
      } else {
        throw Error('loginElectron called in non-Electron environment');
      }
    },
    [isElectron, processTokenResponse],
  );

  const login = useCallback(() => signIn(true), [signIn]);

  const logout = useCallback(() => {
    if (isElectron) {
      electronSession.current = undefined;
      clearElectronAuth();
      window.userSettingsApi.logoutSSO();
    } else {
      dispatch(setIsLoggingOut(true));
    }
    dispatch(resetPersistance());
  }, [dispatch, isElectron, clearElectronAuth]);

  // Trigger login when SSO config changes or when SSO is enabled without a valid token.
  // This is only valid for electron applications
  useEffect(() => {
    const attemptLogin = async () => {
      try {
        await signIn(false);
      } catch (err) {
        toaster({
          message: 'Could not login via SSO',
          severity: 'error',
        });
      }
    };

    if (!isElectron || !ssoConfig?.ssoEnabled) return;
    // Who signed out signs in again only by choice.
    if (!electronSession.current) return;

    const needsLogin = () => {
      if (!electronToken) return true;

      try {
        const payload = parseJwtPayload(electronToken);
        if (!payload) return true;
        const expiresInMs = payload.exp * 1000 - Date.now();
        return expiresInMs <= 0;
      } catch {
        return true;
      }
    };

    if (needsLogin()) {
      attemptLogin();
    }
  }, [isElectron, ssoConfig, electronToken, dispatch, signIn]);

  // Auto-refresh before token expiry (uses stored creds, no modal).
  // Only for Electron
  useEffect(() => {
    if (!isElectron || !ssoConfig?.ssoEnabled || !electronToken) return;

    try {
      const payload = parseJwtPayload(electronToken);
      if (!payload) return;

      const expiresInMs = payload.exp * 1000 - Date.now();
      if (expiresInMs <= 0) return;

      const refreshIn = Math.max(expiresInMs - 60_000, 0);
      const session = electronSession.current;
      const timeout = setTimeout(async () => {
        try {
          const tokenResponse = await window.userSettingsApi.loginSSO(true);
          if (electronSession.current !== session || !tokenResponse) return;
          processTokenResponse(tokenResponse);
        } catch (err) {
          if (electronSession.current !== session) return;
          throw Error(`SSO Login Failed ${err}`);
        }
      }, refreshIn);

      return () => clearTimeout(timeout);
    } catch {
      return;
    }
  }, [
    electronToken,
    login,
    isElectron,
    ssoConfig,
    dispatch,
    processTokenResponse,
  ]);

  return (
    <AuthContext.Provider
      value={{
        authError: error,
        login,
        logout,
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

  if (!ssoConfig?.ssoEnabled) {
    return props.children;
  }

  return (
    <OpenSession
      url={ssoConfig.keycloakUrl}
      realm={ssoConfig.keycloakRealm}
      clientId={ssoConfig.keycloakClientId}
      renderNotice={(notice) => <SignInNoticeBar {...notice} />}
    >
      {props.children}
    </OpenSession>
  );
}
