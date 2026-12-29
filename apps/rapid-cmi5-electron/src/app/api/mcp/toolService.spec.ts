import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { BrowserWindow, WebContents } from 'electron';
import { build } from 'esbuild';
import { EventEmitter } from 'events';
import http from 'http';
import net from 'net';
import { ownerChannel } from '../../constants';
import { PASSWORD_VARIABLE } from './toolAccess';
import type { ToolAccess } from './toolService';

// Every case calls the real service over the network of this computer.

// The bundle below takes this, because Electron is not part of it.
const mockMessages = new EventEmitter();
jest.mock('electron', () => ({
  ipcMain: {
    on: (channel: string, run: () => void) => mockMessages.on(channel, run),
    removeListener: (channel: string, run: () => void) =>
      mockMessages.removeListener(channel, run),
  },
}));

type Bundle = typeof import('./toolService') &
  typeof import('./transport') &
  Pick<typeof import('../../rendererOwner'), 'setOwnWindow'>;
type Ready = Extract<ToolAccess, { tools: 'ready' }>;

let editorWindow: BrowserWindow | null = null;
const context = { rootDir: '/projects', getMainWindow: () => editorWindow };
const { listen } = net.Server.prototype;
const servers = new Set<net.Server>();
let createToolService: Bundle['createToolService'];
let setOwnWindow: Bundle['setOwnWindow'];
let limit: number;
let ready: Ready;
let password: string;

async function start(service = createToolService(context)): Promise<Ready> {
  const access = await service.access();
  if (access.tools !== 'ready') throw new Error('The tools did not start.');
  return access;
}

// The test setup replaces the Markdown parser that the tools use with a mock,
// so the service is bundled with the real one first.
beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        export * from './toolService';
        export * from './transport';
        export { setOwnWindow } from '../../rendererOwner';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    external: ['electron'],
    format: 'cjs',
    platform: 'node',
    write: false,
  });
  const bundle = { exports: {} as Bundle };
  new Function('module', 'exports', 'require', outputFiles[0].text)(
    bundle,
    bundle.exports,
    require,
  );
  createToolService = bundle.exports.createToolService;
  setOwnWindow = bundle.exports.setOwnWindow;
  limit = bundle.exports.MAX_BODY_BYTES;

  net.Server.prototype.listen = function (
    this: net.Server,
    ...args: unknown[]
  ) {
    servers.add(this);
    return Reflect.apply(listen, this, args);
  } as typeof listen;
  ready = await start();
  password = ready.env[PASSWORD_VARIABLE];
}, 60_000);

afterAll(() => {
  net.Server.prototype.listen = listen;
  for (const server of servers) {
    server.close();
    if (server instanceof http.Server) server.closeAllConnections();
  }
});

interface Question {
  method?: string;
  path?: string;
  headers?: http.OutgoingHttpHeaders;
  body?: string | Buffer;
  /** Sends no end of the request, as a slow or endless sender does. */
  isUnfinished?: boolean;
}

/** Sends a request as any program can, and gives the answer. */
function ask({
  method = 'POST',
  path,
  headers = {},
  body = '',
  isUnfinished,
}: Question) {
  return new Promise<{
    status?: number;
    headers: http.IncomingHttpHeaders;
    text: string;
  }>((resolve, reject) => {
    const url = new URL(ready.url);
    const request = http.request(
      {
        host: url.hostname,
        port: url.port,
        path: path ?? url.pathname,
        method,
        agent: false,
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          ...headers,
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (part) => (text += part));
        response.on('error', reject);
        response.on('end', () => {
          resolve({
            status: response.statusCode,
            headers: response.headers,
            text,
          });
          request.destroy();
        });
      },
    );
    request.on('error', reject);
    if (body) request.write(body);
    else request.flushHeaders();
    if (!isUnfinished) request.end();
  });
}

const signedIn = () => ({ Authorization: `Bearer ${password}` });
const hello = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'spec', version: '1' },
  },
});

async function connect(access: Ready, given = access.env[PASSWORD_VARIABLE]) {
  const client = new Client({ name: 'spec', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(access.url), {
      requestInit: { headers: { Authorization: `Bearer ${given}` } },
    }),
  );
  return client;
}

const toolNames = [
  'rc5_get_course',
  'rc5_get_directive_format',
  'rc5_list_courses',
  'rc5_list_projects',
  'rc5_ping',
  'rc5_read_current_slide',
  'rc5_update_current_slide',
];

test('gives the assistant of the app its tools', async () => {
  const client = await connect(ready);

  // No tool creates, saves or changes a file. The author does all of that.
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name).sort()).toEqual(toolNames);
  const answer = await client.callTool({ name: 'rc5_ping', arguments: {} });
  expect(answer.structuredContent).toMatchObject({ ok: true });
  await client.close();
});

