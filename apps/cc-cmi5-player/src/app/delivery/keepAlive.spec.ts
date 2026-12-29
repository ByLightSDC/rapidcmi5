import { cmi5Instance } from '../session/cmi5';
import { keepWhenHidden } from './keepAlive';
import { createStoreClient } from './testSupport/fakeStore';

const { fetch: realFetch } = globalThis;
const { xapi: realClient } = cmi5Instance;
let client: ReturnType<typeof createStoreClient>;
/** What left the page, in order. */
let requests: RequestInit[];
/** Whether each of them goes on after the page has closed. */
const outlives = () => requests.map(({ keepalive }) => keepalive === true);
/** Answers the next requests. */
let answer: (init: RequestInit) => Promise<Response>;

const respond = (status: number) =>
  Promise.resolve({
    ok: status < 300,
    status,
    statusText: '',
    url: '',
    text: async () => '',
  } as Response);
const hide = () =>
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'hidden',
  });
const save = () =>
  client.setState({
    agent: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
    activityId: 'https://example.com/course',
    stateId: '/states/quizProgress/currentAnswers/1/lake',
    state: { answers: ['Como'] },
  });

beforeEach(() => {
  requests = [];
  answer = () => respond(204);
  Object.assign(globalThis, {
    fetch: (_address: string, init: RequestInit) => {
      requests.push(init);
      return answer(init);
    },
  });
  client = createStoreClient();
  Object.assign(cmi5Instance, { xapi: client });
});

afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState');
  Object.assign(globalThis, { fetch: realFetch });
  Object.assign(cmi5Instance, { xapi: realClient });
});

describe('a save while the page is hidden', () => {
  it('outlives the page, and the ones around it do not', async () => {
    await keepWhenHidden(save);
    hide();
    await Promise.all([keepWhenHidden(save), save()]);

    expect(outlives()).toEqual([false, true, false]);
  });

  it('carries the content and the headers of the client', async () => {
    hide();
    await keepWhenHidden(save);
    const headers = new Headers(requests[0].headers);

    expect(requests[0].method?.toUpperCase()).toBe('PUT');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Experience-API-Version')).toBe('1.0.3');
    expect(JSON.parse(String(requests[0].body))).toEqual({
      answers: ['Como'],
    });
  });

  it.each([
    ['at once', (refuse: () => void) => refuse()],
    ['a moment later', (refuse: () => void) => setTimeout(refuse, 20)],
  ])('goes the usual way when the browser refuses it %s', async (_, when) => {
    hide();
    answer = ({ keepalive }) =>
      keepalive
        ? new Promise((_resolve, reject) =>
            when(() => reject(new TypeError('Too large'))),
          )
        : respond(204);
    await keepWhenHidden(save);

    expect(outlives()).toEqual([true, false]);
  });

  it('goes the usual way when another one leaves no room for it', async () => {
    hide();
    let hasRoom = true;
    answer = async ({ keepalive }) => {
      const isRefused = keepalive && !hasRoom;
      hasRoom = false;
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (isRefused) throw new TypeError('Too large');
      return respond(204);
    };
    await Promise.all([keepWhenHidden(save), keepWhenHidden(save)]);

    expect(outlives()).toEqual([true, true, false]);
  });

  it('fails with the status of a refusal, and is not sent again', async () => {
    hide();
    answer = () => respond(503);

    await expect(keepWhenHidden(save)).rejects.toMatchObject({
      response: { status: 503 },
    });
    expect(outlives()).toEqual([true]);
  });

  it('fails when the usual request finds no connection either', async () => {
    hide();
    answer = () => Promise.reject(new TypeError('Failed to fetch'));

    await expect(keepWhenHidden(save)).rejects.toThrow('Failed');
    expect(outlives()).toEqual([true, false]);
  });

  it('is left to the caller when the page has no client', () => {
    hide();
    Object.assign(cmi5Instance, { xapi: null });

    expect(keepWhenHidden(() => 'sent')).toBe('sent');
  });
});
