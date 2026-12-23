import { randomUuid } from '../../shared/randomUuid';
import {
  hasWebLocks,
  StorageRoot,
  WriterLease,
  writerLease,
  writerLockName,
} from './writerLock';

// A tab that needs a store asks the tab that writes it over this channel. The
// lock itself moves through the browser: the asking tab waits in line for it,
// and gets it when the other tab has finished its writes and released it. No
// tab ever takes the lock from another one.
const CHANNEL = 'rapidcmi5:storage-handover';

/** How long the asking tab waits, because the other tab may be frozen. */
const HANDOVER_TIMEOUT_MS = 15_000;

interface HandoverMessage {
  type: 'ask' | 'refused';
  store: StorageRoot;
  requestId: string;
}

export interface TakeOverRequest {
  requestId: string;
}

export type TakeOverResult =
  | { requestId: string; status: 'done' }
  | {
      requestId: string;
      status: 'failed';
      error: { reason: 'open-elsewhere'; detail: string };
      /** Nothing was opened or changed, so there is nothing to undo. */
      cleanedUp: true;
    };

// How long a dialog can take to close after its work has ended. A browser slows
// down a hidden tab that keeps starting timers, so these are only a few.
const DIALOG_CHECKS = 4;
const DIALOG_CHECK_MS = 500;

const unsavedDetail =
  'The other tab has unsaved changes or an open dialog. Close the dialog or save in the other tab, then ask again.';
const unansweredDetail =
  'The other tab did not hand over in time. Close the other tab once its work is finished, then try again.';

export const newTakeOverRequest = (): TakeOverRequest => ({
  requestId: randomUuid(),
});

/** Any page of the same address can post here, so nothing is taken on trust. */
function readMessage(data: unknown): HandoverMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  if (!('type' in data && 'store' in data && 'requestId' in data)) return null;
  const { type, store, requestId } = data;
  if (type !== 'ask' && type !== 'refused') return null;
  if (store !== 'browser-store' && store !== 'picked-folders') return null;
  return typeof requestId === 'string' ? { type, store, requestId } : null;
}

/**
 * Asks the tab that writes a store to hand it over.
 * @param acquire Waits in line for the store until its signal aborts.
 */
export async function askForStore(
  store: StorageRoot,
  { requestId }: TakeOverRequest,
  acquire: (signal: AbortSignal) => Promise<unknown>,
): Promise<TakeOverResult> {
  const controller = new AbortController();
  let detail = unansweredDetail;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }) => {
    const message = readMessage(data);
    if (message?.type !== 'refused' || message.requestId !== requestId) return;
    detail = unsavedDetail;
    controller.abort();
  };
  const timer = setTimeout(() => controller.abort(), HANDOVER_TIMEOUT_MS);
  try {
    const acquired = acquire(controller.signal);
    const asked = async () => {
      // The other tab looks for this tab in the line before it hands over.
      await navigator.locks.query();
      const ask: HandoverMessage = { type: 'ask', store, requestId };
      channel.postMessage(ask);
    };
    await Promise.all([acquired, asked()]);
    return { requestId, status: 'done' };
  } catch (error) {
    if (!controller.signal.aborted) throw error;
    return {
      requestId,
      status: 'failed',
      error: { reason: 'open-elsewhere', detail },
      cleanedUp: true,
    };
  } finally {
    clearTimeout(timer);
    channel.close();
  }
}

/** Whether another tab still waits in line, because it stops after a while. */
async function isWaitedFor(store: StorageRoot) {
  const { pending = [] } = await navigator.locks.query();
  return pending.some(({ name }) => name === writerLockName(store));
}

export interface StoreHolder {
  /** Whether giving the store up would lose text that is not saved. */
  hasUnsavedText: (store: StorageRoot) => boolean;
  /** Whether the author has a dialog open, which a handover would close. */
  hasOpenDialog: (store: StorageRoot) => boolean;
  /** Closes the store. It must release the lock before its first wait. */
  handOver: (store: StorageRoot) => Promise<void>;
}

/** Waits a moment for a dialog that closes because its work has ended. */
async function waitForDialog(store: StorageRoot, holder: StoreHolder) {
  for (let i = 0; i < DIALOG_CHECKS && holder.hasOpenDialog(store); i++) {
    await new Promise((resolve) => setTimeout(resolve, DIALOG_CHECK_MS));
  }
}

/** Resolves to false when the author has text to save or a dialog to finish. */
async function finishAndHandOver(
  store: StorageRoot,
  lease: WriterLease,
  holder: StoreHolder,
): Promise<boolean> {
  while (lease.isHeld) {
    if (holder.hasUnsavedText(store)) return false;
    if (!lease.isIdle) {
      await lease.settle();
      await waitForDialog(store, holder);
    }
    if (!(await isWaitedFor(store))) return true;
    // The author can have typed or saved during the waits. Nothing can come
    // between these checks and the release.
    if (!lease.isHeld || !lease.isIdle) continue;
    if (holder.hasUnsavedText(store) || holder.hasOpenDialog(store)) {
      return false;
    }
    await holder.handOver(store);
  }
  return true;
}

/** Answers the tabs that ask for a store this tab writes, until it is stopped. */
export function answerStoreRequests(holder: StoreHolder): () => void {
  if (!hasWebLocks()) return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }) => {
    const message = readMessage(data);
    if (message?.type !== 'ask') return;
    const { store, requestId } = message;
    const lease = writerLease(store);
    if (!lease) return;
    finishAndHandOver(store, lease, holder).then(
      (isFinished) => {
        if (isFinished) return;
        const refusal: HandoverMessage = { type: 'refused', store, requestId };
        channel.postMessage(refusal);
      },
      (error) => console.error('Failed to hand the storage over:', error),
    );
  };
  return () => channel.close();
}
