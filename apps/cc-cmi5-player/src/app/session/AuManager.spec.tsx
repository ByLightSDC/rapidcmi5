import { act, render, screen } from '@testing-library/react';
import axios, { AxiosError, AxiosResponse } from 'axios';
import { Provider } from 'react-redux';

import { numRetries, retryDelay } from '../hooks/useCMI5Session';
import {
  initialState,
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

jest.mock('./cmi5', () => ({
  cmi5Instance: {
    initialize: jest.fn(),
    isAuthenticated: true,
    getAuthToken: () => 'token',
    getInitializedDate: () => new Date(0),
    getLaunchData: () => ({ contextTemplate: {} }),
    getLaunchParameters: () => ({
      activityId: 'http://localhost/course/unit',
      actor: {},
      endpoint: 'http://localhost/lrs',
      fetch: 'http://localhost/fetch',
      registration: 'registration-1',
    }),
    xapi: {
      createState: jest.fn(),
      getState: jest.fn(),
      sendStatement: jest.fn(),
    },
  },
}));

// Jest cannot parse some packages behind this library. The manager only needs the parts below.
jest.mock('@rapid-cmi5/ui', () => {
  const displayToaster = jest.fn();
  const emptyModal = { type: '' };
  return {
    config: {
      AUTH_URL: 'http://localhost/auth',
      DEVOPS_API_URL: 'http://localhost',
      DEVOPS_API_CMI_VERSION: '/v1',
    },
    commonAppReducer: (state = {}) => state,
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

jest.mock('@rangeos-nx/frontend/clients/hooks', () => ({
  queryHooksConfig: { headers: {} },
}));
jest.mock('@rangeos-nx/frontend/clients/devops-api', () => ({
  overrideDevOpsApiClient: jest.fn(),
}));

// Keep the real scenario wrapper and show the deployment it selects for the slide.
jest.mock('../components/Menu/MenuLayout', () =>
  jest.requireActual('../components/scenario/ScenarioWrapper'),
);
jest.mock('../components/scenario/constants', () => ({}));
jest.mock('../components/scenario/ScenarioConsoleTab', () => ({}));
jest.mock('../components/scenario/ScenarioAccessCheck', () => () => null);
jest.mock('../components/scenario/console/ConsoleContext', () => ({
  ConsoleProvider: ({ children, guacUser }: any) => (
    <>
      <span>{guacUser}</span>
      {children}
    </>
  ),
}));
jest.mock('../components/scenario/console/ConsolesDisplay', () =>
  ({ children }: any) => children,
);
jest.mock('../components/scenario/ScenarioUpdatesContext', () => ({
  ScenarioUpdatesContextProvider: ({ scenarioIdSel }: any) => (
    <span>{scenarioIdSel}</span>
  ),
}));
jest.mock('../components/CourseModals', () => () => null);

const post = axios.post as jest.Mock;
const get = axios.get as jest.Mock;
const deployment = { rangeId: 'range', deployedScenarios: ['scenario-1'] };
const initialize = cmi5Instance.initialize as jest.Mock;
const createState = cmi5Instance.xapi?.createState as unknown as jest.Mock;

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

const startUnit = async () => {
  render(
    <Provider store={store}>
      <AuManager />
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

describe('AuManager', () => {
  const originalFetch = global.fetch;
  let statusArea: HTMLElement;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    // The test setup replaces getElementById, so the toolbar's status area is returned here.
    statusArea = document.body.appendChild(document.createElement('div'));
    jest.spyOn(document, 'getElementById').mockReturnValue(statusArea);

    // Only the unit is served. The manager continues without the other two files.
    global.fetch = jest.fn(async (path) => ({
      ok: path === 'config.json',
      json: async () => unit,
    })) as jest.Mock;

    post.mockReset();
    get.mockReset().mockResolvedValue({ data: [{ password: 'pass' }] });
    createState.mockReset().mockResolvedValue({});
    initialize.mockReset().mockResolvedValue({});
    // The LRS answers this way when the learner has no saved progress.
    (cmi5Instance.xapi?.getState as unknown as jest.Mock).mockRejectedValue({
      response: { status: 404 },
    });
    (
      cmi5Instance.xapi?.sendStatement as unknown as jest.Mock
    ).mockResolvedValue({});

    // The player has one store for the whole page, so each test resets what it uses.
    sessionStorage.clear();
    store.dispatch(setActiveTab(0));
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
      'Error initializing scenarios',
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
    const other = { username: 'second', password: 'pass', scenarioUUID: 'other' };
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
    expect(savedViewedSlides()).toEqual(['intro.md']);
    await viewSlide(2);
    expect(savedViewedSlides()).toEqual(['intro.md', 'summary.md']);
  });

  it('stops the unit with an error when the session fails', async () => {
    initialize.mockRejectedValue(new Error('No session'));

    await startUnit();
    await viewSlide(2);

    expect(screen.getByRole('alert').textContent).toBe(
      'Error initializing CMI5 with new session',
    );
    expect(createState).not.toHaveBeenCalled();
  });
});
