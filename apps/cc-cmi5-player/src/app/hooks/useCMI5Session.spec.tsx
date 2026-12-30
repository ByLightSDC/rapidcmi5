import { act, renderHook } from '@testing-library/react';
import axios, { AxiosError, AxiosResponse } from 'axios';

import {
  setIsSessionInitialized,
  setRangeData,
  setRangeDataError,
} from '../redux/auReducer';
import { sendRangeosAuthVerb } from '../utils/LmsStatementManager';
import { numRetries, retryDelay, useCMI5Session } from './useCMI5Session';

const mockDispatch = jest.fn();
const mockDisplayToaster = jest.fn();

// Every selector reads an empty store, so the hook starts without a class or range data.
jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: () => undefined,
}));

jest.mock('axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
  AxiosError: jest.requireActual('axios').AxiosError,
}));

jest.mock('../session/cmi5', () => ({
  cmi5Instance: {
    getAuthToken: () => 'token',
    getLaunchParameters: () => ({ fetch: 'http://localhost/fetch' }),
  },
}));

jest.mock('@rapid-cmi5/ui', () => ({
  config: { DEVOPS_API_URL: 'http://localhost', DEVOPS_API_CMI_VERSION: '/v1' },
  setModal: jest.fn(),
  useToaster: () => mockDisplayToaster,
}));

jest.mock('@rapid-cmi5/keycloak', () => ({ setAuthToken: jest.fn() }));

jest.mock('@rapid-cmi5/range-data-access', () => ({
  queryHooksConfig: { headers: {} },
}));

// These modules pull in the whole player and are not used by the scenario request.
jest.mock('../components/CourseModals', () => ({
  classPromptModalId: 'class',
}));
jest.mock('../utils/LmsStatementManager', () => ({
  sendRangeosAuthVerb: jest.fn(),
}));
jest.mock('../debug', () => ({ debugLog: jest.fn() }));

const post = axios.post as jest.Mock;
const sendAuthStatement = sendRangeosAuthVerb as jest.Mock;

