import type { HeadersReceivedResponse } from 'electron';
import path from 'path';
import { pathToFileURL } from 'url';
import { editorAddress } from './editorPage';
import { setEditorPolicy, type PageLoads } from './editorPolicy';

const { RENDERER_URL } = process.env;
beforeEach(() => delete process.env.RENDERER_URL);
afterAll(() => {
  if (RENDERER_URL !== undefined) process.env.RENDERER_URL = RENDERER_URL;
});

type HeadersListener = Parameters<PageLoads['onHeadersReceived']>[0];
type RequestListener = Parameters<PageLoads['onBeforeRequest']>[0];
type Load = Parameters<HeadersListener>[0];

/** Sets the policy as the app does, and asks what happens to a load. */
function start(isPackaged: boolean) {
  let onHeaders: HeadersListener | undefined;
  let onRequest: RequestListener | undefined;
  setEditorPolicy(
    {
      onHeadersReceived: (listener) => (onHeaders = listener),
      onBeforeRequest: (listener) => (onRequest = listener),
    },
    isPackaged,
  );
  if (!onHeaders || !onRequest)
    throw new Error('Nothing listens to the loads.');
  const [headers, request] = [onHeaders, onRequest];
  return {
    headersOf: (load: Load) =>
      new Promise<HeadersReceivedResponse['responseHeaders']>((resolve) =>
        headers(load, ({ responseHeaders }) => resolve(responseHeaders)),
      ),
    isStopped: (load: Load) =>
      new Promise<boolean>((resolve) =>
        request(load, ({ cancel }) => resolve(cancel === true)),
      ),
  };
}

const page = (url: string): Load => ({ url, resourceType: 'mainFrame' });

/** The sources of each kind of content in a policy. */
const readPolicy = (header: string | string[] | undefined) =>
  new Map(
    [header]
      .flat()
      .join()
      .split('; ')
      .map((rule) => {
        const [name, ...sources] = rule.split(' ');
        return [name, sources] as const;
      }),
  );

const otherPages = (isPackaged: boolean): [string, Load][] => [
  ['the page of a sign-in', page('https://login.example.com/')],
  [
    'a frame in a slide',
    { url: 'https://example.com/', resourceType: 'subFrame' },
  ],
  [
    'the editor in a frame',
    { url: editorAddress(isPackaged), resourceType: 'subFrame' },
  ],
];

describe.each([
  ['in development', false],
  ['in the packaged app', true],
])('%s', (_name, isPackaged) => {
  test('the editor runs scripts only from the app', async () => {
    const headers = await start(isPackaged).headersOf(
      page(`${editorAddress(isPackaged)}#/projects`),
    );
    const policy = readPolicy(headers?.['Content-Security-Policy']);

    for (const kind of ['default-src', 'script-src', 'worker-src'])
      expect(policy.get(kind)).toEqual(["'self'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
  });

  test('the editor shows pictures, media and frames of any web address', async () => {
    const headers = await start(isPackaged).headersOf(
      page(editorAddress(isPackaged)),
    );
    const policy = readPolicy(headers?.['Content-Security-Policy']);

    for (const kind of ['img-src', 'media-src', 'frame-src'])
      expect(policy.get(kind)).toEqual(
        expect.arrayContaining(['http:', 'https:']),
      );
  });

  test('a page in a slide can use web and mail links and no others', async () => {
    const headers = await start(isPackaged).headersOf(
      page(editorAddress(isPackaged)),
    );
    const policy = readPolicy(headers?.['Content-Security-Policy']);

    expect(policy.get('frame-src')).toEqual(['http:', 'https:', 'mailto:']);
  });

  test('the page keeps the other headers of its server', async () => {
    const responseHeaders = { 'Content-Type': ['text/html'] };

    expect(
      await start(isPackaged).headersOf({
        ...page(editorAddress(isPackaged)),
        responseHeaders,
      }),
    ).toMatchObject(responseHeaders);
  });

  test.each(otherPages(isPackaged))(
    '%s keeps its own rules',
    async (_kind, load) => {
      expect(await start(isPackaged).headersOf(load)).toBeUndefined();
    },
  );
});

describe('a script on this computer', () => {
  const folder = path.join(__dirname, '..', 'rapid-cmi5-electron-frontend');
  const script = (...parts: string[]): Load => ({
    url: pathToFileURL(path.join(folder, ...parts)).href,
    resourceType: 'script',
  });

  const ownScripts = {
    'the main script': script('main.js'),
    'the text editor': script('assets', 'vs', 'loader.js'),
    'a name that starts with dots': script('..main.js'),
    'a web script': { ...script(), url: 'http://localhost:4200/main.js' },
  };
  for (const [name, load] of Object.entries(ownScripts))
    test(`${name} is left to the policy`, async () => {
      expect(await start(true).isStopped(load)).toBe(false);
    });

  const otherScripts = {
    'in a project': script('..', 'project', 'main.js'),
    'in a folder with a longer name': script(
      '..',
      'rapid-cmi5-electron-frontend-2',
      'a.js',
    ),
    'of another computer': { ...script(), url: 'file://host/main.js' },
    'with a hidden slash': { ...script(), url: 'file:///a%2Fb/main.js' },
  };
  for (const [name, load] of Object.entries(otherScripts))
    test(`one ${name} does not run`, async () => {
      expect(await start(true).isStopped(load)).toBe(true);
    });

  test('stops no other file', async () => {
    expect(
      await start(true).isStopped({
        ...script('..', 'project', 'picture.png'),
        resourceType: 'image',
      }),
    ).toBe(false);
  });
});
