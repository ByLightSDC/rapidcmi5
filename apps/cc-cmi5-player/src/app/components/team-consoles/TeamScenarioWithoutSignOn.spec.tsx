import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { render, screen } from '@testing-library/react';
import { setAuJson } from '../../redux/auReducer';
import { store } from '../../redux/store';
import { defaultCourseAuData } from '../../session/constants';
import {
  TeamScenarioContext,
  type iTeamScenarioContext,
} from './TeamScenarioContext';
import TeamScenarioExercise from './TeamScenarioExercise';

// The shared test setup cannot load these modules, or they draw parts that no case here reads.
jest.mock('@rapid-cmi5/ui', () => ({
  OverflowTypography: () => null,
  TabMainUi: jest.requireActual('@mui/material').Tab,
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));
jest.mock('@rapid-cmi5/keycloak', () => ({
  keycloakUiReducer: (state = {}) => state,
}));
jest.mock('../scenario/TimeClock', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./list-views/RangeResources', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./queries/TeamVMUpdates', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./queries/TeamContainerUpdates', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./queries/TeamConsoleUpdates', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../session/AuManager', () => ({
  AuManagerContext: jest.requireActual('react').createContext({}),
}));
jest.mock('../../utils/LmsStatementManager', () => ({}));
jest.mock('../../debug', () => ({
  debugLog: () => null,
  debugLogError: () => null,
  logger: { debug: () => null, warn: () => null },
}));
jest.mock('../scenario/ScenarioConsoleTab', () => ({ routeDelim: '/' }));
jest.mock('../scenario/console/ConsoleContext', () => ({
  ConsoleProvider: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../scenario/console/ConsolesDisplay', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}));

// A made-up exercise that is already open, so the block draws without a service.
const openExercise: iTeamScenarioContext = {
  isContextInitialized: true,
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

// Late work of a case ends within that case, not in the next one.
afterEach(() => new Promise((resolve) => setTimeout(resolve, 20)));

function renderSlide(
  lesson: Partial<typeof defaultCourseAuData>,
  Lesson: (props: { children: ReactNode }) => ReactNode,
) {
  store.dispatch(setAuJson({ ...defaultCourseAuData, ...lesson }));
  render(
    <Provider store={store}>
      <Lesson>
        <p>The rest of the slide</p>
        <TeamScenarioExercise
          auProps={{}}
          content={{ uuid: 'team-lab', name: 'Team lab' }}
        />
      </Lesson>
    </Provider>,
  );
}

const withoutSignOn = ({ children }: { children: ReactNode }) => children;
const withSignOn = ({ children }: { children: ReactNode }) => (
  <TeamScenarioContext.Provider value={openExercise}>
    {children}
  </TeamScenarioContext.Provider>
);

it('opens the team exercise in a lesson with team sign-on', async () => {
  renderSlide({ teamSSOEnabled: true }, withSignOn);

  expect(await screen.findByTestId('team-scenario-ready')).toBeTruthy();
  expect(screen.getByText('The rest of the slide')).toBeTruthy();
  expect(screen.queryByTestId('team-scenario-access-alert')).toBeNull();
});

const individualSetup =
  /is set up for an individual lab, and individual labs and team exercises cannot run in the same lesson yet/;

describe('a team exercise in a lesson without team sign-on', () => {
  it.each([
    [
      'says that the lesson is not set up for it',
      {},
      /needs team sign-on, and this lesson is not set up for it/,
    ],
    [
      'names the setup for an individual lab by id',
      { rangeosScenarioUUID: 'own-lab', teamSSOEnabled: true },
      individualSetup,
    ],
    [
      'names the setup for an individual lab by name',
      { rangeosScenarioName: 'Own lab', teamSSOEnabled: true },
      individualSetup,
    ],
  ])('%s and keeps the slide', (_case, lesson, reason) => {
    renderSlide(lesson, withoutSignOn);

    expect(screen.getByText('The rest of the slide')).toBeTruthy();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Team exercise "Team lab"');
    expect(alert.textContent).toMatch(reason);
    expect(alert.textContent).toContain('Contact your instructor');
    expect(alert.textContent).not.toMatch(/reload|session|failed/i);
  });

  it('claims no individual lab when the lesson keeps only the setup of one', () => {
    const slide = {
      slideTitle: 'Team exercise',
      filepath: 'team.md',
      content:
        ':::consoles\n```json\n{"uuid":"team-lab","name":"Team lab"}\n```\n:::',
    };
    renderSlide(
      {
        rangeosScenarioUUID: 'removed-lab',
        teamSSOEnabled: true,
        slides: [slide],
      },
      withoutSignOn,
    );

    const text = screen.getByRole('alert').textContent;
    expect(text).toMatch(individualSetup);
    expect(text).not.toMatch(/(has|contains|with) an individual lab/i);
    expect(text).not.toMatch(/sign-(on|in)/i);
  });
});
