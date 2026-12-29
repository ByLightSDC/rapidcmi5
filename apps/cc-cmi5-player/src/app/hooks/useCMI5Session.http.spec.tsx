import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  DevopsApiClient,
  overrideDevOpsApiClient,
} from '@rapid-cmi5/range-api-client';
import { config } from '@rapid-cmi5/ui';

import auReducer, { setRangeData } from '../redux/auReducer';
import { numRetries, retryDelay, useCMI5Session } from './useCMI5Session';

/**
 * The lab slide reads what the HTTP client makes of an answer. Here the player
 * sends its lab requests to a real server.
 */
const mockDisplayToaster = jest.fn();

jest.mock('../session/cmi5', () => ({
  cmi5Instance: {
    getAuthToken: () => 'made-up',
    getLaunchParameters: () => ({
      fetch: 'https://lms.example.com/launch',
      registration: 'registration-1',
    }),
  },
}));

jest.mock('@rapid-cmi5/ui', () => ({
  config: { DEVOPS_API_URL: '', DEVOPS_API_CMI_VERSION: '/v1/cmi5' },
  setModal: jest.fn(),
  useToaster: () => mockDisplayToaster,
}));

jest.mock('@rapid-cmi5/keycloak', () => ({ setAuthToken: jest.fn() }));
jest.mock('@rapid-cmi5/range-data-access', () => ({
  queryHooksConfig: { headers: {} },
}));

// These modules pull in the whole player and are not used by the lab requests.
jest.mock('../components/CourseModals', () => ({
  classPromptModalId: 'class',
}));
jest.mock('../utils/LmsStatementManager', () => ({
  sendRangeosAuthVerb: jest.fn(),
}));
jest.mock('../debug', () => ({ debugLog: jest.fn() }));

type Answer = { status: number; body?: string } | 'no answer';
type SentRequest = {
  line: string;
  authorization?: string;
  contentType?: string;
  body: string;
};

const json = (status: number, value: unknown): Answer => ({
  status,
  body: JSON.stringify(value),
});
const readyLab = json(200, {
  classId: 'class-1',
  rangeId: 'range-1',
  deployedScenarios: ['scenario-1'],
});

let server: http.Server;
let answers: Record<'POST' | 'GET', Answer>;
let requests: SentRequest[];
let openRequests: XMLHttpRequest[];

