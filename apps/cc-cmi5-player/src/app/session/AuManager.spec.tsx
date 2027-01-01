import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import axios, { AxiosError, AxiosResponse } from 'axios';
import type { ComponentType, ReactNode } from 'react';
import { Provider } from 'react-redux';
import { DEFAULT_SLIDE_DWELL_SECONDS } from '@rapid-cmi5/cmi5-build-common';
import { setModal } from '@rapid-cmi5/ui';

import { LaunchScreen, TeamSignIn } from '../components/LaunchScreen';
import { slowConnectionNoticeMs } from '../components/SlowConnectionNotice';
import { numRetries, retryDelay } from '../hooks/useCMI5Session';
import {
  initialState,
  setIsDisplayInitialized,
  setIsSessionInitialized,
  setRangeConsoleData,
  setRangeData,
  setRangeDataAttempts,
  setRangeDataError,
} from '../redux/auReducer';
import { setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import AuManager from './AuManager';
import { cmi5Instance } from './cmi5';
import NoAuManager from './NoAuManager';
import { unitStatementId } from './unitStatementId';

// The session hook, the progress code and the store slices they use are real. The network,
// the cmi5 library, the lesson layout and the shared libraries are replaced.
jest.mock('axios', () => ({
  ...jest.requireActual('axios'),
  __esModule: true,
  default: {
    ...jest.requireActual('axios').default,
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock('@xapi/cmi5', () => ({
  __esModule: true,
  default: { isCmiAvailable: true },
}));

const mockLaunch = { fetch: 'http://localhost/fetch' };

jest.mock('./cmi5', () => {
  const initialize = jest.fn();
  return {
    cmi5Instance: {
      initialize,
      isAuthenticated: true,
      getAuthToken: () => 'token',
      // The library has a date only after its start.
      getInitializedDate: () =>
        initialize.mock.calls.length > 0 ? new Date(0) : undefined,
      getLaunchData: () => ({ contextTemplate: {} }),
      pass: jest.fn(),
      progress: jest.fn(),
      sendXapiStatement: jest.fn(),
      getLaunchParameters: () => ({
        activityId: 'http://localhost/course/unit',
        actor: {},
        endpoint: 'http://localhost/lrs',
        fetch: mockLaunch.fetch,
        registration: 'registration-1',
      }),
      xapi: {
        createState: jest.fn(),
        getState: jest.fn(),
        sendStatement: jest.fn(),
      },
    },
  };
});

// Jest cannot parse some packages behind this library. The manager only needs the parts below.
jest.mock('@rapid-cmi5/ui', () => {
  const displayToaster = jest.fn();
  const emptyModal = { type: '' };
  return {
    ...jest.requireActual('../components/testSupport/controls').controls,
    ButtonMainUi: ({
      children,
      onClick,
    }: {
      children?: ReactNode;
      onClick?: () => void;
    }) => <button onClick={onClick}>{children}</button>,
    config: {
      AUTH_URL: 'http://localhost/auth',
      DEVOPS_API_URL: 'http://localhost',
      DEVOPS_API_CMI_VERSION: '/v1',
    },
    ...jest.requireActual(
      '../../../../../packages/ui/src/lib/redux/commonAppReducer',
    ),
    ctfReducer: (state = {}) => state,
    debugLog: jest.fn(),
    modal: () => emptyModal,
    setModal: jest.fn(),
    useToaster: () => displayToaster,
  };
});

// The test setup replaces the Markdown parser, so no slide reports an activity here.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  getValidDirectiveMap: () => ({
    quiz: [],
    ctf: [],
    codeRunner: [],
    scenario: [],
    consoles: [],
  }),
}));

jest.mock('@rapid-cmi5/range-data-access', () => ({
  queryHooksConfig: { headers: {} },
}));
jest.mock('@rapid-cmi5/range-api-client', () => ({
  overrideDevOpsApiClient: jest.fn(),
}));

// Keep the real scenario wrapper, dwell timer and exit slide. The button saves and submits
// an answer through the manager, as an activity on a slide does.
jest.mock('../components/Menu/MenuLayout', () => {
  const ScenarioWrapper = jest.requireActual(
    '../components/scenario/ScenarioWrapper',
  ).default;
  const ExitSlide = jest.requireActual('../components/ExitSlide').default;
  const { useSlideEngagement } = jest.requireActual(
    '../components/player/useSlideEngagement',
  );
  const { useContext } = jest.requireActual('react');
  const sentinelRef = { current: null };

  const Lesson = () => {
    const { AuManagerContext } = jest.requireActual('./AuManager');
    const { activeTab, setActivityCache, slideData, slides, submitScore } =
      useContext(AuManagerContext);
    useSlideEngagement(activeTab, slideData, sentinelRef);
    const answerQuestion = () => {
      const quiz = { cmi5QuizId: 'quiz-1', questions: [] };
      setActivityCache('Quiz', {
        quizId: quiz.cmi5QuizId,
        slideNumber: activeTab,
        currentQuestion: 1,
      });
      submitScore({
        activityType: 'Quiz',
        activityContent: quiz,
        scoreData: { allAnswers: [], score: 100 },
      });
    };
    return (
      <main>
        {activeTab === slides?.length ? (
          <ExitSlide />
        ) : (
          <button onClick={answerQuestion}>Answer</button>
        )}
      </main>
    );
  };

  return () => (
    <ScenarioWrapper>
      <Lesson />
    </ScenarioWrapper>
  );
});
jest.mock('../components/scenario/ScenarioConsoleTab', () => () => (
  <main>Console</main>
));
jest.mock('../components/scenario/ScenarioAccessCheck', () => () => null);
jest.mock('../components/scenario/console/ConsoleContext', () => ({
  ConsoleProvider: ({ children, guacUser }: any) => (
    <>
      <span>{guacUser}</span>
      {children}
    </>
  ),
}));
jest.mock('../components/scenario/ScenarioUpdatesContext', () => ({
  ScenarioUpdatesContextProvider: ({ children, scenarioIdSel }: any) => (
    <>
      <span>{scenarioIdSel}</span>
      {children}
    </>
  ),
}));
jest.mock('../components/CourseModals', () => () => null);

