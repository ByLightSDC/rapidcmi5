import { Typography } from '@mui/material';
import { useNotifications } from '@toolpad/core';
import { useToaster } from '@rapid-cmi5/ui';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  nextProgressToastSel,
  removeProgressToast,
} from '../redux/progressNotificationReducer';

const consoleEventDurationMs = 2200;

export default function ProgressToaster() {
  const nextToast = useSelector(nextProgressToastSel);
  const displayToaster = useToaster();
  const notifications = useNotifications();
  const dispatch = useDispatch();
  const displayedToastId = useRef<number | null>(null);
  const [consoleNotice, setConsoleNotice] = useState<{
    host: HTMLElement;
    passed: boolean;
    id: number;
  } | null>(null);

  useEffect(() => {
    if (!nextToast || displayedToastId.current === nextToast.id) return;
    displayedToastId.current = nextToast.id;
    const { toast, id } = nextToast;

    if (toast.graderScenarioId) {
      const focusedConsole = document.activeElement?.closest<HTMLElement>(
        '[data-console-window]',
      );
      const scenarioId = toast.graderScenarioId;
      // Emitting a fixture result moves focus into the harness drawer.
      const target =
        focusedConsole?.dataset.consoleWindow === scenarioId
          ? focusedConsole
          : Array.from(
              document.querySelectorAll<HTMLElement>('[data-console-preview]'),
            )
              .filter((popup) => popup.dataset.consoleWindow === scenarioId)
              .sort(
                (a, b) => Number(b.style.zIndex) - Number(a.style.zIndex),
              )[0];
      const host = target?.querySelector<HTMLElement>('[data-console-frame]');
      if (host) {
        setConsoleNotice({ host, id, passed: toast.severity === 'success' });
      }
      if (toast.severity === 'success') {
        notifications.show(
          <Typography sx={{ whiteSpace: 'pre-line' }}>
            {toast.message}
          </Typography>,
          { autoHideDuration: 5000 },
        );
      } else {
        displayToaster(toast);
      }
    } else {
      displayToaster(toast);
    }
    dispatch(removeProgressToast(id));
  }, [nextToast, displayToaster, notifications, dispatch]);

  useEffect(() => {
    if (!consoleNotice) return;
    const timeout = window.setTimeout(
      () => setConsoleNotice(null),
      consoleEventDurationMs,
    );
    return () => window.clearTimeout(timeout);
  }, [consoleNotice]);

  return (
    consoleNotice &&
    createPortal(
      <span
        className="console-event-blink"
        style={{ animationDuration: `${consoleEventDurationMs}ms` }}
        data-result={consoleNotice.passed ? 'passed' : 'failed'}
        aria-hidden="true"
      />,
      consoleNotice.host,
      String(consoleNotice.id),
    )
  );
}
