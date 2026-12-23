import { GitContextProvider } from '../state/session/GitContext';
import {
  RapidCmi5Opts,
  RapidCmi5OptsProvider,
} from '../state/session/RapidCmi5OptsContext';
import { RC5ContextProvider } from '../state/course/RC5Context';
import { ElectronEventsBridge } from './ElectronEventBridge';
import RC5Modals from './RC5Modals';
import Landing from './Landing';
import { HostOptionsProvider } from './HostOptionsContext';
import type { HostOptions } from './hostOptions';
import { Provider } from 'react-redux';
import { persistor, store } from '../state/store/store';
import { PersistGate } from 'redux-persist/integration/react';
import { ApiProviders } from '@rapid-cmi5/ui';
import { detectIsElectron } from '../services/storage/gitFsInstance';

export function RapidCmi5(rapidCmi5Opts: RapidCmi5Opts & Partial<HostOptions>) {
  const isElectron = detectIsElectron();
  return (
    <Provider store={store}>
      <PersistGate loading={null} persistor={persistor}>
        <RapidCmi5OptsProvider opts={rapidCmi5Opts}>
          <ApiProviders
            token={rapidCmi5Opts.userAuth?.token}
            rangeUrl={rapidCmi5Opts.apiUrls?.rangeUrl}
            codeRunnerUrl={rapidCmi5Opts.apiUrls?.codeRunnerUrl}
            quizBankUrl={rapidCmi5Opts.apiUrls?.quizBankUrl}
            isElectron={isElectron}
          >
            <GitContextProvider>
              <RC5ContextProvider>
                <HostOptionsProvider value={rapidCmi5Opts}>
                  <ElectronEventsBridge />
                  <RC5Modals />
                  <Landing />
                </HostOptionsProvider>
              </RC5ContextProvider>
            </GitContextProvider>
          </ApiProviders>
        </RapidCmi5OptsProvider>
      </PersistGate>
    </Provider>
  );
}
