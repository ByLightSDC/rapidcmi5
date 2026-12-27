import { configureStore } from '@reduxjs/toolkit';
import { useSyncExternalStore } from 'react';
import { ctfReducer } from './ctfReducer';

const createCTFStore = () =>
  configureStore({ reducer: ctfReducer, devTools: false });

const stores = new Map<string, ReturnType<typeof createCTFStore>>();

/**
 * Keeps the state of a CTF activity apart from the others on the page.
 * Progress and score are saved by slide and activity id, so activities that
 * repeat an id on a slide have one saved entry and share one state.
 */
export function useCTFState(activeTab: number | undefined, ctfId: string) {
  const key = `${activeTab}/${ctfId}`;
  let store = stores.get(key);
  if (!store) {
    store = createCTFStore();
    stores.set(key, store);
  }
  const state = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  return [state, store.dispatch] as const;
}
