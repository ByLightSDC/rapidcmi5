import { useCallback, useEffect, useState } from 'react';
import type { SessionStatus } from './TerminalView';

export interface KeptSession {
  /** Each start of the program has its own number. */
  run: number;
  status: SessionStatus;
}

export const isAlive = (session: KeptSession | null) =>
  session?.status === 'starting' || session?.status === 'running';

const nextRun = (last: KeptSession | null): KeptSession => ({
  run: (last?.run ?? 0) + 1,
  status: 'starting',
});

/**
 * Keeps one session of a program for as long as it runs, also while its view is
 * hidden. The first look at it starts it, and so does a look after it ended.
 */
export function useKeptSession(visible: boolean) {
  const [session, setSession] = useState<KeptSession | null>(null);

  useEffect(() => {
    if (visible) setSession((now) => (isAlive(now) ? now : nextRun(now)));
  }, [visible]);

  const restart = useCallback(() => setSession(nextRun), []);
  const end = useCallback(() => setSession(null), []);
  const report = useCallback(
    (status: SessionStatus) =>
      setSession((now) => {
        // A program that could not start also ends, and the reason counts more.
        const isKnown = now?.status === 'error' && status === 'exited';
        return now && !isKnown ? { ...now, status } : now;
      }),
    [],
  );
  return { session, restart, end, report };
}
