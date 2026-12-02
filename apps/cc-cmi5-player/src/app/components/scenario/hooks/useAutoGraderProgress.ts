import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AuAutoGrader,
  GetActivityCacheHandler,
  RC5ActivityTypeEnum,
  ScenarioContent,
  SetActivityCacheHandler,
  SetCmi5ProgressHandler,
  SubmitCmiScoreHandler,
} from '@rapid-cmi5/cmi5-build-common';

import { cmi5Instance } from '../../../session/cmi5';
import { compareAutoGraders } from '../compareAutoGraders';
import { ScenarioUpdatesContext } from '../ScenarioUpdatesContext';
import { debugLogError } from '@rapid-cmi5/ui';
import { logger } from '../../../debug';
import {
  AutoGrader,
  DevopsApiClient,
  InvalidAutoGraderPageError,
  loadAutoGraderPages,
} from '@rangeos-nx/frontend/clients/devops-api';

/** Attempts before a failed autograder fetch is surfaced to the learner. */
const AUTOGRADER_FETCH_ATTEMPTS = 3;
const AUTOGRADER_RETRY_BASE_MS = 1000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type UseAutoGraderProgressArgs = {
  isTestMode?: boolean;
  isAuthenticated?: boolean;
  getActivityCache?: GetActivityCacheHandler | null | undefined;
  setActivityCache?: SetActivityCacheHandler | null | undefined;
  setProgress?: SetCmi5ProgressHandler | null | undefined;
  submitScore?: SubmitCmiScoreHandler | null | undefined;
  scenarioContent?: ScenarioContent;
  slideGuid?: string; // Add slideGuid to help identify the correct scenario activity
};

