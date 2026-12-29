import { httpStatus } from '../utils/httpStatus';
import { useEffect, useState } from 'react';
import { Alert, Box, CircularProgress, Typography } from '@mui/material';
import ExitToAppIcon from '@mui/icons-material/ExitToApp';
import { cmi5Instance } from '../session/cmi5';
import { sendTerminatedVerb } from '../utils/LmsStatementManager';
import { checkForDevMode } from '../utils/DevMode';
import { logger } from '../debug';
import { ButtonMainUi } from '@rapid-cmi5/ui';
import { statusText, useDeliveryStatus } from '../delivery/deliveryStatus';

/** A tab that closes is gone well within this time. */
const closeWaitMs = 1000;

/**
 * The end is sent only once while the page lives. Only a sending that failed is
 * forgotten, so that the learner can try again.
 */
let ending: Promise<void> | undefined;
let isEndSent = false;

function sendEndOnce(): Promise<void> {
  ending ??= sendTerminatedVerb().then(
    () => {
      isEndSent = true;
    },
    (error: unknown) => {
      ending = undefined;
      throw error;
    },
  );
  return ending;
}

/**
 * ExitSlide is a synthetic final slide always injected by the player.
 * It is never part of the course content — the player adds it automatically.
 *
 * When the user clicks Exit, it:
 * 1. Sends the CMI5 `terminated` verb to the LRS
 * 2. Redirects to the returnURL supplied in the CMI5 launch parameters, or
 *    closes the window and, if it stays open, says that the lesson has ended
 *
 * Once `terminated` is sent, the lesson stays ended on this page, also when the
 * learner leaves this slide and comes back.
 *
 * In dev/test mode it skips the LRS call and just logs.
 */
export default function ExitSlide() {
  const [isExiting, setIsExiting] = useState(!!ending && !isEndSent);
  const [isClosing, setIsClosing] = useState(false);
  const [hasEnded, setHasEnded] = useState(isEndSent);
  const delivery = useDeliveryStatus();
  const { exit: text, isWarning } = statusText[delivery];

  useEffect(() => {
    // The learner may come back while the end is still on its way.
    ending?.then(
      () => setHasEnded(true),
      () => setIsExiting(false),
    );
  }, []);

  useEffect(() => {
    if (!isClosing) return undefined;
    const timer = setTimeout(() => setHasEnded(true), closeWaitMs);
    return () => clearTimeout(timer);
  }, [isClosing]);

  const handleExit = async () => {
    setIsExiting(true);

    // For development, can be removed later -TODO.
    if (checkForDevMode()) {
      const launchParams = cmi5Instance.getLaunchParameters();
      logger.debug(
        'Dev/standalone mode detected. Skipping redirection and sending terminated verb to an LRS. Launch params are:',
        launchParams,
        'lms',
      );
      setIsExiting(false);
      return;
    }

    try {
      await sendEndOnce();
      logger.info('Terminated verb sent successfully', undefined, 'lms');
    } catch (error) {
      logger.error(
        'Error sending terminated verb',
        { status: httpStatus(error) },
        'lms',
      );
      // Don't block the exit even if the LRS call fails
    }

    // Return user to launcher if applicable, or close the popup window.
    const returnURL = cmi5Instance.getLaunchData().returnURL;
    if (returnURL) {
      window.parent.location.href = returnURL;
    } else {
      window.close();
      // A browser keeps a tab open that no script has opened.
      setIsClosing(true);
    }
  };

  return (
    <Box
      data-testid="player-exit-slide"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100%',
        gap: 3,
        padding: 4,
      }}
    >
      {(isClosing || hasEnded) && (
        // It is there before its text, so that a screen reader hears the change.
        <Typography
          role="status"
          component="p"
          variant="h5"
          color="text.primary"
          align="center"
          // While it is empty, it takes no room in the column.
          sx={{ '&:empty': { position: 'absolute' } }}
        >
          {hasEnded && 'This lesson has ended. You can close this tab.'}
        </Typography>
      )}
      {!hasEnded && (
        <Typography variant="h4" color="text.primary" align="center">
          Ready to Leave?
        </Typography>
      )}
      {isWarning ? (
        // The toolbar announces the change, so this text does not do it again.
        <Alert severity="warning" role="presentation" sx={{ maxWidth: 600 }}>
          {text}
        </Alert>
      ) : (
        // The frame says on every page that this is a test.
        delivery !== 'testMode' && (
          <Typography variant="body1" color="text.secondary" align="center">
            {text}
          </Typography>
        )
      )}
      {!hasEnded && (
        <ButtonMainUi
          startIcon={
            isExiting ? (
              <CircularProgress size={18} color="inherit" />
            ) : (
              <ExitToAppIcon />
            )
          }
          sxProps={{ padding: 1 }}
          onClick={handleExit}
          disabled={isExiting}
        >
          {isExiting ? 'Exiting...' : 'Exit Course'}
        </ButtonMainUi>
      )}
    </Box>
  );
}