const post = axios.post as jest.Mock;
const get = axios.get as jest.Mock;
const deployment = { rangeId: 'range', deployedScenarios: ['scenario-1'] };
const initialize = cmi5Instance.initialize as jest.Mock;
const pass = cmi5Instance.pass as jest.Mock;
const progress = cmi5Instance.progress as jest.Mock;
const sendXapiStatement = cmi5Instance.sendXapiStatement as jest.Mock;
const createState = cmi5Instance.xapi?.createState as unknown as jest.Mock;
const getState = cmi5Instance.xapi?.getState as unknown as jest.Mock;
const sendStatement = cmi5Instance.xapi?.sendStatement as unknown as jest.Mock;

const unit = {
  auName: 'Unit',
  dirPath: 'unit',
  rangeosScenarioUUID: 'scenario-1',
  slides: [
    {
      slideTitle: 'Intro',
      filepath: 'intro.md',
      type: 'markdown',
      content: 'Intro',
    },
    {
      slideTitle: 'Lab',
      filepath: 'lab.md',
      type: 'markdown',
      content: ':::scenario',
    },
    {
      slideTitle: 'Summary',
      filepath: 'summary.md',
      type: 'markdown',
      content: 'Summary',
    },
  ],
};

const progressStateId = 'http://localhost/course/unit/states/courseAUProgress';

/** The LRS answers this way when the learner has no saved progress. */
const missingDocument = { response: { status: 404 } };

/** A saved progress document in which only the given slides are finished. */
const savedProgress = (...finishedSlides: string[]) => ({
  progress: {
    auProgress: 0,
    auCompleted: false,
    auPassed: false,
    slideStatus: Object.fromEntries(
      unit.slides.map(({ filepath }) => {
        const isFinished = finishedSlides.includes(filepath);
        return [
          filepath,
          {
            viewed: isFinished,
            completed: isFinished,
            passed: isFinished,
            failed: false,
          },
        ];
      }),
    ),
    activityStatus: {},
  },
  lastUpdated: '2026-01-01T00:00:00.000Z',
  version: '1',
});

const teamUnit = {
  ...unit,
  rangeosScenarioUUID: undefined,
  teamSSOEnabled: true,
};

/** The slides marked as viewed in the progress that was last saved to the LRS. */
const savedViewedSlides = () => {
  const slideStatus: Record<string, { viewed: boolean }> =
    createState.mock.lastCall?.[0].state.progress.slideStatus ?? {};
  return Object.keys(slideStatus).filter((guid) => slideStatus[guid].viewed);
};

/** Lets the start-up requests and the search for the status area finish, but no retry. */
const settle = () => act(() => jest.advanceTimersByTimeAsync(500));

const deferDeployment = () => {
  let finish!: () => void;
  post.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ data: deployment });
    }),
  );
  return finish;
};

const startUnit = async (Manager: ComponentType = AuManager) => {
  render(
    <Provider store={store}>
      <Manager />
    </Provider>,
  );
  await settle();
};

const viewSlide = async (index: number) => {
  act(() => {
    store.dispatch(setActiveTab(index));
  });
  await settle();
};

/** The statement that connects the session. Every other statement is accepted. */
const isConnectionStatement = ({
  statement,
}: {
  statement: { verb: { id: string } };
}) => statement.verb.id.startsWith('http://localhost/auth/');
const connectionAttempts = () =>
  sendStatement.mock.calls.filter(([call]) => isConnectionStatement(call));

const answerConnection = (answer: () => Promise<unknown>) =>
  sendStatement.mockImplementation(async (call) =>
    isConnectionStatement(call) ? answer() : {},
  );
const rejectConnection = async () => {
  throw Object.assign(new Error('Forbidden'), { response: { status: 403 } });
};

/** Leaves the connection open. The result tells how to accept or reject it at a given age. */
const holdConnection = () => {
  let startedAt = 0;
  let accept!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  answerConnection(() => {
    startedAt = Date.now();
    return new Promise((onAccept, onReject) => {
      accept = onAccept;
      reject = onReject;
    });
  });
  const waitUntilAge = (age: number) =>
    act(() => jest.advanceTimersByTimeAsync(startedAt + age - Date.now()));
  return {
    acceptAtAge: async (age: number) => {
      await waitUntilAge(age);
      await act(async () => accept({}));
      await settle();
    },
    rejectAtAge: async (age: number) => {
      await waitUntilAge(age);
      await act(async () => reject({ response: { status: 504 } }));
      await settle();
    },
  };
};

/** Uses everything on the slide and on the exit slide that the learner can press. */
const workThroughLesson = async () => {
  for (const index of [1, unit.slides.length]) {
    await viewSlide(index);
    screen.queryAllByRole('button').forEach((button) => {
      fireEvent.click(button);
    });
    await settle();
  }
  await viewSlide(0);
  await act(() =>
    jest.advanceTimersByTimeAsync(2 * DEFAULT_SLIDE_DWELL_SECONDS * 1000),
  );
};

const expectNothingWritten = () => {
  expect(createState).not.toHaveBeenCalled();
  expect(progress).not.toHaveBeenCalled();
  expect(
    sendStatement.mock.calls.filter(([call]) => !isConnectionStatement(call)),
  ).toEqual([]);
};