//REFACTOR
export function useAutoGraderProgress({
  getActivityCache,
  setActivityCache,
  isTestMode,
  isAuthenticated,
  setProgress,
  submitScore,
  scenarioContent,
  slideGuid,
}: UseAutoGraderProgressArgs) {
  const { rangeId, scenarioId, accessRevision } = useContext(ScenarioUpdatesContext);

  // so we know when we get back auto graders from DevOps API
  // Only set after a SUCCESSFUL fetch — a failure must never look like
  // "this scenario has no autograders", which auto-passes the activity.
  const [agsLoaded, setAgsLoaded] = useState(false);
  const [agsError, setAgsError] = useState<string | null>(null);
  // bumped by retryAutoGraders to re-run the fetch
  const [agsFetchKey, setAgsFetchKey] = useState(0);

  // The auto graders assciated with a scenario, populated from DevOps API
  const [autoGraders, setAutoGraders] = useState<AuAutoGrader[]>([]);
  // Keep track of completed auto grader tasks based on UUID
  // This is a local copy only, the data is persisted through setActivityCache
  const [finishedTaskUUIDs, setFinishedTaskUUIDs] = useState<Set<string>>(
    new Set(),
  );

  // Derive task UUIDs from autograders
  const tasksUUIDs = useMemo(
    () => autoGraders.map((ag) => ag.uuid),
    [autoGraders],
  );

  // Cache is ready when either test mode or authenticated
  const readyToHydrate = useMemo(
    () => Boolean(isTestMode || isAuthenticated),
    [isTestMode, isAuthenticated],
  );

  // Are all tasks completed?
  const allCompleted = useMemo(() => {
    if (tasksUUIDs.length === 0) return false;
    for (const uuid of tasksUUIDs) {
      if (!finishedTaskUUIDs.has(uuid)) return false;
    }
    return true;
  }, [tasksUUIDs, finishedTaskUUIDs]);

  // Used in the progress bar for the auto grader tab
  const labProgress = useMemo(() => {
    const total = autoGraders.length;
    if (total === 0) return 0;
    return Math.round(
      (tasksUUIDs.filter((uuid) => finishedTaskUUIDs.has(uuid)).length /
        total) *
        100,
    );
  }, [finishedTaskUUIDs, autoGraders.length, tasksUUIDs]);

  const [cacheFetchKey, setCacheFetchKey] = useState(0);
  const [cacheError, setCacheError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const failedWrites = useRef(new Set<string>());
  const handlers = useRef({ getActivityCache, setActivityCache });
  useEffect(() => {
    handlers.current = { getActivityCache, setActivityCache };
  }, [getActivityCache, setActivityCache]);

  const markCompleted = useCallback(async (uuid: string) => {
    try {
      await handlers.current.setActivityCache?.(
        RC5ActivityTypeEnum.scenario,
        uuid,
      );
      failedWrites.current.delete(uuid);
      if (!failedWrites.current.size) setSaveError(null);
      setFinishedTaskUUIDs((prev) =>
        prev.has(uuid) ? prev : new Set([...prev, uuid]),
      );
    } catch (error) {
      logger.warn('Could not save autograder progress', { uuid, error }, 'api');
      failedWrites.current.add(uuid);
      setSaveError(
        'Could not save autograder progress. Try again to record your completed tasks.',
      );
    }
  }, []);

  /*
    UE Block
  */

  // Fetch deployed autograders from DevOps API
  useEffect(() => {
    if (!rangeId || !scenarioId) return;
    const controller = new AbortController();

    setAgsLoaded(false);
    setAgsError(null);

    const fetchAutoGraders = async (): Promise<AuAutoGrader[]> => {
      const list = await loadAutoGraderPages((offset, limit) =>
        DevopsApiClient.deployedAutoGradersList(
          rangeId,
          scenarioId,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          offset,
          limit,
          undefined,
          'name',
          'asc',
          {
            signal: controller.signal,
            headers: { Authorization: `Basic ${cmi5Instance.getAuthToken()}` },
          },
        ),
      );

      const graders = list.map((ag: AutoGrader) => {
        const metaData: any = ag?.metadata ?? {};
        const quizQuestion = metaData?.rangeOsUI?.quizQuestion ?? {};
        return {
          name: ag?.name || '',
          uuid: ag?.uuid || '',
          activityId: quizQuestion['activityId'] || '',
          question: quizQuestion['question'] || '',
          questionId: quizQuestion['questionId'] || '',
          questionType: quizQuestion['questionType'] || '',
        } as AuAutoGrader;
      });
      return graders.sort(compareAutoGraders);
    };

    (async () => {
      for (let attempt = 1; attempt <= AUTOGRADER_FETCH_ATTEMPTS; attempt++) {
        try {
          const ags = await fetchAutoGraders();
          if (controller.signal.aborted) return;
          setAutoGraders(ags);
          setAgsLoaded(true);
          return;
        } catch (error) {
          if (controller.signal.aborted) return;
          logger.warn(
            'Could not fetch autograders',
            { attempt, rangeId, scenarioId, error },
            'api',
          );
          if (error instanceof InvalidAutoGraderPageError) break;
          const status = (error as { response?: { status?: number } })?.response
            ?.status;
          if (status && status < 500 && status !== 408 && status !== 429) break;
          if (attempt < AUTOGRADER_FETCH_ATTEMPTS) {
            await wait(AUTOGRADER_RETRY_BASE_MS * 2 ** (attempt - 1));
            if (controller.signal.aborted) return;
          }
        }
      }

      // Leave agsLoaded false so the "no autograders" auto-pass cannot fire.
      debugLogError('Could not fetch autograders');
      setAutoGraders([]);
      setAgsError(
        'Could not load the auto graders for this scenario, so progress cannot be recorded yet.',
      );
    })();

    return () => {
      controller.abort();
    };
  }, [rangeId, scenarioId, accessRevision, agsFetchKey]);

  const retryAutoGraders = useCallback(() => {
    if (cacheError) setCacheFetchKey((key) => key + 1);
    if (agsError) setAgsFetchKey((key) => key + 1);
    for (const uuid of failedWrites.current) void markCompleted(uuid);
  }, [agsError, cacheError, markCompleted]);

  const canLoadCache = readyToHydrate && Boolean(getActivityCache);
  useEffect(() => {
    if (!canLoadCache) return;
    let active = true;
    const hydrate = async () => {
      try {
        const saved = await handlers.current.getActivityCache?.(
          RC5ActivityTypeEnum.scenario,
        );
        if (!active) return;
        setCacheError(null);
        if (saved instanceof Set && saved.size) {
          setFinishedTaskUUIDs((live) => new Set([...live, ...saved]));
        }
      } catch (error) {
        if (!active) return;
        logger.warn(
          'Could not load saved autograder progress',
          { error },
          'api',
        );
        setCacheError('Could not load your saved autograder progress.');
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, [canLoadCache, cacheFetchKey, rangeId, scenarioId]);

  useScenarioScore(
    readyToHydrate && agsLoaded && (allCompleted || tasksUUIDs.length === 0),
    tasksUUIDs.length,
    scenarioContent,
    submitScore,
  );

  return {
    allCompleted,
    finishedTaskUUIDs,
    labProgress,
    markCompleted,
    autoGraders,
    agsLoaded,
    agsError: agsError ?? cacheError ?? saveError,
    retryAutoGraders,
  };
}

export function useScenarioScore(
  complete: boolean,
  totalTasks: number,
  content?: ScenarioContent,
  submitScore?: SubmitCmiScoreHandler | null,
) {
  const submitted = useRef<string | null>(null);
  useEffect(() => {
    if (!complete || !content || !submitScore) return;
    const key = JSON.stringify([content.uuid, totalTasks]);
    if (submitted.current === key) return;
    submitted.current = key;
    submitScore({
      activityType: RC5ActivityTypeEnum.scenario,
      activityContent: content,
      scoreData: {
        completedTasks: totalTasks,
        totalTasks,
        allCompleted: true,
        autoGraderResults: [],
      },
    });
  }, [complete, totalTasks, content, submitScore]);
}