describe('useCMI5Session initializeScenarios', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockDispatch.mockClear();
    mockDisplayToaster.mockClear();
    post.mockReset();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reports a missing scenario on the scenario slide only', async () => {
    post.mockResolvedValue({
      data: { deployedScenarios: [], scheduledScenarios: [] },
    });
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );

    await act(() => result.current.initializeScenarios());

    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError(
        `No deployed or scheduled scenarios found. Retrying...1/${numRetries}`,
      ),
    );
    expect(jest.getTimerCount()).toBe(1);
    expect(result.current.cmi5ErrorMessage).toBe('');
  });

  it('reports a failed scenario request on the scenario slide only', async () => {
    post.mockRejectedValue(
      new AxiosError('Unavailable', undefined, undefined, undefined, {
        status: 503,
        data: {},
      } as AxiosResponse),
    );
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );

    await act(() => result.current.initializeScenarios());

    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError(
        `Error initializing scenarios Retrying... 1/${numRetries}`,
      ),
    );
    expect(jest.getTimerCount()).toBe(1);
    expect(result.current.cmi5ErrorMessage).toBe('');
  });

  it('stores both lists when only scheduled scenarios are returned', async () => {
    post.mockResolvedValue({ data: { scheduledScenarios: ['scheduled'] } });
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );
    await act(() => result.current.initializeScenarios());
    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeData({
        scheduledScenarios: ['scheduled'],
        deployedScenarios: [],
        rangeId: '',
      }),
    );
    expect(jest.getTimerCount()).toBe(1);
  });

  it.each([
    ['Please check the lesson.', 'Please check the lesson.'],
    [undefined, 'Error initializing scenarios'],
  ])(
    'shows a bad request immediately with message %s',
    async (message, expected) => {
      post.mockRejectedValue(
        Object.assign(new AxiosError('Bad request'), {
          response: { status: 400, data: { message } },
        }),
      );
      const { result } = renderHook(() =>
        useCMI5Session({ ownsScenarios: true }),
      );
      await act(() => result.current.initializeScenarios());
      expect(mockDispatch).toHaveBeenCalledWith(setRangeDataError(expected));
      expect(jest.getTimerCount()).toBe(0);
      expect(post).toHaveBeenCalledTimes(1);
    },
  );

  it.each([404, 409, 429, 500, undefined])(
    'keeps the retry schedule for status %s or no response',
    async (status) => {
      post.mockRejectedValue(
        Object.assign(new AxiosError('Unavailable'), {
          response: status ? { status, data: {} } : undefined,
        }),
      );
      const { result } = renderHook(() =>
        useCMI5Session({ ownsScenarios: true }),
      );
      await act(() => result.current.initializeScenarios());
      await act(() => jest.advanceTimersByTimeAsync(numRetries * retryDelay));
      expect(post).toHaveBeenCalledTimes(numRetries + 1);
      expect(jest.getTimerCount()).toBe(0);
    },
  );

  it('keeps the timeout message without a delayed request', async () => {
    post.mockRejectedValue(new AxiosError('Timeout', AxiosError.ETIMEDOUT));
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );
    await act(() => result.current.initializeScenarios());
    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError('The lab took too long to respond. Try again.'),
    );
    expect(jest.getTimerCount()).toBe(0);
  });

  it('shows the server message after the last conflict', async () => {
    post.mockRejectedValue(
      new AxiosError('Unavailable', undefined, undefined, undefined, {
        status: 409,
        data: { message: 'No available scenarios for class' },
      } as AxiosResponse),
    );
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );
    await act(() => result.current.initializeScenarios());
    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError(
        `Error initializing scenarios Retrying... 1/${numRetries}`,
      ),
    );
    await act(() => jest.advanceTimersByTimeAsync(numRetries * retryDelay));
    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError(
        'Maximum attempts reached. No available scenarios for class',
      ),
    );
  });

  it('reports a scenario that stays scheduled on the scenario slide only', async () => {
    post.mockResolvedValue({
      data: { deployedScenarios: [], scheduledScenarios: ['scenario-1'] },
    });
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );

    await act(() => result.current.initializeScenarios());
    await act(() => jest.advanceTimersByTimeAsync(numRetries * retryDelay));

    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError('Scenario still scheduled. Maximum attempts reached.'),
    );
    expect(result.current.cmi5ErrorMessage).toBe('');
  });

  it.each([
    ['an empty body', ''],
    ['a null body', null],
    ['only a server message', { message: 'Unexpected detail' }],
    ['no deployed scenario list', { rangeId: 'range-1' }],
    [
      'a malformed deployed list',
      { rangeId: 'range', deployedScenarios: 'one' },
    ],
    ['a malformed range id', { rangeId: {}, deployedScenarios: ['one'] }],
    ['no range id', { deployedScenarios: ['scenario-1'] }],
  ])('treats a response with %s as a failed request', async (_, data) => {
    post.mockResolvedValue({ data });
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );

    await act(() => result.current.initializeScenarios());

    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError(
        `Error initializing scenarios Retrying... 1/${numRetries}`,
      ),
    );
    expect(jest.getTimerCount()).toBe(1);
    expect(mockDispatch).not.toHaveBeenCalledWith(setRangeData(data));
    expect(mockDisplayToaster).not.toHaveBeenCalled();
    expect(result.current.cmi5ErrorMessage).toBe('');

    await act(() => jest.advanceTimersByTimeAsync(numRetries * retryDelay));

    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeDataError(
        'Maximum attempts reached. Error initializing scenarios',
      ),
    );
    expect(result.current.cmi5ErrorMessage).toBe('');
  });

  it('accepts a response with a range and a deployed scenario', async () => {
    const data = { rangeId: 'range-1', deployedScenarios: ['scenario-1'] };
    post.mockResolvedValue({ data });
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );

    await act(() => result.current.initializeScenarios());

    expect(mockDispatch).toHaveBeenCalledWith(setRangeDataError(''));
    expect(mockDispatch).toHaveBeenCalledWith(
      setRangeData({ ...data, scheduledScenarios: [] }),
    );
    expect(mockDisplayToaster).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('useCMI5Session initializeCmi5WithRange', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mockDispatch.mockClear();
    sendAuthStatement.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // jsdom cannot navigate. It reports each attempt as an error on the console.
  const navigationAttempts = () =>
    consoleError.mock.calls
      .map(([message]) => String(message))
      .filter((message) => message.includes('Not implemented: navigation'));

  it('tells the learner that progress is not recorded when the auth statement fails', async () => {
    sendAuthStatement.mockRejectedValue({ response: { status: 503 } });
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );

    await act(() => result.current.initializeCmi5WithRange(false, false));

    expect(navigationAttempts()).toEqual([]);
    expect(result.current.cmi5ErrorMessage).toBe(
      'Your session could not be connected, so your progress will not be recorded. Close this unit and launch it again from the LMS.',
    );
    expect(result.current.isTestMode).toBe(false);
    expect(mockDispatch).not.toHaveBeenCalledWith(
      setIsSessionInitialized(true),
    );
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), {
      status: 503,
    });
  });

  it('marks the session initialized when the auth statement succeeds', async () => {
    sendAuthStatement.mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useCMI5Session({ ownsScenarios: true }),
    );

    await act(() => result.current.initializeCmi5WithRange(false, false));

    expect(mockDispatch).toHaveBeenCalledWith(setIsSessionInitialized(true));
    expect(result.current.cmi5ErrorMessage).toBe('');
  });
});
