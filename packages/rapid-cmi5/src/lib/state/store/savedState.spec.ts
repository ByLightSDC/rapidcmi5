import type * as Store from './store';

// Some bundlers hand over all exports of this package in the place of its default one.
jest.mock('redux-persist/lib/storage', () => ({
  __esModule: true,
  default: jest.requireActual('redux-persist/lib/storage'),
}));

const settingsEntry = 'persist:rapidCmi5Redux';
const courseEntry = 'persist:courseBuilder';
const saved = { version: 0, rehydrated: true };

/** Starts the editor's store as a new page does and waits until it has read its entries. */
const openPage = async () => {
  let page: typeof Store | undefined;
  jest.isolateModules(() => {
    page = jest.requireActual<typeof Store>('./store');
  });
  if (!page) throw new Error('The store did not load');
  const { persistor: reader } = page;
  if (!reader.getState().bootstrapped) {
    await new Promise<void>((resolve) => {
      const stop = reader.subscribe(() => {
        if (!reader.getState().bootstrapped) return;
        stop();
        resolve();
      });
    });
  }
  return page;
};

beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

it('reads the entries that an earlier version wrote', async () => {
  localStorage.setItem(
    settingsEntry,
    JSON.stringify({
      commonApp: JSON.stringify({ themeColor: 'dark', isNavOpen: false }),
      pagination: '{}',
      _persist: JSON.stringify(saved),
    }),
  );
  localStorage.setItem(
    courseEntry,
    JSON.stringify({
      currentRepo: JSON.stringify('example-project'),
      _persist: JSON.stringify({ version: -1, rehydrated: true }),
    }),
  );

  const { commonApp, courseBuilder } = (await openPage()).store.getState();

  expect(commonApp).toMatchObject({ themeColor: 'dark', isNavOpen: false });
  expect(courseBuilder.currentRepo).toBe('example-project');
});

it('writes what the next page reads', async () => {
  const first = await openPage();
  first.store.dispatch({ type: 'commonApp/setTheme', payload: 'dark' });
  await first.persistor.flush();

  expect(Object.keys(localStorage).sort()).toEqual([
    courseEntry,
    settingsEntry,
  ]);
  const next = await openPage();
  expect(next.store.getState().commonApp.themeColor).toBe('dark');
});

it('starts without the dialog of the last page', async () => {
  const first = await openPage();
  first.store.dispatch({ type: 'commonApp/setTheme', payload: 'dark' });
  first.store.dispatch({
    type: 'commonApp/setModal',
    payload: { type: 'saveCourseFile', id: null, name: null },
  });
  await first.persistor.flush();

  const { commonApp } = (await openPage()).store.getState();

  expect(commonApp).toMatchObject({ themeColor: 'dark', modal: { type: '' } });
});

it('starts with its defaults when an entry is damaged', async () => {
  localStorage.setItem(settingsEntry, '{"commonApp":');

  const { store: opened } = await openPage();

  expect(opened.getState().commonApp.themeColor).toBe('light');
});

it('opens without saved state when the browser blocks the storage', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });

  const { store: opened } = await openPage();

  expect(opened.getState().commonApp.themeColor).toBe('light');
});
