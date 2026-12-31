import { useNotifications } from '@toolpad/core';
import { productTokens } from '@rapid-cmi5/ui';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { activeTabSel } from '../redux/navigationReducer';
import {
  nextProgressToastSel,
  resultAttemptsSel,
  removeProgressToast,
} from '../redux/progressNotificationReducer';

function ActivityMessage({ message }: { message: string }) {
  const text = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const notice = text.current?.closest<HTMLElement>('.MuiSnackbar-root');
    const actions = Array.from(
      document.querySelectorAll('[data-result-actions]'),
    );
    if (!notice || !actions.length) return;

    // Keep both quiz actions available as the learner scrolls past the result.
    const position = () => {
      notice.style.marginBottom = '';
      const box = notice.getBoundingClientRect();
      let bottom = box.bottom;
      for (const action of actions) {
        const row = action.getBoundingClientRect();
        if (
          row.top < bottom &&
          row.bottom > bottom - box.height &&
          row.right > box.left &&
          row.left < box.right
        ) {
          bottom = row.top - productTokens.space.small;
        }
      }
      if (bottom < box.bottom) {
        notice.style.marginBottom = `${box.bottom - bottom}px`;
      }
    };
    position();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(position);
    observer.observe(notice);
    actions.forEach((action) => observer.observe(action));
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, []);
  return (
    <span ref={text} style={{ whiteSpace: 'pre-line' }}>
      {message}
    </span>
  );
}

export default function ProgressToaster() {
  const nextToast = useSelector(nextProgressToastSel);
  const attempts = useSelector(resultAttemptsSel);
  const dispatch = useDispatch();
  const activeTab = useSelector(activeTabSel);
  const { close, show } = useNotifications();
  const result = useRef<{
    key: string;
    activityKey: string;
    attempt: number;
    slide: number;
  }>();

  // Starting another activity on this slide leaves the current grade in view.
  useEffect(() => {
    const shown = result.current;
    if (
      shown &&
      (shown.slide !== activeTab ||
        attempts[shown.activityKey] !== shown.attempt)
    ) {
      close(shown.key);
      result.current = undefined;
    }
  }, [activeTab, attempts, close]);
  const displayedToastId = useRef<number | null>(null);

  useEffect(() => {
    if (!nextToast || displayedToastId.current === nextToast.id) return;

    displayedToastId.current = nextToast.id;
    if (result.current) close(result.current.key);
    const {
      activityKey,
      message,
      severity,
      autoHideDuration = 5000,
    } = nextToast.toast;
    result.current = {
      key: `activity-result-${nextToast.id}`,
      activityKey,
      attempt: attempts[activityKey],
      slide: activeTab,
    };
    show(<ActivityMessage message={message} />, {
      key: result.current.key,
      severity,
      autoHideDuration,
    });
    dispatch(removeProgressToast(nextToast.id));
  }, [nextToast, show, dispatch, close, activeTab, attempts]);

  return null;
}
