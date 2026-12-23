import { createWebLocks, setWebLocks } from './test/webLocks';
import {
  answerStoreRequests,
  askForStore,
  StoreHolder,
  TakeOverResult,
} from './writerHandover';
import { writerLockName } from './writerLock';

// Two tabs are two module instances, because a page has one set of leases.
type Tab = {
  lock: typeof import('./writerLock');
  handover: typeof import('./writerHandover');
};
function openTab(): Tab {
  let tab: Tab | undefined;
  jest.isolateModules(() => {
    tab = {
      lock: jest.requireActual('./writerLock'),
      handover: jest.requireActual('./writerHandover'),
    };
  });
  if (!tab) throw new Error('The modules did not load.');
  return tab;
}

const store = 'browser-store';
const request = { requestId: 'request-1' };
const pageLocks = navigator.locks;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let holder: Tab;
let asker: Tab;
let isUnsaved: boolean;
let isDialogOpen: boolean;
let stopAnswering: () => void;
const handOver = jest.fn<Promise<void>, Parameters<StoreHolder['handOver']>>();

const ask = (): Promise<TakeOverResult> =>
  asker.handover.askForStore(store, request, (signal) =>
    asker.lock.acquireWriter(store, signal),
  );

beforeEach(async () => {
  setWebLocks(createWebLocks());
  holder = openTab();
  asker = openTab();
  isUnsaved = false;
  isDialogOpen = false;
  handOver.mockReset();
  handOver.mockImplementation(async (root) => {
    await holder.lock.writerLease(root)?.release();
  });
  await holder.lock.acquireWriter(store);
  stopAnswering = holder.handover.answerStoreRequests({
    hasUnsavedText: () => isUnsaved,
    hasOpenDialog: () => isDialogOpen,
    handOver,
  });
});

afterEach(async () => {
  jest.useRealTimers();
  stopAnswering();
  await holder.lock.writerLease(store)?.release();
  await asker.lock.writerLease(store)?.release();
  setWebLocks(pageLocks);
});

it('moves the store to the tab that asks', async () => {
  await expect(ask()).resolves.toEqual({ ...request, status: 'done' });

  expect(holder.lock.writerLease(store)).toBeUndefined();
  expect(asker.lock.writerLease(store)?.isHeld).toBe(true);
});

it('waits for the work that is running', async () => {
  let finish: () => void = () => undefined;
  const work = holder.lock.runStorageWork(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const asked = ask();
  await settle();
  expect(handOver).not.toHaveBeenCalled();
  expect(asker.lock.writerLease(store)).toBeUndefined();

  finish();
  await work;
  await expect(asked).resolves.toHaveProperty('status', 'done');
});

it('is refused while the other tab has unsaved text', async () => {
  isUnsaved = true;

  await expect(ask()).resolves.toEqual({
    ...request,
    status: 'failed',
    error: {
      reason: 'open-elsewhere',
      detail: expect.stringContaining('in the other tab, then ask again.'),
    },
    cleanedUp: true,
  });
  expect(holder.lock.writerLease(store)?.isHeld).toBe(true);
  expect((await navigator.locks.query()).pending).toEqual([]);

  isUnsaved = false;
  await expect(ask()).resolves.toHaveProperty('status', 'done');
});

it('is refused when the author typed during the wait', async () => {
  let finish: () => void = () => undefined;
  const work = holder.lock.runStorageWork(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const asked = ask();
  await settle();
  isUnsaved = true;
  finish();
  await work;

  await expect(asked).resolves.toHaveProperty('status', 'failed');
  expect(handOver).not.toHaveBeenCalled();
});

it('is refused while the other tab has a dialog open', async () => {
  isDialogOpen = true;

  await expect(ask()).resolves.toMatchObject({
    status: 'failed',
    error: { detail: expect.stringContaining('an open dialog') },
  });
  expect(handOver).not.toHaveBeenCalled();
  expect(holder.lock.writerLease(store)?.isHeld).toBe(true);
});

it('waits for a dialog that closes when its work has ended', async () => {
  let finish: () => void = () => undefined;
  const work = holder.lock.runStorageWork(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  isDialogOpen = true;
  const asked = ask();
  await settle();
  finish();
  await work;
  await settle();
  expect(handOver).not.toHaveBeenCalled();

  isDialogOpen = false;
  await expect(asked).resolves.toHaveProperty('status', 'done');
});

it('says to close the other tab when that does not answer', async () => {
  stopAnswering();
  jest.useFakeTimers();
  const asked = ask();
  await jest.advanceTimersByTimeAsync(15_000);

  await expect(asked).resolves.toMatchObject({
    status: 'failed',
    error: { detail: expect.stringContaining('Close the other tab') },
    cleanedUp: true,
  });
  expect((await navigator.locks.query()).pending).toEqual([]);
});

it('keeps the store when the asking tab stopped waiting', async () => {
  let finish: () => void = () => undefined;
  const work = holder.lock.runStorageWork(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const controller = new AbortController();
  const asked = askForStore(store, request, () =>
    navigator.locks.request(
      writerLockName(store),
      { signal: controller.signal },
      () => undefined,
    ),
  );
  await settle();
  controller.abort(new Error('The tab closed'));
  await expect(asked).rejects.toThrow('The tab closed');
  finish();
  await work;
  await settle();

  expect(handOver).not.toHaveBeenCalled();
  expect(holder.lock.writerLease(store)?.isHeld).toBe(true);
});

it('ignores messages that are not requests', async () => {
  const channel = new BroadcastChannel('rapidcmi5:storage-handover');
  [
    null,
    'ask',
    { type: 'ask' },
    { type: 'ask', store: 'x', requestId: '1' },
  ].forEach((message) => channel.postMessage(message));
  await settle();
  channel.close();

  expect(handOver).not.toHaveBeenCalled();
});

it('answers nothing in a browser without Web Locks', () => {
  setWebLocks(undefined);
  expect(() =>
    answerStoreRequests({
      hasUnsavedText: () => false,
      hasOpenDialog: () => false,
      handOver,
    })(),
  ).not.toThrow();
});
