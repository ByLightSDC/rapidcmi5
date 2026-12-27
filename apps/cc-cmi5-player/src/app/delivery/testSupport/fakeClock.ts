interface PendingTimer {
  dueAt: number;
  run: () => void;
}

// A browser never gives an id twice, so a late clearTimeout of an earlier test
// must not end a timer of this one.
let lastId = 0;

/**
 * Stands where the timers of the page are, so that a test can pass a minute at
 * once. It works the same under every test runner.
 */
export function installFakeClock() {
  const real = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    now: Date.now,
  };
  const timers = new Map<number, PendingTimer>();
  let now = real.now();

  // The page passes a function and a time and gets a number. The other forms that
  // the type allows belong to Node, and no code of the page uses them.
  globalThis.setTimeout = ((run: () => void, delayMs = 0) => {
    timers.set(++lastId, { dueAt: now + Math.max(0, delayMs), run });
    return lastId;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id?: number) => {
    if (id !== undefined) timers.delete(id);
  }) as typeof clearTimeout;
  Date.now = () => now;

  /** Lets every answer and import that is ready arrive. */
  const settle = async () => {
    for (let round = 0; round < 10; round++) {
      await new Promise<void>((resolve) => {
        real.setTimeout.call(globalThis, resolve, 0);
      });
    }
  };

  return {
    settle,
    /** Passes the time and runs each timer at its own moment. */
    advance: async (ms: number) => {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = [...timers].filter(([, { dueAt }]) => dueAt <= end);
        if (due.length === 0) break;
        const [id, timer] = due.reduce((first, next) =>
          next[1].dueAt < first[1].dueAt ? next : first,
        );
        timers.delete(id);
        now = Math.max(now, timer.dueAt);
        timer.run();
        await settle();
      }
      now = end;
    },
    restore: () => {
      globalThis.setTimeout = real.setTimeout;
      globalThis.clearTimeout = real.clearTimeout;
      Date.now = real.now;
    },
  };
}

export type FakeClock = ReturnType<typeof installFakeClock>;
