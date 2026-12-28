import { useContext } from 'react';
import { Topic } from '@rapid-cmi5/range-data-access';
import { LabMachines } from '../lab/LabMachines';
import { ScenarioUpdatesContext } from '../ScenarioUpdatesContext';

/** The machines and the containers of the learner's own lab. */
export default function RangeResources() {
  const { getConsolesByOwner, getUpdates, loads } = useContext(
    ScenarioUpdatesContext,
  );
  return (
    <LabMachines
      machines={Object.values(getUpdates(Topic.ResourceVM))}
      containers={Object.values(getUpdates(Topic.ResourceContainer))}
      consolesOf={getConsolesByOwner}
      loads={loads}
    />
  );
}
