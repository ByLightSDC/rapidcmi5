import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ClientOptions } from 'graphql-ws';
import { useGraphQLClient } from '@rangeos-nx/frontend/clients/hooks';

const RETRY_DELAY_MS = 20_000;

export function useAutoGraderClient(
  mode: 'individual' | 'team',
  rangeId: string,
  scenarioId: string,
) {
  const [restartKey, setRestartKey] = useState(0);
  const log = useCallback(
    (event: string, details?: Record<string, unknown>) => {
      console.info('[Autograder]', event, {
        time: new Date().toISOString(),
        mode,
        rangeId,
        scenarioId,
        restartKey,
        ...details,
      });
    },
    [mode, rangeId, scenarioId, restartKey],
  );

  const on = useMemo<NonNullable<ClientOptions['on']>>(() => {
    let startedAt = 0;
    return {
      connecting: (retry) => {
        startedAt = performance.now();
        log('Socket connecting', { retry });
      },
      connected: () =>
        log('Connection acknowledged', {
          elapsedMs: Math.round(performance.now() - startedAt),
        }),
      closed: (event) => {
        const close = event as Partial<CloseEvent> | undefined;
        log('Socket closed', { code: close?.code, reason: close?.reason });
      },
      error: () => log('Socket error'),
      message: (message) => {
        if (message.type === 'complete' || message.type === 'error') {
          log('Server ended subscription', {
            type: message.type,
            operationId: message.id,
          });
        }
      },
    };
  }, [log]);

  const client = useGraphQLClient(undefined, restartKey, on);
  const [endedClient, setEndedClient] = useState<typeof client | null>(null);
  const retry = useCallback(() => setEndedClient(client), [client]);
  useEffect(() => {
    if (endedClient !== client) return;
    const timer = window.setTimeout(() => {
      log('Retrying ended subscription');
      setRestartKey((key) => key + 1);
      setEndedClient(null);
    }, RETRY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [client, endedClient, log]);
  return { client, log, retry };
}
