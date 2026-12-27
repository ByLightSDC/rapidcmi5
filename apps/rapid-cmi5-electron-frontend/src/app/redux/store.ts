import { combineReducers } from 'redux';
import { configureStore } from '@reduxjs/toolkit';

//Persist
import storage from 'redux-persist/lib/storage';
import {
  getStoredState,
  persistReducer,
  persistStore,
  FLUSH,
  REHYDRATE,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
} from 'redux-persist';
import { CURRENT_STORE_VERSION } from './storeMigrations';
import { keycloakUiReducer } from '@rapid-cmi5/keycloak';
import {
  commonAppReducer,
  commonAppTransReducer,
  type ProductPreference,
} from '@rapid-cmi5/ui';
import globalReducer from './globalReducer';

const persistConfig = {
  key: 'rapidCmi5FrontendRedux',
  version: CURRENT_STORE_VERSION,
  storage,
  whitelist: ['commonApp', 'global', 'pagination'],
};

const rootReducer = combineReducers({
  keycloakUi: keycloakUiReducer,
  commonApp: commonAppReducer,
  commonAppTrans: commonAppTransReducer,
  global: globalReducer,
});

const persistedReducer = persistReducer(persistConfig, rootReducer);

export const store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
      },
    }),
});

export const persistor = persistStore(store);

const preferences: ProductPreference[] = ['system', 'light', 'dark'];

/**
 * Writes what is still waiting and then reads the theme preference back from
 * the storage. The library only logs a write that fails, so what the storage
 * holds is the one sure sign that the next launch will find the choice.
 */
export async function storedThemePreference(): Promise<
  ProductPreference | undefined
> {
  await persistor.flush();
  try {
    const state = await getStoredState(persistConfig);
    const shared: unknown =
      state && 'commonApp' in state ? state.commonApp : undefined;
    if (typeof shared !== 'object' || shared === null) return undefined;
    const word = 'themePreference' in shared && shared.themePreference;
    return preferences.find((preference) => preference === word);
  } catch {
    // The next launch cannot read this entry either, so it holds no preference.
    return undefined;
  }
}
