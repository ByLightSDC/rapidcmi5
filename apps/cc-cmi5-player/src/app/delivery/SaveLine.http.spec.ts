import http from 'node:http';
import type { AddressInfo } from 'node:net';
import Cmi5 from '@xapi/cmi5';
import { SaveLine } from './SaveLine';

/**
 * The save line reads what the client of the player hands over for an answer.
 * Here the real client sends its saves to a real server.
 */
const activityId = "https://example.com/lakes/é?unit=2&part=1+1 '(a)'*~";
const agent = { objectType: 'Agent' as const, mbox: 'mailto:a+b@example.com' };

let server: http.Server;
let port: number;
let stored: string[];
/** Sends a save on to another address instead of storing it. */
let redirectStatus: number | undefined;
let requests: string[];
let base: HTMLBaseElement;

const allowPage = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers':
    '*, authorization, content-type, x-experience-api-version',
  'access-control-allow-methods': '*',
};

beforeAll(async () => {
  server = http.createServer(async (request, response) => {
    const { method, url = '' } = request;
    const isRedirected = url.startsWith('/start');
    const reply = (status: number, text = '', headers = {}) => {
      response.writeHead(status, {
        ...allowPage,
        ...headers,
        connection: 'close',
      });
      response.end(text);
    };
    if (method === 'OPTIONS') return reply(200);
    if (method === 'GET' && !isRedirected) {
      return reply(200, '{}', { 'content-type': 'application/json' });
    }

    requests.push(`${method} ${url.split('?')[0]}`);
    if (method === 'GET') return reply(204);
    let body = '';
    for await (const part of request) body += part;
    if (redirectStatus && !isRedirected) {
      return reply(redirectStatus, '', { location: '/start' });
    }
    stored.push(JSON.parse(body).progress);
    reply(204);
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  stored = [];
  requests = [];
  redirectStatus = undefined;
  base = document.createElement('base');
  base.href = `http://localhost:${port}/course/index.html`;
  document.head.append(base);
});

afterEach(() => base.remove());

/** Signs in like the player and returns a way to save with its client. */
async function startSaving(endpoint: string) {
  const session = new Cmi5({
    endpoint,
    fetch: 'https://lms.example.com/launch',
    actor: agent,
    activityId,
    registration: '11111111-2222-4333-8444-555555555555',
  });
  await session.initialize({ authToken: '', initializedDate: new Date() });
  const { xapi } = session;
  if (!xapi) throw new Error('The client is not signed in.');
  const line = new SaveLine();
  line.startLoad();
  return {
    line,
    save: async (progress: string) => {
      const write = xapi.createState({
        agent,
        activityId,
        stateId: `${activityId}/states/courseAUProgress`,
        state: { progress },
      });
      line.trackSave(write, progress);
      await write;
    },
  };
}

it.each([
  ['a full address', () => `http://localhost:${port}/lrs/`],
  ['capitals', () => `http://LOCALHOST:${port}/lrs/`],
  ['an address of the site', () => '/lrs/'],
  ['an address next to the page', () => 'lrs/'],
  [
    'escapes and other letters',
    () => `http://localhost:${port}/l%72s/%c3%a9/é ü`,
  ],
])(
  'a stored save is confirmed, also after a warning: %s',
  async (_name, endpoint) => {
    const { line, save } = await startSaving(endpoint());
    await save('one');
    expect(line.getState()).toBe('saved');

    line.failToSend();
    await save('two');
    expect(line.getState()).toBe('savedAgain');
    expect(stored).toEqual(['one', 'two']);
  },
);

it.each([301, 302, 303])(
  'a save that a redirect turns into a read is not confirmed: %i',
  async (status) => {
    const { line, save } = await startSaving('/lrs/');
    redirectStatus = status;
    await save('one');
    expect(line.getState()).toBe('notSaved');
    await save('two');
    expect(line.getState()).toBe('notSaved');
    expect(stored).toEqual([]);
    expect(requests.slice(-2)).toEqual([
      'POST /lrs/activities/state',
      'GET /start',
    ]);

    redirectStatus = undefined;
    await save('three');
    expect(line.getState()).toBe('savedAgain');
    expect(stored).toEqual(['three']);
  },
);

// The client does not tell this redirect from the ones above.
it.each([307, 308])(
  'a save that a redirect repeats elsewhere stays in doubt: %i',
  async (status) => {
    const { line, save } = await startSaving('/lrs/');
    redirectStatus = status;
    await save('one');
    expect(stored).toEqual(['one']);
    expect(line.getState()).toBe('notSaved');
  },
);
