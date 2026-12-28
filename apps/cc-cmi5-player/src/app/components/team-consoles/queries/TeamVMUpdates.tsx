/* CLONE */

import {
  useGetRangeResourceVmsGraph,
  Topic,
} from '@rapid-cmi5/range-data-access';
import { useState } from 'react';
import VMSubscription from '../subscriptions/VMSubscription';
import { useQueryDetails } from '@rapid-cmi5/ui';
import { useReportLoad, type ReportLoad } from '../../scenario/lab/labLoads';

/**
 * Queries graph for vm updates
 * Pushes updates to ScenarioUpdatesContext
 * @param param0
 * @returns
 */
export default function TeamVMUpdates({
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

  // VMs for given scenario
  const vmsQuery = useGetRangeResourceVmsGraph(rangeId, scenarioId);
  useQueryDetails({
    queryObj: vmsQuery,
    errorFunction: (queryError) => {
      //setInitialized(Topic.ResourceVM, true);
      setIsInitialized(true);
    },
    successFunction: (successData) => {
      const vms = successData?.rangeVMs || [];
      setUpdates(scenarioId, vms, Topic.ResourceVM);
      //setInitialized(Topic.ResourceVM, true);
      setIsInitialized(true);
    },
    shouldDisplayToaster: false,
  });

  useReportLoad(Topic.ResourceVM, vmsQuery, setLoad);

  // only start subscription AFTER query - even if error on full list - individuals may be ok
  return (
    <div>
      {isInitialized && (vmsQuery?.isSuccess || vmsQuery?.isError) && (
        <VMSubscription
          rangeId={rangeId}
          scenarioId={scenarioId}
          setUpdate={setUpdate}
        />
      )}
    </div>
  );
}
