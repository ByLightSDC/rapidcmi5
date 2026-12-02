import { Alert, Button, Typography } from '@mui/material';
import AutograderSubscription from '../subscriptions/AutograderSubscription';
import {
  Topic,
  useGetRangeResourceAutoGraders,
} from '@rangeos-nx/frontend/clients/hooks';
import { useQueryDetails } from '@rapid-cmi5/ui';

/**
 * Queries graph for vm updates
 * Pushes updates to ScenarioUpdatesContext
 * @param param0
 * @returns
 */
export default function TeamAutoGraderUpdates({
  rangeId,
  scenarioId,
  setUpdate,
  setUpdates,
}: {
  rangeId: string;
  scenarioId: string;
  setUpdate: (deployedScenarioId: string, data: any[], topic: Topic) => void;
  setUpdates: (
    deployedScenarioId: string,
    data: any[],
    topic: Topic,
    skipCounter?: boolean,
  ) => void;
}) {
  const autogradersQuery = useGetRangeResourceAutoGraders({
    rangeId,
    scenarioId,
  });
  useQueryDetails({
    queryObj: autogradersQuery,
    successFunction: (successData) => {
      setUpdates(scenarioId, successData, Topic.ResourceAutoGrader, false);
    },
    shouldDisplayToaster: false,
  });

  return (
    <div>
      {autogradersQuery.isLoading && (
        <Typography role="status">Loading autograders…</Typography>
      )}
      {autogradersQuery.isError && (
        <Alert
          severity="error"
          action={
            <Button onClick={() => autogradersQuery.refetch()}>
              Try again
            </Button>
          }
        >
          Could not load the autograders.
        </Alert>
      )}
      <AutograderSubscription
        rangeId={rangeId}
        scenarioId={scenarioId}
        setUpdate={setUpdate}
      />
    </div>
  );
}
