import {
  createContext,
  ReactNode,
  useContext,
  useMemo,
  useCallback,
  useRef,
  useState,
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
  | (ReturnType<typeof useAutoGraderProgress> & {
      failedTaskUUIDs: Set<string>;
      scoringInLesson: boolean;
    })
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
  const announced = useMemo(
    () => new Map<string, boolean>(),
    [rangeId, scenarioId],
  );
  const [failed, setFailed] = useState(() => ({
    scope: announced,
    ids: new Set<string>(),
  }));
  const failedTaskUUIDs =
    failed.scope === announced ? failed.ids : new Set<string>();
  const finished = useRef(progress.finishedTaskUUIDs);
  finished.current = progress.finishedTaskUUIDs;
  const { markCompleted } = progress;
  const onResult = useCallback(
    (
      grader: Pick<AutoGrader, 'uuid' | 'name' | 'metadata'>,
      success: boolean,
      performance?: number,
    ) => {
      if (!grader.uuid) return;
      const uuid = grader.uuid;
      if (
        finished.current.has(uuid) ||
        announced.get(uuid) === true ||
        announced.get(uuid) === success
      )
        return;
      announced.set(uuid, success);
      setFailed((previous) => {
        const ids = new Set(previous.scope === announced ? previous.ids : []);
        if (success) ids.delete(uuid);
        else ids.add(uuid);
        return { scope: announced, ids };
      });
      dispatch(
        queueProgressToast(
          buildAutograderToast(grader, scenarioId, success, performance),
        ),
      );
      if (success) void markCompleted(uuid);
    },
    [announced, dispatch, markCompleted, scenarioId],
  );
  return (
    <IndividualGraders.Provider
      value={{ ...progress, failedTaskUUIDs, scoringInLesson }}
    >
      {!offlineRows && rangeId && scenarioId && (
        <AutoGraderSubscription
          key={accessRevision}
          rangeId={rangeId}
          scenarioId={scenarioId}
          onGrader={progress.observeGrader}
          onResult={onResult}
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
              onResult(row.autograder, success, success ? 100 : 0);
            },
            reset: () => {
              announced.clear();
              setFailed({ scope: announced, ids: new Set() });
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
