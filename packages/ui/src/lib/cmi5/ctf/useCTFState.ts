import type { UnknownAction } from '@reduxjs/toolkit';
import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useStore } from 'react-redux';
import { type CTFActivityState, ctfReducer, ctfSlice } from './ctfReducer';

type ShownActivity = {
  lesson: unknown;
  key: string;
  latest: MutableRefObject<CTFActivityState>;
  show: (state: CTFActivityState) => void;
};

const shownActivities = new Set<ShownActivity>();

/**
 * Keeps the state of a CTF activity while it is on the page.
 * Progress and score are saved by slide and activity id, so activities that
 * repeat an id on a slide of a lesson have one saved entry and act together.
 */
export function useCTFState(activeTab: number | undefined, ctfId: string) {
  // Each lesson on a page has its own store.
  const lesson = useStore();
  const key = `${activeTab}/${ctfId}`;
  const [state, show] = useState(ctfSlice.getInitialState);
  const latest = useRef(state);

  const getCopies = useCallback(
    () =>
      [...shownActivities].filter(
        (activity) => activity.lesson === lesson && activity.key === key,
      ),
    [lesson, key],
  );

  useEffect(() => {
    // An activity that joins takes over the attempt that is already shown.
    const [copy] = getCopies();
    if (copy) show((latest.current = copy.latest.current));

    const activity = { lesson, key, latest, show };
    shownActivities.add(activity);
    return () => {
      shownActivities.delete(activity);
    };
  }, [getCopies, lesson, key]);

  const dispatchToAll = useCallback(
    (action: UnknownAction) =>
      getCopies().forEach((copy) =>
        copy.show(
          (copy.latest.current = ctfReducer(copy.latest.current, action)),
        ),
      ),
    [getCopies],
  );

  return [state, dispatchToAll] as const;
}
