import { useEffect, useMemo } from 'react';
import { useAutoGraderClient } from '../../../hooks/useAutoGraderClient';
import type { AutoGrader } from '@rangeos-nx/frontend/clients/devops-api';
import { logger } from '../../../debug';

const query = `
  subscription AutoGraderResults($rangeId: String!, $scenarioId: String!) {
    autoGraderResults(rangeId: $rangeId, scenarioId: $scenarioId) {
      result { success answers }
      autoGrader { uuid name metadata }
    }
  }
`;

export default function AutoGraderSubscription({
  rangeId,
  scenarioId,
  onGrader,
  onResult,
}: {
  rangeId: string;
  scenarioId: string;
  onGrader: (grader: Pick<AutoGrader, 'uuid' | 'name' | 'metadata'>) => void;
  onResult: (
    grader: Pick<AutoGrader, 'uuid' | 'name' | 'metadata'>,
    success: boolean,
    performance?: number,
  ) => void;
}) {
  const { client, log, retry } = useAutoGraderClient(
    'individual',
    rangeId,
    scenarioId,
  );
  const seen = useMemo(() => new Map<string, boolean>(), [rangeId, scenarioId]);

  useEffect(() => {
    log('Subscription requested');
    let active = true;
    const unsubscribe = client.subscribe<{
      autoGraderResults: {
        result: {
          success?: boolean | null;
          answers?: { performance?: number } | null;
        };
        autoGrader: Pick<AutoGrader, 'uuid' | 'name' | 'metadata'>;
      };
    }>(
      {
        operationName: 'AutoGraderResults',
        query,
        variables: { rangeId, scenarioId },
      },
      {
        next: ({ data, errors }) => {
          if (errors?.length) {
            logger.warn(
              'Autograder result returned GraphQL errors',
              {
                rangeId,
                scenarioId,
                errors: errors.map(({ message, path }) => ({ message, path })),
              },
              'api',
            );
          }
          const event = data?.autoGraderResults;
          log('Result received', {
            graderId: event?.autoGrader?.uuid,
            success: event?.result?.success,
            errorCount: errors?.length ?? 0,
            duplicate:
              !!event?.autoGrader?.uuid &&
              seen.get(event.autoGrader.uuid) === event.result?.success,
          });
          const uuid = event?.autoGrader?.uuid;
          if (!active || !uuid) return;
          onGrader(event.autoGrader);
          const success = event.result?.success;
          if (
            typeof success !== 'boolean' ||
            seen.get(uuid) === true ||
            seen.get(uuid) === success
          )
            return;
          seen.set(uuid, success);
          onResult(
            event.autoGrader,
            success,
            event.result.answers?.performance,
          );
        },
        error: (error) => {
          if (!active) return;
          retry();
          log('Subscription failed');
          logger.warn(
            'Autograder subscription failed',
            { error, scenarioId },
            'api',
          );
        },
        complete: () => {
          if (!active) return;
          log('Subscription complete');
          retry();
        },
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [client, log, retry, rangeId, scenarioId, onResult, onGrader, seen]);

  return null;
}
