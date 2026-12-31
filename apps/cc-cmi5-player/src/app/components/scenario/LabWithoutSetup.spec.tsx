import type { ComponentProps, ContextType, ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, render, screen } from '@testing-library/react';
import { Topic } from '@rapid-cmi5/range-data-access';
import auReducer, { initialState } from '../../redux/auReducer';
import { defaultCourseAuData } from '../../session/constants';
import {
  isScenarioAccessIssue,
  type ScenarioAccessIssue,
} from '../../utils/accessErrors';
import {
  TeamScenarioContext,
  type iTeamScenarioContext,
} from '../team-consoles/TeamScenarioContext';
import TeamScenarioExercise from '../team-consoles/TeamScenarioExercise';
import ScenarioAccessAlert from './ScenarioAccessAlert';
import ScenarioConsoles from './ScenarioConsoles';
import { ScenarioUpdatesContext } from './ScenarioUpdatesContext';

// The shared test setup cannot load these modules, or they draw parts that no case here reads.
jest.mock('@rapid-cmi5/ui', () => {
  const Button = ({ children, onClick }: ComponentProps<'button'>) => (
    <button onClick={onClick}>{children}</button>
  );
  return {
    ...jest.requireActual('../testSupport/controls').controls,
    ButtonMainUi: Button,
    ButtonMinorUi: Button,
    OverflowTypography: () => null,
    TabMainUi: jest.requireActual('@mui/material').Tab,
    maxFormWidths: {},
    useCoursePresentation: () => ({}),
    useLessonThemeStyles: () => ({}),
  };
});
jest.mock('@rapid-cmi5/keycloak', () => ({}));
jest.mock('../../session/AuManager', () => ({
  AuManagerContext: jest.requireActual('react').createContext({}),
}));
jest.mock('../../hooks/useCMI5Session', () => ({ numRetries: 5 }));
jest.mock('../../utils/LmsStatementManager', () => ({}));
jest.mock('../../debug', () => ({
  debugLog: () => null,
  debugLogError: () => null,
  logger: { debug: () => null, warn: () => null },
}));
jest.mock('../CourseModals', () => ({ classChangeModalId: 'class' }));
jest.mock('./ScenarioConsoleTab', () => ({ routeDelim: '/' }));
jest.mock('./console/ConsoleContext', () => ({
  ConsoleProvider: ({ children }: { children: ReactNode }) => children,
  ScenarioActivityIdContext: jest.requireActual('react').createContext(''),
}));
jest.mock('./IndividualGraders', () => ({
  useIndividualGraders: () => ({ autoGraders: [] }),
}));
jest.mock('./hooks/useAutoGraderProgress', () => ({
  scenarioActivityId: () => '',
  useScenarioScore: () => undefined,
}));
jest.mock('./ScenarioProgress', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./TimeClock', () => ({ __esModule: true, default: () => null }));
jest.mock('./list-views/RangeResources', () => ({
  __esModule: true,
  default: ({ title = 'Machines' }: { title?: string }) => <p>{title}</p>,
}));
jest.mock('../team-consoles/list-views/RangeResources', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../team-consoles/queries/TeamVMUpdates', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../team-consoles/queries/TeamContainerUpdates', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../team-consoles/queries/TeamConsoleUpdates', () => ({
  __esModule: true,
  default: () => null,
}));

type LessonSetup = Partial<typeof defaultCourseAuData>;
type PlayerState = Partial<typeof initialState>;

function renderSlide(
  lesson: LessonSetup,
  {
    state,
    isTestMode = false,
    promptClassId = false,
    children,
    Lesson = ({ children: slide }) => slide,
  }: {
    state?: PlayerState;
    isTestMode?: boolean;
    promptClassId?: boolean;
    children?: ReactNode;
    Lesson?: (props: { children: ReactNode }) => ReactNode;
  } = {},
) {
  const auJson = { ...defaultCourseAuData, ...lesson };
  const store = configureStore({
    reducer: { au: auReducer },
    preloadedState: { au: { ...initialState, ...state, auJson } },
  });
  render(
    <Provider store={store}>
      <Lesson>
        <p>The rest of the slide</p>
        <ScenarioConsoles
          auProps={{ isTestMode }}
          content={{ uuid: 'own-lab', name: 'Own lab', promptClassId }}
        />
        {children}
      </Lesson>
    </Provider>,
  );
}

const notSetUp = /This lesson is not set up for an individual lab/;
const teamSetup =
  /set up for team sign-on and not for an individual lab, and individual labs and team exercises cannot run in the same lesson yet/;

