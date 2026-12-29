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
let names: string[];
let isKnownLink: boolean;
let api: ReturnType<typeof useRangeApi>;

function Calls() {
  api = useRangeApi();
  return null;
}

const answer = (method: string, path: string) => {
  if (path.includes('/scenarios?')) {
    const offset = Number(new URL(path, rangeUrl).searchParams.get('offset'));
    return {
      status: 200,
      body: {
        totalCount: names.length,
        data: names.slice(offset, offset + 1).map((name) => ({
          name,
          uuid: `scenario-${offset}`,
        })),
      },
    };
  }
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

  const named = {
    ...lesson({ auName: 'Intro' }),
    rangeosScenarioUUID: undefined,
    rangeosScenarioName: 'Lake',
  };

  it('uses the exact name on a later page', async () => {
    isKnownLink = false;
    names = ['Lake shore', 'Lake'];
    await act(() => api.processAu(named, blockId));
    expect(linkRequests()[1].body).toMatchObject({ scenarios: [lab] });
  });

  it.each([
    {
      results: ['Lake shore', 'lake', ' Lake '],
      message:
        /No scenario found.*Lake.*Intro.*match exactly, including capitals and spaces.*choose the lab again in the lesson/i,
    },
    {
      results: ['Lake', 'Lake'],
      message: /More than one lab.*Lake.*Intro.*choose.*again/i,
    },
  ])('leaves the lesson alone for $results', async ({ results, message }) => {
    names = results;
    await expect(api.processAu(named, blockId)).rejects.toThrow(message);
    expect(linkRequests()).toEqual([]);
  });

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
