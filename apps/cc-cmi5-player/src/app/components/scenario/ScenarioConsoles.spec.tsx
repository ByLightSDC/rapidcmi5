import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import axios, { AxiosError, AxiosResponse } from 'axios';
import { Provider } from 'react-redux';

import auReducer, { setRangeDataAttempts } from '../../redux/auReducer';
import {
  numRetries,
  retryDelay,
  useCMI5Session,
} from '../../hooks/useCMI5Session';
import CourseModals from '../CourseModals';
import ScenarioConsoles from './ScenarioConsoles';

jest.mock('axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
  AxiosError: jest.requireActual('axios').AxiosError,
}));

const firstLaunch = {
  registration: 'registration',
  activityId: 'http://localhost/course/unit',
};
const firstEntry = 'cmi5-classId registration http://localhost/course/unit';
/** What the address of the page in front says. */
let mockLaunch = firstLaunch;
jest.mock('../../session/cmi5', () => ({
  cmi5Instance: {
    getAuthToken: () => 'token',
    getLaunchParameters: () => ({
      fetch: 'http://localhost/fetch',
      ...mockLaunch,
    }),
  },
}));

jest.mock('@rapid-cmi5/ui', () => {
  const Button = ({ children, onClick }: any) => (
    <button onClick={onClick}>{children}</button>
  );
  const displayToaster = jest.fn();
  return {
    ...jest.requireActual('../testSupport/controls').controls,
    config: {
      DEVOPS_API_URL: 'http://localhost',
      DEVOPS_API_CMI_VERSION: '/v1',
    },
    modal: (state: { modal?: { type: string } }) =>
      state.modal ?? mockClassModal,
    setModal: (payload: { type: string }) => ({ type: 'modal', payload }),
    ModalDialog: ({ children }: any) => children ?? null,
    FormControlUIProvider: ({ children }: any) => children,
    FormCrudType: { create: 'create' },
    useToaster: () => displayToaster,
    ButtonMainUi: Button,
    ButtonMinorUi: Button,
    OverflowTypography: () => null,
    maxFormWidths: {},
    useCoursePresentation: () => ({}),
    useLessonThemeStyles: () => ({}),
  };
});
jest.mock('@rapid-cmi5/keycloak', () => ({ setAuthToken: jest.fn() }));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('@rapid-cmi5/range-data-access', () => ({
  queryHooksConfig: { headers: {} },
  Topic: {},
}));
jest.mock('@rapid-cmi5/range-api-client', () => ({}));

// These modules pull in the whole player and are not used before a scenario is deployed.
const mockClassModal = { type: 'change-class-id' };
let mockClassResponse: any;
jest.mock('../ClassPromptForm', () => ({ onResponse }: any) => (
  <button
    onClick={() => onResponse(true, mockClassResponse, '', { classId: 'next' })}
  >
    Submit class
  </button>
));
jest.mock('../../utils/LmsStatementManager', () => ({
  sendClassEventVerb: jest.fn(),
  sendRangeosAuthVerb: jest.fn(),
}));
jest.mock('../../debug', () => ({ debugLog: jest.fn() }));
let mockScenarioId = '';
jest.mock('./ScenarioUpdatesContext', () => ({
  ScenarioUpdatesContext: jest.requireActual('react').createContext({
    get scenarioId() {
      return mockScenarioId;
    },
    getUpdates: () => ({}),
    loads: {},
  }),
}));
jest.mock('./console/ConsoleContext', () => ({
  ScenarioActivityIdContext: jest.requireActual('react').createContext(''),
}));
jest.mock('./ScenarioAccessAlert', () => () => null);
jest.mock('./list-views/RangeResources', () => () => null);
jest.mock('./ScenarioProgress', () => () => null);
jest.mock('./TimeClock', () => () => null);
jest.mock('./IndividualGraders', () => ({
  useIndividualGraders: () => ({ autoGraders: [] }),
}));
jest.mock('./hooks/useAutoGraderProgress', () => ({
  scenarioActivityId: () => '',
  useScenarioScore: jest.fn(),
}));

