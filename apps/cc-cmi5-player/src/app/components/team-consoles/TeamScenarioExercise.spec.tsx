import { useContext } from 'react';
import { act, render } from '@testing-library/react';
import { Topic } from '@rangeos-nx/frontend/clients/hooks';
import { logger } from '../../debug';
import { AuManagerContext } from '../../session/AuManager';
import { sendScenarioEventVerb } from '../../utils/LmsStatementManager';
import { ConsoleProvider } from '../scenario/console/ConsoleContext';
import {
  TeamScenarioContext,
  TeamScenarioContextProvider,
} from './TeamScenarioContext';
import TeamScenarioExercise from './TeamScenarioExercise';

jest.mock('@rapid-cmi5/ui', () => ({
  OverflowTypography: () => null,
  TabMainUi: jest.requireActual('@mui/material').Tab,
}));
jest.mock('../scenario/TimeClock', () => () => null);
jest.mock('./list-views/RangeResources', () => () => null);
jest.mock('./queries/TeamVMUpdates', () => () => null);
jest.mock('./queries/TeamContainerUpdates', () => () => null);
jest.mock('./queries/TeamConsoleUpdates', () => () => null);

jest.mock('@rangeos-nx/frontend/clients/hooks', () => ({
  getErrorMessageDetail: (error: unknown) => error,
  queryHooksConfig: { headers: { Authorization: 'dummy' } },
  Topic: { Scenario: 'scenario', ResourceAutoGrader: 'autograder' },
}));
jest.mock('@rangeos-nx/frontend/clients/devops-api', () => ({
  DeployedScenarioDetailStatusEnum: { Ready: 'ready' },
  DevopsApiClient: {
    rangeList: async () => ({ data: { data: [{ uuid: 'range' }] } }),
    scenariosListByRangeId: async () => ({
      data: { data: [{ uuid: 'deployed-id', status: 'ready' }] },
    }),
  },
}));
jest.mock('../../session/AuManager', () => ({
  AuManagerContext: jest.requireActual('react').createContext({}),
}));
jest.mock('../../utils/LmsStatementManager', () => ({
  sendScenarioEventVerb: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../debug', () => ({
  debugLog: jest.fn(),
  debugLogError: jest.fn(),
  logger: { warn: jest.fn() },
}));
jest.mock('../scenario/ScenarioConsoleTab', () => ({ routeDelim: '/' }));
jest.mock('../scenario/console/ConsoleContext', () => ({
  ConsoleProvider: jest.fn(({ children }) => children),
}));
jest.mock('../scenario/console/ConsolesDisplay', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));

// The test DOM lacks structuredClone. The scenario defaults contain only plain data.
globalThis.structuredClone ??= (value) => JSON.parse(JSON.stringify(value));

// The lesson panel feeds grader updates through the context, so the tests take the same route.
let setUpdates: (id: string, data: unknown[], topic: Topic) => void;
function ContextProbe() {
  setUpdates = useContext(TeamScenarioContext).setUpdates;
  return null;
}

function exercise(cmi5QuizId: string | undefined, submitScore: jest.Mock) {
  return (
    <AuManagerContext.Provider value={{ submitScore } as any}>
      <TeamScenarioContextProvider isEnabled>
        <ContextProbe />
        <TeamScenarioExercise
          key={cmi5QuizId}
          auProps={{}}
          content={{
            uuid: 'scenario-id',
            name: 'Lab',
            rc5id: 'other-id',
            cmi5QuizId,
          }}
        />
      </TeamScenarioContextProvider>
    </AuManagerContext.Provider>
  );
}

it('submits an empty grader list once per exercise on a reused deployment', async () => {
  jest.clearAllMocks();
  const first = jest.fn();
  const second = jest.fn();
  const { findByTestId, rerender } = render(exercise('first', first));
  await findByTestId('team-scenario-ready');
  const empty = () => setUpdates('deployed-id', [], Topic.ResourceAutoGrader);
  act(empty);
  rerender(exercise('second', second));
  await findByTestId('team-scenario-ready');
  act(empty);
  act(empty);

  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  expect(second.mock.calls[0][0]).toMatchObject({
    activityContent: { uuid: 'scenario-id', cmi5QuizId: 'second' },
    scoreData: { allCompleted: true, totalTasks: 0 },
  });
});

it.each([
  ['lab/?#%2F', 'lab/?#%2F'],
  [undefined, 'scenario-id'],
])(
  'links console opens and outcomes for %s and a second exercise under one provider',
  async (cmi5QuizId, expectedId) => {
    jest.clearAllMocks();
    const submitScore = jest.fn();
    const { findByTestId, rerender } = render(
      exercise(cmi5QuizId, submitScore),
    );
    await findByTestId('team-scenario-ready');
    act(() => {
      setUpdates('deployed-id', [], Topic.ResourceAutoGrader);
    });
    const { onScenarioEvent } = jest.mocked(ConsoleProvider).mock.calls[0][0];
    jest.mocked(sendScenarioEventVerb).mockRejectedValueOnce({
      response: { status: 403 },
      config: { headers: { Authorization: 'dummy' } },
    });
    await onScenarioEvent!('console_open', 'deployed-id', { title: 'VM' });

    expect(logger.warn).toHaveBeenCalledWith(
      'Failed to send scenario event',
      { status: 403 },
      'lms',
    );
    expect(submitScore.mock.calls[0][0].activityContent).toMatchObject({
      uuid: 'scenario-id',
      cmi5QuizId: expectedId,
    });
    expect(sendScenarioEventVerb).toHaveBeenLastCalledWith(
      'deployed-id',
      'console_open',
      { title: 'VM' },
      expectedId,
    );

    const secondSubmitScore = jest.fn();
    rerender(exercise('second-lab', secondSubmitScore));
    await findByTestId('team-scenario-ready');
    await onScenarioEvent!('console_open', 'deployed-id', { title: 'VM' });
    act(() => {
      setUpdates(
        'deployed-id',
        [{ uuid: 'task', result: { success: true } }],
        Topic.ResourceAutoGrader,
      );
    });
    expect(submitScore).toHaveBeenCalledTimes(1);
    expect(secondSubmitScore.mock.calls[0][0].activityContent).toMatchObject({
      uuid: 'scenario-id',
      cmi5QuizId: 'second-lab',
    });
    expect(sendScenarioEventVerb).toHaveBeenLastCalledWith(
      'deployed-id',
      'console_open',
      { title: 'VM' },
      'second-lab',
    );
  },
);