beforeAll(async () => {
  server = http.createServer(async (request, response) => {
    const allowPage = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*, authorization, content-type',
      connection: 'close',
    };
    if (request.method === 'OPTIONS') {
      response.writeHead(200, allowPage).end();
      return;
    }
    let body = '';
    for await (const part of request) body += part;
    requests.push({
      line: `${request.method} ${request.url}`,
      authorization: request.headers.authorization,
      contentType: request.headers['content-type'],
      body,
    });
    const answer = answers[request.method as 'POST' | 'GET'];
    if (answer === 'no answer') {
      request.socket.destroy();
      return;
    }
    response
      .writeHead(answer.status, {
        ...allowPage,
        'content-type': 'application/json',
      })
      .end(answer.body);
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  const { port } = server.address() as AddressInfo;
  config.DEVOPS_API_URL = `http://localhost:${port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  requests = [];
  answers = { POST: readyLab, GET: json(200, []) };
  mockDisplayToaster.mockClear();
  openRequests = [];
  const { send } = XMLHttpRequest.prototype;
  jest.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (
    this: XMLHttpRequest,
    body,
  ) {
    openRequests.push(this);
    send.call(this, body);
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  // The browser of the test reports a dropped connection on the console.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  // JSDOM keeps the time limit of a dropped request running until it is ended.
  openRequests.forEach((request) => request.abort());
  jest.restoreAllMocks();
});

/** Opens the lab part of the player with an empty store. */
function openLab() {
  const store = configureStore({ reducer: { au: auReducer } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
  const { result, unmount } = renderHook(
    () => useCMI5Session({ ownsScenarios: true }),
    { wrapper },
  );
  return {
    store,
    unmount,
    lab: () => store.getState().au,
    start: () => act(() => result.current.initializeScenarios('class-1')),
  };
}

describe('starting a lab', () => {
  it('waits for the learner to retry after a deployment timeout', async () => {
    jest.useFakeTimers();
    const { lab, start, unmount } = openLab();
    try {
      jest.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (
        this: XMLHttpRequest,
      ) {
        openRequests.push(this);
        this.dispatchEvent(new ProgressEvent('timeout'));
      });
      await start();
      expect(openRequests[0].timeout).toBe(120_000);
      await act(() => jest.advanceTimersByTimeAsync(retryDelay));
      expect(lab().isRangeDataRetryPending).toBe(false);
      expect(lab().rangeDataError).toMatch(/lab took too long.*try again/i);
      expect(openRequests).toHaveLength(1);
    } finally {
      unmount();
      jest.useRealTimers();
    }
  });

  it('sends the class with the sign-in and stores the lab', async () => {
    const { lab, start, unmount } = openLab();
    await start();

    expect(requests[0]).toEqual({
      line: 'POST /v1/cmi5/scenarios',
      authorization: 'Basic made-up',
      contentType: 'application/json',
      body: '{"classId":"class-1"}',
    });
    expect(lab()).toMatchObject({
      classId: 'class-1',
      rangeData: { rangeId: 'range-1', deployedScenarios: ['scenario-1'] },
      rangeDataError: '',
      isRangeDataRetryPending: false,
    });
    // The consoles are asked for next. The case ends after that answer.
    await waitFor(() => expect(lab().rangeConsoleDataAttempts).toBe(1));
    unmount();
  });

  it.each<[string, Answer]>([
    ['an empty body', { status: 200, body: '' }],
    ['a conflict', json(409, { message: 'No lab is free' })],
    ['a server error', { status: 500, body: 'Unavailable' }],
    ['no answer', 'no answer'],
  ])('tries again after %s', async (_name, answer) => {
    const { lab, start, unmount } = openLab();
    answers.POST = answer;
    await start();

    expect(lab()).toMatchObject({
      rangeDataError: `Error initializing scenarios Retrying... 1/${numRetries}`,
      isRangeDataRetryPending: true,
      scenarioAccessIssue: undefined,
    });
    expect(requests).toHaveLength(1);
    unmount();
  });

  it.each([
    [401, 'unauthenticated'],
    [403, 'forbidden'],
  ])('stops with a warning after a refusal: %i', async (status, kind) => {
    const { lab, start, unmount } = openLab();
    answers.POST = json(status, { message: 'Refused' });
    await start();

    expect(lab()).toMatchObject({
      rangeDataError: '',
      isRangeDataRetryPending: false,
      scenarioAccessIssue: { kind },
    });
    unmount();
  });

  it('shows the message of the server after the last try', async () => {
    // The wait before a retry ends at once, all other timers stay as they are.
    const setTimer = window.setTimeout;
    const waits: number[] = [];
    jest.spyOn(window, 'setTimeout').mockImplementation(((
      run: () => void,
      delay = 0,
    ) => {
      if (delay === retryDelay) waits.push(delay);
      return setTimer(run, delay === retryDelay ? 0 : delay);
    }) as typeof setTimeout);
    const { lab, start, unmount } = openLab();
    answers.POST = json(409, { message: 'No lab is free' });
    await start();

    await waitFor(() =>
      expect(lab().rangeDataError).toBe(
        'Maximum attempts reached. No lab is free',
      ),
    );
    expect(waits).toHaveLength(numRetries);
    expect(requests).toHaveLength(numRetries + 1);
    unmount();
  });
});

describe('reading the consoles of a lab', () => {
  const rangeData = {
    rangeId: 'range-1',
    deployedScenarios: ['scenario-1'],
    scheduledScenarios: [],
  };

  it('offers another try when the console request times out during a retry', async () => {
    jest.useFakeTimers();
    const { lab, store, unmount } = openLab();
    try {
      jest.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (
        this: XMLHttpRequest,
      ) {
        if (openRequests.length === 0) {
          this.dispatchEvent(new ProgressEvent('error'));
        } else if (this.timeout) {
          setTimeout(
            () => this.dispatchEvent(new ProgressEvent('timeout')),
            this.timeout,
          );
        }
        openRequests.push(this);
      });
      await act(async () => {
        store.dispatch(setRangeData(rangeData));
      });
      await act(() => jest.advanceTimersByTimeAsync(retryDelay + 119_999));
      expect(lab().rangeConsoleDataAttempts).toBe(1);
      await act(() => jest.advanceTimersByTimeAsync(1));
      expect(lab().rangeConsoleDataError).toMatch(
        /console took too long.*try again/i,
      );
      expect(lab().rangeConsoleDataAttempts).toBe(0);
      expect(lab().rangeData.rangeId).toBe('range-1');
    } finally {
      unmount();
      jest.useRealTimers();
    }
  });

  it('asks for the registration and stores the accounts', async () => {
    const account = {
      username: 'learner',
      password: 'made-up',
      scenarioUUID: 'scenario-1',
    };
    answers.GET = json(200, [account]);
    const { lab, store, unmount } = openLab();
    act(() => void store.dispatch(setRangeData(rangeData)));

    await waitFor(() =>
      expect(lab().rangeConsoleData).toEqual({ credentials: [account] }),
    );
    expect(requests).toEqual([
      {
        line: 'GET /v1/cmi5/registration/registration-1/consoles',
        authorization: 'Basic made-up',
        contentType: undefined,
        body: '',
      },
    ]);
    unmount();
  });

  it.each<[string, Answer]>([
    ['an empty body', { status: 200, body: '' }],
    ['a server error', json(500, { message: 'Unavailable' })],
    ['no answer', 'no answer'],
  ])('tries again after %s', async (_name, answer) => {
    answers.GET = answer;
    const { lab, store, unmount } = openLab();
    act(() => void store.dispatch(setRangeData(rangeData)));

    await waitFor(() => expect(lab().rangeConsoleDataAttempts).toBe(1));
    expect(lab().scenarioAccessIssue).toBeUndefined();
    unmount();
  });

  it('stops with a warning after a refusal', async () => {
    answers.GET = json(403, { message: 'Refused' });
    const { lab, store, unmount } = openLab();
    act(() => void store.dispatch(setRangeData(rangeData)));

    await waitFor(() =>
      expect(lab().scenarioAccessIssue).toEqual({ kind: 'forbidden' }),
    );
    expect(lab().rangeConsoleDataAttempts).toBe(0);
    unmount();
  });
});

describe('the client of the lab service', () => {
  /** Asks for the second page of the ranges with a name. */
  const list = () => {
    overrideDevOpsApiClient(config.DEVOPS_API_URL);
    return DevopsApiClient.rangeList(
      undefined,
      'Lake & river + "é"',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      10,
      10,
      undefined,
      undefined,
      undefined,
      { headers: { Authorization: 'Basic made-up' } },
    );
  };

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('sends the filters of a list in the address', async () => {
    answers.GET = json(200, { data: ['range-1'] });

    expect((await list()).data).toEqual({ data: ['range-1'] });
    expect(requests).toEqual([
      {
        line: 'GET /v1/manage/infrastructure/ranges?name=Lake+%26+river+%2B+%22%C3%A9%22&offset=10&limit=10',
        authorization: 'Basic made-up',
        contentType: undefined,
        body: '',
      },
    ]);
  });

  it('hands over the status and the message of a refusal', async () => {
    answers.GET = json(404, { message: 'Not found' });

    await expect(list()).rejects.toMatchObject({
      isAxiosError: true,
      response: { status: 404, data: { message: 'Not found' } },
    });
  });
});
