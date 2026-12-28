import { useContext } from 'react';
import type { DeployedScenario } from '@rapid-cmi5/range-api-client';
import { Topic } from '@rapid-cmi5/range-data-access';
import { ScenarioUpdatesContext } from '../ScenarioUpdatesContext';
import { TeamScenarioContext } from '../../team-consoles/TeamScenarioContext';
import { scenarioState } from './labStates';

/** Finds the name of a deployed scenario and whether there is nothing left to connect to. */
export function useLab() {
  const own = useContext(ScenarioUpdatesContext);
  const team = useContext(TeamScenarioContext);
  return (scenarioId = '') => {
    const records: Record<string, Partial<DeployedScenario>> = team
      ? team.getUpdates(scenarioId, Topic.Scenario)
      : own.getUpdates(Topic.ResourceScenario);
    const record = records[scenarioId] ?? {};
    return {
      name: record.name ?? 'Lab',
      isOver: scenarioState(record).kind === 'ended',
    };
  };
}
