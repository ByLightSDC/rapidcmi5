import { useEffect, useMemo } from 'react';
import { useAutoGraderClient } from '../../../hooks/useAutoGraderClient';
import { logger } from '../../../debug';

const query = `
  subscription AutoGraderResults($rangeId: String!, $scenarioId: String!) {
    autoGraderResults(rangeId: $rangeId, scenarioId: $scenarioId) {
      result { success }
      autoGrader { uuid }
    }
  }
`;

export default function AutoGraderSubscription({
  rangeId,
  scenarioId,
  onCompleted,
}: {
  rangeId: string;
  scenarioId: string;
  onCompleted: (uuid: string) => void;
}) {
  const client = useAutoGraderClient();
  const seen = useMemo(() => new Set<string>(), [rangeId, scenarioId]);

  useEffect(() => {
    return client.subscribe<{
      autoGraderResults: {
        result: { success: boolean };
        autoGrader: { uuid: string };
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
          const uuid = event?.autoGrader?.uuid;
          if (!uuid || !event?.result?.success || seen.has(uuid)) return;
          seen.add(uuid);
          onCompleted(uuid);
        },
        error: (error) =>
          logger.warn(
            'Autograder subscription failed',
            { error, scenarioId },
            'api',
          ),
        complete: () => {},
      },
    );
  }, [client, rangeId, scenarioId, onCompleted, seen]);

  return null;
}
