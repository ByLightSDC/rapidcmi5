import { useLayoutEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import type { SignInNotice, SignInProblem } from '@rapid-cmi5/keycloak';
import { hasUnsavedText } from '@rapid-cmi5/react-editor';
import { ModalDialog } from '@rapid-cmi5/ui';

const messages: Record<SignInProblem, string> = {
  notRenewed:
    'Your sign-in could not be renewed. The editor tries again by itself.',
  signedOut:
    'You are signed out. Your work stays open and you can still save it.',
  notSignedIn: 'You are not signed in. You can work without a sign-in.',
};

/** Says above the editor what happened to the sign-in and what can be done. */
export function SignInNoticeBar({ problem, tryAgain, signIn }: SignInNotice) {
  const [asks, setAsks] = useState(false);
  const bar = useRef<HTMLDivElement>(null);

  // The editor sizes its parts from the window, so it has to know what is left.
  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return undefined;
    const page = document.documentElement.style;
    const observer = new ResizeObserver(() =>
      page.setProperty('--host-notice-height', `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      page.removeProperty('--host-notice-height');
    };
  }, []);

  return (
    <>
      <Alert
        ref={bar}
        square
        severity="warning"
        sx={{ flexShrink: 0, alignItems: 'center' }}
        action={
          <>
            {problem === 'notRenewed' && (
              <Button color="inherit" size="small" onClick={tryAgain}>
                Try again
              </Button>
            )}
            <Button
              color="inherit"
              size="small"
              onClick={() => (hasUnsavedText() ? setAsks(true) : signIn())}
            >
              Sign in
            </Button>
          </>
        }
      >
        {messages[problem]}
      </Alert>
      {asks && (
        <ModalDialog
          testId="sign-in-question"
          title="Sign in"
          message="Text that is not saved is lost when the sign-in page opens."
          buttons={['Cancel', 'Sign in without saving']}
          dialogProps={{ open: true, onClose: () => setAsks(false) }}
          handleAction={(index) => {
            setAsks(false);
            if (index === 1) signIn();
          }}
        />
      )}
    </>
  );
}
