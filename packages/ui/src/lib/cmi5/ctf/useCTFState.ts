import type { UnknownAction } from '@reduxjs/toolkit';
import { useCallback, useEffect, useReducer } from 'react';
import { useStore } from 'react-redux';
import { ctfReducer, ctfSlice } from './ctfReducer';

type ShownActivity = {
  lesson: unknown;
  key: string;
  dispatch: (action: UnknownAction) => void;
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
  const [state, dispatch] = useReducer(ctfReducer, ctfSlice.getInitialState());

  useEffect(() => {
    const activity = { lesson, key, dispatch };
    shownActivities.add(activity);
    return () => {
      shownActivities.delete(activity);
    };
  }, [lesson, key]);

  const dispatchToAll = useCallback(
    (action: UnknownAction) =>
      shownActivities.forEach((activity) => {
        if (activity.lesson === lesson && activity.key === key) {
          activity.dispatch(action);
        }
      }),
    [lesson, key],
  );

  return [state, dispatchToAll] as const;
}
