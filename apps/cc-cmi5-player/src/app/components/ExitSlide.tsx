import { progressLabel, marks, type SlideEntry } from './frame/ContentsList';
import { httpStatus } from '../utils/httpStatus';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  ListItemButton,
  Stack,
  Typography,
} from '@mui/material';
import {
  ChevronRight,
  Circle,
  ClipboardList,
  LogOut,
  Play,
} from 'lucide-react';
import { cmi5Instance } from '../session/cmi5';
import { sendTerminatedVerb } from '../utils/LmsStatementManager';
import { checkForDevMode } from '../utils/DevMode';
import { hasOpenAnswers } from '../utils/Cmi5Helpers';
import { hasOpenResult } from '../utils/UnitStatements';
import { keepAlive } from '../delivery/keepAlive';
import { notSavedYetNoticeMs } from '../delivery/policy';
import { saveLine } from '../delivery/SaveLine';
import { logger } from '../debug';
import {
  readingLayout,
  controlSizes,
  learnerLayout,
  ToolbarButton,
} from '@rapid-cmi5/ui';
import { statusText, useDeliveryStatus } from '../delivery/deliveryStatus';

/** A tab that closes is gone well within this time. */
const closeWaitMs = 1000;

/**
 * The end is sent only once while the page lives. Only a sending that failed is
 * forgotten, so that the learner can try again.
 */
let ending: Promise<void> | undefined;
let isEndSent = false;

const hasOpenWork = () =>
  saveLine.hasOpenWork() || hasOpenAnswers() || hasOpenResult();

/**
 * The LMS may stop accepting state when it receives the end of the lesson, so open
 * saves go first. A page that closes meanwhile sends the end at once.
 */
function endAfterSaves(): Promise<void> {
  if (cmi5Instance.getLaunchData().launchMode !== 'Normal' || !hasOpenWork())
    return sendTerminatedVerb();
  const deadline = Date.now() + notSavedYetNoticeMs;
  return new Promise((resolve, reject) => {
    let timer: number | undefined;
    const end = (send: () => Promise<void>) => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', endWithPage);
      send().then(resolve, reject);
    };
    const endWithPage = () => end(() => keepAlive(sendTerminatedVerb));
    const check = () => {
      const left = hasOpenWork() ? deadline - Date.now() : 0;
      if (left > 0) timer = window.setTimeout(check, Math.min(100, left));
      else end(sendTerminatedVerb);
    };
    window.addEventListener('pagehide', endWithPage);
    check();
  });
}