const post = axios.post as jest.Mock;
const loadingText = 'Opening lab…';
const unavailable = () =>
  new AxiosError('Unavailable', undefined, undefined, undefined, {
    status: 503,
    data: {},
  } as AxiosResponse);

function Subscriber() {
  useCMI5Session();
  return null;
}

function Player({ withClass = false } = {}) {
  const { initializeScenarios, acceptClassScenarios, initializeCmi5WithRange } =
    useCMI5Session({ ownsScenarios: true });
  return (
    <>
      <button onClick={() => initializeScenarios()}>Start</button>
      <button onClick={() => initializeCmi5WithRange(true, true)}>
        Start with class
      </button>
      {withClass && <CourseModals onClassScenarios={acceptClassScenarios} />}
      <ScenarioConsoles auProps={{}} content={{} as any} />
    </>
  );
}

const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

describe('Scenario request ownership', () => {
  const deployed = { rangeId: 'range', deployedScenarios: ['new'] };
  const makeStore = () => configureStore({ reducer: { au: auReducer } });

  beforeEach(() => {
    jest.useFakeTimers();
    post.mockReset();
    (axios.get as jest.Mock).mockResolvedValue({
      data: [{ password: 'pass' }],
    });
  });

  afterEach(() => {
    mockScenarioId = '';
    mockLaunch = firstLaunch;
    jest.restoreAllMocks();
    window.localStorage.clear();
    jest.useRealTimers();
  });

  it('ignores an older response after one retry with several subscribers', async () => {
    const store = makeStore();
    let rejectOld!: (error: Error) => void;
    post.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectOld = reject;
      }),
    );
    post.mockResolvedValue({ data: deployed });
    render(
      <Provider store={store}>
        <Player />
        <Subscriber />
        <Subscriber />
      </Provider>,
    );
    await click('Start');
    await act(async () => {
      store.dispatch(setRangeDataAttempts(-1));
    });
    await act(async () => rejectOld(unavailable()));
    expect(store.getState().au.rangeDataError).toBe('');
    expect(store.getState().au.rangeData.deployedScenarios).toEqual(['new']);
    expect(store.getState().au.isRangeDataRetryPending).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('ignores late success while the new retry is in flight and after unmount', async () => {
    const store = makeStore();
    let finishOld!: () => void;
    let finishNew!: () => void;
    post
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishOld = () => resolve({ data: deployed });
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishNew = () => resolve({ data: deployed });
        }),
      );
    const { unmount } = render(
      <Provider store={store}>
        <Player />
      </Provider>,
    );
    await click('Start');
    await act(async () => {
      store.dispatch(setRangeDataAttempts(-1));
    });
    await act(async () => finishOld());
    expect(store.getState().au.rangeData.deployedScenarios).toEqual([]);
    expect(store.getState().au.isRangeDataRetryPending).toBe(true);
    unmount();
    await act(async () => finishNew());
    expect(store.getState().au.rangeData.deployedScenarios).toEqual([]);
    expect(store.getState().au.isRangeDataRetryPending).toBe(false);
  });

  it('does not replay a successful manual retry on a later activity mount', async () => {
    const store = makeStore();
    post.mockResolvedValue({ data: deployed });
    const view = (activity: boolean) => (
      <Provider store={store}>
        <Player />
        {activity && <Subscriber />}
      </Provider>
    );
    const { rerender } = render(view(false));
    await act(async () => {
      store.dispatch(setRangeDataAttempts(-1));
    });
    await act(async () => rerender(view(true)));
    expect(post).toHaveBeenCalledTimes(1);
    expect(store.getState().au.rangeDataAttempts).toBe(0);
  });

  function openClassPage() {
    const store = configureStore({
      reducer: {
        au: auReducer,
        modal: (
          state = { type: '' },
          action: { type: string; payload?: { type: string } },
        ) =>
          action.type === 'modal' && action.payload ? action.payload : state,
      },
    });
    const view = render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    return { ...view, store };
  }

  const renderClassPrompt = () => openClassPage().store;

  it('opens the required class prompt when storage access is blocked', async () => {
    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    renderClassPrompt();
    expect(screen.queryByText('Submit class')).toBeNull();
    await click('Start with class');
    expect(screen.getByRole('button', { name: 'Submit class' })).toBeTruthy();
  });

  it('closes the prompt and starts the accepted class when storage is full', async () => {
    const store = renderClassPrompt();
    await click('Start with class');
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    mockClassResponse = { ...deployed, classId: 'assigned' };
    await click('Submit class');
    expect(screen.queryByText('Submit class')).toBeNull();
    expect(store.getState().au.classId).toBe('assigned');
    expect(store.getState().au.isSessionInitialized).toBe(true);
    expect(store.getState().au.rangeConsoleData.credentials).toHaveLength(1);
  });

  it('keeps automatic deployment usable without caching a mismatched class', async () => {
    window.localStorage.setItem('cmi5-reg', 'registration-previous');
    window.localStorage.setItem('cmi5-classId', 'previous');
    const kept = { ...window.localStorage };
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    post.mockResolvedValue({ data: { ...deployed, classId: 'assigned' } });
    const store = renderClassPrompt();
    await click('Start');
    expect({ ...window.localStorage }).toEqual(kept);
    expect(store.getState().au.classId).toBe('assigned');
    expect(store.getState().au.rangeDataError).toBe('');
    expect(store.getState().au.rangeConsoleData.credentials).toHaveLength(1);
  });

  it('keeps an assigned class when storage belonged to a previous unit', async () => {
    const store = makeStore();
    window.localStorage.setItem('cmi5-reg', 'registration-previous');
    window.localStorage.setItem('cmi5-classId', 'previous');
    post.mockResolvedValue({ data: { ...deployed, classId: 'assigned' } });
    render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    await click('Start');
    expect(post.mock.calls[0][1].classId).toBeUndefined();
    expect(store.getState().au.classId).toBe('assigned');
    expect({ ...window.localStorage }).toEqual({
      'cmi5-reg': 'registration-previous',
      'cmi5-classId': 'previous',
      [firstEntry]: 'assigned',
    });
  });

  /** Opens a unit as a page of its own, which shares only the browser with the others. */
  async function launch(address = firstLaunch) {
    mockLaunch = address;
    const { store, container, unmount } = openClassPage();
    const page = within(container);
    const press = (name: string) =>
      act(async () => {
        fireEvent.click(page.getByRole('button', { name }));
      });
    await press('Start with class');
    return {
      asksForClass: () => page.queryByText('Submit class') !== null,
      chooseClass: async (classId: string) => {
        mockClassResponse = { ...deployed, classId };
        await press('Submit class');
      },
      classId: () => store.getState().au.classId,
      /** Comes back to this page and opens its class dialog. */
      changeClass: async () => {
        mockLaunch = address;
        await act(async () => {
          store.dispatch({
            type: 'modal',
            payload: { type: 'change-class-id' },
          });
        });
      },
      close: unmount,
    };
  }

  const otherLaunches: [string, typeof firstLaunch][] = [
    ['unit', { ...firstLaunch, activityId: 'http://localhost/course/other' }],
    [
      'unit with the same last part',
      { ...firstLaunch, activityId: 'http://localhost/other/unit' },
    ],
    ['registration', { ...firstLaunch, registration: 'other' }],
  ];

  it.each(otherLaunches)(
    'keeps its class while another %s chooses one',
    async (_, address) => {
      const first = await launch();
      await first.chooseClass('first');
      const other = await launch(address);
      expect(other.asksForClass()).toBe(true);
      await other.chooseClass('second');
      expect(other.classId()).toBe('second');

      await first.changeClass();
      expect(first.classId()).toBe('first');
      await other.changeClass();
      expect(other.classId()).toBe('second');
    },
  );

  it.each(otherLaunches)(
    'starts the class of the unit again after another %s was closed',
    async (_, address) => {
      post.mockResolvedValue({ data: deployed });
      const first = await launch();
      await first.chooseClass('first');
      first.close();
      const other = await launch(address);
      await other.chooseClass('second');
      other.close();
      expect(post).not.toHaveBeenCalled();

      for (const [one, classId] of [
        [firstLaunch, 'first'],
        [address, 'second'],
      ] as const) {
        const again = await launch(one);
        expect(again.asksForClass()).toBe(false);
        expect(post.mock.lastCall[1]).toEqual({ classId });
        again.close();
      }
    },
  );

  /** Stores a class as earlier versions did, by the last part of the unit alone. */
  function storeAsEarlierVersion(classId: string) {
    window.localStorage.setItem('cmi5-reg', 'registration-unit');
    window.localStorage.setItem('cmi5-classId', classId);
    return { 'cmi5-reg': 'registration-unit', 'cmi5-classId': classId };
  }

  it.each(['stored', 'not stored'])(
    'leaves the class of an earlier version alone when a unit with the same last part opens first and its class is %s',
    async (outcome) => {
      const earlier = storeAsEarlierVersion('first');
      post.mockResolvedValue({ data: deployed });
      const other = await launch({
        ...firstLaunch,
        activityId: 'http://localhost/other/unit',
      });
      expect(other.asksForClass()).toBe(true);
      expect(post).not.toHaveBeenCalled();

      if (outcome === 'not stored') {
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new DOMException('Full', 'QuotaExceededError');
        });
      }
      await other.chooseClass('second');
      expect(other.classId()).toBe('second');
      expect({ ...window.localStorage }).toEqual({
        ...earlier,
        ...(outcome === 'stored' && {
          'cmi5-classId registration http://localhost/other/unit': 'second',
        }),
      });
    },
  );

  it('asks once after an upgrade and then keeps its choice apart from an earlier version', async () => {
    const earlier = storeAsEarlierVersion('earlier');
    post.mockResolvedValue({ data: deployed });
    const page = await launch();
    expect(page.asksForClass()).toBe(true);
    await page.chooseClass('chosen');
    expect({ ...window.localStorage }).toEqual({
      ...earlier,
      [firstEntry]: 'chosen',
    });
    page.close();

    const later = storeAsEarlierVersion('later');
    const again = await launch();
    expect(again.asksForClass()).toBe(false);
    expect(post.mock.lastCall[1]).toEqual({ classId: 'chosen' });
    expect({ ...window.localStorage }).toEqual({
      ...later,
      [firstEntry]: 'chosen',
    });
  });

  it('asks again after a class could not be stored over an earlier one', async () => {
    window.localStorage.setItem(firstEntry, 'earlier');
    post.mockResolvedValue({ data: deployed });
    const page = await launch();
    expect(page.asksForClass()).toBe(false);
    await page.changeClass();
    const full = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('Full', 'QuotaExceededError');
      });
    await page.chooseClass('new');
    expect(page.classId()).toBe('new');
    page.close();
    full.mockRestore();
    expect((await launch()).asksForClass()).toBe(true);
  });

  it('clears a prior failure and cancels its timer on class success', async () => {
    const store = makeStore();
    post.mockRejectedValue(unavailable());
    render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    await click('Start');
    expect(jest.getTimerCount()).toBe(1);
    mockClassResponse = deployed;
    await click('Submit class');
    expect(store.getState().au.rangeDataError).toBe('');
    expect(store.getState().au.isRangeDataRetryPending).toBe(false);
    expect(store.getState().au.isSessionInitialized).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
    await act(() => jest.advanceTimersByTimeAsync(retryDelay));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each(['missing accounts', 'request errors'])(
    'waits for the last credential retry after %s',
    async (failure) => {
      const store = makeStore();
      post.mockResolvedValue({ data: deployed });
      const get = jest.mocked(axios.get);
      if (failure === 'missing accounts') {
        get.mockResolvedValue({ data: [] });
      } else {
        get.mockRejectedValue(unavailable());
      }
      mockScenarioId = 'new';
      render(
        <Provider store={store}>
          <Player />
        </Provider>,
      );
      await click('Start');
      const expectPending = (retry: number) => {
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
        expect(screen.getByRole('status').textContent).toContain(
          `Trying again… ${retry}/${numRetries}`,
        );
      };
      await act(() =>
        jest.advanceTimersByTimeAsync((numRetries - 1) * retryDelay),
      );
      expectPending(numRetries);
      get.mockImplementationOnce(
        () =>
          new Promise((_, reject) =>
            setTimeout(() => reject(unavailable()), 1),
          ),
      );
      await act(() => jest.advanceTimersByTimeAsync(retryDelay));
      expectPending(numRetries);
      await act(() => jest.advanceTimersByTimeAsync(1));
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.getByRole('alert').textContent).toContain(
        'The consoles didn’t connect after several automatic retries. Try again.',
      );
      await click('Try again');
      expectPending(1);
      get.mockResolvedValueOnce({
        data: [{ username: 'user', password: 'pass' }],
      });
      await act(() => jest.advanceTimersByTimeAsync(retryDelay));
      expect(store.getState().au.rangeConsoleData.credentials).toHaveLength(1);
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('keeps the active console account when another password is missing', async () => {
    const store = makeStore();
    const account = { scenarioUUID: 'new', password: 'pass' };
    post.mockResolvedValue({ data: deployed });
    (axios.get as jest.Mock).mockResolvedValueOnce({
      data: [account, { scenarioUUID: 'other' }],
    });
    render(
      <Provider store={store}>
        <Player />
      </Provider>,
    );
    await click('Start');
    expect(store.getState().au.rangeConsoleData.credentials).toEqual([account]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retries instead of using an account for a different scenario', async () => {
    const store = makeStore();
    post.mockResolvedValue({ data: deployed });
    (axios.get as jest.Mock).mockResolvedValueOnce({
      data: [{ scenarioUUID: 'other', password: 'pass' }],
    });
    render(
      <Provider store={store}>
        <Player />
      </Provider>,
    );
    await click('Start');
    expect(store.getState().au.rangeConsoleData.credentials).toEqual([]);
    expect(jest.getTimerCount()).toBe(1);
    await act(() => jest.advanceTimersByTimeAsync(retryDelay));
    expect(store.getState().au.rangeConsoleData.credentials).toHaveLength(1);
  });

  it('keeps malformed credential data out of the console after changing class', async () => {
    const store = makeStore();
    (axios.get as jest.Mock).mockResolvedValueOnce({ data: 'unexpected' });
    render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    mockClassResponse = deployed;
    await click('Submit class');
    expect(store.getState().au.rangeConsoleData.credentials).toEqual([]);
    expect(jest.getTimerCount()).toBe(1);
  });

  it('drops credential retries from a previous class', async () => {
    const store = makeStore();
    post.mockResolvedValue({ data: deployed });
    (axios.get as jest.Mock).mockResolvedValueOnce({ data: [] });
    render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    await click('Start');
    expect(jest.getTimerCount()).toBe(1);
    mockClassResponse = { rangeId: 'next', deployedScenarios: ['second'] };
    await click('Submit class');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('ignores a denial from a previous class after changing class', async () => {
    const store = makeStore();
    post.mockResolvedValue({ data: deployed });
    let deny!: () => void;
    (axios.get as jest.Mock).mockReturnValueOnce(
      new Promise((_, reject) => {
        deny = () => reject({ response: { status: 403 } });
      }),
    );
    render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    await click('Start');
    mockClassResponse = { rangeId: 'next', deployedScenarios: ['second'] };
    await click('Submit class');
    await act(async () => deny());
    expect(store.getState().au.scenarioAccessIssue).toBeUndefined();
  });

  it('clears the old deployment while retrying an unusable accepted class', async () => {
    const store = makeStore();
    post.mockResolvedValueOnce({ data: deployed });
    render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    await click('Start');
    expect(store.getState().au.rangeData.deployedScenarios).toEqual(['new']);
    expect(store.getState().au.rangeConsoleData.credentials).toHaveLength(1);

    mockClassResponse = null;
    await click('Submit class');
    expect(store.getState().au.rangeData).toEqual({
      rangeId: '',
      deployedScenarios: [],
      scheduledScenarios: [],
    });
    expect(store.getState().au.rangeConsoleData.credentials).toEqual([]);
    expect(store.getState().au.isRangeDataRetryPending).toBe(true);
    expect(screen.getByText(loadingText)).toBeTruthy();
  });

  it('polls a scheduled class response using the submitted class', async () => {
    const store = makeStore();
    post.mockResolvedValue({ data: deployed });
    render(
      <Provider store={store}>
        <Player withClass />
      </Provider>,
    );
    mockClassResponse = { scheduledScenarios: ['scheduled'] };
    await click('Submit class');
    expect(store.getState().au.rangeData.deployedScenarios).toEqual([]);
    expect(store.getState().au.isRangeDataRetryPending).toBe(true);
    expect(post).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTimeAsync(retryDelay));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({ classId: 'next' });
    expect(store.getState().au.rangeData.deployedScenarios).toEqual(['new']);
    expect(store.getState().au.isRangeDataRetryPending).toBe(false);
  });

  it('cancels timers on a manual retry, success and owner unmount', async () => {
    const store = makeStore();
    post.mockRejectedValue(unavailable());
    const { unmount } = render(
      <Provider store={store}>
        <Player />
      </Provider>,
    );
    await click('Start');
    post.mockResolvedValueOnce({ data: deployed });
    await act(async () => {
      store.dispatch(setRangeDataAttempts(-1));
    });
    expect(jest.getTimerCount()).toBe(0);
    await click('Start');
    expect(jest.getTimerCount()).toBe(1);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
    expect(store.getState().au.isRangeDataRetryPending).toBe(false);
  });
});

describe('ScenarioConsoles scenario failure', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    post.mockReset();
    render(
      <Provider store={configureStore({ reducer: { au: auReducer } })}>
        <Player />
      </Provider>,
    );
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('shows a failure that is not retried, and lets the learner try again each time', async () => {
    post.mockRejectedValue(new Error('Unexpected failure'));

    await click('Start');
    expect(jest.getTimerCount()).toBe(0);
    expect(screen.getByRole('alert').textContent).toContain(
      'The lab didn’t start',
    );
    expect(screen.queryByText(loadingText)).toBeNull();

    await click('Try again');
    expect(post).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('alert')).toBeTruthy();

    await click('Try again');
    expect(post).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('keeps loading while the learner waits for a new try', async () => {
    post.mockRejectedValueOnce(new Error('Unexpected failure'));
    await click('Start');

    post.mockReturnValueOnce(new Promise(() => undefined));
    await click('Try again');

    expect(screen.getByText(loadingText)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('bounds an unresponsive request and retries after the usual delay', async () => {
    post.mockImplementation(
      (_url, _body, { timeout }) =>
        new Promise((_, reject) => {
          if (timeout) {
            setTimeout(
              () => reject(new AxiosError('Timeout', 'ECONNABORTED')),
              timeout,
            );
          }
        }),
    );
    await click('Start');
    const timeout = post.mock.calls[0][2].timeout;
    expect(timeout).toBe(120_000);
    await act(() => jest.advanceTimersByTimeAsync(timeout + retryDelay - 1));
    expect(post).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(post).toHaveBeenCalledTimes(2);
    await act(() =>
      jest.advanceTimersByTimeAsync(
        (numRetries - 1) * (timeout + retryDelay) + timeout,
      ),
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'The lab didn’t start after several automatic retries. Try again.',
    );
  });

  it('announces the last scheduled poll as a retry', async () => {
    post.mockResolvedValue({ data: { scheduledScenarios: ['scheduled'] } });
    await click('Start');
    await act(() =>
      jest.advanceTimersByTimeAsync((numRetries - 1) * retryDelay),
    );
    expect(screen.getByRole('status').textContent).toContain(
      'Trying again… 5/5',
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps loading while a retry is pending and shows the error after the last one', async () => {
    post.mockRejectedValue(unavailable());

    await click('Start');
    for (let retry = 1; retry <= numRetries; retry += 1) {
      expect(jest.getTimerCount()).toBe(1);
      const status = screen.getByRole('status');
      expect(status.textContent).toContain(
        retry === numRetries
          ? 'The lab didn’t start. Trying again… 5/5'
          : loadingText,
      );
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      await act(() => jest.advanceTimersByTimeAsync(retryDelay));
    }

    expect(post).toHaveBeenCalledTimes(numRetries + 1);
    expect(jest.getTimerCount()).toBe(0);
    expect(screen.getByRole('alert').textContent).toContain(
      'The lab didn’t start after several automatic retries. Try again.',
    );
    expect(screen.queryByText(loadingText)).toBeNull();
  });
});
