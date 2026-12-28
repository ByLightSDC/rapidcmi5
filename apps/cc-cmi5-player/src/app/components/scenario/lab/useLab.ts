import { useContext } from 'react';
import {
  DeployedScenarioDetailStatusEnum,
  type DeployedScenario,
} from '@rapid-cmi5/range-api-client';
import { Topic } from '@rapid-cmi5/range-data-access';
import { ScenarioUpdatesContext } from '../ScenarioUpdatesContext';
import { TeamScenarioContext } from '../../team-consoles/TeamScenarioContext';

/** Finds the name of a deployed scenario and whether there is nothing left to connect to. */
export function useLab() {
  const own = useContext(ScenarioUpdatesContext);
  const team = useContext(TeamScenarioContext);
  return (scenarioId = '') => {
    const records: Record<string, Partial<DeployedScenario>> = team
      ? team.getUpdates(scenarioId, Topic.Scenario)
      : own.getUpdates(Topic.ResourceScenario);
    const { name = 'Lab', status } = records[scenarioId] ?? {};
    return {
      name,
      isOver:
        status === DeployedScenarioDetailStatusEnum.Stopped ||
        status === DeployedScenarioDetailStatusEnum.Deleting,
    };
  };
}
