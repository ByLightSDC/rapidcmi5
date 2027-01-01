import { useNotifications } from '@toolpad/core';
import { productTokens } from '../../../styles/theme/tokens';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import {
  nextProgressToastSel,
  resultAttemptsSel,
  removeProgressToast,
} from './resultReducer';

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

function showsQuizResult(key: string) {
  return Array.from(document.querySelectorAll('[data-result-actions]')).some(
    (actions) => {
      const card = actions.parentElement;
      if (
        !card ||
        card.closest('[data-result-key]')?.getAttribute('data-result-key') !==
          key
      )
        return false;
      const box = card.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.top < window.innerHeight &&
        box.bottom > 0 &&
        box.left < window.innerWidth &&
        box.right > 0
      );
    },
  );
}

/** Shows the grade of each attempt until the learner goes on. */
export function ResultMessages({ activeTab }: { activeTab: number }) {
  const nextToast = useSelector(nextProgressToastSel);
  const attempts = useSelector(resultAttemptsSel);
  const dispatch = useDispatch();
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
  // A host can close the lesson while the message of a result is open.
  useEffect(
    () => () => {
      if (result.current) close(result.current.key);
    },
    [close],
  );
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
    if (showsQuizResult(activityKey)) {
      result.current = undefined;
      dispatch(removeProgressToast(nextToast.id));
      return;
    }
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
