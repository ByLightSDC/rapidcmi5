import { type ReactNode, useContext, useMemo } from 'react';
import {
  Topic,
  type DeployedAutoGrader,
} from '@rangeos-nx/frontend/clients/hooks';
import { useLessonScenarios } from '../components/scenario/useLessonScenarios';
import {
  TeamScenarioContext,
  TeamScenarioContextProvider,
} from '../components/team-consoles/TeamScenarioContext';
import FixtureConsoles from './FixtureConsoles';
import { createGraderFixture } from './graderFixture';
import { GraderHarnessContext } from './GraderHarness';

function FixtureControls({ children }: { children: ReactNode }) {
  const { getUpdates, setUpdate, resetSeededScenarios } =
    useContext(TeamScenarioContext);
  const contents = useLessonScenarios('consoles');
  const rows = contents.flatMap((content) => {
    const graders: DeployedAutoGrader[] = Object.values(
      getUpdates(content.uuid, Topic.ResourceAutoGrader),
    );
    return graders.map((grader) => ({ scenarioId: content.uuid, grader }));
  });
  return (
    <GraderHarnessContext.Provider
      value={{
        graders: rows.map(({ grader }) => ({
          uuid: grader.uuid,
          name: grader.autograder.name ?? '',
        })),
        emit: (uuid, success) => {
          const row = rows.find(({ grader }) => grader.uuid === uuid);
          if (!row) return;
          setUpdate(
            row.scenarioId,
            {
              ...row.grader,
              result: { success, answers: { performance: success ? 1 : 0 } },
            },
            Topic.ResourceAutoGrader,
          );
        },
        reset: () => resetSeededScenarios?.(),
      }}
    >
      {children}
    </GraderHarnessContext.Provider>
  );
}

export default function TeamGraderFixture({
  children,
}: {
  children: ReactNode;
}) {
  const contents = useLessonScenarios('consoles');
  const initialScenarios = useMemo(
    () => contents.map(createGraderFixture),
    [contents],
  );
  return (
    <TeamScenarioContextProvider
      isEnabled
      initialScenarios={initialScenarios}
      liveUpdatesEnabled={false}
    >
      <FixtureConsoles>
        <FixtureControls>{children}</FixtureControls>
      </FixtureConsoles>
    </TeamScenarioContextProvider>
  );
}
