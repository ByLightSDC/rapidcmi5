import { useEffect, useRef } from 'react';
import { useDispatch } from 'react-redux';
import { useQueryClient } from 'react-query';
import { useGetRangeResourceScenario } from '@rapid-cmi5/range-data-access';
import { formatQueryError, useToaster } from '@rapid-cmi5/ui';
import { setScenarioAccessIssue, setStudentId } from '../../redux/auReducer';
import { classifyAccessError, isNotFoundError } from '../../utils/accessErrors';
import { logger } from '../../debug';

/**
 * RangeOS answers 404 for a deployed scenario until the learner is in one of its
 * teams. The learner is added by a background job that starts after
 * POST /cmi5/scenarios, so a 404 right after launch is expected and is retried
 * before it is reported as "not assigned".
 */
export const notAssignedRetries = 6;
export const notAssignedRetryDelayMs = 10000;

// graph queries that fail with the same 404 while the learner is not yet assigned
const scenarioGraphQueryKeys = [
  'scenario-data-graph',
  'range-resource-vms-graph',
  'range-resource-containers-graph',
  'range-resource-consoles-graph',
];

/**
 * Retrieves the deployed scenario to confirm the learner may use it, and
 * records the student id. Denials are stored as the scenario access issue,
 * which the scenario slide shows as a warning. Tells once there is another
 * answer than a denial, because it does not wait for the team any more then.
 * Renders nothing.
 */
export default function ScenarioAccessCheck({
  rangeId,
  scenarioId,
  onAccessRestored,
  onAccessSettled,
}: {
  onAccessRestored: () => void;
  onAccessSettled: () => void;
  rangeId: string;
  scenarioId: string;
}) {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const displayToaster = useToaster();
  const query = useGetRangeResourceScenario({ id: scenarioId, rangeId });
  const notFoundAttempts = useRef(0);

  useEffect(() => {
    if (query.isSuccess) {
      dispatch(setStudentId(query.data?.studentId));
      dispatch(setScenarioAccessIssue(undefined));
      if (notFoundAttempts.current > 0) {
        // access arrived after the first load; reload the data that was refused
        notFoundAttempts.current = 0;
        onAccessRestored();
        scenarioGraphQueryKeys.forEach((key) =>
          queryClient.invalidateQueries([key, scenarioId]),
        );
      }
      onAccessSettled();
      return undefined;
    }
    if (!query.isError) {
      return undefined;
    }

    const error = query.error;
    const accessKind = classifyAccessError(error);
    if (accessKind) {
      logger.warn('Scenario access denied', { accessKind, scenarioId }, 'auth');
      dispatch(setScenarioAccessIssue({ kind: accessKind }));
      return undefined;
    }

    if (isNotFoundError(error)) {
      if (notFoundAttempts.current < notAssignedRetries) {
        notFoundAttempts.current += 1;
        logger.debug(
          'Scenario not found, waiting for team assignment',
          { attempt: notFoundAttempts.current, scenarioId },
          'auth',
        );
        const timer = setTimeout(
          () => query.refetch(),
          notAssignedRetryDelayMs,
        );
        return () => clearTimeout(timer);
      }
      logger.warn('Learner not assigned to scenario', { scenarioId }, 'auth');
      dispatch(setScenarioAccessIssue({ kind: 'notAssigned' }));
      return undefined;
    }

    onAccessSettled();
    // not an access problem: report it the way DataFetcher used to
    displayToaster({ message: formatQueryError(error), severity: 'error' });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.status, query.dataUpdatedAt, query.errorUpdatedAt]);

  return null;
}
