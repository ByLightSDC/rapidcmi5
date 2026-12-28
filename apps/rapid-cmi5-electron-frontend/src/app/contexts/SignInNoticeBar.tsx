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
export function SignInNoticeBar({
  problem,
  serviceMayBeDown,
  signInFailed,
  tryAgain,
  signIn,
}: SignInNotice) {
  const [question, setQuestion] = useState<{ text: string; yes: string }>();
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

  /** Leaves the page at once only when nothing can be lost by it. */
  const askOrSignIn = () => {
    const isUnsaved = hasUnsavedText();
    if (!isUnsaved && !serviceMayBeDown) {
      signIn();
      return;
    }
    setQuestion({
      text: [
        serviceMayBeDown &&
          'The sign-in service may be down. If it is, the editor cannot be opened again until the service is back.',
        isUnsaved &&
          'Text that is not saved is lost when the sign-in page opens.',
      ]
        .filter(Boolean)
        .join(' '),
      yes: isUnsaved ? 'Sign in without saving' : 'Open sign-in page',
    });
  };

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
            <Button color="inherit" size="small" onClick={askOrSignIn}>
              Sign in
            </Button>
          </>
        }
      >
        {messages[problem]}
        {signInFailed &&
          ' The sign-in page could not be opened. The storage of this browser may be full.'}
      </Alert>
      {question && (
        <ModalDialog
          testId="sign-in-question"
          title="Sign in"
          message={question.text}
          buttons={['Cancel', question.yes]}
          dialogProps={{ open: true, onClose: () => setQuestion(undefined) }}
          handleAction={(index) => {
            setQuestion(undefined);
            if (index === 1) signIn();
          }}
        />
      )}
    </>
  );
}
