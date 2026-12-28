/* CLONE */

import { useContext } from 'react';

import { ScenarioUpdatesContext } from '../ScenarioUpdatesContext';
import ScenarioSubscription from './ScenarioSubscription';
import {
  Topic,
  useGetRangeResourceScenarioGraph,
} from '@rapid-cmi5/range-data-access';
import { useQueryDetails } from '@rapid-cmi5/ui';
import { useReportLoad } from '../lab/labLoads';

/**
 * Queries graph for sceanrio updates
 * Pushes updates to ScenarioUpdatesContext
 * @param param0
 * @returns
 */
export default function ScenarioUpdates({
  rangeId,
  scenarioId,
}: {
  rangeId: string;
  scenarioId: string;
}) {
  const { isContextInitialized, setLoad, setInitialized, setUpdate } =
    useContext(ScenarioUpdatesContext);

  // Scenario
  const scenarioQuery = useGetRangeResourceScenarioGraph(rangeId, scenarioId);
  useQueryDetails({
    queryObj: scenarioQuery,
    successFunction: (successData) => {
      const scenario = successData?.scenario || [];
      setUpdate(scenario, Topic.ResourceScenario);
      setInitialized(Topic.ResourceScenario, true);
    },
    shouldDisplayToaster: false,
  });

  useReportLoad(Topic.ResourceScenario, scenarioQuery, setLoad);

  return (
    <div>
      {isContextInitialized && scenarioQuery?.isSuccess && (
        <ScenarioSubscription rangeId={rangeId} scenarioId={scenarioId} />
      )}
    </div>
  );
}
