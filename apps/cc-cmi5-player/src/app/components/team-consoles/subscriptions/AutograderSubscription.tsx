/* CLONE */

import { useEffect } from 'react';
import { useAutoGraderClient } from '../../../hooks/useAutoGraderClient';
import { logger } from '../../../debug';
import { gql } from 'graphql-request';

import {
  graphqlAutoGraderResultsFields,
  Topic,
  AutoGraderEvent,
} from '@rangeos-nx/frontend/clients/hooks';

/**
 * Queries graph for vm updates
 * Pushes updates to ScenarioUpdatesContext
 * @param param0
 * @returns
 */
export default function AutograderSubscription({
  rangeId,
  scenarioId,
  setUpdate,
}: {
  rangeId: string;
  scenarioId: string;
  setUpdate: (deployedScenarioId: string, data: any, topic: Topic) => void;
}) {
  /**
   * Listen for realtime scenario autograder results updates
   * Fires when status of the autograder event changes
   */
  const scenarioAutoGraderResultsQuery = gql`
      subscription AutoGraderResults($rangeId: String!, $scenarioId: String!) {
      autoGraderResults(rangeId: $rangeId, scenarioId: $scenarioId) {
         ${graphqlAutoGraderResultsFields}
      }
    }
  `;

  const client = useAutoGraderClient();
  useEffect(
    () =>
      client.subscribe<{ autoGraderResults: AutoGraderEvent }>(
        {
          operationName: 'AutoGraderResults',
          query: scenarioAutoGraderResultsQuery,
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
                  errors: errors.map(({ message, path }) => ({
                    message,
                    path,
                  })),
                },
                'api',
              );
            }
            const event = data?.autoGraderResults;
            if (event?.autoGrader?.uuid) {
              setUpdate(
                scenarioId,
                {
                  uuid: event.autoGrader.uuid,
                  autograder: event.autoGrader,
                  result: event.result,
                },
                Topic.ResourceAutoGrader,
              );
            }
          },
          error: (error) =>
            logger.warn(
              'Team autograder subscription failed',
              { error, scenarioId },
              'api',
            ),
          complete: () => {},
        },
      ),
    [client, rangeId, scenarioId, setUpdate, scenarioAutoGraderResultsQuery],
  );

  return null;
}