function sendEndOnce(): Promise<void> {
  ending ??= endAfterSaves().then(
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

const lessonEnd = 'the end of the lesson';
const itemList = new Intl.ListFormat('en');

function unconfirmed(normal: boolean, progress = saveLine.getState()) {
  return [
    normal &&
      (progress === 'saving' ||
        (statusText[progress].isWarning && progress !== 'unordered')) &&
      'your progress',
    normal && hasOpenAnswers() && 'your answers',
    normal && hasOpenResult() && 'your result',
    ending && !isEndSent && lessonEnd,
  ].filter((item) => typeof item === 'string');
}

function exitWarning(pending: string[]) {
  const choice =
    pending.length === 1 && pending[0] === lessonEnd
      ? 'You can wait or exit now.'
      : 'You can wait, or exit now and risk losing work.';
  return `The LMS has not confirmed ${itemList.format(pending)} yet. ${choice}`;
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
 * In test mode it skips the LRS call.
 */
export default function ExitSlide({
  slides = [],
  onSelect,
  onNavigationChange,
  logo,
  exitRef,
}: {
  slides?: SlideEntry[];
  onSelect?: (index: number) => void;
  onNavigationChange?: (allowed: boolean) => void;
  logo?: ReactNode;
  exitRef?: RefObject<HTMLButtonElement>;
}) {
  const isFinished = (slide: SlideEntry) =>
    slide.result === 'completed' || slide.result === 'passed';
  const resume = slides.findIndex(
    (slide) => !isFinished(slide) && !slide.lockedReason,
  );
  const completed = slides.filter(isFinished).length;
  const [hasEnded, setHasEnded] = useState(
    () =>
      isEndSent &&
      !unconfirmed(cmi5Instance.getLaunchData().launchMode === 'Normal').length,
  );
  const [isExiting, setIsExiting] = useState(!!ending && !hasEnded);
  const [isClosing, setIsClosing] = useState(false);
  const delivery = useDeliveryStatus();
  const { exit: text, isWarning } = statusText[delivery];

  const [returning, setReturning] = useState(!!ending);
  const [warning, setWarning] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const leave = useCallback(() => {
    setIsClosing(true);
    const returnURL = cmi5Instance.getLaunchData().returnURL;
    if (returnURL) window.parent.location.href = returnURL;
    else window.close();
  }, []);

  useEffect(() => {
    if (!isExiting || isClosing || hasEnded) return;
    const deadline = Date.now() + notSavedYetNoticeMs;
    const normal = cmi5Instance.getLaunchData().launchMode === 'Normal';
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let offeredChoice = false;
    const check = () => {
      if (stopped) return;
      clearTimeout(timer);
      const progress = saveLine.getState();
      const pending = unconfirmed(normal, progress);
      const left = deadline - Date.now();
      if (pending.length) {
        const failedProgressOnly =
          normal &&
          pending.length === 1 &&
          (progress === 'notSaved' ||
            progress === 'notLoaded' ||
            progress === 'sessionEnded');
        if (failedProgressOnly || offeredChoice || left <= 0) {
          offeredChoice = true;
          setWarning(
            failedProgressOnly
              ? statusText[progress].exit
              : exitWarning(pending),
          );
        }
        timer = setTimeout(check, left > 0 ? Math.min(100, left) : 100);
        return;
      }
      stopped = true;
      if (offeredChoice) {
        setWarning('');
        setConfirmed(true);
        setIsExiting(false);
      } else if (returning) {
        setHasEnded(isEndSent);
        setIsExiting(false);
      } else leave();
    };
    check();
    ending?.then(check, check);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [isExiting, isClosing, hasEnded, returning, leave]);

  useEffect(() => {
    if (!isClosing || cmi5Instance.getLaunchData().returnURL) return undefined;
    const timer = setTimeout(() => setHasEnded(true), closeWaitMs);
    return () => clearTimeout(timer);
  }, [isClosing]);

  const handleExit = () => {
    if (isClosing || checkForDevMode()) return;
    if (warning || confirmed) return leave();
    setReturning(false);
    setIsExiting(true);
    sendEndOnce().catch((error) => {
      logger.error(
        'Error sending terminated verb',
        { status: httpStatus(error) },
        'lms',
      );
    });
  };

  const busy = isClosing || (isExiting && !warning);
  const canNavigate = !isExiting && !isClosing && !isEndSent;
  useLayoutEffect(() => {
    onNavigationChange?.(canNavigate);
  }, [canNavigate, onNavigationChange]);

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
        boxSizing: 'border-box',
        width: `min(${learnerLayout.summaryWidth}px, calc(100% - 2 * var(--rc-page-pad)))`,
        mx: 'auto',
        py: 2,
      }}
    >
      {hasEnded && logo}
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
        <Stack alignItems="center" gap={1.5}>
          <Box
            sx={{
              display: 'grid',
              placeItems: 'center',
              width: learnerLayout.summaryMark,
              height: learnerLayout.summaryMark,
              bgcolor: 'var(--rc-tint)',
              color: 'var(--rc-link)',
              borderRadius: '50%',
              mb: 1.5,
            }}
          >
            <ClipboardList size={learnerLayout.summaryIcon} aria-hidden />
          </Box>
          <Typography
            component="h1"
            align="center"
            sx={{
              fontFamily: 'var(--rc-heading-font)',
              color: 'var(--rc-heading)',
              fontWeight: 'var(--rc-heading-weight)',
              fontSize: learnerLayout.title,
              letterSpacing: readingLayout.titleTracking,
              lineHeight: learnerLayout.titleLeading,
              [`@media ${learnerLayout.phoneWindow}`]: {
                fontSize: learnerLayout.phone.title,
              },
            }}
          >
            Lesson summary
          </Typography>
          {slides.length > 0 && (
            <Typography color="text.secondary" align="center">
              {completed} of {slides.length} slides complete. Select a slide to
              return to it.
            </Typography>
          )}
        </Stack>
      )}
      {!hasEnded && slides.length > 0 && (
        <Box
          component="ol"
          role="list"
          aria-label="Slide progress"
          sx={{
            width: '100%',
            listStyle: 'none',
            m: 0,
            p: 0,
          }}
        >
          {slides.map((slide, index) => (
            <Box
              component="li"
              key={index}
              sx={{ borderBottom: 1, borderColor: 'divider' }}
            >
              <ListItemButton
                component="button"
                type="button"
                disabled={
                  !onSelect || Boolean(slide.lockedReason) || !canNavigate
                }
                onClick={() => onSelect?.(index)}
                sx={{
                  width: '100%',
                  gap: 1.5,
                  p: 1.5,
                  minHeight: learnerLayout.summaryRow,
                  typography: 'body2',
                  textAlign: 'start',
                }}
              >
                <Box
                  component="span"
                  aria-hidden
                  sx={{
                    display: 'grid',
                    placeItems: 'center',
                    color: isFinished(slide)
                      ? 'success.main'
                      : slide.result === 'failed'
                        ? 'error.main'
                        : 'text.secondary',
                  }}
                >
                  {slide.result && slide.result !== 'viewed' ? (
                    marks[slide.result]
                  ) : (
                    <Circle size={controlSizes.smallIcon} />
                  )}
                </Box>
                <Box
                  component="span"
                  sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}
                >
                  {slide.title}
                </Box>
                <Typography
                  component="span"
                  variant="caption"
                  color={isFinished(slide) ? 'success.main' : 'text.secondary'}
                  sx={{ maxWidth: '40%', overflowWrap: 'anywhere' }}
                >
                  {slide.lockedReason || progressLabel(slide)}
                </Typography>
                <ChevronRight aria-hidden size={controlSizes.smallIcon} />
              </ListItemButton>
            </Box>
          ))}
        </Box>
      )}
      {confirmed && !isClosing && !isWarning ? (
        <Alert
          severity="info"
          role="status"
          sx={{ maxWidth: learnerLayout.summaryWidth }}
        >
          There is nothing left to wait for. You can leave now.
        </Alert>
      ) : warning && !isClosing ? (
        <Alert severity="warning" sx={{ maxWidth: learnerLayout.summaryWidth }}>
          {warning}
        </Alert>
      ) : isWarning ? (
        // The toolbar announces the change, so this text does not do it again.
        <Alert
          severity="warning"
          role="presentation"
          sx={{ maxWidth: learnerLayout.summaryWidth }}
        >
          {text}
        </Alert>
      ) : null}
      {!hasEnded && (
        <Stack
          direction="row"
          flexWrap="wrap"
          useFlexGap
          gap={2}
          justifyContent="center"
          sx={{
            // Wrapped actions would cover the focused row at high zoom.
            position: 'sticky',
            [`@media ${learnerLayout.shortWindow} and ${learnerLayout.smallWindow}`]:
              { position: 'static' },
            bottom: 0,
            bgcolor: 'background.default',
            py: 1,
            width: '100%',
          }}
        >
          {resume >= 0 && onSelect && canNavigate && (
            <ToolbarButton
              variant="contained"
              Icon={Play}
              label="Continue lesson"
              onClick={() => onSelect(resume)}
            />
          )}
          <Button
            ref={exitRef}
            variant="outlined"
            startIcon={
              busy ? (
                <CircularProgress size={controlSizes.icon} color="inherit" />
              ) : (
                <LogOut size={controlSizes.icon} />
              )
            }
            sx={{ minHeight: controlSizes.target }}
            onClick={handleExit}
            disabled={busy}
          >
            {busy ? 'Exiting...' : warning ? 'Exit Anyway' : 'Exit Course'}
          </Button>
        </Stack>
      )}
      {!confirmed &&
        !warning &&
        !isWarning &&
        // The frame says on every page that this is a test.
        delivery !== 'testMode' && (
          <Typography variant="caption" color="text.secondary" align="center">
            {text}
          </Typography>
        )}
    </Box>
  );
}
