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
  initialCommonAppState,
  paginationReducer,
} from '@rapid-cmi5/ui';

//Persist
import webStorage from 'redux-persist/lib/storage';
import {
  createTransform,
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

/**
 * A dialog belongs to the page that opened it. A save runs as soon as its dialog
 * shows, so one from the last page would save without an open project.
 */
const withoutDialog = createTransform<
  typeof initialCommonAppState,
  typeof initialCommonAppState
>(null, (state) => ({ ...state, modal: initialCommonAppState.modal }), {
  whitelist: ['commonApp'],
});

const persistConfig = {
  key: 'rapidCmi5Redux',
  version: CURRENT_STORE_VERSION,
  storage,
  blacklist: [],
  whitelist: ['commonApp', 'pagination'],
  transforms: [withoutDialog],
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
    'slideCursor',
    // A page that was loaded again reads the course from its files.
    'slideFiles',
    'lastSaveFailed',
    'savedAt',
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

const persistedReducer = persistReducer<ReturnType<typeof rootReducer>>(
  persistConfig,
  rootReducer,
);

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
