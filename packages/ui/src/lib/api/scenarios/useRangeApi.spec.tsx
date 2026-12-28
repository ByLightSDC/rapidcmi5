import { act, render } from '@testing-library/react';
import { CourseAU } from '@rapid-cmi5/cmi5-build-common';
import { ApiProviders } from '../../contexts/ApiContext';
import { useRangeApi } from './useRangeApi';

// Only the network is replaced, so the cases read what the lab service receives.

type Sent = { method: string; path: string; body: unknown };

const rangeUrl = 'https://range.example.com';
const lab = 'scenario-1';
const windowFetch = window.fetch;

let sent: Sent[];
let isKnownLink: boolean;
let api: ReturnType<typeof useRangeApi>;

function Calls() {
  api = useRangeApi();
  return null;
}

const answer = (method: string, path: string) => {
  if (path.includes('/auMapping') && method === 'GET' && !isKnownLink) {
    return { status: 404, body: {} };
  }
  return { status: 200, body: {} };
};

beforeEach(() => {
  sent = [];
  Object.assign(window, {
    fetch: async (url: string, init: { method: string; body?: string }) => {
      const path = url.replace(rangeUrl, '');
      const text = init.body;
      sent.push({
        method: init.method,
        path,
        body: text ? JSON.parse(text) : undefined,
      });
      const { status, body } = answer(init.method, path);
      return {
        status,
        headers: { get: () => 'application/json' },
        json: async () => body,
      };
    },
  });
  render(
    <ApiProviders
      rangeUrl={rangeUrl}
      quizBankUrl="https://questions.example.com"
      codeRunnerUrl={rangeUrl}
      token="token"
    >
      <Calls />
    </ApiProviders>,
  );
});

afterEach(() => {
  window.fetch = windowFetch;
});

const lesson = (names: Pick<CourseAU, 'auName' | 'keptId'>): CourseAU => ({
  ...names,
  dirPath: 'course/lesson',
  slides: [],
  rangeosScenarioUUID: lab,
});

const linkRequests = () =>
  sent.filter(({ path }) => path.includes('/auMapping'));

describe('the lab link of a lesson', () => {
  const blockId = 'https://example.com/course/net';
  const id = `${blockId}/intro`;

  it.each([
    ['a lesson that was never renamed', { auName: 'Intro' }],
    ['a renamed lesson', { auName: 'Start', keptId: 'net/intro' }],
  ])('is made with the id of the package for %s', async (_name, names) => {
    isKnownLink = false;

    await act(() => api.processAu(lesson(names), blockId));

    const [found, made] = linkRequests();
    expect(decodeURIComponent(decodeURIComponent(found.path))).toBe(
      `/v1/cmi5/auMapping/${id}`,
    );
    expect(made).toEqual({
      method: 'POST',
      path: '/v1/cmi5/auMapping',
      body: expect.objectContaining({ auId: id, scenarios: [lab] }),
    });
  });

  it('is found again after the lesson was renamed', async () => {
    isKnownLink = true;

    await act(() => api.processAu(lesson({ auName: 'Intro' }), blockId));
    const before = linkRequests();
    sent = [];
    await act(() =>
      api.processAu(lesson({ auName: 'Start', keptId: 'net/intro' }), blockId),
    );

    expect(before.map(({ method }) => method)).toEqual(['GET', 'PUT']);
    expect(linkRequests()).toEqual(before);
  });
});
