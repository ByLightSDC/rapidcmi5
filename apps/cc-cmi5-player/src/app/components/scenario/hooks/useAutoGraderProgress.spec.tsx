import { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { DevopsApiClient } from '@rangeos-nx/frontend/clients/devops-api';

import { ScenarioUpdatesContext } from '../ScenarioUpdatesContext';
import { useAutoGraderProgress } from './useAutoGraderProgress';

// The real module pulls in the GraphQL subscription stack; only the context is needed.
jest.mock('../ScenarioUpdatesContext', () => ({
  ScenarioUpdatesContext: jest.requireActual('react').createContext({}),
}));

jest.mock('@rangeos-nx/frontend/clients/devops-api', () => ({
  InvalidAutoGraderPageError: jest.requireActual(
    '@rangeos-nx/frontend/clients/devops-api',
  ).InvalidAutoGraderPageError,
  loadAutoGraderPages: jest.requireActual(
    '@rangeos-nx/frontend/clients/devops-api',
  ).loadAutoGraderPages,
  DevopsApiClient: { deployedAutoGradersList: jest.fn() },
}));

jest.mock('../../../session/cmi5', () => ({
  cmi5Instance: { getAuthToken: () => 'token' },
}));

jest.mock('../../../debug', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@rapid-cmi5/ui', () => ({ debugLogError: jest.fn() }));

const listAutoGraders = DevopsApiClient.deployedAutoGradersList as jest.Mock;

const wrapper = ({ children }: { children: ReactNode }) => (
  <ScenarioUpdatesContext.Provider
    value={{ rangeId: 'range-1', scenarioId: 'scenario-1' } as any}
  >
    {children}
  </ScenarioUpdatesContext.Provider>
);

const renderProgress = () => {
  const submitScore = jest.fn();
  const view = renderHook(
    () =>
      useAutoGraderProgress({
        isAuthenticated: true,
        getActivityCache: jest.fn().mockResolvedValue(new Set()),
        submitScore,
        scenarioContent: { uuid: 'scenario-1' } as any,
      }),
    { wrapper },
  );
  return { ...view, submitScore };
};

describe('useAutoGraderProgress', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    listAutoGraders.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const runRetries = async () => {
    // backoff between the three attempts: 1s, then 2s
    for (const ms of [1000, 2000]) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });
    }
  };

  it('hydrates after sign-in and retains a live completion during the read', async () => {
    listAutoGraders.mockResolvedValue({
      data: { data: [{ uuid: 'saved' }, { uuid: 'live' }] },
    });
    let resolveRead!: (saved: Set<string>) => void;
    const getActivityCache = jest.fn(
      () =>
        new Promise<Set<string>>((resolve) => {
          resolveRead = resolve;
        }),
    );
    const setActivityCache = jest.fn();
    const { result, rerender } = renderHook(
      (isAuthenticated: boolean) =>
        useAutoGraderProgress({
          isAuthenticated,
          getActivityCache,
          setActivityCache,
        }),
      { wrapper, initialProps: false },
    );
    expect(getActivityCache).not.toHaveBeenCalled();
    rerender(true);
    await act(async () => {
      await result.current.markCompleted('live');
    });
    await act(async () => {
      resolveRead(new Set(['saved']));
    });
    expect(result.current.finishedTaskUUIDs).toEqual(
      new Set(['live', 'saved']),
    );
    expect(result.current.labProgress).toBe(100);
  });

  it('retries a failed saved-progress read and a failed completion write', async () => {
    listAutoGraders.mockResolvedValue({ data: { data: [{ uuid: 'live' }] } });
    const getActivityCache = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(new Set());
    const setActivityCache = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const { result } = renderHook(
      () =>
        useAutoGraderProgress({
          isAuthenticated: true,
          getActivityCache,
          setActivityCache,
        }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.agsError).toMatch(/load your saved/),
    );
    await act(async () => {
      await result.current.markCompleted('live');
    });
    expect(result.current.finishedTaskUUIDs.size).toBe(0);
    act(() => result.current.retryAutoGraders());
    await waitFor(() => expect(result.current.agsError).toBeNull());
    expect(listAutoGraders).toHaveBeenCalledTimes(1);
    expect(getActivityCache).toHaveBeenCalledTimes(2);
    expect(setActivityCache).toHaveBeenCalledTimes(2);
    expect(result.current.finishedTaskUUIDs.has('live')).toBe(true);
  });

  it('loads the entire catalog before enabling scoring when the server caps a page', async () => {
    listAutoGraders
      .mockResolvedValueOnce({ data: { totalCount: 2, data: [{ uuid: 'a' }] } })
      .mockResolvedValueOnce({
        data: { totalCount: 2, data: [{ uuid: 'b' }] },
      });
    const { result } = renderProgress();
    await waitFor(() => expect(result.current.agsLoaded).toBe(true));
    expect(result.current.autoGraders.map((grader) => grader.uuid)).toEqual([
      'a',
      'b',
    ]);
    expect(listAutoGraders.mock.calls.map((args) => args[8])).toEqual([0, 1]);
  });

  it('merges live-only tasks before and after the catalog and keeps a single row per UUID', async () => {
    let finishCatalog!: (value: unknown) => void;
    listAutoGraders.mockReturnValue(
      new Promise((resolve) => {
        finishCatalog = resolve;
      }),
    );
    const { result, submitScore } = renderProgress();
    act(() => result.current.observeGrader({ uuid: 'early', name: 'Task 1' }));
    expect(result.current.autoGraders.map((task) => task.uuid)).toEqual([
      'early',
    ]);
    expect(submitScore).not.toHaveBeenCalled();
    await act(async () =>
      finishCatalog({ data: { data: [{ uuid: 'catalog', name: 'Task 2' }] } }),
    );
    act(() => {
      result.current.observeGrader({ uuid: 'late', name: 'Task 3' });
      result.current.observeGrader({ uuid: 'catalog', name: 'Task 2 updated' });
    });
    await act(async () => {
      await result.current.markCompleted('late');
    });
    expect(result.current.autoGraders.map((task) => task.name)).toEqual([
      'Task 1',
      'Task 2 updated',
      'Task 3',
    ]);
    expect(result.current.labProgress).toBe(33);
  });

  it('orders numbered questions naturally and gives unnumbered tasks a consistent position', async () => {
    const graders = [
      { uuid: 'c', name: 'Task 10' },
      {
        uuid: 'b',
        name: 'Same',
        metadata: { rangeOsUI: { quizQuestion: { questionId: 'q2' } } },
      },
      { uuid: 'd', name: 'Task 2' },
      {
        uuid: 'e',
        name: 'First alphabetically',
        metadata: { rangeOsUI: { quizQuestion: { questionId: 'q10' } } },
      },
      {
        uuid: 'a',
        name: 'Same',
        metadata: { rangeOsUI: { quizQuestion: { questionId: 'q2' } } },
      },
    ];
    listAutoGraders.mockResolvedValue({ data: { data: graders } });
    const { result } = renderProgress();
    await waitFor(() => expect(result.current.agsLoaded).toBe(true));
    expect(result.current.autoGraders.map((grader) => grader.uuid)).toEqual([
      'a',
      'b',
      'e',
      'd',
      'c',
    ]);
  });

  it('passes the authored scenario ID to consoles and checkpoint completion', async () => {
    listAutoGraders.mockResolvedValue({ data: { data: [] } });
    const setActivityCache = jest.fn();
    const { result } = renderHook(
      () =>
        useAutoGraderProgress({
          setActivityCache,
          scenarioContent: { uuid: 'authored-id', name: 'Scenario' },
        }),
      { wrapper },
    );
    await act(async () => {
      result.current.markCompleted('grader-id', 'Checkpoint One');
    });
    expect(setActivityCache).toHaveBeenCalledWith(
      'Scenario',
      'grader-id',
      'Checkpoint One',
      'authored-id',
    );
    expect(result.current.activityId).toBe('authored-id');
    expect(result.current.finishedTaskUUIDs.has('grader-id')).toBe(true);
  });

  it('auto-passes a scenario whose autograder list is genuinely empty', async () => {
    listAutoGraders.mockResolvedValue({ data: { data: [] } });

    const { result, submitScore } = renderProgress();

    await waitFor(() => expect(result.current.agsLoaded).toBe(true));
    expect(result.current.agsError).toBeNull();
    expect(submitScore).toHaveBeenCalledWith(
      expect.objectContaining({
        scoreData: expect.objectContaining({
          allCompleted: true,
          totalTasks: 0,
        }),
      }),
    );
  });

  it('does not pass the scenario when the autograder fetch keeps failing', async () => {
    listAutoGraders.mockRejectedValue({ response: { status: 401 } });

    const { result, submitScore } = renderProgress();
    await runRetries();

    await waitFor(() => expect(result.current.agsError).not.toBeNull());
    expect(listAutoGraders).toHaveBeenCalledTimes(1);
    expect(result.current.agsLoaded).toBe(false);
    expect(submitScore).not.toHaveBeenCalled();
  });

  it('treats a response without a list as a failure, not an empty scenario', async () => {
    listAutoGraders.mockResolvedValue({ data: {} });

    const { result, submitScore } = renderProgress();
    await runRetries();

    await waitFor(() => expect(result.current.agsError).not.toBeNull());
    expect(submitScore).not.toHaveBeenCalled();
  });

  it('recovers when a retry succeeds', async () => {
    listAutoGraders
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValue({
        data: { data: [{ uuid: 'ag-1', name: 'Task 1' }] },
      });

    const { result, submitScore } = renderProgress();
    await runRetries();

    await waitFor(() => expect(result.current.agsLoaded).toBe(true));
    expect(result.current.autoGraders).toHaveLength(1);
    expect(result.current.agsError).toBeNull();
    // one autograder still to complete, so nothing is submitted yet
    expect(submitScore).not.toHaveBeenCalled();
  });

  it('retryAutoGraders fetches again after the error is shown', async () => {
    listAutoGraders.mockRejectedValue(new Error('down'));

    const { result, submitScore } = renderProgress();
    await runRetries();
    await waitFor(() => expect(result.current.agsError).not.toBeNull());

    listAutoGraders.mockResolvedValue({ data: { data: [] } });
    act(() => result.current.retryAutoGraders());

    await waitFor(() => expect(result.current.agsLoaded).toBe(true));
    expect(result.current.agsError).toBeNull();
    expect(submitScore).toHaveBeenCalledTimes(1);
  });
});
