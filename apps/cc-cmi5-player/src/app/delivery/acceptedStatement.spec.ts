import http from 'node:http';
import type { AddressInfo } from 'node:net';
import Cmi5 from '@xapi/cmi5';
import { provesAcceptance } from './acceptedStatement';

/**
 * The check reads what the client of the player hands over for an answer. Here
 * the real client sends its results to a real server.
 */
interface Answer {
  status: number;
  text?: string;
  type?: string;
  location?: string;
}

/** What the server answers, and what it answers at an address it redirects to. */
interface Rule {
  first: (id: string, body: string) => Answer;
  moved?: (id: string) => Answer;
}

const movedPath = '/moved';
const page = '<!doctype html><title>Sign in</title><p>Please sign in</p>';
const otherId = '11111111-2222-4333-8444-555555555555';
const list = (id: string) => JSON.stringify([id]);

let server: http.Server;
let port: number;
let rule: Rule;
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
    const reply = ({ status, text = '', type, location }: Answer) => {
      response.writeHead(status, {
        ...allowPage,
        'content-type': type ?? 'application/json',
        ...(location && { location }),
        connection: 'close',
      });
      response.end(text);
    };
    if (method === 'OPTIONS') return reply({ status: 200 });
    let body = '';
    // A redirected question still announces the text of the statement.
    if (method !== 'GET') for await (const part of request) body += part;
    const id = body ? JSON.parse(body).id : '';
    if (url.startsWith(movedPath)) {
      return reply(rule.moved?.(id) ?? { status: 404 });
    }
    if (url.includes('/statements')) {
      // A redirect that leads back here turns the statement into a question.
      return reply(
        method === 'GET'
          ? { status: 200, text: '{"statements":[{"id":"old"}],"more":""}' }
          : rule.first(id, body),
      );
    }
    reply({
      status: 200,
      text: '{"launchMode":"Normal","contextTemplate":{}}',
    });
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  base = document.createElement('base');
  base.href = `http://localhost:${port}/course/index.html`;
  document.head.append(base);
});

afterEach(() => base.remove());

/** Sends both results of a unit and tells for each if its answer is a proof. */
async function sendResults(next: Rule) {
  rule = next;
  const session = new Cmi5({
    endpoint: '/lrs/',
    fetch: 'https://lms.example.com/launch',
    actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
    activityId: 'https://example.com/course',
    registration: otherId,
  });
  await session.initialize({ authToken: '', initializedDate: new Date() });
  return [
    provesAcceptance(await session.pass({ scaled: 1 }), document.baseURI),
    provesAcceptance(await session.complete(), document.baseURI),
  ];
}

it.each<[string, Rule]>([
  ['a list with it', { first: (id) => ({ status: 200, text: list(id) }) }],
  [
    'a list with it in capitals',
    { first: (id) => ({ status: 200, text: list(id.toUpperCase()) }) },
  ],
  [
    'a list with it that is sent as a page',
    { first: (id) => ({ status: 200, text: list(id), type: 'text/html' }) },
  ],
  [
    'a list with it from the address that the statement was sent on to',
    {
      first: () => ({ status: 307, location: movedPath }),
      moved: (id) => ({ status: 200, text: list(id) }),
    },
  ],
])('a result is proven by the id: %s', async (_name, next) => {
  expect(await sendResults(next)).toEqual([true, true]);
});

it('a result is proven by an answer without content from the asked address', async () => {
  const answer = await sendResults({ first: () => ({ status: 204 }) });
  expect(answer).toEqual([true, true]);
});

const redirect: Rule['first'] = () => ({ status: 302, location: movedPath });

it.each<[string, Rule]>([
  [
    'a redirect to a page',
    {
      first: redirect,
      moved: () => ({ status: 200, text: page, type: 'text/html' }),
    },
  ],
  [
    'a redirect to an address without content',
    { first: redirect, moved: () => ({ status: 204 }) },
  ],
  [
    'a redirect to the same address, which lists older statements',
    { first: () => ({ status: 302, location: '/lrs/statements' }) },
  ],
  ['a page', { first: () => ({ status: 200, text: page, type: 'text/html' }) }],
  [
    'a page that repeats the statement',
    {
      first: (_id, body) => ({
        status: 200,
        text: page + body,
        type: 'text/html',
      }),
    },
  ],
  [
    'a list with an error behind it',
    { first: (id) => ({ status: 200, text: `${list(id)}{"error":"grade"}` }) },
  ],
  ['an empty object', { first: () => ({ status: 200, text: '{}' }) }],
  ['an empty list', { first: () => ({ status: 200, text: '[]' }) }],
  ['another id', { first: () => ({ status: 200, text: list(otherId) }) }],
  [
    'a list with a list of the id',
    { first: (id) => ({ status: 200, text: JSON.stringify([[id]]) }) },
  ],
  [
    'a list with an object that cannot be a text',
    { first: () => ({ status: 200, text: '[{"toString":null}]' }) },
  ],
  ['no content with 200', { first: () => ({ status: 200 }) }],
  ['202', { first: () => ({ status: 202, text: '{}' }) }],
  ['202 with the id', { first: (id) => ({ status: 202, text: list(id) }) }],
  ['201 with the id', { first: (id) => ({ status: 201, text: list(id) }) }],
])('a result is not proven by %s', async (_name, next) => {
  expect(await sendResults(next)).toEqual([false, false]);
});

it.each([undefined, null, 'text', {}, { status: 200 }, { status: 204 }])(
  'an answer of an unknown shape proves nothing: %j',
  (answer) => {
    expect(provesAcceptance(answer, document.baseURI)).toBe(false);
  },
);
