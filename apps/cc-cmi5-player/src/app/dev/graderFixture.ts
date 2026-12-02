import type { ScenarioContent } from '@rapid-cmi5/cmi5-build-common';
import {
  Topic,
  type DeployedAutoGrader,
} from '@rangeos-nx/frontend/clients/hooks';
import type { ScenarioResources } from '../components/team-consoles/types';

import { scenarioFixture } from './scenarioFixture.config';
import type { DeployedRangeConsole } from '@rangeos-nx/frontend/clients/devops-api';

export const fixtureScenarioId = scenarioFixture.scenarioId;

export function getFixtureGraderRows(
  content?: ScenarioContent,
): DeployedAutoGrader[] {
  if (content?.uuid !== fixtureScenarioId) return [];
  return scenarioFixture.graders.flatMap(
    ({ name, enabled, question, completed }, index) => {
      if (enabled === false) return [];
      const uuid = 'offline-grader-' + index;
      return [
        {
          uuid,
          ...(completed && {
            result: { success: true, answers: { performance: 1 } },
          }),
          autograder: {
            uuid,
            name,
            telemetryAgent: 'offline',
            metadata: {
              rangeOsUI: {
                quizQuestion: {
                  activityId: content.rc5id,
                  question,
                  questionId: String(index + 1),
                },
              },
            },
          },
        },
      ];
    },
  );
}

export function createGraderFixture(
  content: ScenarioContent,
): ScenarioResources {
  const rows = Object.fromEntries(
    getFixtureGraderRows(content).map((row) => [row.uuid, row]),
  );
  const config =
    content.uuid === fixtureScenarioId ? scenarioFixture : undefined;
  const scenario = {
    uuid: content.uuid,
    name: config?.name ?? content.name,
    status: config?.status ?? 'Ready',
    message: config?.message,
  };
  const ownedConsoles: ScenarioResources['ownedConsoles'] = {};
  const consoles: Record<string, DeployedRangeConsole> = {};
  function resources(kind: 'vms' | 'containers') {
    return Object.fromEntries(
      (config?.[kind] ?? []).map((resource, index) => {
        const uuid = 'offline-' + kind + '-' + index;
        ownedConsoles[uuid] = (resource.consoles ?? []).map((item, idx) => {
          const id = uuid + '-console-' + idx;
          const consoleRow: DeployedRangeConsole = {
            uuid: id,
            name: item.name,
            protocol: item.protocol,
            status: item.status ?? 'Ready',
            message: item.message ?? '',
            [kind === 'vms' ? 'rangeVM' : 'rangeContainer']: uuid,
            url: 'offline://fixture/' + id,
            details: { connectionId: id, connectionType: 'c' },
          };
          consoles[id] = consoleRow;
          return consoleRow;
        });
        const status = resource.status ?? 'Ready';
        const row =
          kind === 'vms'
            ? {
                vmImage: { bootDetails: { meta: { iconType: resource.icon } } },
                kubevirtVmStatus:
                  config?.vms[index].powerState ??
                  (status === 'Ready' ? 'Running' : 'Unknown'),
                kubevirtVmMessage: resource.message,
              }
            : { chartIcon: resource.icon };
        return [
          uuid,
          {
            ...row,
            uuid,
            name: resource.name,
            status,
            message: resource.message,
          },
        ];
      }),
    );
  }
  const vms = resources('vms');
  const containers = resources('containers');
  return {
    deployedScenarioId: content.uuid,
    rangeId: 'offline-range',
    activityId: content.rc5id ?? '',
    scenarioId: content.uuid,
    scenarioName: content.name,
    ownedConsoles,
    initialized: {
      [Topic.ResourceVM]: true,
      [Topic.ResourceContainer]: true,
      [Topic.ResourceConsole]: true,
      [Topic.ResourceScenario]: true,
      [Topic.ResourceAutoGrader]: true,
    },
    updates: {
      ...rows,
      ...vms,
      ...containers,
      ...consoles,
      [content.uuid]: scenario,
    },
    updatesByTopic: {
      [Topic.ResourceAutoGrader]: rows,
      [Topic.ResourceVM]: vms,
      [Topic.ResourceContainer]: containers,
      [Topic.ResourceConsole]: consoles,
      [Topic.ResourceScenario]: { [content.uuid]: scenario },
      [Topic.Scenario]: { [content.uuid]: scenario },
    },
  };
}
