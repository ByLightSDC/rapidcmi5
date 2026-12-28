import { AuthorError } from '../course/authorError';
import { withTimeout } from './withTimeout';

// Browser storage has no owner of its own: every tab of the editor can open the
// same database and the same picked folder, and each keeps a copy of the folder
// listings in memory. Two tabs that write therefore replace each other's files.
// One exclusive Web Lock per store decides which tab may write.

/** Storage that one tab at a time may write. */
export type StorageRoot = 'browser-store' | 'picked-folders';

/** The name of the Web Lock that every tab of the editor asks for. */
export const writerLockName = (store: StorageRoot) => `rapidcmi5:${store}`;

/** How long a new attempt waits for the storage work of an earlier one. */
const EARLIER_WORK_TIMEOUT_MS = 15_000;

/** This tab may not write a store. It says nothing about the project itself. */
export class StorageAccessError extends AuthorError {}

const heldMessages: Record<StorageRoot, string> = {
  'browser-store':
    'Another tab has the projects of this browser open. Close it, or ask it to hand over.',
  'picked-folders':
    'Another tab has a project folder open. Close it, or ask it to hand over.',
};

/** Another tab writes the store now. */
export class StorageHeldError extends StorageAccessError {
  constructor(public readonly store: StorageRoot) {
    super(heldMessages[store]);
    this.name = 'StorageHeldError';
  }
}

/** The browser cannot tell which tab may write. */
export class StorageLocksMissingError extends StorageAccessError {
  constructor() {
    super(
      (window.isSecureContext
        ? 'This browser cannot keep two tabs from writing the same project. Open this in a current version of Chrome, Edge, Firefox or Safari.'
        : 'Open this over HTTPS.') +
        ' Projects saved at this address are still stored and unchanged, but this page cannot open them safely.',
    );
    this.name = 'StorageLocksMissingError';
  }
}

/** A write came after this tab gave the store up, or before it had it. */
export class StorageNotOwnedError extends StorageAccessError {
  constructor() {
    super(
      'This tab may no longer write the project storage, so nothing was saved. Open the project again from Recent projects.',
    );
    this.name = 'StorageNotOwnedError';
  }
}

/** Whether this browser can keep two tabs from writing the same storage. */
export const hasWebLocks = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.locks);

/** Work on project files that runs now, whichever store it uses. */
const operations = new Set<Promise<unknown>>();

/**
 * The right of this tab to write one store. It lasts until it is released or
 * lost. The lock itself is only given back once all tracked work has settled,
 * because a storage call that timed out can still write.
 */
export class WriterLease {
  private state: 'held' | 'ending' | 'ended' = 'held';
  private readonly work = new Set<Promise<unknown>>();
  private readonly lossListeners = new Set<() => void>();
  private giveBack: () => void = () => undefined;
  /** Settles when the lock can be given back to the browser. */
  readonly finished = new Promise<void>((resolve) => {
    this.giveBack = resolve;
  });
  /** Tells that the browser has taken the lock back. */
  close: () => void = () => undefined;
  readonly closed = new Promise<void>((resolve) => {
    this.close = resolve;
  });

  constructor() {
    // The work that asked for the lock goes on under it.
    operations.forEach((operation) => this.track(operation));
  }

  /** Whether new work may start under this lease. */
  get isHeld() {
    return this.state === 'held';
  }

  /** Whether a write is allowed, which includes work that is finishing. */
  get canWrite() {
    return this.state !== 'ended';
  }

  get isIdle() {
    return this.work.size === 0;
  }

  /** Keeps the lock until the work has settled, also after its caller gave up. */
  track(work: Promise<unknown>) {
    this.work.add(work);
    const settled = () => {
      this.work.delete(work);
    };
    work.then(settled, settled);
  }

  /** Resolves once no tracked work is left. */
  async settle() {
    while (!this.isIdle) await Promise.allSettled(this.work);
  }

  onLost(listener: () => void) {
    this.lossListeners.add(listener);
  }

  /** Stops every new write at once, because another writer may be active. */
  lose() {
    if (this.state === 'ended') return;
    // Another tab can take the lock while a voluntary release drains work.
    this.state = 'ended';
    this.lossListeners.forEach((listener) => listener());
    this.settle().then(this.giveBack, this.giveBack);
  }

  /**
   * Gives the store up after the work that is running.
   * @param unmount Runs while no work is left and writing is still allowed.
   */
  async release(unmount: () => void = () => undefined) {
    if (this.isHeld) {
      this.state = 'ending';
      await this.settle();
      unmount();
      this.state = 'ended';
      this.giveBack();
    }
    await this.closed;
  }
}

// Web Locks are not reentrant, so the page keeps the lease it holds for every
// part of the editor that needs it.
const leases = new Map<StorageRoot, WriterLease>();
const requests = new Map<StorageRoot, Promise<WriterLease>>();
/** The stores that this tab lost, until it gets their lock again. */
const lostStores = new Set<StorageRoot>();

/** Whether another page took the store away while this tab had it. */
export const isStoreLost = (store: StorageRoot) => lostStores.has(store);

/** The lease under which this tab may write the store now. */
export function writerLease(store: StorageRoot): WriterLease | undefined {
  const lease = leases.get(store);
  return lease?.canWrite ? lease : undefined;
}

function requestLease(
  store: StorageRoot,
  options: LockOptions,
): Promise<WriterLease> {
  return new Promise((resolve, reject) => {
    let lease: WriterLease | undefined;
    const ended = async () => {
      if (!lease) return;
      lease.lose();
      await lease.settle();
      leases.delete(store);
      lease.close();
    };
    navigator.locks
      .request(writerLockName(store), options, (lock) => {
        if (!lock) {
          reject(new StorageHeldError(store));
          return undefined;
        }
        lease = new WriterLease();
        lease.onLost(() => lostStores.add(store));
        lostStores.delete(store);
        leases.set(store, lease);
        resolve(lease);
        return lease.finished;
      })
      // The request also fails when another page steals the lock.
      .then(ended, async (error) => {
        reject(error);
        await ended();
      });
  });
}

/**
 * Makes this tab the only writer of a store, before anything in it is opened.
 * It fails with StorageHeldError while another tab is the writer.
 * @param signal Waits for the other tab until it aborts, instead of failing.
 */
export async function acquireWriter(
  store: StorageRoot,
  signal?: AbortSignal,
): Promise<WriterLease> {
  if (!hasWebLocks()) throw new StorageLocksMissingError();
  for (;;) {
    const lease = leases.get(store);
    if (!lease) break;
    if (lease.isHeld) return lease;
    await withTimeout(
      'finishing earlier storage work',
      lease.closed,
      EARLIER_WORK_TIMEOUT_MS,
    );
  }
  if (signal) return requestLease(store, { signal });

  const running = requests.get(store);
  if (running) return running;
  const request = requestLease(store, { ifAvailable: true }).finally(() =>
    requests.delete(store),
  );
  requests.set(store, request);
  return request;
}

/**
 * Keeps the locks this tab holds, or gets meanwhile, until the work is done.
 * Work that writes several files belongs in one call, so that a handover
 * cannot come between them.
 */
export function runStorageWork<T>(work: () => Promise<T>): Promise<T> {
  const operation = work();
  operations.add(operation);
  const settled = () => {
    operations.delete(operation);
  };
  operation.then(settled, settled);
  leases.forEach((lease) => {
    if (lease.isHeld) lease.track(operation);
  });
  return operation;
}
