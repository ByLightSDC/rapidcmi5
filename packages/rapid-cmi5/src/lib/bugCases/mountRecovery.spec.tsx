import { createTheme, ThemeProvider } from '@mui/material';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Provider } from 'react-redux';
import { resetPersistance } from '@rapid-cmi5/ui';

import { GitContextProvider } from '../state/session/GitContext';
import { GitFS } from '../services/storage/fileSystem';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import SelectProjectHomePage from '../features/projects/SelectProject';
import { store } from '../state/store/store';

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
const nodeIndexedDb = Object.getOwnPropertyDescriptor(nodeGlobal, 'indexedDB');
const pageIndexedDb = window.indexedDB;

/** Gives the page and the storage libraries the same browser storage. */
function shareBrowserStorage(storage: IDBFactory) {
  browserStorage = storage;
  nodeGlobal.indexedDB = storage;
  window.indexedDB = storage;
}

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

// The test browser has no private file system, so the build cache is refused
// with this known error and the editor carries on without it.
const cacheRefusal = new DOMException('No private file system', 'NotFound');
const originalGetDirectory = navigator.storage.getDirectory;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The refused build cache, which the editor logs and works without. */
const cacheLog = ([first, second]: unknown[]) =>
  first === 'Failed to open the build cache:' && second === cacheRefusal;

/**
 * React's warning when the launch updates these components between the steps
 * awaited here.
 */
const launchUpdateWarning = ([first, second]: unknown[]) =>
  String(first).startsWith(
    'Warning: An update to %s inside a test was not wrapped in act(...).',
  ) &&
  (second === 'GitContextProvider' || second === 'SelectProjectHomePage');

/** The failed launch the page logs, when it failed for the named reason. */
const launchFailure =
  (cause: string) =>
  ([first, second]: unknown[]) =>
    first === 'Failed to launch sandbox' &&
    isRecord(second) &&
    second.name === cause;

let browserStorage: IDBFactory;
let gitFs: GitFS;
let consoleErrors: unknown[][];
let expectedErrors: ((args: unknown[]) => boolean)[];

beforeEach(() => {
  // Each case gets its own browser storage, editor state and storage object.
  shareBrowserStorage(new fakeIndexedDb.IDBFactory());
  store.dispatch(resetPersistance());
  gitFs = createNewFsInstance(false);
  navigator.storage.getDirectory = jest.fn().mockRejectedValue(cacheRefusal);
  consoleErrors = [];
  expectedErrors = [cacheLog, launchUpdateWarning];
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    consoleErrors.push(args);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  navigator.storage.getDirectory = originalGetDirectory;
  jest.useRealTimers();
  unmountStorage();
  window.indexedDB = pageIndexedDb;
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
  // Errors the case does not name fail it here, outside any expected failure.
  expect(
    consoleErrors.filter((args) => !expectedErrors.some((name) => name(args))),
  ).toEqual([]);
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
  expect(
    screen.getByRole('button', { name: 'Launching Sandbox...' }),
  ).toHaveProperty('disabled', true);
}

/** The launch button, when the author can use it to launch again. */
function usableLaunchButton() {
  return screen.queryByRole('button', { name: 'Launch Sandbox' });
}

/** Waits until the sandbox has opened as the current project. */
async function sandboxOpened() {
  await waitFor(
    () => {
      expect(usableLaunchButton()).not.toBeNull();
      expect(store.getState().repoManager.repoAccessObject?.repoName).toBe(
        'sandbox',
      );
    },
    { timeout: 8_000 },
  );
}

/** Opens a database request and resolves with its connection. */
function connect(
  request: IDBOpenDBRequest,
  upgrade: (database: IDBDatabase) => void = () => undefined,
) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Keeps the editor's request to open the project database pending, as the
 * browser does while another tab holds the database and ignores a pending
 * upgrade. Resolves the returned request once the editor has made it.
 */
async function holdProjectStorage() {
  const otherTab = await connect(browserStorage.open('rc5DB', 1), (database) =>
    database.createObjectStore('rc5DB'),
  );
  const upgrade = browserStorage.open('rc5DB', 2);
  upgrade.onsuccess = () => upgrade.result.close();
  const open = browserStorage.open.bind(browserStorage);
  let requested: IDBOpenDBRequest | undefined;
  const editorRequest = new Promise<IDBOpenDBRequest>((resolve) => {
    jest
      .spyOn(browserStorage, 'open')
      .mockImplementation((name: string, version?: number) => {
        const request =
          version === undefined ? open(name) : open(name, version);
        if (name === 'rc5DB') {
          requested = request;
          resolve(request);
        }
        return request;
      });
  });
  return {
    editorRequest,
    /** The editor's request, once it has made one. */
    request: () => requested,
    release: () => otherTab.close(),
  };
}

/** Writes the records that the older storage library left in the browser. */
async function restoreOlderProject() {
  const database = await connect(browserStorage.open('rc5DB'), (created) => {
    const records = created.createObjectStore('rc5DB');
    for (const [key, record] of Object.entries(olderProject)) {
      const [length, text] = record.split(':');
      const data = new Uint8Array(Number(length));
      data.set(Buffer.from(text, 'base64'));
      records.put(data, Number(key));
    }
  });
  database.close();
}

/** The files of the older project after a conversion in a storage of its own. */
async function convertedOlderProject() {
  const caseStorage = browserStorage;
  shareBrowserStorage(new fakeIndexedDb.IDBFactory());
  await restoreOlderProject();
  await new GitFS(false).init();
  const files = await projectFiles();
  expect(Object.values(files).join('\n')).toContain(
    'Written by the older version',
  );
  unmountStorage();
  shareBrowserStorage(caseStorage);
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
 * Makes the browser abort the next transaction that writes a project, as it
 * does when the tab is closing or the disk fails, and counts the aborts. The
 * record that counts the writers has a text key and is no part of a project.
 */
function abortNextProjectWrite() {
  const { IDBObjectStore } = fakeIndexedDb;
  const put = IDBObjectStore.prototype.put;
  const aborted: string[] = [];
  jest.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value,
    key,
  ) {
    const request = put.call(this, value, key);
    if (
      aborted.length === 0 &&
      typeof key === 'number' &&
      this.name === 'rc5DB' &&
      this.transaction.mode === 'readwrite'
    ) {
      this.transaction.abort();
      aborted.push(this.name);
    }
    return request;
  });
  return aborted;
}