/** Opens a window whose page stands in for the editor and gives this reply. */
function answerAs(
  reply: (requestId: string, payload: { markdown?: string }) => object,
) {
  const contents = new EventEmitter();
  const event = {
    sender: contents,
    senderFrame: { url: 'http://localhost:4200/', parent: null },
    returnValue: undefined,
  };
  const send = (
    channel: string,
    { requestId, ...payload }: { requestId: string; markdown?: string },
  ) => {
    const answer = reply(requestId, payload);
    mockMessages.emit(`${channel}:done`, event, event.returnValue, answer);
  };
  // The tools use only these members of a window.
  const webContents = Object.assign(contents, {
    send,
  }) as unknown as WebContents;
  editorWindow = {
    isDestroyed: () => false,
    webContents,
  } as BrowserWindow;
  setOwnWindow(webContents, () => true);
  mockMessages.emit(ownerChannel, event);
}

describe('a suggested edit with a lab', () => {
  const suggested: unknown[] = [];

  beforeEach(() => {
    suggested.length = 0;
    answerAs((requestId, { markdown }) => {
      suggested.push(markdown);
      return { requestId, ok: true, status: 'waiting' };
    });
  });
  afterEach(() => {
    editorWindow = null;
  });

  async function call(name: string, args: Record<string, unknown>) {
    const client = await connect(ready);
    const { isError, content } = await client.callTool({
      name,
      arguments: args,
    });
    await client.close();
    const [{ text }] = content as { text: string }[];
    return { isError, text };
  }
  const suggest = (markdown: string) =>
    call('rc5_update_current_slide', { markdown, expectedRevision: 'one' });

  for (const kind of ['scenario', 'consoles']) {
    test(`takes the example of the ${kind} format, and never says that it is saved`, async () => {
      const format = await call('rc5_get_directive_format', { name: kind });
      const example = format.text
        .slice(format.text.indexOf(`:::${kind}\n`))
        .split('\n:::\n')[0]
        .replaceAll('\\`', '`');
      const slide = `${example}\n:::\n`;
      const [required, optional = ''] = format.text
        .split('## Required JSON fields')[1]
        .split('## Optional fields');

      expect(required).toContain('`name` (string, not blank)');
      expect(optional).not.toContain('`name`');
      expect(await suggest(slide)).toEqual({
        isError: undefined,
        text: 'The suggested edit is waiting for the author. The slide has not changed.',
      });
      expect(suggested).toEqual([slide]);
    });

    test(`says that a ${kind} block without a name is the cause, also beside new text`, async () => {
      const lab = `:::${kind}\n\`\`\`json\n{ "uuid": "lab-1" }\n\`\`\`\n:::\n`;
      const answer = await suggest(`New text\n\n${lab}`);

      expect(answer.isError).toBe(true);
      expect(answer.text).toContain(
        'If it was already on the slide, that lab is the cause and not your new text',
      );
      expect(suggested).toEqual([]);
    });
  }
});

describe('a read of the open slide', () => {
  const target = {
    project: 'first',
    course: 'Coast',
    lesson: 'Introduction',
    slide: 'Slide 1',
  };
  const crashed = {
    markdown: 'Port',
    problem: 'It could not be shown.',
    target,
  };

  afterEach(() => {
    editorWindow = null;
  });

  test.each([
    ['with its revision', { markdown: 'Port', revision: 'one', target }],
    ['with the problem of a slide that could not be shown', crashed],
  ])('gives the text %s', async (_what, slide) => {
    answerAs((requestId) => ({ requestId, ok: true, ...slide }));
    const client = await connect(ready);
    const { isError, content, structuredContent } = await client.callTool({
      name: 'rc5_read_current_slide',
      arguments: {},
    });
    await client.close();
    const [text, about] = content as { text: string }[];
    const { markdown, ...rest } = slide;

    expect(isError).toBeUndefined();
    expect(structuredContent).toEqual(slide);
    expect(text.text).toBe(markdown);
    expect(JSON.parse(about.text)).toEqual(rest);
  });
});

