import { ReactNode, useMemo } from 'react';
import { Topic } from '@rangeos-nx/frontend/clients/hooks';
import FixtureConsoles from './FixtureConsoles';
import { IndividualGraderProvider } from '../components/scenario/IndividualGraders';
import { ScenarioUpdatesContextProvider } from '../components/scenario/ScenarioUpdatesContext';
import { useLessonScenarios } from '../components/scenario/useLessonScenarios';
import { createGraderFixture } from './graderFixture';

export default function IndividualGraderFixture({
  children,
}: {
  children: ReactNode;
}) {
  const [scenario] = useLessonScenarios('scenario');
  const resources = useMemo(
    () => scenario && createGraderFixture(scenario),
    [scenario],
  );
  const rows = useMemo(
    () =>
      Object.values(resources?.updatesByTopic[Topic.ResourceAutoGrader] ?? {}),
    [resources],
  );
  return (
    <ScenarioUpdatesContextProvider
      key={scenario?.uuid}
      accessRevision={0}
      rangeIdSel=""
      scenarioIdSel={scenario?.uuid ?? ''}
      skipScenarioLoading
      initialResources={resources}
    >
      <IndividualGraderProvider offlineRows={rows}>
        <FixtureConsoles>{children}</FixtureConsoles>
      </IndividualGraderProvider>
    </ScenarioUpdatesContextProvider>
  );
}