const slowConnection = /taking longer than usual/;

const storedSessionId = 'cmi5-initialize-registration-1-unit';

const connectionError = 'The lesson couldn’t connect to save your progress.';

describe('AuManager', () => {
  const originalFetch = global.fetch;
  let statusArea: HTMLElement;
  let servedUnit: object;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    // The exit slide closes the window, which would end the jsdom page.
    jest.spyOn(window, 'close').mockImplementation(() => undefined);

    // The test setup replaces getElementById, so the toolbar's status area is returned here.
    statusArea = document.body.appendChild(document.createElement('div'));
    jest.spyOn(document, 'getElementById').mockReturnValue(statusArea);

    servedUnit = unit;
    mockLaunch.fetch = 'http://localhost/fetch';

    // Only the unit is served. The manager continues without the other two files.
    global.fetch = jest.fn(async (path) => ({
      ok: path === 'config.json',
      json: async () => servedUnit,
    })) as jest.Mock;

    (setModal as unknown as jest.Mock)
      .mockReset()
      .mockReturnValue({ type: 'modal' });
    post.mockReset();
    get.mockReset().mockResolvedValue({ data: [{ password: 'pass' }] });
    createState.mockReset().mockResolvedValue({});
    initialize.mockReset().mockResolvedValue({});
    getState.mockReset().mockImplementation(async ({ stateId }) => {
      if (stateId === progressStateId) throw missingDocument;
      return {};
    });
    sendStatement.mockReset().mockResolvedValue({});
    sendXapiStatement.mockReset().mockResolvedValue({});
    pass.mockReset().mockResolvedValue({});
    progress.mockReset().mockResolvedValue({});

    // The player has one store for the whole page, so each test resets what it uses.
    sessionStorage.clear();
    store.dispatch(setActiveTab(0));
    store.dispatch(setIsDisplayInitialized(false));
    store.dispatch(setIsSessionInitialized(false));
    store.dispatch(setRangeConsoleData(initialState.rangeConsoleData));
    store.dispatch(setRangeData(initialState.rangeData));
    store.dispatch(setRangeDataError(''));
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    statusArea.remove();
    global.fetch = originalFetch;
  });

  it.each([AuManager, NoAuManager])(
    'explains the missing lab settings on %p',
    async (Manager) => {
      post.mockResolvedValue({ data: deployment });
      await startUnit(Manager);
      expect(screen.getByText(/default settings/i)).toBeTruthy();
      expect(screen.getByRole('main')).toBeTruthy();
    },
  );

  it('opens a lesson without a lab quietly when settings are missing', async () => {
    servedUnit = {
      ...unit,
      rangeosScenarioUUID: undefined,
      slides: [unit.slides[0]],
    };
    await startUnit();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.queryByText(/default settings/i)).toBeNull();
  });

  it('loads lab settings when the browser lacks throwIfAborted', async () => {
    post.mockResolvedValue({ data: deployment });
    const serve = global.fetch;
    global.fetch = async (path, options) => {
      if (path !== './cfg.json') return serve(path, options);
      Object.defineProperty(options?.signal, 'throwIfAborted', {
        value: undefined,
      });
      return Object.assign(await serve('config.json'), {
        json: async () => ({ locations: [{ name: 'default', config: {} }] }),
      });
    };
    await startUnit();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.queryByText(/default settings/i)).toBeNull();
  });

  it('opens the lab with defaults if the settings body stalls', async () => {
    post.mockResolvedValue({ data: deployment });
    const serve = global.fetch;
    let signal: AbortSignal | null | undefined;
    global.fetch = async (path, options) => {
      if (path !== './cfg.json') return serve(path, options);
      signal = options?.signal;
      return Object.assign(await serve('config.json'), {
        json: () =>
          new Promise((_, reject) =>
            signal?.addEventListener('abort', () =>
              reject(new Error('Stopped')),
            ),
          ),
      });
    };
    await startUnit();
    expect(screen.queryByRole('main')).toBeNull();
    await act(() => jest.advanceTimersByTimeAsync(slowConnectionNoticeMs));
    await settle();
    expect(screen.getByText(/default settings/i)).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(signal?.aborted).toBe(true);
  });

  it.each([
    [
      'the scenario request fails',
      () =>
        post.mockRejectedValue(
          new AxiosError('Unavailable', undefined, undefined, undefined, {
            status: 503,
            data: {},
          } as AxiosResponse),
        ),
    ],
    [
      'the scenario response has no range data',
      () => post.mockResolvedValue({ data: '' }),
    ],
  ])('keeps recording slide progress when %s', async (_, failScenario) => {
    failScenario();

    await startUnit();

    expect(post).toHaveBeenCalledTimes(1);
    expect(store.getState().au.rangeDataError).toContain(
      'The lab didn’t start',
    );
    expect(savedViewedSlides()).toEqual(['intro.md']);

    await viewSlide(2);

    expect(savedViewedSlides()).toEqual(['intro.md', 'summary.md']);
    // Every state except ready shows its name or an error here.
    expect(statusArea.textContent).toBe('');
  });

  it('uses the first console account when neither account has a scenario ID', async () => {
    post.mockResolvedValue({ data: deployment });
    get.mockResolvedValue({
      data: [
        { username: 'first', password: 'pass' },
        { username: 'second', password: 'pass' },
      ],
    });

    await startUnit();

    expect(screen.getByText('first')).toBeTruthy();
    expect(store.getState().au.rangeConsoleDataAttempts).toBe(0);
  });

  it('waits for a matching account when only some accounts have scenario IDs', async () => {
    post.mockResolvedValue({ data: deployment });
    const legacy = { username: 'first', password: 'pass' };
    const other = {
      username: 'second',
      password: 'pass',
      scenarioUUID: 'other',
    };
    get.mockResolvedValueOnce({ data: [legacy, other] }).mockResolvedValueOnce({
      data: [legacy, { ...other, scenarioUUID: 'scenario-1' }],
    });

    await startUnit();
    expect(store.getState().au.rangeConsoleData.credentials).toEqual([]);
    await act(() => jest.advanceTimersByTimeAsync(retryDelay));

    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.getByText('second')).toBeTruthy();
  });

  it('keeps the scheduled retry when changing slides during the wait', async () => {
    post
      .mockResolvedValueOnce({ data: '' })
      .mockResolvedValue({ data: deployment });
    await startUnit();
    await viewSlide(2);

    expect(post).toHaveBeenCalledTimes(1);
    expect(savedViewedSlides()).toEqual(['intro.md', 'summary.md']);
    await act(() => jest.advanceTimersByTimeAsync(retryDelay));

    expect(post).toHaveBeenCalledTimes(2);
    expect(screen.getByText('scenario-1')).toBeTruthy();
  });

  it('keeps a manual retry in flight when changing slides', async () => {
    post.mockResolvedValue({ data: '' });
    await startUnit();
    await act(() => jest.advanceTimersByTimeAsync(numRetries * retryDelay));
    expect(store.getState().au.isRangeDataRetryPending).toBe(false);

    const finish = deferDeployment();
    act(() => {
      store.dispatch(setRangeDataAttempts(-1));
    });
    expect(post).toHaveBeenCalledTimes(numRetries + 2);
    await viewSlide(2);
    expect(savedViewedSlides()).toEqual(['intro.md', 'summary.md']);
    await act(async () => finish());
    await settle();

    expect(post).toHaveBeenCalledTimes(numRetries + 2);
    expect(screen.getByText('scenario-1')).toBeTruthy();
  });

  it('keeps the first deployment and records progress after navigating during startup', async () => {
    const finish = deferDeployment();

    await startUnit();
    expect(post).toHaveBeenCalledTimes(1);
    await viewSlide(1);
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await settle();

    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.getByText('scenario-1')).toBeTruthy();
    expect(statusArea.textContent).toBe('');
    expect(savedViewedSlides()).toEqual(['lab.md']);
    await viewSlide(2);
    expect(savedViewedSlides()).toEqual(['lab.md', 'summary.md']);
  });

  it.each([
    ['is found', async () => ({ data: savedProgress('intro.md') })],
    ['is missing', () => Promise.reject(missingDocument)],
    ['cannot be read', () => Promise.reject({ response: { status: 503 } })],
  ])(
    'stays on the slide that was opened during the lab start when the record %s',
    async (_, read) => {
      getState.mockImplementation(async ({ stateId }) =>
        stateId === progressStateId ? read() : {},
      );
      const finish = deferDeployment();
      await startUnit();
      await viewSlide(2);
      expect(getState).not.toHaveBeenCalled();

      await act(async () => finish());
      await settle();

      expect(getState).toHaveBeenCalled();
      expect(store.getState().navigation.activeTab).toBe(2);
    },
  );

  it('opens the first unfinished slide after the lab start when nothing was opened', async () => {
    getState.mockImplementation(async ({ stateId }) =>
      stateId === progressStateId ? { data: savedProgress('intro.md') } : {},
    );
    const finish = deferDeployment();
    await startUnit();

    await act(async () => finish());
    await settle();

    expect(store.getState().navigation.activeTab).toBe(1);
  });

  it('stops the unit with an error when the session fails', async () => {
    initialize.mockRejectedValue(new Error('No session'));

    await startUnit();
    await viewSlide(2);

    expect(
      screen.getByRole('alert').querySelector('.MuiAlertTitle-root')
        ?.textContent,
    ).toBe('We couldn’t connect to your learning platform.');
    expect(createState).not.toHaveBeenCalled();
  });

  describe.each([
    ['lesson', AuManager],
    ['console window', NoAuManager],
  ])('when the connection of the %s fails', (_, Manager) => {
    it('does not connect again or continue the startup', async () => {
      let attempts = 0;
      answerConnection(async () => {
        attempts += 1;
        if (attempts === 1) await rejectConnection();
      });
      post.mockResolvedValue({ data: deployment });

      await startUnit(Manager);
      await viewSlide(2);

      expect(connectionAttempts()).toHaveLength(1);
      expect(post).not.toHaveBeenCalled();
      expect(store.getState().au.isSessionInitialized).toBe(false);
      expect(screen.getByRole('alert')).toBeTruthy();
    });

    it('does not connect again after a slide change during the attempt', async () => {
      let fail!: () => void;
      answerConnection(
        () =>
          new Promise((_resolve, reject) => {
            fail = () => reject({ response: { status: 403 } });
          }),
      );

      await startUnit(Manager);
      await viewSlide(2);
      await act(async () => fail());
      await viewSlide(0);

      expect(connectionAttempts()).toHaveLength(1);
      expect(screen.getByRole('alert')).toBeTruthy();
    });
  });

  it('writes nothing for a returning learner when the connection fails', async () => {
    getState.mockResolvedValue({ data: savedProgress('intro.md') });
    answerConnection(rejectConnection);

    await startUnit();
    await workThroughLesson();

    expectNothingWritten();
    expect(screen.queryByRole('main')).toBeNull();
    expect(
      screen.getByRole('alert').querySelector('.MuiAlertTitle-root')
        ?.textContent,
    ).toBe(connectionError);
  });

  it('writes nothing while a connection that fails later is pending', async () => {
    servedUnit = { ...unit, slideDwellSeconds: 5 };
    const { rejectAtAge } = holdConnection();

    await startUnit();
    await rejectAtAge(slowConnectionNoticeMs - 1000);
    expectNothingWritten();
    await workThroughLesson();

    expectNothingWritten();
    expect(
      screen.getByRole('alert').querySelector('.MuiAlertTitle-root')
        ?.textContent,
    ).toBe(connectionError);
  });

  it('tells the learner that the connection is slow and keeps waiting', async () => {
    holdConnection();

    await startUnit();
    expect(screen.queryByText(slowConnection)).toBeNull();
    await act(() => jest.advanceTimersByTimeAsync(slowConnectionNoticeMs));
    expect(screen.getByRole('status').textContent).toBe(
      'The connection is taking longer than usual. You can keep waiting, or reopen the lesson from your learning platform.',
    );
    await workThroughLesson();

    expect(screen.getByText(slowConnection)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('main')).toBeNull();
    expect(connectionAttempts()).toHaveLength(1);
    expectNothingWritten();
  });

  it.each([
    ['scenario', false],
    ['class prompt', true],
  ])(
    'opens the lesson and the %s when the connection is accepted late',
    async (_, promptClassId) => {
      servedUnit = { ...unit, promptClassId };
      post.mockResolvedValue({ data: deployment });
      const { acceptAtAge } = holdConnection();

      await startUnit();
      await acceptAtAge(2 * slowConnectionNoticeMs);

      expect(screen.getByRole('main')).toBeTruthy();
      expect(screen.queryByText(slowConnection)).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(post).toHaveBeenCalledTimes(promptClassId ? 0 : 1);
      expect(setModal).toHaveBeenCalledTimes(promptClassId ? 1 : 0);
      expect(connectionAttempts()).toHaveLength(1);
    },
  );

  it('shows the error when the connection is rejected late', async () => {
    const { rejectAtAge } = holdConnection();

    await startUnit();
    await rejectAtAge(2 * slowConnectionNoticeMs);
    await workThroughLesson();

    expect(
      screen.getByRole('alert').querySelector('.MuiAlertTitle-root')
        ?.textContent,
    ).toBe(connectionError);
    expect(screen.queryByText(slowConnection)).toBeNull();
    expect(connectionAttempts()).toHaveLength(1);
    expectNothingWritten();
  });

  it('gives console recovery steps after a failed team sign-in', () => {
    render(
      <Provider store={store}>
        <TeamSignIn.Provider value="failed">
          <LaunchScreen consoleTab />
        </TeamSignIn.Provider>
      </Provider>,
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'Close this window and open the console again from the lesson.',
    );
  });

  it('keeps the title and advice of another launch error', () => {
    render(
      <Provider store={store}>
        <TeamSignIn.Provider value="failed">
          <LaunchScreen error={connectionError} />
        </TeamSignIn.Provider>
      </Provider>,
    );
    expect(screen.getByRole('alert').textContent).toContain(connectionError);
    expect(screen.getByRole('alert').textContent).not.toContain(
      'sign-in service',
    );
  });

  describe('when the cmi5 start is slow', () => {
    /** Starts as the library does: it sends its own statement once the LMS has answered. */
    const holdStart = () => {
      let startedAt = 0;
      let answer!: () => void;
      let fail!: (reason: unknown) => void;
      initialize.mockImplementationOnce(async () => {
        startedAt = Date.now();
        await new Promise<void>((resolve, reject) => {
          answer = resolve;
          fail = reject;
        });
        return cmi5Instance.sendXapiStatement({} as never);
      });
      const settleAtAge = async (age: number, finish: () => void) => {
        await act(() =>
          jest.advanceTimersByTimeAsync(startedAt + age - Date.now()),
        );
        await act(async () => finish());
        await settle();
      };
      return {
        answerAtAge: (age: number) => settleAtAge(age, () => answer()),
        failAtAge: (age: number) =>
          settleAtAge(age, () => fail(new Error('No session'))),
      };
    };

    it('tells the learner and keeps waiting when the start never settles', async () => {
      holdStart();

      await startUnit();
      expect(screen.queryByText(slowConnection)).toBeNull();
      await act(() => jest.advanceTimersByTimeAsync(slowConnectionNoticeMs));
      await workThroughLesson();

      expect(screen.getByText(slowConnection)).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('main')).toBeNull();
      expect(initialize).toHaveBeenCalledTimes(1);
      expectNothingWritten();
    });

    it('opens the lesson when the start is answered late', async () => {
      post.mockResolvedValue({ data: deployment });
      const { answerAtAge } = holdStart();

      await startUnit();
      await answerAtAge(2 * slowConnectionNoticeMs);

      expect(screen.getByRole('main')).toBeTruthy();
      expect(screen.queryByText(slowConnection)).toBeNull();
      expect(sendXapiStatement).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem(storedSessionId)).toContain('token');
      expect(connectionAttempts()).toHaveLength(1);
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('sends a missing pass only after the start', async () => {
      jest.spyOn(cmi5Instance, 'getLaunchData').mockReturnValue({
        ...cmi5Instance.getLaunchData(),
        launchMode: 'Normal',
      });
      const record = savedProgress(...unit.slides.map((s) => s.filepath));
      const note = unitStatementId(
        cmi5Instance.getLaunchParameters(),
        'passed',
      );
      getState.mockImplementation(async ({ stateId }) => {
        if (stateId !== progressStateId) return {};
        return {
          data: {
            ...record,
            progress: {
              ...record.progress,
              auProgress: 100,
              auCompleted: true,
              auPassed: true,
            },
            'owed/registration-1/passed': note,
          },
        };
      });
      post.mockResolvedValue({ data: deployment });
      const { answerAtAge } = holdStart();

      await startUnit();
      await act(() => jest.advanceTimersByTimeAsync(slowConnectionNoticeMs));
      expect(pass).not.toHaveBeenCalled();
      expectNothingWritten();

      await answerAtAge(2 * slowConnectionNoticeMs);
      expect(pass).toHaveBeenCalledTimes(1);
      // The library sends its start with the first of these calls.
      expect(sendXapiStatement.mock.invocationCallOrder[0]).toBeLessThan(
        pass.mock.invocationCallOrder[0],
      );
    });

    it('starts again without the stored session when that one fails late', async () => {
      sessionStorage.setItem(
        storedSessionId,
        JSON.stringify({
          authToken: 'token',
          initializedDate: 0,
          fetchUrl: mockLaunch.fetch,
        }),
      );
      const { failAtAge } = holdStart();

      await startUnit();
      await failAtAge(2 * slowConnectionNoticeMs);

      expect(initialize).toHaveBeenCalledTimes(2);
      expect(initialize).toHaveBeenLastCalledWith();
      expect(screen.getByRole('main')).toBeTruthy();
    });

    it('shows the error when the start is rejected late', async () => {
      initialize.mockRejectedValue(new Error('No session'));
      const { failAtAge } = holdStart();

      await startUnit();
      await failAtAge(2 * slowConnectionNoticeMs);

      expect(
        screen.getByRole('alert').querySelector('.MuiAlertTitle-root')
          ?.textContent,
      ).toBe('We couldn’t connect to your learning platform.');
      expect(screen.queryByText(slowConnection)).toBeNull();
      expect(connectionAttempts()).toEqual([]);
      expectNothingWritten();
    });
  });

  it('tells the learner that a console window is slow only until it is connected', async () => {
    const { acceptAtAge } = holdConnection();
    deferDeployment();

    await startUnit(NoAuManager);
    expect(screen.queryByText(slowConnection)).toBeNull();
    await act(() => jest.advanceTimersByTimeAsync(slowConnectionNoticeMs));
    expect(screen.getByRole('status').textContent).toBe(
      'The connection is taking longer than usual. You can keep waiting, or close this window and open the console again from the lesson.',
    );
    await acceptAtAge(2 * slowConnectionNoticeMs);

    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(slowConnection)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  describe('when the stored session cannot be used', () => {
    const failStorage = (method: 'getItem' | 'setItem') => {
      const original: (...args: string[]) => string | null | void =
        Storage.prototype[method];
      jest.spyOn(Storage.prototype, method).mockImplementation(function (
        this: Storage,
        ...args: string[]
      ) {
        if (args[0] === storedSessionId) throw new Error('Storage failed');
        return original.apply(this, args);
      });
    };
    const store = (value: string) =>
      sessionStorage.setItem(storedSessionId, value);

    it.each([
      ['writing it fails', () => failStorage('setItem')],
      ['reading it fails', () => failStorage('getItem')],
      ['it is not valid JSON', () => store('{"authToken":')],
      ['it is empty', () => store('null')],
      [
        'it has no valid date',
        () => store(JSON.stringify({ fetchUrl: mockLaunch.fetch })),
      ],
    ])('opens the lesson when %s', async (_, breakStorage) => {
      breakStorage();
      post.mockResolvedValue({ data: deployment });

      await startUnit();

      expect(screen.getByRole('main')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      // Without a usable session, the cmi5 start has to ask the LMS for a new one.
      expect(initialize).toHaveBeenCalledTimes(1);
      expect(initialize).toHaveBeenCalledWith(undefined);
      expect(connectionAttempts()).toHaveLength(1);
      expect(savedViewedSlides()).toEqual(['intro.md']);
    });
  });

  it('opens the lesson after team sign-on when the session could not be stored', async () => {
    servedUnit = teamUnit;
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage failed');
    });
    // The LMS gives the token only once. A later start needs the first session.
    initialize.mockImplementation(async (session) => {
      if (!session && initialize.mock.calls.length > 1) {
        throw new Error('The token was already used');
      }
    });
    await startUnit();

    cleanup();
    store.dispatch(setIsDisplayInitialized(true));
    await startUnit();

    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(initialize).toHaveBeenCalledTimes(2);
  });

  it('records the dwell time, an answer and the exit once connected', async () => {
    post.mockResolvedValue({ data: deployment });

    await startUnit();
    await workThroughLesson();

    const { slideStatus } = createState.mock.lastCall?.[0].state.progress ?? {};
    expect(slideStatus['intro.md'].dwellCompleted).toBe(true);
    expect(createState).toHaveBeenCalledWith(
      expect.objectContaining({ state: { currentQuestion: 1 } }),
    );
    expect(
      sendStatement.mock.calls.map(([{ statement }]) => statement.verb.id),
    ).toContain('http://adlnet.gov/expapi/verbs/terminated');
  });

  it('shows the lesson in test mode without writing', async () => {
    mockLaunch.fetch = 'test';

    await startUnit();
    await act(() => jest.advanceTimersByTimeAsync(slowConnectionNoticeMs));

    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.queryByText(slowConnection)).toBeNull();
    expect(initialize).not.toHaveBeenCalled();
    expect(connectionAttempts()).toEqual([]);
    expectNothingWritten();
  });

  it('shows the lesson after team single sign-on mounts the manager again', async () => {
    servedUnit = teamUnit;
    await startUnit();
    expect(screen.queryByRole('main')).toBeNull();

    // The sign-on wraps the whole player, so React mounts it again.
    cleanup();
    store.dispatch(setIsDisplayInitialized(true));
    await startUnit();

    expect(screen.getByRole('main')).toBeTruthy();
    expect(connectionAttempts()).toHaveLength(1);
  });

  it.each([
    ['finds no saved progress', () => Promise.reject(missingDocument)],
    ['fails', () => Promise.reject({ response: { status: 500 } })],
  ])(
    'writes nothing when the first restore %s after the sign-on mount failed',
    async (_, answerRead) => {
      servedUnit = teamUnit;
      let finishRead!: () => void;
      getState.mockReturnValueOnce(
        new Promise((resolve) => {
          finishRead = () => resolve(answerRead());
        }),
      );
      await startUnit();
      expect(getState).toHaveBeenCalledTimes(1);

      cleanup();
      store.dispatch(setIsDisplayInitialized(true));
      initialize.mockRejectedValue(new Error('No session'));
      await startUnit();
      expect(screen.getByRole('alert')).toBeTruthy();
      const { courseAUProgress } = store.getState().au;
      await act(async () => finishRead());
      await settle();

      expectNothingWritten();
      expect(connectionAttempts()).toHaveLength(1);
      expect(store.getState().au.courseAUProgress).toBe(courseAUProgress);
    },
  );

  describe('when the lesson is open before the restore after sign-on', () => {
    /**
     * Mounts a team unit twice. The second manager waits for its configuration
     * with the lesson already open. The LRS keeps what is saved. Only the first
     * read of the progress is answered by the test.
     */
    const openLessonBeforeRestore = async (
      record?: ReturnType<typeof savedProgress>,
    ) => {
      servedUnit = { ...teamUnit, slideDwellSeconds: 5 };
      const lrs = {
        stored: record,
        saves: [] as ReturnType<typeof savedProgress>[],
        read: async (): Promise<unknown> => {
          if (!lrs.stored) throw missingDocument;
          return { data: lrs.stored };
        },
      };
      createState.mockImplementation(async ({ stateId, state }) => {
        if (stateId !== progressStateId) return;
        lrs.stored = state;
        lrs.saves.push(state);
      });
      getState.mockImplementation(async ({ stateId }) =>
        stateId === progressStateId ? lrs.read() : {},
      );
      let answerRead!: (answer: Promise<unknown>) => void;
      getState.mockReturnValueOnce(
        new Promise((resolve) => {
          answerRead = resolve;
        }),
      );
      await startUnit();
      expect(getState).toHaveBeenCalledTimes(1);

      cleanup();
      const serveFile = global.fetch;
      let serveConfiguration!: () => void;
      global.fetch = jest.fn((path) =>
        path === './cfg.json'
          ? new Promise((resolve) => {
              serveConfiguration = () => resolve({ ok: false } as Response);
            })
          : serveFile(path),
      ) as jest.Mock;
      store.dispatch(setIsDisplayInitialized(true));
      await startUnit();
      expect(screen.getByRole('main')).toBeTruthy();

      return {
        lrs,
        answerFirstRead: async (read: () => Promise<unknown>) => {
          await act(async () => answerRead(read()));
          await settle();
        },
        /** Keeps the next read open and returns how to answer it as the LRS would. */
        holdNextRead: () => {
          const { read } = lrs;
          let answer!: (answer: Promise<unknown>) => void;
          lrs.read = () => {
            lrs.read = read;
            return new Promise((resolve) => {
              answer = resolve;
            });
          };
          return async (answerWith = read) => {
            await act(async () => answer(answerWith()));
            await settle();
          };
        },
        dwell: () => act(() => jest.advanceTimersByTimeAsync(6000)),
        answerConfiguration: async () => {
          await act(async () => serveConfiguration());
          await settle();
        },
      };
    };
    const activeTab = () => store.getState().navigation.activeTab;

    it.each([
      ['before the learner finishes a slide', true],
      ['after the second restore', false],
    ])(
      'keeps the saved credit when the first read is answered %s',
      async (_, isAnsweredEarly) => {
        const { lrs, answerFirstRead, dwell, answerConfiguration } =
          await openLessonBeforeRestore(savedProgress('intro.md'));
        if (isAnsweredEarly) await answerFirstRead(lrs.read);
        expect(lrs.saves).toEqual([]);
        await dwell();

        // The dwell time on the first slide was saved before the second restore.
        expect(lrs.saves.length).toBeGreaterThan(0);
        expect(lrs.saves[0].progress.slideStatus['intro.md']).toMatchObject({
          dwellCompleted: true,
          passed: true,
        });
        expect(activeTab()).toBe(0);

        await answerConfiguration();
        expect(activeTab()).toBe(1);

        if (!isAnsweredEarly) {
          const { courseAUProgress } = store.getState().au;
          const savesBefore = lrs.saves.length;
          await answerFirstRead(async () => ({
            data: savedProgress('lab.md'),
          }));
          expect(store.getState().au.courseAUProgress).toBe(courseAUProgress);
          expect(activeTab()).toBe(1);
          expect(lrs.saves).toHaveLength(savesBefore);
        }
        await viewSlide(2);
        expect(savedViewedSlides()).toEqual([
          'intro.md',
          'lab.md',
          'summary.md',
        ]);
        lrs.saves.forEach(({ progress: { slideStatus } }) =>
          expect(slideStatus['intro.md'].passed).toBe(true),
        );
      },
    );

    it('stays on the slide that was opened before the second restore', async () => {
      const { lrs, answerFirstRead, answerConfiguration } =
        await openLessonBeforeRestore(savedProgress('intro.md'));
      await viewSlide(2);
      await answerConfiguration();
      await answerFirstRead(lrs.read);

      expect(activeTab()).toBe(2);
      expect(savedViewedSlides()).toEqual(['intro.md', 'summary.md']);
    });

    it('credits the first slide of a new learner without another visit', async () => {
      const { lrs, answerFirstRead, dwell, holdNextRead, answerConfiguration } =
        await openLessonBeforeRestore();
      await answerFirstRead(lrs.read);
      await dwell();
      // The save of the dwell time finds no record, which supplies the view.
      expect(lrs.saves.length).toBeGreaterThan(0);
      expect(lrs.saves[0].progress.slideStatus['intro.md']).toMatchObject({
        viewed: true,
        dwellCompleted: true,
        completed: true,
        passed: true,
      });

      const answerRestore = holdNextRead();
      await answerConfiguration();
      await answerRestore();

      // The restore finds the finished slide and opens the next one.
      expect(activeTab()).toBe(1);
      expect(store.getState().au.courseAUProgress?.progress).toMatchObject({
        slideStatus: {
          'intro.md': { viewed: true, passed: true },
          'lab.md': { viewed: true, passed: false },
        },
      });
      expect(lrs.stored?.progress.slideStatus['intro.md'].passed).toBe(true);
    });

    it('saves the credit that an earlier failed read held back', async () => {
      const record = savedProgress();
      record.progress.slideStatus['intro.md'].viewed = true;
      record.progress.slideStatus['lab.md'].viewed = true;
      const { lrs, answerFirstRead, dwell, holdNextRead, answerConfiguration } =
        await openLessonBeforeRestore(record);
      await answerFirstRead(lrs.read);
      const { read } = lrs;
      lrs.read = () => Promise.reject({ response: { status: 503 } });
      await dwell();
      expect(lrs.saves).toEqual([]);

      lrs.read = read;
      const answerRestore = holdNextRead();
      await answerConfiguration();
      await viewSlide(1);
      expect(lrs.saves).toEqual([]);
      await answerRestore();

      // The learner is already on the slide that the restore opens.
      expect(activeTab()).toBe(1);
      expect(lrs.saves).toHaveLength(1);
      expect(lrs.saves[0].progress.slideStatus).toMatchObject({
        'intro.md': { viewed: true, completed: true, passed: true },
        'lab.md': { viewed: true, completed: false },
      });
    });

    describe('and the learner leaves the first slide before the answer', () => {
      const slideStatus = () =>
        store.getState().au.courseAUProgress?.progress.slideStatus;
      const passedIntro = {
        viewed: true,
        dwellCompleted: true,
        completed: true,
        passed: true,
      };

      it('credits the slide when there is no record', async () => {
        const unitStart = await openLessonBeforeRestore();
        const { lrs } = unitStart;
        await unitStart.answerFirstRead(lrs.read);
        const answerRead = unitStart.holdNextRead();
        await unitStart.dwell();
        await unitStart.answerConfiguration();
        await viewSlide(1);
        expect(lrs.saves).toEqual([]);
        await answerRead();

        expect(activeTab()).toBe(1);
        expect(slideStatus()?.['intro.md']).toMatchObject(passedIntro);
        expect(lrs.stored?.progress.slideStatus).toMatchObject({
          'intro.md': passedIntro,
          'lab.md': { viewed: true, passed: false },
        });
      });

      it('credits the slide when the read fails and a later one succeeds', async () => {
        const unitStart = await openLessonBeforeRestore(savedProgress());
        const { lrs } = unitStart;
        await unitStart.answerFirstRead(lrs.read);
        const answerRead = unitStart.holdNextRead();
        await unitStart.dwell();
        await unitStart.answerConfiguration();
        await viewSlide(1);
        await answerRead(() => Promise.reject({ response: { status: 503 } }));
        expect(activeTab()).toBe(1);
        expect(lrs.saves).toEqual([]);

        await viewSlide(2);
        expect(activeTab()).toBe(2);
        expect(slideStatus()?.['intro.md']).toMatchObject(passedIntro);
        expect(lrs.stored?.progress.slideStatus).toMatchObject({
          'intro.md': passedIntro,
          'lab.md': { viewed: true, passed: false },
          'summary.md': { viewed: true, passed: false },
        });
      });

      it('gives no credit for a slide that was only shown', async () => {
        const unitStart = await openLessonBeforeRestore();
        const { lrs } = unitStart;
        await unitStart.answerFirstRead(lrs.read);
        const answerRead = unitStart.holdNextRead();
        await unitStart.answerConfiguration();
        await viewSlide(1);
        await answerRead();

        expect(activeTab()).toBe(1);
        expect(lrs.stored?.progress.slideStatus).toMatchObject({
          'intro.md': { viewed: false, dwellCompleted: false, passed: false },
          'lab.md': { viewed: true, passed: false },
        });
      });
    });
  });

  it('shows the error for a unit with team single sign-on', async () => {
    servedUnit = teamUnit;
    // The toolbar is not on the page before the sign-on.
    jest.spyOn(document, 'getElementById').mockReturnValue(null);
    answerConnection(rejectConnection);

    await startUnit();

    expect(
      screen.getByRole('alert').querySelector('.MuiAlertTitle-root')
        ?.textContent,
    ).toBe(connectionError);
    expect(screen.queryByText('Opening lesson…')).toBeNull();
  });

  it('tells the learner to open a console window again when it cannot connect', async () => {
    answerConnection(rejectConnection);

    await startUnit(NoAuManager);

    expect(screen.getByRole('alert').textContent).toBe(
      'This console could not be connected. Close this window and open the console again from the lesson.',
    );
  });
});