describe('refuses', () => {
  const callers: [string, () => http.OutgoingHttpHeaders][] = [
    ['a program without the password', () => ({})],
    ['a wrong password', () => ({ Authorization: 'Bearer wrong' })],
    [
      'the password with one letter less',
      () => ({ Authorization: `Bearer ${password.slice(0, -1)}` }),
    ],
    [
      'the password with one letter more',
      () => ({ Authorization: `Bearer ${password}a` }),
    ],
    ['an empty password', () => ({ Authorization: 'Bearer ' })],
    ['the password without its scheme', () => ({ Authorization: password })],
    [
      'a page of another site',
      () => ({ ...signedIn(), Origin: 'https://example.com' }),
    ],
    [
      'a page on another port of this computer',
      () => ({ ...signedIn(), Origin: 'http://localhost:3000' }),
    ],
    [
      'a page on the address of the service',
      () => ({ ...signedIn(), Origin: new URL(ready.url).origin }),
    ],
    ['a page without an address', () => ({ ...signedIn(), Origin: 'null' })],
    ['another host name', () => ({ ...signedIn(), Host: 'example.com' })],
    [
      'another host name with the right port',
      () => ({
        ...signedIn(),
        Host: `example.com:${new URL(ready.url).port}`,
      }),
    ],
  ];

  for (const [name, headers] of callers)
    test(`${name} at its first request`, async () => {
      const answer = await ask({ headers: headers(), body: hello });

      expect(answer.status).toBe(403);
      expect(answer.headers['mcp-session-id']).toBeUndefined();
      expect(answer.headers['www-authenticate']).toBeUndefined();
    });

  test('a page that asks for permission first', async () => {
    const answer = await ask({
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });

    expect(answer.status).toBe(403);
    expect(
      Object.keys(answer.headers).filter((name) =>
        name.startsWith('access-control'),
      ),
    ).toEqual([]);
  });

  test('the password of another run', async () => {
    const other = await start();

    // A failed comparison of the values would print them.
    expect(other.env[PASSWORD_VARIABLE] === password).toBe(false);
    await expect(connect(ready, other.env[PASSWORD_VARIABLE])).rejects.toThrow(
      'Forbidden',
    );
  });

  for (const method of ['POST', 'GET', 'DELETE'])
    test(`a ${method} in an open session without the password`, async () => {
      const opened = await ask({ headers: signedIn(), body: hello });
      const session = {
        'mcp-session-id': String(opened.headers['mcp-session-id']),
        'mcp-protocol-version': '2025-06-18',
      };
      expect(opened.status).toBe(200);

      expect((await ask({ method, headers: session })).status).toBe(403);

      const list = await ask({
        headers: { ...signedIn(), ...session },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      });
      expect(list.text).toContain('rc5_ping');
    });

  test('a program without the password before it sends the rest', async () => {
    const answer = await ask({
      headers: { 'Content-Length': limit },
      isUnfinished: true,
    });

    expect(answer.status).toBe(403);
  });
});

describe('with the password', () => {
  const sizes: [string, () => http.OutgoingHttpHeaders][] = [
    ['that names its size', () => ({ 'Content-Length': limit + 2 })],
    ['without an end', () => ({ 'Transfer-Encoding': 'chunked' })],
  ];
  for (const [name, size] of sizes)
    test(`refuses a very large request ${name} and goes on`, async () => {
      const answer = await ask({
        headers: { ...signedIn(), ...size() },
        body: Buffer.alloc(limit + 1, ' '),
        isUnfinished: true,
      });

      expect(answer.status).toBe(413);
      expect((await ask({ headers: signedIn(), body: hello })).status).toBe(
        200,
      );
    });

  test('reads a request up to the limit', async () => {
    const body = hello.padEnd(limit);

    expect((await ask({ headers: signedIn(), body })).status).toBe(200);
  });

  const mistakes: [string, number, Question][] = [
    ['an unknown path', 404, { path: '/other', body: hello }],
    [
      'an unknown session',
      404,
      { headers: { 'mcp-session-id': 'none' }, body: hello },
    ],
    ['broken JSON', 400, { body: '{' }],
  ];
  for (const [name, status, { headers, ...question }] of mistakes)
    test(`names ${name}`, async () => {
      const answer = await ask({
        ...question,
        headers: { ...signedIn(), ...headers },
      });

      expect(answer.status).toBe(status);
    });
});

describe('the start of the service', () => {
  /** Has the system answer the next request for a port in another way. */
  function nextListen(
    answer: (server: net.Server, normally: () => void) => void,
  ) {
    const { listen: normal } = net.Server.prototype;
    net.Server.prototype.listen = function (
      this: net.Server,
      ...args: unknown[]
    ) {
      net.Server.prototype.listen = normal;
      answer(this, () => Reflect.apply(normal, this, args));
      return this;
    } as typeof listen;
  }

  test('gives no password after a failure, and works at the next try', async () => {
    const service = createToolService(context);
    nextListen((server) =>
      setImmediate(() => server.emit('error', new Error('No port is free.'))),
    );

    const failed = await service.access();

    expect(failed).toEqual({
      tools: 'unavailable',
      problem: expect.stringContaining('without the tools of RapidCMI5'),
    });
    const client = await connect(await start(service));
    await client.close();
  });

  test('gives no password while the service is late, and starts another at the next try', async () => {
    const service = createToolService(context, 200);
    nextListen(() => undefined);

    expect((await service.access()).tools).toBe('unavailable');

    const client = await connect(await start(service));
    await client.close();
  });

  test('stops a service that comes too late', async () => {
    const service = createToolService(context, 20);
    let comeLate: () => void = () => undefined;
    const stopped = new Promise((resolve) => {
      nextListen((server, normally) => {
        comeLate = () => {
          server.once('listening', () => server.once('close', resolve));
          normally();
        };
      });
    });
    expect((await service.access()).tools).toBe('unavailable');

    comeLate();

    await stopped;
  });

  test('stays one service with one password for the whole run', async () => {
    const service = createToolService(context);
    const before = servers.size;

    const [first, second] = await Promise.all([start(service), start(service)]);

    expect(servers.size).toBe(before + 1);
    expect(first.url).toBe(second.url);
    expect(first.env[PASSWORD_VARIABLE] === second.env[PASSWORD_VARIABLE]).toBe(
      true,
    );
  });
});
