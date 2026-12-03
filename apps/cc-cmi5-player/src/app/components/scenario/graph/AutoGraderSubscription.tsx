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
  onCompleted,
}: {
  rangeId: string;
  scenarioId: string;
  onGrader: (grader: Pick<AutoGrader, 'uuid' | 'name' | 'metadata'>) => void;
  onCompleted: (
    grader: Pick<AutoGrader, 'uuid' | 'name' | 'metadata'>,
    performance?: number,
  ) => void;
}) {
  const { client, log, retry } = useAutoGraderClient(
    'individual',
    rangeId,
    scenarioId,
  );
  const seen = useMemo(() => new Set<string>(), [rangeId, scenarioId]);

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
              !!event?.autoGrader?.uuid && seen.has(event.autoGrader.uuid),
          });
          const uuid = event?.autoGrader?.uuid;
          if (!uuid) return;
          onGrader(event.autoGrader);
          if (!event.result?.success || seen.has(uuid)) return;
          seen.add(uuid);
          onCompleted(event.autoGrader, event.result.answers?.performance);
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
  }, [client, log, retry, rangeId, scenarioId, onCompleted, onGrader, seen]);

  return null;
}
