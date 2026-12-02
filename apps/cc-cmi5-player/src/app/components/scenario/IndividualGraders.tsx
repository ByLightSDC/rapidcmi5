import { createContext, ReactNode, useContext, useMemo } from 'react';
import { AuManagerContext } from '../../session/AuManager';
import { ScenarioUpdatesContext } from './ScenarioUpdatesContext';
import AutoGraderSubscription from './graph/AutoGraderSubscription';
import { useAutoGraderProgress } from './hooks/useAutoGraderProgress';

import type { DeployedAutoGrader } from '@rangeos-nx/frontend/clients/hooks';
import { GraderHarnessContext } from '../../dev/GraderHarness';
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
  offlineRows,
}: {
  children: ReactNode;
  offlineRows?: DeployedAutoGrader[];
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
  const offlineCatalog = useMemo(
    () => offlineRows?.map((row) => row.autograder),
    [offlineRows],
  );
  const progress = useAutoGraderProgress({
    offlineCatalog,
    initialCompletions: offlineRows
      ?.filter((row) => row.result?.success)
      .map((row) => row.uuid),
    scenarioContent: scoringInLesson ? scenarios[0] : undefined,
    submitScore,
    getActivityCache: !offlineRows && scenarioId ? getActivityCache : null,
    setActivityCache: offlineRows ? null : setActivityCache,
    isAuthenticated,
    isTestMode,
  });
  return (
    <IndividualGraders.Provider value={{ ...progress, scoringInLesson }}>
      {!offlineRows && rangeId && scenarioId && (
        <AutoGraderSubscription
          key={accessRevision}
          rangeId={rangeId}
          scenarioId={scenarioId}
          onGrader={progress.observeGrader}
          onCompleted={progress.markCompleted}
        />
      )}
      {offlineRows ? (
        <GraderHarnessContext.Provider
          value={{
            graders: progress.autoGraders,
            emit: (uuid, success) => {
              const row = offlineRows.find((grader) => grader.uuid === uuid);
              if (!row) return;
              progress.observeGrader(row.autograder);
              if (success) void progress.markCompleted(uuid);
            },
            reset: progress.resetCompletions,
          }}
        >
          {children}
        </GraderHarnessContext.Provider>
      ) : (
        children
      )}
    </IndividualGraders.Provider>
  );
}
