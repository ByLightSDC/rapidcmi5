import {
  createContext,
  ReactNode,
  useContext,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import { AuManagerContext } from '../../session/AuManager';
import { ScenarioUpdatesContext } from './ScenarioUpdatesContext';
import AutoGraderSubscription from './graph/AutoGraderSubscription';
import { useAutoGraderProgress } from './hooks/useAutoGraderProgress';

import type { DeployedAutoGrader } from '@rangeos-nx/frontend/clients/hooks';
import { GraderHarnessContext } from '../../dev/GraderHarness';
import { useLessonScenarios } from './useLessonScenarios';

import { useDispatch } from 'react-redux';
import { queueProgressToast } from '../../redux/progressNotificationReducer';
import { buildAutograderToast } from '../../utils/ProgressNotifications';
import type { AutoGrader } from '@rangeos-nx/frontend/clients/devops-api';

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
  const dispatch = useDispatch();
  const announced = useMemo(() => new Set<string>(), [rangeId, scenarioId]);
  const finished = useRef(progress.finishedTaskUUIDs);
  finished.current = progress.finishedTaskUUIDs;
  const { markCompleted } = progress;
  const onCompleted = useCallback(
    (
      grader: Pick<AutoGrader, 'uuid' | 'name' | 'metadata'>,
      performance?: number,
    ) => {
      if (!grader.uuid) return;
      if (!finished.current.has(grader.uuid) && !announced.has(grader.uuid)) {
        announced.add(grader.uuid);
        dispatch(queueProgressToast(buildAutograderToast(grader, performance)));
      }
      void markCompleted(grader.uuid);
    },
    [announced, dispatch, markCompleted],
  );
  return (
    <IndividualGraders.Provider value={{ ...progress, scoringInLesson }}>
      {!offlineRows && rangeId && scenarioId && (
        <AutoGraderSubscription
          key={accessRevision}
          rangeId={rangeId}
          scenarioId={scenarioId}
          onGrader={progress.observeGrader}
          onCompleted={onCompleted}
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
              if (success) onCompleted(row.autograder, 100);
            },
            reset: () => {
              announced.clear();
              progress.resetCompletions();
            },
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
