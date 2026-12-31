import {
  Alert,
  AlertTitle,
  Button,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';
import { createContext, useContext } from 'react';
import { useReadingSettings } from './Menu/ReadingSettings';
import SlowConnectionNotice from './SlowConnectionNotice';

export const TeamSignIn = createContext<'pending' | 'failed' | undefined>(
  undefined,
);

export function LaunchScreen({
  error,
  consoleTab = false,
  connected = false,
}: {
  error?: string;
  consoleTab?: boolean;
  connected?: boolean;
}) {
  useReadingSettings();
  const signIn = useContext(TeamSignIn);
  const signInFailed = !error && signIn === 'failed';
  const failure =
    error || (signInFailed && 'We couldn’t sign you in to the team lab.');
  const advice = consoleTab
    ? signInFailed &&
      'Close this window and open the console again from the lesson.'
    : signInFailed
      ? 'The sign-in service may be unavailable or blocked here. Open the lesson in a new window from your learning platform. If this continues, contact your instructor.'
      : 'Reopen the lesson from your learning platform. If this continues, contact your instructor.';
  const opening = consoleTab ? 'Opening console…' : 'Opening lesson…';

  return (
    <Stack
      alignItems="center"
      justifyContent="center"
      sx={{
        width: '100%',
        p: 3,
        gap: 2,
        bgcolor: 'background.default',
        color: 'text.primary',
        overflow: 'auto',
      }}
    >
      {failure ? (
        <Stack gap={2} alignItems="center" sx={{ maxWidth: 'sm', my: 'auto' }}>
          <Alert severity="error">
            <AlertTitle>{failure}</AlertTitle>
            {advice}
          </Alert>
          <Button variant="contained" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </Stack>
      ) : (
        <>
          <CircularProgress aria-hidden />
          <Typography aria-live="polite">
            {signIn ? 'Signing you in…' : opening}
          </Typography>
          {!signIn && !connected && (
            <SlowConnectionNotice>
              {consoleTab
                ? 'close this window and open the console again from the lesson'
                : 'reopen the lesson from your learning platform'}
            </SlowConnectionNotice>
          )}
        </>
      )}
    </Stack>
  );
}
