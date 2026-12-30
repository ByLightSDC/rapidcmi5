import { createContext, ReactNode, useContext } from 'react';
import { AuManagerContext } from '../../session/AuManager';
import { ScenarioUpdatesContext } from './ScenarioUpdatesContext';
import AutoGraderSubscription from './graph/AutoGraderSubscription';
import { useAutoGraderProgress } from './hooks/useAutoGraderProgress';

import type { ScenarioContent } from '@rapid-cmi5/cmi5-build-common';
import { Topic } from '@rapid-cmi5/range-data-access';
import { TeamScenarioContext } from '../team-consoles/TeamScenarioContext';
import { teamTasks } from '../team-consoles/teamTasks';
import { LabTasksContext } from './lab/LabDock';
import ScenarioProgress from './ScenarioProgress';
import { useLessonScenarios } from './useLessonScenarios';

const IndividualGraders = createContext<
  | (ReturnType<typeof useAutoGraderProgress> & { scoringInLesson: boolean })
  | null
>(null);

export function useIndividualGraders() {
  const progress = useContext(IndividualGraders);
  if (!progress) throw new Error('Individual grader provider is missing');
  return progress;
}

export function IndividualGraderProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { rangeId, scenarioId, accessRevision } = useContext(
    ScenarioUpdatesContext,
  );
  const {
    getActivityCache,
    setActivityCache,
    isAuthenticated,
    isTestMode,
    submitScore,
  } = useContext(AuManagerContext);
  const team = useContext(TeamScenarioContext);
  const scenarios = useLessonScenarios('scenario');
  const scoringInLesson = scenarios.length === 1;
  const progress = useAutoGraderProgress({
    scenarioContent: scoringInLesson ? scenarios[0].content : undefined,
    submitScore,
    getActivityCache: scenarioId ? getActivityCache : null,
    setActivityCache,
    isAuthenticated,
    isTestMode,
  });
  const tasksOf = (scenario?: string | ScenarioContent) => {
    const id =
      typeof scenario === 'string'
        ? scenario
        : scenario &&
          team?.getScenario(scenario.uuid, scenario.name)?.deployedScenarioId;
    if (team) {
      if (!id || !team.getInitialized(id, Topic.ResourceAutoGrader)) return;
      const { tasks, completed } = teamTasks(
        Object.values(team.getUpdates(id, Topic.ResourceAutoGrader)),
      );
      if (!tasks.length) return;
      return {
        done: completed.size,
        total: tasks.length,
        list: (
          <ScenarioProgress
            autoGraders={tasks}
            finishedTasks={completed}
            labProgress={Math.round((100 * completed.size) / tasks.length)}
          />
        ),
      };
    }
    const { agsLoaded, agsError, autoGraders, finishedTaskUUIDs, labProgress } =
      progress;
    if (
      !agsLoaded ||
      agsError ||
      !autoGraders.length ||
      (id && id !== scenarioId)
    )
      return;
    return {
      done: autoGraders.filter(({ uuid }) => finishedTaskUUIDs.has(uuid))
        .length,
      total: autoGraders.length,
      list: (
        <ScenarioProgress
          autoGraders={autoGraders}
          finishedTasks={finishedTaskUUIDs}
          labProgress={labProgress}
        />
      ),
    };
  };
  return (
    <IndividualGraders.Provider value={{ ...progress, scoringInLesson }}>
      {rangeId && scenarioId && (
        <AutoGraderSubscription
          key={accessRevision}
          rangeId={rangeId}
          scenarioId={scenarioId}
          onGrader={progress.observeGrader}
          onCompleted={progress.markCompleted}
        />
      )}
      <LabTasksContext.Provider value={tasksOf}>
        {children}
      </LabTasksContext.Provider>
    </IndividualGraders.Provider>
  );
}
