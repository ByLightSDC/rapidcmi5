import { useCallback, useEffect, useRef } from 'react';

/**
 * Runs one piece of work at a time for a dialog. A second start is ignored while
 * the first one runs, and an answer that comes after the dialog closed is dropped.
 */
export function useSingleRun() {
  const isRunning = useRef(false);
  const isMounted = useRef(false);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  return useCallback(
    <T>(
      start: () => Promise<T>,
      onSettled: (result: T) => void,
      onFailed: (error: unknown) => void,
    ) => {
      if (isRunning.current) return;
      isRunning.current = true;
      const finish = (show: () => void) => {
        isRunning.current = false;
        if (isMounted.current) show();
      };
      start().then(
        (result) => finish(() => onSettled(result)),
        (error: unknown) => finish(() => onFailed(error)),
      );
    },
    [],
  );
}
