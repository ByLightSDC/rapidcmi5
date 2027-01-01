import { type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { DevopsApiClient } from '@rapid-cmi5/range-api-client';
import { Topic } from '@rapid-cmi5/range-data-access';
import { AuManagerContext } from '../../session/AuManager';
import {
  TeamScenarioContextProvider,
  useTeamScenario,
} from './TeamScenarioContext';

jest.mock('@rapid-cmi5/range-api-client', () => ({
  DevopsApiClient: { rangeList: jest.fn(), scenariosListByRangeId: jest.fn() },
}));
jest.mock('@rapid-cmi5/range-data-access', () => ({
  queryHooksConfig: { headers: { Authorization: 'fixture' } },
  Topic: { Scenario: 'scenario', ResourceAutoGrader: 'grader' },
}));
jest.mock('../../session/AuManager', () => ({
  AuManagerContext: jest.requireActual('react').createContext({}),
}));
jest.mock('../../debug', () => ({
  debugLog: jest.fn(),
  debugLogError: jest.fn(),
}));
jest.mock('../../utils/LmsStatementManager', () => ({}));
jest.mock('../scenario/ScenarioConsoleTab', () => ({ routeDelim: '/' }));
jest.mock('../scenario/console/ConsoleContext', () => ({
  ConsoleProvider: ({ children }: { children: ReactNode }) => children,
}));

it('shares discovery and scores early completions against the full catalog', async () => {
  // The jsdom test window lacks the browser structuredClone API.
  global.structuredClone ??= (value) => JSON.parse(JSON.stringify(value));
  (DevopsApiClient.rangeList as jest.Mock).mockResolvedValue({
    data: { data: [{ uuid: 'range' }] },
  });
  (DevopsApiClient.scenariosListByRangeId as jest.Mock).mockImplementation(
    async (_range, _uuid, name) => ({ data: { data: [{ uuid: name }] } }),
  );
  const submitScore = jest.fn();
  const { result } = renderHook(() => useTeamScenario(), {
    wrapper: ({ children }) => (
      <AuManagerContext.Provider value={{ submitScore } as any}>
        <TeamScenarioContextProvider isEnabled>
          {children}
        </TeamScenarioContextProvider>
      </AuManagerContext.Provider>
    ),
  });
  await act(async () => {
    await Promise.all(
      ['A', 'A', 'B'].map((id) =>
        result.current.loadScenario({ uuid: id, name: id }),
      ),
    );
  });
  // A score goes to the exercise that a slide registered for the deployment.
  act(() => {
    result.current.registerExercise('A', 'activity');
  });
  expect(DevopsApiClient.rangeList).toHaveBeenCalledTimes(1);
  expect(DevopsApiClient.scenariosListByRangeId).toHaveBeenCalledTimes(2);
  act(() =>
    result.current.setUpdate(
      'A',
      { uuid: 'one', result: { success: false } },
      Topic.ResourceAutoGrader,
    ),
  );
  expect(submitScore).not.toHaveBeenCalled();
  act(() =>
    result.current.setUpdates(
      'A',
      [{ uuid: 'one' }, { uuid: 'two' }],
      Topic.ResourceAutoGrader,
    ),
  );
  expect(submitScore).not.toHaveBeenCalled();
  const topic = Topic.ResourceAutoGrader;
  const report = (uuid: string, success: boolean) =>
    act(() =>
      result.current.setUpdate('A', { uuid, result: { success } }, topic),
    );
  report('one', true);
  expect(submitScore).not.toHaveBeenCalled();
  report('two', false);
  expect(submitScore).toHaveBeenCalledTimes(1);
  expect(submitScore).toHaveBeenCalledWith(
    expect.objectContaining({
      scoreData: expect.objectContaining({
        totalTasks: 2,
        completedTasks: 1,
        allCompleted: false,
      }),
    }),
  );

  act(() =>
    result.current.setUpdate(
      'A',
      { uuid: 'two', result: { success: true } },
      topic,
    ),
  );
  act(() =>
    result.current.setUpdate(
      'A',
      { uuid: 'one', result: { success: false } },
      topic,
    ),
  );
  expect(submitScore).toHaveBeenLastCalledWith(
    expect.objectContaining({
      scoreData: expect.objectContaining({
        completedTasks: 2,
        allCompleted: true,
      }),
    }),
  );
  act(() =>
    result.current.setUpdates('A', [{ uuid: 'one', name: 'Updated' }], topic),
  );
  expect(result.current.getUpdates('A', topic).one).toMatchObject({
    name: 'Updated',
    result: { success: true },
  });
  act(() =>
    result.current.setUpdate(
      'B',
      { uuid: 'one', result: { success: false } },
      topic,
    ),
  );
  act(() => {
    result.current.registerExercise('B', 'other');
    result.current.setUpdates('B', [{ uuid: 'one' }], topic);
  });
  expect(submitScore).toHaveBeenLastCalledWith(
    expect.objectContaining({
      scoreData: expect.objectContaining({ totalTasks: 1, completedTasks: 0 }),
    }),
  );
  expect(result.current.getUpdates('B', topic).one.result.success).toBe(false);
});
