type Callback = (lock: Lock | null) => unknown;

interface Waiting {
  name: string;
  grant: () => void;
}

/**
 * Exclusive Web Locks as a browser grants them, for tests in a page without
 * any. A lock is held until its callback settles, the next request in line gets
 * it then, and a stolen lock rejects the request of the holder.
 */
export function createWebLocks(): LockManager {
  const held = new Map<string, { steal: () => void }>();
  let waiting: Waiting[] = [];

  const next = (name: string) => {
    const index = waiting.findIndex((request) => request.name === name);
    if (index < 0) return;
    const [request] = waiting.splice(index, 1);
    request.grant();
  };

  const request = (
    name: string,
    optionsOrCallback: LockOptions | Callback,
    callback?: Callback,
  ) => {
    const options =
      typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
    const run =
      typeof optionsOrCallback === 'function' ? optionsOrCallback : callback;
    if (!run) return Promise.reject(new TypeError('A callback is required.'));

    return new Promise((resolve, reject) => {
      const grant = () => {
        const holder = {
          steal: () =>
            reject(new DOMException('The lock was stolen.', 'AbortError')),
        };
        held.set(name, holder);
        const release = () => {
          if (held.get(name) !== holder) return;
          held.delete(name);
          next(name);
        };
        Promise.resolve()
          .then(() => run({ name, mode: 'exclusive' }))
          .then(
            (value) => {
              release();
              resolve(value);
            },
            (error) => {
              release();
              reject(error);
            },
          );
      };

      if (options.steal) {
        held.get(name)?.steal();
        grant();
      } else if (!held.has(name)) {
        grant();
      } else if (options.ifAvailable) {
        Promise.resolve(run(null)).then(resolve, reject);
      } else {
        const entry = { name, grant };
        waiting.push(entry);
        options.signal?.addEventListener('abort', () => {
          if (!waiting.includes(entry)) return;
          waiting = waiting.filter((other) => other !== entry);
          reject(options.signal?.reason);
        });
      }
    });
  };

  const describe = (name: string): LockInfo => ({ name, mode: 'exclusive' });
  return {
    request,
    query: async () => ({
      held: [...held.keys()].map(describe),
      pending: waiting.map(({ name }) => describe(name)),
    }),
  } as LockManager;
}

/** Gives the page these locks, or none. */
export function setWebLocks(locks: LockManager | undefined) {
  Object.defineProperty(navigator, 'locks', {
    value: locks,
    configurable: true,
  });
}

const channels = new Set<TestBroadcastChannel>();

/** Passes messages between the parts of a test page that has no channels. */
export class TestBroadcastChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(readonly name: string) {
    channels.add(this);
  }

  postMessage(data: unknown) {
    channels.forEach((channel) => {
      if (channel === this || channel.name !== this.name) return;
      setTimeout(() => {
        if (channels.has(channel)) channel.onmessage?.({ data });
      }, 0);
    });
  }

  close() {
    channels.delete(this);
  }
}
