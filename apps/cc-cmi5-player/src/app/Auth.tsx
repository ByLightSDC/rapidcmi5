import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  auConfigInitializedSel,
  setIsDisplayInitialized,
} from './redux/auReducer';
import { config, ModalDialog } from '@rapid-cmi5/ui';
import { authError, authToken, KeycloakUi } from '@rapid-cmi5/keycloak';
import { queryHooksConfig } from '@rapid-cmi5/range-data-access';
import { TeamSignIn } from './components/LaunchScreen';

const signInLimitMs = 15_000;

export default function Auth({ children }: { children?: JSX.Element }) {
  const token = useSelector(authToken);
  const error = useSelector(authError);
  const initialized = useSelector(auConfigInitializedSel);
  const dispatch = useDispatch();
  const [timedOut, setTimedOut] = useState(false);
  // The sign-in client removes the return parameters as it starts.
  const [returning] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).has('state'),
  );
  const team = initialized && config.CMI5_SSO_ENABLED;
  const configured =
    config.KEYCLOAK_URL &&
    config.KEYCLOAK_REALM &&
    config.KEYCLOAK_CLIENT_ID &&
    config.KEYCLOAK_SCOPE;
  const failed =
    timedOut || !configured || (!token && (error.error || error.id));
  const signIn = !team
    ? undefined
    : failed
      ? 'failed'
      : !token
        ? 'pending'
        : undefined;

  useEffect(() => {
    if (signIn !== 'pending') return;
    const timer = setTimeout(() => {
      // A pending navigation can replace this page even after its client
      // unmounts. Leave requests on the return page to finish normally.
      if (!returning) window.stop();
      setTimedOut(true);
    }, signInLimitMs);
    return () => clearTimeout(timer);
  }, [returning, signIn]);

  useEffect(() => {
    if (team && error.error) console.warn('Team sign-in failed', error.error);
  }, [team, error.error]);

  useEffect(() => {
    if (team && !failed && token) {
      queryHooksConfig.headers.Authorization = token;
      dispatch(setIsDisplayInitialized(true));
    }
  }, [team, failed, token, dispatch]);

  // Sign-in starts after the lesson has connected. Keep that session mounted
  // while the sign-in client starts, finishes or reaches its deadline.
  return (
    <TeamSignIn.Provider value={signIn}>
      {children}
      {team && !failed && (
        <KeycloakUi
          url={config.KEYCLOAK_URL}
          realm={config.KEYCLOAK_REALM}
          clientId={config.KEYCLOAK_CLIENT_ID}
          scope={config.KEYCLOAK_SCOPE}
          renderError={() =>
            token && (
              <ModalDialog
                dialogProps={{ open: true }}
                message="Reopen the lesson from your learning platform to sign in again. If this continues, contact your instructor."
                title="We couldn’t renew your sign-in"
              />
            )
          }
        />
      )}
    </TeamSignIn.Provider>
  );
}
