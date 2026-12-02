import { createContext, ReactNode, useContext } from 'react';
import { AuManagerContext } from '../../session/AuManager';
import { ScenarioUpdatesContext } from './ScenarioUpdatesContext';
import AutoGraderSubscription from './graph/AutoGraderSubscription';
import { useAutoGraderProgress } from './hooks/useAutoGraderProgress';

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
  const scenarios = useLessonScenarios('scenario');
  const scoringInLesson = scenarios.length === 1;
  const progress = useAutoGraderProgress({
    scenarioContent: scoringInLesson ? scenarios[0] : undefined,
    submitScore,
    getActivityCache: scenarioId ? getActivityCache : null,
    setActivityCache,
    isAuthenticated,
    isTestMode,
  });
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
      {children}
    </IndividualGraders.Provider>
  );
}
