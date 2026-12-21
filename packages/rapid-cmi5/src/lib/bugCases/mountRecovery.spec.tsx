import { createTheme, ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Provider } from 'react-redux';

import { GitContextProvider } from '../design-tools/course-builder/GitViewer/session/GitContext';
import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';
import { createNewFsInstance } from '../design-tools/course-builder/GitViewer/utils/gitFsInstance';
import SelectProjectHomePage from '../design-tools/rapidcmi5_mdx/ProjectSelection/SelectProject';
import { setCurrentRepo } from '../redux/repoManagerReducer';
import { store } from '../redux/store';

// The package's test setup replaces the storage libraries with stand-ins, so
// this spec loads the real ones through Node, outside Jest's module registry.
// Their errors come from Node's realm, so `instanceof Error` is false for them
// here although it is true in a browser.
jest.mock('@zenfs/core', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/core',
  ),
);
jest.mock('@zenfs/dom', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/dom',
  ),
);

const nodeRequire = process
  .getBuiltinModule('node:module')
  .createRequire(__filename);
const zenFs: typeof import('@zenfs/core') = nodeRequire('@zenfs/core');
const fakeIndexedDb: typeof import('fake-indexeddb') =
  nodeRequire('fake-indexeddb');
// The real storage libraries run in Node's own realm and use its IndexedDB.
const nodeGlobal: typeof globalThis = process
  .getBuiltinModule('node:vm')
  .runInThisContext('globalThis');

const theme = {
  ...createTheme(),
  gradients: {
    background: 'none',
    backgroundHover: 'none',
    backgroundGradient: 'none',
    backgroundPanel: 'none',
    backgroundRadial: 'none',
  },
};

// The editor recorded this project with an older version of its storage
// library, so opening it converts the stored folder listings.
const olderProject: Record<string, string> = JSON.parse(
  readFileSync(
    join(
      __dirname,
      '../../../../../apps/rapid-cmi5-electron-frontend/e2e/smoke/fixtures/project-from-zenfs-2.8.3.json',
    ),
    'utf8',
  ),
);

let browserStorage: IDBFactory;

beforeEach(() => {
  // Each case gets its own browser storage and its own project state.
  browserStorage = new fakeIndexedDb.IDBFactory();
  nodeGlobal.indexedDB = browserStorage;
  store.dispatch(setCurrentRepo(null));
  createNewFsInstance(false);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  unmountStorage();
  Reflect.deleteProperty(nodeGlobal, 'indexedDB');
});

function unmountStorage() {
  for (const point of ['/gitfs', '/inBrowser']) {
    if (zenFs.mounts.has(point)) zenFs.umount(point);
  }
}

function renderProjectPage() {
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <NotificationsProvider>
          <GitContextProvider>
            <SelectProjectHomePage />
          </GitContextProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>,
  );
}

async function clickLaunch() {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Launch Sandbox' }),
  );
}

/** Waits until the sandbox has opened as the current project. */
async function sandboxOpened() {
  await screen.findByRole(
    'button',
    { name: 'Launch Sandbox' },
    { timeout: 20_000 },
  );
  expect(store.getState().repoManager.repoAccessObject?.repoName).toBe(
    'sandbox',
  );
}

/** Writes the records that the older storage library left in the browser. */
async function restoreOlderProject() {
  await new Promise<void>((resolve, reject) => {
    const request = browserStorage.open('rc5DB');
    request.onupgradeneeded = () => {
      const records = request.result.createObjectStore('rc5DB');
      for (const [key, record] of Object.entries(olderProject)) {
        const [length, text] = record.split(':');
        const data = new Uint8Array(Number(length));
        data.set(Buffer.from(text, 'base64'));
        records.put(data, Number(key));
      }
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}

/** The files of the older project after a conversion in a storage of its own. */
async function convertedOlderProject() {
  const caseStorage = browserStorage;
  browserStorage = new fakeIndexedDb.IDBFactory();
  nodeGlobal.indexedDB = browserStorage;
  await restoreOlderProject();
  await new GitFS(false).init();
  const files = await projectFiles();
  expect(Object.values(files).join('\n')).toContain(
    'Written by the older version',
  );
  unmountStorage();
  browserStorage = caseStorage;
  nodeGlobal.indexedDB = caseStorage;
  return files;
}

/** Every file in the browser projects, by path, with its text. */
async function projectFiles(folder = '/inBrowser') {
  const files: Record<string, string> = {};
  for (const name of await zenFs.fs.promises.readdir(folder)) {
    const path = `${folder}/${name}`;
    if ((await zenFs.fs.promises.stat(path)).isDirectory()) {
      Object.assign(files, await projectFiles(path));
    } else {
      files[path] = await zenFs.fs.promises.readFile(path, 'utf8');
    }
  }
  return files;
}

/**
 * Makes the browser abort the first write of the next storage conversion, as
 * it does when the tab is closing or the disk fails.
 */
function abortNextConversion() {
  const { IDBObjectStore } = fakeIndexedDb;
  const put = IDBObjectStore.prototype.put;
  jest.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
    this: IDBObjectStore,
    value,
    key,
  ) {
    const request = put.call(this, value, key);
    this.transaction.abort();
    return request;
  });
}

describe('opening the browser storage', () => {
  it('launches the sandbox when the storage answers', async () => {
    renderProjectPage();

    await clickLaunch();

    await sandboxOpened();
    expect(screen.queryByText('Launching sandbox...')).toBeNull();
  });

  // A launch whose storage never answers keeps the author behind the loading
  // overlay with no way to try again.
  it.failing(
    'takes the overlay down when the storage never answers',
    async () => {
      // Only the editor's own timers are paused, so the recent projects can load.
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
      // The browser never answers the request to open the project storage, as
      // has been seen after browser updates.
      const unanswered = new fakeIndexedDb.IDBOpenDBRequest();
      jest.spyOn(browserStorage, 'open').mockReturnValueOnce(unanswered);
      renderProjectPage();

      await clickLaunch();
      await act(async () => {
        for (let second = 0; second < 60; second++) {
          await jest.advanceTimersByTimeAsync(1_000);
        }
      });

      expect(screen.queryByText('Launching sandbox...')).toBeNull();
    },
  );
});

describe('converting a project from the older storage library', () => {
  async function launchAfterAbortedConversion() {
    await restoreOlderProject();
    abortNextConversion();
    renderProjectPage();
    await clickLaunch();
    return (await screen.findByRole('alert', {}, { timeout: 20_000 }))
      .textContent;
  }

  it('opens every original file on the next launch', async () => {
    const converted = await convertedOlderProject();

    const message = await launchAfterAbortedConversion();
    expect(message).toMatch(/Failed to launch sandbox/);
    await clickLaunch();

    await sandboxOpened();
    expect(await projectFiles()).toEqual(converted);
  });

  // After an interrupted conversion the author reads an internal error instead
  // of what happened.
  it.failing('does not show the author an internal error', async () => {
    const message = await launchAfterAbortedConversion();

    expect(message).not.toContain('An error was suppressed during disposal');
  });

  // After an interrupted conversion the author is not told that the projects
  // are unchanged.
  it.failing('tells the author that the projects are unchanged', async () => {
    const message = await launchAfterAbortedConversion();

    expect(message).toMatch(/\b(safe|unchanged|intact|not (been )?changed)\b/i);
  });
});
