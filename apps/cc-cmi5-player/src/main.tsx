import * as ReactDOM from 'react-dom/client';
import { playerBase } from './app/playerBase';
import AppWrapper from './app/AppWrapper';
import { worker } from './mocks/browser';
import { http } from 'msw';
import './assets/fonts/stylesheet.css';
import './styles.css';
import './app/components/player/rc5-styles.css';
import { debugLog } from './app/debug';
import { config } from '@rapid-cmi5/ui';
import { setRangeGraphQLConfig } from '@rapid-cmi5/range-data-access';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    msw: any;
  }
}

// The range hooks read the GraphQL addresses from this object, which cfg.json can change later.
setRangeGraphQLConfig(config);

// Expose methods globally to make them available in integration tests
async function enableMocking() {
  if (config.MSW_MOCK === true) {
    debugLog('[main]  MOCK ', true);
    window.msw = { worker, http };
    return worker.start({
      serviceWorker: {
        url: new URL('mockServiceWorker.js', playerBase()).href,
      },
    });
  }

  return Promise.resolve();
}

// wait for MSW set up before render
enableMocking().then(() => {
  const root = ReactDOM.createRoot(
    document.getElementById('root') as HTMLElement,
  );
  root.render(<AppWrapper />);
});
