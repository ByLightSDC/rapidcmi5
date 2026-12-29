import { useEffect } from 'react';
import { useNotifications } from '@toolpad/core';

const notice = 'The assistant suggested an edit. Open AI Tools to review it.';

/**
 * Tells the author about an edit that waits in the hidden panel. The app shows
 * one notice at a time, so this one closes by itself and later errors get their
 * turn. Its time stands still while the author is in another window.
 */
export function useWaitingEditNotice(waitingId: string | undefined) {
  const { show, close } = useNotifications();

  useEffect(() => {
    if (waitingId === undefined) return undefined;
    const key = show(notice, {
      key: waitingId,
      severity: 'info',
      autoHideDuration: 8000,
    });
    return () => close(key);
  }, [waitingId, show, close]);
}
