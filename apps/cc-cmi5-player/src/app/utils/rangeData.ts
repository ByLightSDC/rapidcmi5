import type { InitScenarioResponse } from '../types/SlideState';

function scenarioIds(value: unknown): string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string')
    ? value
    : [];
}

export function normalizeRangeData(data: Partial<InitScenarioResponse>) {
  return {
    rangeId: typeof data.rangeId === 'string' ? data.rangeId : '',
    deployedScenarios: scenarioIds(data.deployedScenarios),
    scheduledScenarios: scenarioIds(data.scheduledScenarios),
  };
}