function expectReason(text: string | null, reason: RegExp) {
  expect(text).toContain('Lab "Own lab" can\'t run in this lesson');
  expect(text).toMatch(reason);
  expect(text).toContain('You can still use the rest of the lesson');
  expect(text).toContain('Contact your instructor');
  expect(text).not.toMatch(/reload|session|failed|try again/i);
}

describe('the reason a lesson cannot run an individual lab', () => {
  const cases: [ScenarioAccessIssue['kind'], RegExp][] = [
    ['noIndividualLab', notSetUp],
    ['individualWithTeam', teamSetup],
  ];
  it.each(cases)('is told to the learner for %s', (kind, reason) => {
    const issue = { kind, scenarioName: 'Own lab' };
    render(<ScenarioAccessAlert issue={issue} />);

    expectReason(screen.getByRole('alert').textContent, reason);
    expect(isScenarioAccessIssue(issue)).toBe(true);
  });
});

describe('a lab in a lesson without the setup for one', () => {
  it.each<[string, LessonSetup, RegExp]>([
    ['no setup', {}, notSetUp],
    [
      'fields that are missing',
      { rangeosScenarioUUID: undefined, rangeosScenarioName: undefined },
      notSetUp,
    ],
    ['team sign-on switched off', { teamSSOEnabled: false }, notSetUp],
    ['the setup for team sign-on only', { teamSSOEnabled: true }, teamSetup],
  ])('says at once that it cannot run, with %s', (_case, lesson, reason) => {
    renderSlide(lesson);

    expectReason(screen.getByRole('alert').textContent, reason);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('The rest of the slide')).toBeTruthy();
  });

  it('says the same in test mode', () => {
    renderSlide({}, { isTestMode: true });

    expectReason(screen.getByRole('alert').textContent, notSetUp);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

it.each([
  [false, 'Lab · One person'],
  [true, 'Lab · Class'],
] as const)(
  'identifies the lab audience for a class prompt of %s',
  (promptClassId, heading) => {
    renderSlide({}, { promptClassId });
    expect(screen.getByText(heading)).toBeTruthy();
  },
);

it('names the failed lab one heading level below the slide title', () => {
  renderSlide(
    { rangeosScenarioUUID: 'own-lab' },
    { state: { rangeDataError: 'Please check the lesson.' } },
  );
  expect(
    screen.getByRole('heading', { name: 'Own lab', level: 2 }),
  ).toBeTruthy();
});

it.each([
  { promptClassId: false, classId: '', offersChange: false },
  { promptClassId: true, classId: '', offersChange: true },
  { promptClassId: false, classId: 'first', offersChange: true },
])(
  'offers a class change on start failure with prompt=$promptClassId and class=$classId',
  ({ promptClassId, classId, offersChange }) => {
    renderSlide(
      { rangeosScenarioUUID: 'own-lab', promptClassId },
      { state: { classId, rangeDataError: 'Please check the lesson.' } },
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(
      Boolean(screen.queryByRole('button', { name: 'Change class' })),
    ).toBe(offersChange);
  },
);

describe.each<[string, LessonSetup]>([
  ['by id', { rangeosScenarioUUID: 'own-lab' }],
  ['by name', { rangeosScenarioName: 'Own lab' }],
  [
    'with a class',
    {
      rangeosScenarioUUID: 'own-lab',
      rangeosScenarioName: 'Own lab',
      promptClassId: true,
    },
  ],
  [
    'beside team sign-on',
    { rangeosScenarioName: 'Own lab', teamSSOEnabled: true },
  ],
])('a lab in a lesson set up for it %s', (_setup, lesson) => {
  const loading = 'Opening lab…';
  it.each<[string, string, PlayerState]>([
    ['is not connected yet', loading, {}],
    [
      'is connected and has no answer yet',
      loading,
      { isConfigInitialized: true, isSessionInitialized: true },
    ],
    [
      'waits for a retry',
      loading,
      { isRangeDataRetryPending: true, rangeDataAttempts: 2 },
    ],
    [
      'waits for a retry after an error',
      loading,
      {
        isRangeDataRetryPending: true,
        rangeDataAttempts: 2,
        rangeDataError: 'An error. Retrying... 2/5',
      },
    ],
    [
      'waits for the last retry',
      'An error. Retrying... 5/5',
      {
        isRangeDataRetryPending: true,
        rangeDataAttempts: 5,
        rangeDataError: 'An error. Retrying... 5/5',
      },
    ],
    [
      'waits for the accounts of its consoles',
      'Trying again… 2/5',
      { rangeConsoleDataAttempts: 2 },
    ],
  ])('keeps its text while it %s', (_case, text, state) => {
    renderSlide(lesson, { state });

    expect(screen.getByRole('status').textContent).toBe(text);
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps its text in test mode', () => {
    renderSlide(lesson, { isTestMode: true });

    expect(screen.getByRole('status').textContent).toBe(loading);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each<[string, RegExp, PlayerState]>([
    [
      'an access problem',
      /You don't have access to this scenario "Own lab"/,
      { scenarioAccessIssue: { kind: 'forbidden' } },
    ],
    ['a final error', /^No lab.*Try again/, { rangeDataError: 'No lab' }],
    [
      'an error of its consoles',
      /^No accounts.*Try again/,
      { rangeConsoleDataError: 'No accounts' },
    ],
  ])('keeps the message of %s', (_case, message, state) => {
    renderSlide(lesson, { state });

    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('opens when the lab is there', () => {
    renderSlide(lesson, {
      Lesson: ({ children }) => (
        <ScenarioUpdatesContext.Provider value={openLab}>
          {children}
        </ScenarioUpdatesContext.Provider>
      ),
    });

    expect(screen.getByText('Machines')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('the record of a lab', () => {
  const retry = jest.fn();
  const failed = {
    loads: { [Topic.ResourceScenario]: { state: 'failed' as const, retry } },
  };
  const show = (changes: Partial<typeof openLab>) =>
    renderSlide(
      { rangeosScenarioUUID: 'own-lab' },
      {
        Lesson: ({ children }) => (
          <ScenarioUpdatesContext.Provider value={{ ...openLab, ...changes }}>
            {children}
          </ScenarioUpdatesContext.Provider>
        ),
      },
    );

  it('can be asked for again when it fails', () => {
    show(failed);
    expect(screen.getByRole('alert').textContent).toContain(
      'Could not load the lab.',
    );
    expect(screen.queryByTestId('scenario-loading')).toBeNull();
    expect(screen.queryByText('Machines')).toBeNull();
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('is no failure while the learner can still be added to the lab', () => {
    show({ ...failed, isAccessPending: true });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('scenario-loading')).toBeTruthy();
  });

  it('is told with its state, and stays when a later request fails', () => {
    const lab = { name: 'Made-up lab', status: 'Error', message: 'A reason' };
    show({ ...failed, getUpdates: () => ({ lab }) });
    const header = screen.getByTestId('scenario-header');
    expect(header.textContent).toContain('Made-up lab');
    expect(header.textContent).toContain('A reason');
    expect(screen.getByRole('status').textContent).toBe('Not working');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a lesson with a lab and a team exercise', () => {
  const teamBlock = (
    <TeamScenarioExercise
      auProps={{}}
      content={{ uuid: 'team-lab', name: 'Team lab' }}
    />
  );

  it('opens the exercise and gives the reason for the lab with team sign-on', async () => {
    renderSlide(
      { teamSSOEnabled: true },
      {
        children: teamBlock,
        Lesson: ({ children }) => (
          <TeamScenarioContext.Provider value={openExercise}>
            {children}
          </TeamScenarioContext.Provider>
        ),
      },
    );

    expect(await screen.findByTestId('team-scenario-ready')).toBeTruthy();
    expectReason(screen.getByRole('alert').textContent, teamSetup);
  });

  const showTeam = (changes: Partial<iTeamScenarioContext>) => {
    const store = configureStore({ reducer: { au: auReducer } });
    const block = (name: string) => (
      <Provider store={store}>
        <TeamScenarioContext.Provider value={{ ...openExercise, ...changes }}>
          <TeamScenarioExercise auProps={{}} content={{ uuid: name, name }} />
        </TeamScenarioContext.Provider>
      </Provider>
    );
    const { rerender } = render(block('Team lab'));
    return (name: string) => rerender(block(name));
  };

  it('identifies a team lab', () => {
    showTeam({});
    expect(screen.getByText('Lab · Team')).toBeTruthy();
  });

  it('says that it looks for the exercise, and repeats a search that failed', async () => {
    let found: ReturnType<iTeamScenarioContext['getScenario']> = null;
    const loadScenario = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce('No made-up answer')
      .mockImplementationOnce(async () => {
        found = openExercise.getScenario('team-lab');
      });
    showTeam({ getScenario: () => found, loadScenario });
    expect(screen.getByRole('status').textContent).toBe(
      'Loading the exercise...',
    );
    const error = await screen.findByTestId('team-scenario-error');
    expect(error.textContent).toContain('No made-up answer');

    act(() => screen.getByRole('button', { name: 'Try again' }).click());
    expect(screen.queryByTestId('team-scenario-error')).toBeNull();
    expect(await screen.findByTestId('team-scenario-ready')).toBeTruthy();
    expect(loadScenario).toHaveBeenCalledTimes(2);
  });

  it('ignores a late answer for an exercise that the learner has left', async () => {
    let fail: (reason: string) => void = () => undefined;
    const loadScenario = jest
      .fn<Promise<void>, []>(() => new Promise(() => undefined))
      .mockImplementationOnce(
        () => new Promise((_resolve, reject) => (fail = reject)),
      );
    const show = showTeam({ getScenario: () => null, loadScenario });
    show('Next lab');
    expect(loadScenario).toHaveBeenCalledTimes(2);
    await act(async () => fail('No answer for the first one'));
    expect(screen.queryByTestId('team-scenario-error')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      'Loading the exercise...',
    );
  });

  it.each([
    ['Ready', null],
    ['Creating', null],
    ['A new word', null],
    ['Stopped', 'Ended'],
    ['Error', 'Not working'],
  ])(
    'tells the state "%s" of the exercise only if it is final',
    (status, text) => {
      const record = { name: 'Team lab', status };
      const exercise = openExercise.getScenario('team-lab');
      if (!exercise) throw new Error('The exercise is missing.');
      showTeam({
        getScenario: () => ({
          ...exercise,
          updatesByTopic: { [Topic.Scenario]: { 'open-exercise': record } },
        }),
      });
      const header = screen.getByTestId('team-scenario-ready');
      expect(screen.queryByRole('status')?.textContent ?? null).toBe(text);
      expect(
        header.textContent?.includes('State when this page was opened'),
      ).toBe(text !== null);
    },
  );

  it('gives a reason in each block without any setup', () => {
    renderSlide({}, { children: teamBlock });

    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expectReason(
      screen.getByTestId('scenario-access-alert').textContent,
      notSetUp,
    );
    expect(
      screen.getByTestId('team-scenario-access-alert').textContent,
    ).toMatch(/needs team sign-on, and this lesson is not set up for it/);
  });

  it('loads the lab and gives the reason for the exercise with the setup of the lab', () => {
    renderSlide(
      { rangeosScenarioUUID: 'own-lab', teamSSOEnabled: true },
      { children: teamBlock },
    );

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'Team exercise "Team lab" can\'t open in this lesson',
    );
  });
});

// A made-up lab and a made-up exercise that are already open, so the blocks draw
// without a service.
const openLab: ContextType<typeof ScenarioUpdatesContext> = {
  accessRevision: 0,
  isContextInitialized: true,
  isEnabled: true,
  initializationChange: 0,
  consoleStatusChangeCounter: 0,
  containerStatusChangeCounter: 0,
  scenarioStatusChangeCounter: 0,
  vmStatusChangeCounter: 0,
  isAccessPending: false,
  loads: {},
  progress: 'unseen',
  getConsolesByOwner: () => [],
  getLastAddTimeByTopic: () => 0,
  getUpdate: () => undefined,
  getUpdates: () => ({}),
  rangeId: 'example',
  scenarioId: 'open-lab',
  setLoad: () => undefined,
  setInitialized: () => undefined,
  setUpdate: () => undefined,
  setUpdates: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
};

const openExercise: iTeamScenarioContext = {
  isEnabled: true,
  addListener: () => undefined,
  getAutogradersPercentComplete: () => 0,
  getConsolesByOwner: () => [],
  getInitialized: () => true,
  getUpdates: () => ({}),
  getScenario: () => ({
    deployedScenarioId: 'open-exercise',
    scenarioId: 'team-lab',
    scenarioName: 'Team lab',
    rangeId: 'example',
    initialized: {},
    updates: {},
    updatesByTopic: {},
    ownedConsoles: {},
  }),
  loadScenario: async () => undefined,
  registerExercise: () => () => undefined,
  removeListener: () => undefined,
  setUpdate: () => undefined,
  setUpdates: () => undefined,
  autoGraderStatusChangeCounter: 0,
  consoleStatusChangeCounter: 0,
  containerStatusChangeCounter: 0,
  scenarioStatusChangeCounter: 0,
  vmStatusChangeCounter: 0,
};
