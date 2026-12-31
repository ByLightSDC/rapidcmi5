import { combineReducers } from 'redux';
import { configureStore } from '@reduxjs/toolkit';

//Internal
import courseBuilderReducer from './courseBuilderReducer';
import repoReducer from './repoManagerReducer';

//Branded, Shared Reducers
import {
  commonAppReducer,
  commonAppTransReducer,
  ctfReducer,
  defaultExport,
  paginationReducer,
} from '@rapid-cmi5/ui';

//Persist
import webStorage from 'redux-persist/lib/storage';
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
import { CURRENT_STORE_VERSION } from './storeMigrations';

const storage = defaultExport(webStorage);

const persistConfig = {
  key: 'rapidCmi5Redux',
  version: CURRENT_STORE_VERSION,
  storage,
  blacklist: [],
  whitelist: ['commonApp', 'pagination'],
};

const courseBuilderPersistConfig = {
  key: 'courseBuilder',
  storage,
  blacklist: [
    'dirtyDisplay',
    'dirtyReason',
    'endedFileChanges',
    'isChangingFiles',
    'openingSlide',
    'runningReads',
    'savingCourse',
    'lastSaveFailed',
  ],
};

const rootReducer = combineReducers({
  commonApp: commonAppReducer,
  commonAppTrans: commonAppTransReducer,
  courseBuilder: persistReducer(
    courseBuilderPersistConfig,
    courseBuilderReducer,
  ),
  pagination: paginationReducer,
  repoManager: repoReducer,
  auCTF: ctfReducer,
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

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
