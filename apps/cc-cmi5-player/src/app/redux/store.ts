import { combineReducers } from 'redux';
import { configureStore } from '@reduxjs/toolkit';
import activitySessionReducer from './activitySessionReducer';

//Persist
import storage from 'redux-persist/lib/storage';
import {
  persistReducer,
  persistStore,
  FLUSH,
  REHYDRATE,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
} from 'redux-persist';
import auReducer from './auReducer';
import navigationReducer from './navigationReducer';
import progressNotificationReducer from './progressNotificationReducer';
import { keycloakUiReducer } from '@rapid-cmi5/keycloak';
import { commonAppReducer, ctfReducer } from '@rapid-cmi5/ui';

//Config for persisting redux
//Referenced guide here
//https://blog.logrocket.com/persist-state-redux-persist-redux-toolkit-react/
const persistConfig = {
  key: 'root',
  version: 1,
  storage,
  whitelist: ['commonApp'],
};

const rootReducer = combineReducers({
  au: auReducer,
  auCTF: ctfReducer,
  navigation: navigationReducer,
  progressNotification: progressNotificationReducer,
  commonApp: commonAppReducer,
  activitySession: activitySessionReducer,
  keycloakUi: keycloakUiReducer, //this app does not use keycloak login, but we store authToken here for branded components (TODO decouple)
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

// Nothing reads the persistor, but this call is what saves the whitelisted
// state to local storage and restores it on load.
persistStore(store);
export type RootState = ReturnType<typeof store.getState>;