describe('opening the browser storage', () => {
  let storage: Awaited<ReturnType<typeof holdProjectStorage>> | undefined;
  let editorRequest: IDBOpenDBRequest;

  beforeEach(async () => {
    storage = undefined;
    // Only the editor's own timers are paused, so the recent projects can load.
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
    storage = await holdProjectStorage();
    renderProjectPage();
    await clickLaunch();
    editorRequest = await storage.editorRequest;
    expect(editorRequest.readyState).toBe('pending');
  });

  afterEach(async () => {
    // The held database is released on every path, also after a failed setup,
    // and a launch that reached the storage settles before the next case.
    jest.useRealTimers();
    storage?.release();
    const request = storage?.request();
    if (request) {
      await waitFor(
        () => {
          expect(request.readyState).toBe('done');
          expect(usableLaunchButton()).not.toBeNull();
          expect(gitFs.isMountStarted).toBe(false);
        },
        { timeout: 8_000 },
      );
    }
  });

  describe('when the storage answers within a second', () => {
    beforeEach(async () => {
      await act(() => jest.advanceTimersByTimeAsync(1_000));
      storage?.release();
      jest.useRealTimers();
    });

    it('launches the sandbox', async () => {
      await sandboxOpened();
      expect(editorRequest.readyState).toBe('done');
    });
  });

  describe('when the storage does not answer before its deadline', () => {
    beforeEach(async () => {
      // A fixed launch reports the storage that did not answer.
      expectedErrors.push(launchFailure('StepTimeoutError'));
      await act(async () => {
        for (let second = 0; second < 60; second++) {
          await jest.advanceTimersByTimeAsync(1_000);
        }
      });
      expect(editorRequest.readyState).toBe('pending');
      expect(store.getState().repoManager.repoAccessObject).toBeNull();
    });

    it('lets the author launch again', () => {
      expect(usableLaunchButton()).toEqual(
        expect.objectContaining({ disabled: false }),
      );
    });
  });
});

describe('converting a project from the older storage library', () => {
  let converted: Record<string, string>;
  let aborted: string[];

  beforeEach(async () => {
    // The interrupted conversion fails the first launch.
    expectedErrors.push(launchFailure('StorageStoppedError'));
    converted = await convertedOlderProject();
    await restoreOlderProject();
    aborted = abortNextProjectWrite();
    renderProjectPage();
    await clickLaunch();
    await screen.findByRole('alert', {}, { timeout: 8_000 });
    expect(aborted).toEqual(['rc5DB']);
    expect(usableLaunchButton()).not.toBeNull();
    expect(store.getState().repoManager.repoAccessObject).toBeNull();
  });

  it('opens every original file on the next launch', async () => {
    await clickLaunch();

    await sandboxOpened();
    expect(await projectFiles()).toEqual(converted);
  });
});
