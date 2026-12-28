import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import Keycloak from 'keycloak-js';
import { useDispatch } from 'react-redux';
import { readAuth } from './read-auth';
import {
  initialState,
  setAuth,
  setAuthIdToken,
  setAuthToken,
  setIsAuthenticated,
} from './reducer';

const retryDelay = 30_000;

/**
 * What is wrong with the sign-in. After `notRenewed` the person stays signed in
 * and the renewal is tried again. The other two last until the next sign-in.
 */
export type SignInProblem = 'notRenewed' | 'signedOut' | 'notSignedIn';

export interface SignInNotice {
  problem: SignInProblem;
  /** The last request failed, so the sign-in page may not open either. */
  serviceMayBeDown: boolean;
  /** The browser could not leave for the sign-in page. */
  signInFailed: boolean;
  /** Asks for a renewal now. */
  tryAgain: () => void;
  /** Leaves the page for the sign-in page. */
  signIn: () => void;
}

export interface OpenSessionProps {
  url: string;
  realm: string;
  clientId: string;
  children?: ReactNode;
  /** Draws what the person can do about a problem, above the children. */
  renderNotice: (notice: SignInNotice) => ReactNode;
}

/**
 * Signs a person in and renews the sign-in around an app that holds work.
 * The children stay mounted and the page is never left without a request of
 * the person, except for the first sign-in.
 */
export function OpenSession(props: OpenSessionProps) {
  const { url, realm, clientId, children, renderNotice } = props;
  const dispatch = useDispatch();
  const [keycloak] = useState(() => new Keycloak({ url, realm, clientId }));
  const [status, setStatus] = useState<'starting' | 'fine' | SignInProblem>(
    'starting',
  );
  const [startFailed, setStartFailed] = useState(false);
  const [signInFailed, setSignInFailed] = useState(false);
  const mounted = useRef(false);

  const takeOver = useCallback(() => {
    dispatch(setAuth(readAuth(keycloak, clientId)));
    dispatch(setAuthToken(keycloak.token));
    dispatch(setAuthIdToken(keycloak.idToken));
    dispatch(setIsAuthenticated(true));
    setSignInFailed(false);
    setStatus('fine');
  }, [clientId, dispatch, keycloak]);

  const signIn = useCallback(async () => {
    setSignInFailed(false);
    try {
      // This ends only with a failure, because the page is left otherwise.
      await keycloak.login();
    } catch {
      setSignInFailed(true);
    }
  }, [keycloak]);

  const renew = useCallback(async () => {
    // The client keeps its own timer, which outlives this component.
    if (!mounted.current) return;
    // The client sends one request at a time and shares its answer.
    const renewed = await keycloak.updateToken(-1).catch(() => false);
    if (!mounted.current) return;
    if (renewed && keycloak.idToken) {
      takeOver();
    } else if (keycloak.refreshToken) {
      setStatus('notRenewed');
    } else {
      // The service refused, so the client has dropped the sign-in.
      dispatch(setAuth(initialState.auth));
      dispatch(setAuthToken(initialState.authToken));
      dispatch(setAuthIdToken(initialState.authIdToken));
      dispatch(setIsAuthenticated(false));
      setStatus('signedOut');
    }
  }, [dispatch, keycloak, takeOver]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // The client starts once, and strict mode runs this effect twice.
    if (keycloak.didInitialize) return;
    const start = async () => {
      // A slow answer can arrive with its sign-in ended, and the client says so
      // before anybody knows whether the answer is complete.
      let isAccepted = false;
      let hasEnded = false;
      keycloak.onTokenExpired = () => {
        if (isAccepted) renew();
        else hasEnded = true;
      };
      try {
        // Without `onLoad` the client does not leave the page by itself later.
        const signedIn = await keycloak.init({
          checkLoginIframe: false,
          pkceMethod: 'S256',
        });
        if (!mounted.current) return;
        if (signedIn && keycloak.idToken) {
          isAccepted = true;
          takeOver();
          if (hasEnded) renew();
          return;
        }
        if (signedIn) {
          // Nobody is signed in with an incomplete answer, so the client must
          // not renew it later.
          keycloak.clearToken();
        } else {
          await signIn();
        }
      } catch (error) {
        // The client throws a plain object only when the service itself refuses.
        setStartFailed(error instanceof Error);
      }
      setStatus('notSignedIn');
    };
    start();
  }, [keycloak, renew, signIn, takeOver]);

  useEffect(() => {
    if (status !== 'notRenewed') return undefined;
    const timer = setInterval(renew, retryDelay);
    window.addEventListener('online', renew);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', renew);
    };
  }, [renew, status]);

  return (
    <>
      {status === 'starting' && (
        // The page is about to be left, so nothing can be started in it.
        <div
          style={{
            backgroundColor: 'rgba(0, 0, 0, 0.20)',
            position: 'fixed',
            inset: 0,
            zIndex: 3000,
          }}
        />
      )}
      {status !== 'starting' &&
        status !== 'fine' &&
        renderNotice({
          problem: status,
          serviceMayBeDown:
            status === 'notRenewed' ||
            (status === 'notSignedIn' && startFailed),
          signInFailed,
          tryAgain: renew,
          signIn,
        })}
      {children}
    </>
  );
}
