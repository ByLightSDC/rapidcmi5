import { useEffect, useState } from 'react';
import { useGraphQLClient } from '@rangeos-nx/frontend/clients/hooks';

const RESTART_INTERVAL_MS = 5 * 60_000;

export function useAutoGraderClient() {
  const [restartKey, setRestartKey] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(
      () => setRestartKey((key) => key + 1),
      RESTART_INTERVAL_MS,
    );
    return () => window.clearInterval(timer);
  }, []);
  return useGraphQLClient(undefined, restartKey);
}
