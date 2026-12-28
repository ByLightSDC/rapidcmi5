/* eslint-disable @typescript-eslint/no-explicit-any */
/* User Portal Flavor - Without Notifications*/

import { useState } from 'react';
import ConsoleSubscription from '../subscriptions/ConsoleSubscription';
import {
  Topic,
  useGetRangeResourceConsolesGraph,
} from '@rapid-cmi5/range-data-access';
import { useQueryDetails } from '@rapid-cmi5/ui';
import { useReportLoad, type ReportLoad } from '../../scenario/lab/labLoads';

/**
 * Queries graph for console updates
 * Pushes updates to ScenarioUpdatesContext
 * @param param0
 * @returns
 */
export default function TeamConsoleUpdates({
  rangeId,
  scenarioId,
  setLoad,
  setUpdate,
  setUpdates,
}: {
  rangeId: string;
  scenarioId: string;
  setLoad: ReportLoad;
  setUpdate: (deployedScenarioId: string, data: any[], topic: Topic) => void;
  setUpdates: (
    deployedScenarioId: string,
    data: any[],
    topic: Topic,
    skipCounter?: boolean,
  ) => void;
}) {
  const [isInitialized, setIsInitialized] = useState(false);

  // Consoles for given scenario
  const consolesQuery = useGetRangeResourceConsolesGraph(rangeId, scenarioId);

  useQueryDetails({
    queryObj: consolesQuery,
    errorFunction: (queryError: any) => {
      //addNotification('Error Retrieving Consoles', true);
      //setInitialized(Topic.ResourceConsole, true);
      setIsInitialized(true);
    },
    successFunction: (successData: any) => {
      const consoles = successData?.rangeConsoles || [];
      setUpdates(scenarioId, consoles, Topic.ResourceConsole);
      //setInitialized(Topic.ResourceConsole, true);
      setIsInitialized(true);
    },
    shouldDisplayToaster: false,
  });

  useReportLoad(Topic.ResourceConsole, consolesQuery, setLoad);

  // only start subscription AFTER query - even if error on full list - individuals may be ok
  return (
    <div>
      {isInitialized &&
        (consolesQuery?.isSuccess || consolesQuery?.isError) && (
          <ConsoleSubscription
            rangeId={rangeId}
            scenarioId={scenarioId}
            setUpdate={setUpdate}
          />
        )}
    </div>
  );
}
