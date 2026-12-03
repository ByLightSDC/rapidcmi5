import { useContext, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { DevopsApiClient } from '@rangeos-nx/frontend/clients/devops-api';
import { Topic } from '@rangeos-nx/frontend/clients/hooks';
import { AuManagerContext } from '../../session/AuManager';
import {
  TeamScenarioContext,
  TeamScenarioContextProvider,
} from './TeamScenarioContext';

const mockDispatch = jest.fn();
jest.mock('react-redux', () => ({ useDispatch: () => mockDispatch }));

jest.mock('@rangeos-nx/frontend/clients/devops-api', () => ({
  DevopsApiClient: { rangeList: jest.fn(), scenariosListByRangeId: jest.fn() },
}));
jest.mock('@rangeos-nx/frontend/clients/hooks', () => ({
  queryHooksConfig: { headers: { Authorization: 'fixture' } },
  Topic: { Scenario: 'scenario', ResourceAutoGrader: 'grader' },
}));
jest.mock('../../dev/scenarioFixture.config', () => ({
  scenarioFixture: {
    scenarioId: 'test-scenario',
    name: 'test_rta',
    status: 'Ready',
    graders: [{ name: 'First task' }, { name: 'Second task' }],
    vms: [],
    containers: [],
  },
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
jest.mock('../scenario/console/ConsolesDisplay', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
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
  const { result } = renderHook(() => useContext(TeamScenarioContext), {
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
        result.current.loadScenario(id, id, 'activity'),
      ),
    );
  });
  expect(DevopsApiClient.rangeList).toHaveBeenCalledTimes(1);
  expect(DevopsApiClient.scenariosListByRangeId).toHaveBeenCalledTimes(2);
  act(() =>
    result.current.setUpdate(
      'A',
      {
        uuid: 'one',
        autograder: { name: 'First task' },
        result: { success: true },
      },
      Topic.ResourceAutoGrader,
    ),
  );
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      payload: expect.objectContaining({
        severity: 'success',
        message: 'Autograder passed\nFirst task',
      }),
    }),
  );
  expect(submitScore).not.toHaveBeenCalled();
  act(() =>
    result.current.setUpdates(
      'A',
      [{ uuid: 'one' }, { uuid: 'two' }],
      Topic.ResourceAutoGrader,
    ),
  );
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

  const topic = Topic.ResourceAutoGrader;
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
  expect(result.current.getUpdates('B', topic).one.result.success).toBe(false);
});

it('updates seeded offline graders through the live update path and resets without remounting', async () => {
  global.structuredClone ??= (value) => JSON.parse(JSON.stringify(value));
  const fixture = require('../../dev/graderFixture');
  const content = {
    uuid: fixture.fixtureScenarioId,
    name: 'test_rta',
    rc5id: 'offline-activity',
  };
  const initialScenarios = [fixture.createGraderFixture(content)];
  const graderId = fixture.getFixtureGraderRows(content)[0].uuid;
  const topic = Topic.ResourceAutoGrader;
  const { result } = renderHook(() => useContext(TeamScenarioContext), {
    wrapper: ({ children }) => (
      <TeamScenarioContextProvider
        isEnabled
        initialScenarios={initialScenarios}
        liveUpdatesEnabled={false}
      >
        {children}
      </TeamScenarioContextProvider>
    ),
  });
  const scenarioId = content.uuid;
  const count = fixture.getFixtureGraderRows(content).length;
  expect(
    Object.keys(result.current.getUpdates(scenarioId, topic)),
  ).toHaveLength(count);
  expect(result.current.getAutogradersPercentComplete(scenarioId)).toBe(0);
  expect(result.current.isContextInitialized).toBe(true);
  const emit = (success: boolean) =>
    act(() => {
      const row = result.current.getUpdates(scenarioId, topic)[graderId];
      result.current.setUpdate(
        scenarioId,
        {
          ...row,
          result: { success, answers: { performance: success ? 1 : 0 } },
        },
        topic,
      );
    });
  mockDispatch.mockClear();
  emit(false);
  emit(false);
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      payload: expect.objectContaining({
        severity: 'warning',
        message: expect.stringContaining('Autograder failed'),
      }),
    }),
  );
  expect(result.current.getAutogradersPercentComplete(scenarioId)).toBe(0);
  emit(true);
  expect(result.current.getAutogradersPercentComplete(scenarioId)).toBe(
    100 / count,
  );
  emit(false);
  expect(result.current.getAutogradersPercentComplete(scenarioId)).toBe(
    100 / count,
  );
  const beforeReset = result.current.getScenario(content.uuid);
  act(() => result.current.resetSeededScenarios?.());
  expect(result.current.getAutogradersPercentComplete(scenarioId)).toBe(0);
  expect(result.current.getScenario(content.uuid)).toBe(beforeReset);
  expect(
    initialScenarios[0].updatesByTopic[topic][graderId].result,
  ).toBeUndefined();
  const calls = (DevopsApiClient.rangeList as jest.Mock).mock.calls.length;
  await act(async () => {
    await result.current.loadScenario('unknown', 'Unknown', 'unknown');
  });
  expect(DevopsApiClient.rangeList).toHaveBeenCalledTimes(calls);
});
