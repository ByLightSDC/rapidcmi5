import AdmZip from 'adm-zip';
import fs, {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'fs';
import { request } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { setImmediate } from 'timers';
import webpack from 'webpack';
import WebpackDevServer from 'webpack-dev-server';
import { addTestLesson } from '../../devServer/testLesson';

const EDITOR = 'http://localhost:4200';
const LESSON = 'compiled_course/blocks/sandbox/intro';
const COURSE = 'compiled_course/blocks/sandbox';
const UPLOAD = `/upload-lesson-zip?lessonDirPath=${LESSON}&courseDirPath=${COURSE}`;
const PLAYER = '/course/blocks/name';
const MAX_BODY_BYTES = 1024 ** 2;

// The setup file of the player's specs needs a page, so this spec runs in jsdom
// too. The server is Node code, so it gets two things back that jsdom changes:
// the timer that webpack uses, and the class that adm-zip knows a buffer by.
globalThis.setImmediate = setImmediate;
globalThis.Uint8Array = Object.getPrototypeOf(Buffer);

const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'player-server-')));
const parent = join(workspace, 'parent');
const root = join(parent, 'test');
let server: WebpackDevServer;

/** The server of the player, with an empty page in place of the player. */
async function start(editorOrigins?: string) {
  const page = join(workspace, 'page.js');
  writeFileSync(page, '');
  const started = new WebpackDevServer(
    {
      host: '127.0.0.1',
      port: 0,
      hot: false,
      client: false,
      webSocketServer: false,
      setupExitSignals: false,
      static: false,
      historyApiFallback: { index: `${PLAYER}/au/main.js` },
      devMiddleware: { publicPath: `${PLAYER}/au/`, stats: 'none' },
      setupMiddlewares: (middlewares) =>
        addTestLesson(middlewares, {
          root,
          editorOrigins,
          maxBodyBytes: MAX_BODY_BYTES,
        }),
    },
    webpack({
      mode: 'none',
      context: workspace,
      entry: page,
      output: { path: join(workspace, 'dist'), filename: 'main.js' },
      infrastructureLogging: { level: 'none' },
    }),
  );
  await started.start();
  return started;
}

interface Answer {
  status: number | undefined;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function send(
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: Buffer | string,
): Promise<Answer> {
  const { port } = server.server?.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const sent = request(
      { host: '127.0.0.1', port, method, path, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          }),
        );
      },
    );
    sent.on('error', reject);
    sent.end(body);
  });
}

const upload = (zip: Buffer, origin = EDITOR, path = UPLOAD) =>
  send('POST', path, { Origin: origin }, zip);

/** Builds a zip whose entry names are kept exactly as they are given. */
function zipOf(files: Record<string, string>): Buffer {
  const zip = new AdmZip();
  Object.entries(files).forEach(([name, text], index) => {
    zip.addFile(`entry-${index}`, Buffer.from(text));
    const entry = zip.getEntry(`entry-${index}`);
    if (entry) entry.entryName = name;
  });
  return zip.toBuffer();
}

const lessonZip = (more: Record<string, string> = {}) =>
  zipOf({
    [`${LESSON}/config.json`]: '{"auName":"new"}',
    [`${LESSON}/Assets/new.png`]: 'new picture',
    ...more,
  });

/** Every file and folder below the parent of the test folder, with its text. */
function listing(folder = parent, prefix = ''): Record<string, string> {
  const found: Record<string, string> = {};
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    const name = `${prefix}${item.name}`;
    const file = join(folder, item.name);
    if (item.isDirectory()) {
      found[`${name}/`] = '';
      Object.assign(found, listing(file, `${name}/`));
    } else {
      found[name] = item.isSymbolicLink() ? 'link' : readFileSync(file, 'utf8');
    }
  }
  return found;
}

function put(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

beforeAll(async () => {
  server = await start();
});

beforeEach(() => {
  rmSync(parent, { recursive: true, force: true });
  put(join(parent, 'outside', 'private.txt'), 'private');
  put(join(root, 'au', 'config.json'), '{"auName":"old"}');
  put(join(root, 'au', 'Assets', 'old.png'), 'old picture');
  put(join(root, 'Assets', 'course.png'), 'old course picture');
  put(join(root, 'RC5.yaml'), 'old: true');
});

afterAll(async () => {
  await server.stop();
  rmSync(workspace, { recursive: true, force: true });
});

describe('a test lesson from the editor', () => {
  it('replaces the lesson, its nested assets and the course files', async () => {
    const answer = await upload(
      lessonZip({
        [`${LESSON}/Assets/img/deep/café.png`]: 'nested picture',
        [`${COURSE}/RC5.yaml`]: 'new: true',
        [`${COURSE}/Assets/logo/a.svg`]: 'logo',
        [`${COURSE}/other/config.json`]: 'another lesson',
      }),
    );

    expect(JSON.parse(answer.body)).toEqual({
      success: true,
      assetsCount: 2,
      courseAssetsCount: 1,
      rc5YamlExtracted: true,
    });
    expect(answer.status).toBe(200);
    expect(answer.headers['access-control-allow-origin']).toBe(EDITOR);
    expect(answer.headers['vary']).toContain('Origin');
    expect(listing(root)).toEqual({
      'Assets/': '',
      'Assets/logo/': '',
      'Assets/logo/a.svg': 'logo',
      'RC5.yaml': 'new: true',
      'au/': '',
      'au/Assets/': '',
      'au/Assets/img/': '',
      'au/Assets/img/deep/': '',
      'au/Assets/img/deep/café.png': 'nested picture',
      'au/Assets/new.png': 'new picture',
      'au/config.json': '{"auName":"new"}',
    });

    const picture = `${PLAYER}/au/Assets/img/deep/caf%C3%A9.png`;
    expect((await send('GET', picture)).body).toBe('nested picture');
  });

  it('removes the files that the new lesson does not have', async () => {
    const zip = zipOf({ [`${LESSON}/config.json`]: '{}' });

    expect((await upload(zip)).status).toBe(200);
    expect(listing(root)).toEqual({ 'au/': '', 'au/config.json': '{}' });
  });

  it('keeps the course files when no course folder is named', async () => {
    const path = `/upload-lesson-zip?lessonDirPath=${LESSON}`;

    expect((await upload(lessonZip(), EDITOR, path)).status).toBe(200);
    expect(listing(root)).toMatchObject({
      'RC5.yaml': 'old: true',
      'Assets/course.png': 'old course picture',
      'au/config.json': '{"auName":"new"}',
    });
  });

  it('takes the JSON of a lesson without files', async () => {
    const json = '{"auName":"Überblick"}';
    const answer = await send('POST', '/test-config', { Origin: EDITOR }, json);

    expect(answer.body).toBe('{"success":true}');
    expect((await send('GET', `${PLAYER}/au/config.json`)).body).toBe(json);
  });

  it('keeps the previous lesson when the JSON is not valid', async () => {
    const before = listing();
    const answer = await send('POST', '/test-config', { Origin: EDITOR }, '{');

    expect(answer.status).toBe(400);
    expect(answer.body).toContain('not valid JSON');
    expect(listing()).toEqual(before);
  });
});

describe('the origin of a request', () => {
  const accepted = [
    'http://localhost:4200',
    'http://localhost',
    'http://127.0.0.1:5000',
    'http://[::1]:4200',
  ];
  const refused = [
    'null',
    'https://localhost:4200',
    'http://example.com',
    'http://localhost.example.com',
    'http://example.com:4200',
    'http://127.0.0.1.example.com',
    'http://192.168.0.5:4200',
    'http://localhost:4200.example.com',
    'http://localhost:4200, http://example.com',
    'http://localhost:65536',
    'http://localhost:00080',
    'http://localhost:4200/editor',
  ];

  it.each(accepted)('accepts %s', async (origin) => {
    const preflight = await send('OPTIONS', UPLOAD, {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers).toMatchObject({
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type',
    });
    expect((await upload(lessonZip(), origin)).status).toBe(200);

    const script = await send('GET', `${PLAYER}/au/main.js`, {
      Origin: origin,
    });
    expect(script.status).toBe(200);
    expect(script.headers['access-control-allow-origin']).toBe(origin);
  });

  it.each(refused)('refuses %s', async (origin) => {
    const before = listing();
    const answers = [
      await send('OPTIONS', UPLOAD, { Origin: origin }),
      await upload(lessonZip(), origin),
      // A browser sends a plain text body without asking first.
      await send(
        'POST',
        '/test-config',
        { Origin: origin, 'Content-Type': 'text/plain' },
        '{}',
      ),
      await send('GET', `${PLAYER}/au/config.json`, { Origin: origin }),
      await send('GET', `${PLAYER}/au/main.js`, { Origin: origin }),
    ];

    for (const answer of answers) {
      expect(answer.status).toBe(403);
      expect(answer.headers['access-control-allow-origin']).toBeUndefined();
      expect(answer.body).toContain('does not answer pages on');
    }
    expect(listing()).toEqual(before);
  });

  it('refuses before the body has arrived', async () => {
    const { port } = server.server?.address() as AddressInfo;
    const status = await new Promise((resolve, reject) => {
      const sent = request(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/test-config',
          headers: { Origin: 'http://example.com', 'Content-Length': '100' },
          timeout: 2000,
        },
        (res) => {
          resolve(res.statusCode);
          sent.destroy();
        },
      );
      sent.on('timeout', () =>
        sent.destroy(new Error('The server still waits for the body.')),
      );
      sent.on('error', reject);
      sent.write('{');
    });

    expect(status).toBe(403);
  });

  it('accepts a request without an origin', async () => {
    const answer = await send('POST', '/test-config', {}, '{}');

    expect(answer.status).toBe(200);
    expect(answer.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('accepts the origins a developer adds', async () => {
    const usual = server;
    const statuses: (number | undefined)[] = [];
    server = await start(
      'http://editor.example.com:4200, https://editor.example.com/',
    );
    try {
      for (const origin of [
        EDITOR,
        'http://editor.example.com:4200',
        'https://editor.example.com',
        'http://editor.example.com:4201',
      ]) {
        statuses.push((await upload(lessonZip(), origin)).status);
      }
    } finally {
      await server.stop();
      server = usual;
    }
    expect(statuses).toEqual([200, 200, 200, 403]);
  });

  it.each([
    '*',
    'editor.example.com:4200',
    'null',
    'file:///tmp',
    'http://editor.example.com/editor',
    'http://editor.example.com?a=b',
    'http://name@editor.example.com',
    'http://editor.example.com:65536',
    'http://*.example.com',
    'http://editor.example.com;',
  ])('does not start with %s as an added origin', (origin) => {
    const checks = [{ name: 'cross-origin-header-check' }];
    expect(() =>
      addTestLesson(checks, { root, editorOrigins: origin }),
    ).toThrow(`"${origin}" in PLAYER_EDITOR_ORIGINS is not an origin`);
  });

  it('leaves the host check of the server in front', async () => {
    const before = listing();
    const headers = { Host: 'example.com' };

    for (const answer of [
      await send('POST', '/test-config', headers, '{}'),
      await send('POST', UPLOAD, headers, lessonZip()),
      await send('GET', `${PLAYER}/au/config.json`, headers),
    ]) {
      expect(answer.status).toBe(403);
      expect(answer.body).toBe('Invalid Host header');
    }
    expect(listing()).toEqual(before);
  });
});

describe('the place of the test lesson in the server', () => {
  it('leaves the check of cross site requests in front', async () => {
    const answer = await send('GET', `${PLAYER}/au/config.json`, {
      'Sec-Fetch-Mode': 'no-cors',
      'Sec-Fetch-Site': 'cross-site',
    });

    expect(answer.status).toBe(403);
    expect(answer.body).toBe('Cross-Origin request blocked');
  });

  it('leaves an unknown page to the fallback of the player', async () => {
    const page = `${PLAYER}/au/unknown-page`;
    const answer = await send('GET', page, { Accept: 'text/html' });

    expect(answer.status).toBe(200);
    expect(answer.body).toBe((await send('GET', `${PLAYER}/au/main.js`)).body);
  });
});

/**
 * Closes the folder of a part when the new part is about to move into it, so
 * that the file system refuses the move. The folder opens again right after it,
 * unless it is to stay closed. Returns a function that ends all of this.
 */
function closeFolderBefore(part: string, staysClosed: boolean) {
  const target = join(root, part);
  const rename = fs.renameSync;
  const open = () => chmodSync(dirname(target), 0o755);
  let hasClosed = false;
  fs.renameSync = (from, to) => {
    const isStep = !hasClosed && to === target;
    if (isStep) {
      hasClosed = true;
      chmodSync(dirname(target), 0o555);
    }
    try {
      rename(from, to);
    } finally {
      if (isStep && !staysClosed) open();
    }
  };
  return () => {
    fs.renameSync = rename;
    open();
  };
}

describe('a failure while the new lesson moves into place', () => {
  const LESSON_ONLY = `/upload-lesson-zip?lessonDirPath=${LESSON}`;
  const zip = lessonZip({
    [`${COURSE}/RC5.yaml`]: 'new: true',
    [`${COURSE}/Assets/new.svg`]: 'new course picture',
  });
  const newLesson = {
    'au/': '',
    'au/Assets/': '',
    'au/Assets/new.png': 'new picture',
    'au/config.json': '{"auName":"new"}',
  };
  const newCourse = {
    'Assets/': '',
    'Assets/new.svg': 'new course picture',
    'RC5.yaml': 'new: true',
  };

  it.each([
    ['the lesson', LESSON_ONLY, 'au/config.json'],
    ['the lesson and the course', UPLOAD, 'au/config.json'],
    ['the course', UPLOAD, 'Assets'],
  ])('puts back the old files of %s', async (_name, path, part) => {
    const before = listing();
    const end = closeFolderBefore(part, false);
    try {
      const answer = await upload(zip, EDITOR, path);
      expect(answer.status).toBe(500);
      expect(answer.body).toContain('EACCES');
    } finally {
      end();
    }
    expect(listing()).toEqual(before);

    expect((await upload(zip, EDITOR, path)).status).toBe(200);
    expect(listing(root)).toMatchObject(newLesson);
    if (path === UPLOAD) {
      expect(listing(root)).toEqual({ ...newLesson, ...newCourse });
    }
  });

  it('puts back the old files when an old folder cannot be moved', async () => {
    const before = listing();
    const assets = join(root, 'au', 'Assets');
    chmodSync(assets, 0o555);
    try {
      expect((await upload(zip)).status).toBe(500);
    } finally {
      chmodSync(assets, 0o755);
    }
    expect(listing()).toEqual(before);

    expect((await upload(zip)).status).toBe(200);
    expect(listing(root)).toEqual({ ...newLesson, ...newCourse });
  });

  it('keeps the old files and names their folder when they cannot go back', async () => {
    const end = closeFolderBefore('au/config.json', true);
    let body: string;
    try {
      const answer = await upload(zip);
      expect(answer.status).toBe(500);
      body = JSON.parse(answer.body).error;
    } finally {
      end();
    }
    const folder =
      readdirSync(root).find((name) => name.startsWith('.incoming-')) ?? '';
    const kept = join(root, folder, 'previous');
    expect(body).toContain(`Its missing files are in ${kept}.`);
    expect(listing(kept)).toMatchObject({
      'au/Assets/old.png': 'old picture',
      'au/config.json': '{"auName":"old"}',
    });
    expect(listing(root)).toMatchObject({
      'Assets/course.png': 'old course picture',
      'RC5.yaml': 'old: true',
    });
    const file = `${PLAYER}/${folder}/previous/au/config.json`;
    expect((await send('GET', file)).status).toBe(404);

    expect((await upload(zip)).status).toBe(200);
    expect(listing(root)).toMatchObject({ ...newLesson, ...newCourse });
  });

  it('names no folder when no old file is missing', async () => {
    for (const hasEmptyFolder of [false, true]) {
      rmSync(join(root, 'au'), { recursive: true });
      if (hasEmptyFolder) {
        mkdirSync(join(root, 'au', 'Assets'), { recursive: true });
      }
      const end = closeFolderBefore('au/config.json', true);
      try {
        const answer = await upload(zip, EDITOR, LESSON_ONLY);
        expect(answer.status).toBe(500);
        expect(JSON.parse(answer.body).error).toContain(
          'could not be put back completely. EACCES',
        );
      } finally {
        end();
      }
    }
  });

  it('loads the lesson when an old file cannot be deleted', async () => {
    const locked = join('au', 'Assets', 'locked');
    put(join(root, locked, 'old.png'), 'old picture');
    chmodSync(join(root, locked), 0o555);
    const answer = await upload(zip);
    // The folder is opened wherever it is now, so that it can be deleted.
    for (const name of ['.', ...readdirSync(root)]) {
      for (const place of [locked, join('previous', locked)]) {
        const left = join(root, name, place);
        if (existsSync(left)) chmodSync(left, 0o755);
      }
    }

    expect(answer.status).toBe(200);
    expect(listing(root)).toMatchObject({ ...newLesson, ...newCourse });
  });
});

describe('a lesson that cannot be loaded', () => {
  it.each([
    '../../../outside.txt',
    'a/../../../../outside.txt',
    './outside.txt',
    '/outside.txt',
    '..\\..\\..\\outside.txt',
    '\\outside.txt',
    'C:\\outside.txt',
    'C:outside.txt',
    'C:/outside.txt',
    'a//outside.txt',
    'outside\0.txt',
  ])('changes nothing when an entry is named %j', async (name) => {
    const before = listing();

    for (const folder of [LESSON, COURSE]) {
      const answer = await upload(
        lessonZip({ [`${folder}/Assets/${name}`]: 'text' }),
      );
      expect(answer.status).toBe(400);
      expect(answer.body).toContain('does not fit inside the test folder');
      expect(listing()).toEqual(before);
    }
  });

  it.each([
    'lessonDirPath=../test',
    'lessonDirPath=/compiled_course',
    'lessonDirPath=C:/compiled_course',
    'lessonDirPath=compiled_course%5Cblocks',
    'lessonDirPath=a&lessonDirPath=b',
    'lessonDirPath[a]=b',
    'lessonDirPath=',
    '',
    `lessonDirPath=${LESSON}&courseDirPath=../test`,
    `lessonDirPath=${LESSON}&courseDirPath[]=a`,
  ])('changes nothing for the folders "%s"', async (query) => {
    const before = listing();
    const path = `/upload-lesson-zip?${query}`;
    const answer = await upload(lessonZip(), EDITOR, path);

    expect(answer.status).toBe(400);
    expect(answer.body).toContain('has to be the path of a folder in the zip');
    expect(listing()).toEqual(before);
  });

  it('names the missing config.json', async () => {
    const before = listing();
    const answer = await upload(zipOf({ [`${LESSON}/Assets/a.png`]: 'a' }));

    expect(answer.status).toBe(400);
    expect(answer.body).toContain(`not found at ${LESSON}/config.json`);
    expect(listing()).toEqual(before);
  });

  it('says that the upload is not a zip file', async () => {
    const before = listing();
    const answer = await upload(Buffer.from('not a zip file'));

    expect(answer.status).toBe(400);
    expect(answer.body).toContain('not a zip file');
    expect(listing()).toEqual(before);
  });

  it('keeps the previous lesson when a file in the zip is damaged', async () => {
    const zip = lessonZip({ [`${COURSE}/Assets/z.txt`]: 'zzzzzzzzzzzzzzzz' });
    const start = zip.indexOf(`${COURSE}/Assets/z.txt`);
    zip[start + `${COURSE}/Assets/z.txt`.length] ^= 0xff;
    const before = listing();
    const answer = await upload(zip);

    expect(answer.status).toBe(500);
    expect(listing()).toEqual(before);
  });

  it('keeps the previous lesson when two entries need the same name', async () => {
    const before = listing();
    const answer = await upload(
      lessonZip({
        [`${LESSON}/Assets/a`]: 'a file',
        [`${LESSON}/Assets/a/b.png`]: 'a file in a folder of that name',
      }),
    );

    expect(answer.status).toBe(500);
    expect(listing()).toEqual(before);
  });

  it.each([
    ['with', { 'Content-Length': String(MAX_BODY_BYTES + 1) }],
    ['without', { 'Transfer-Encoding': 'chunked' }],
  ])('refuses a body over the limit %s a length', async (_name, length) => {
    const before = listing();
    const answer = await send(
      'POST',
      UPLOAD,
      { Origin: EDITOR, ...length },
      Buffer.alloc(MAX_BODY_BYTES + 1),
    );

    expect(answer.status).toBe(413);
    expect(answer.headers['access-control-allow-origin']).toBe(EDITOR);
    expect(answer.body).toContain('larger than 1 MiB');
    expect(listing()).toEqual(before);
  });

  it('no longer reads a zip from a path', async () => {
    const zip = join(parent, 'outside', 'course.zip');
    writeFileSync(zip, lessonZip());
    const before = listing();
    const body = JSON.stringify({ zipPath: zip, lessonDirPath: LESSON });
    const answer = await send(
      'POST',
      '/load-course-zip',
      { Origin: EDITOR },
      body,
    );

    expect(answer.status).toBe(404);
    expect(listing()).toEqual(before);
  });
});

describe('links in the test folder', () => {
  const outside = () => join(parent, 'outside');

  it('replaces links to assets and files, and leaves their targets', async () => {
    const before = listing(outside());
    rmSync(join(root, 'au'), { recursive: true });
    rmSync(join(root, 'Assets'), { recursive: true });
    mkdirSync(join(root, 'au'));
    symlinkSync(outside(), join(root, 'au', 'Assets'));
    symlinkSync(outside(), join(root, 'Assets'));
    symlinkSync(
      join(outside(), 'private.txt'),
      join(root, 'au', 'config.json'),
    );

    expect((await upload(lessonZip())).status).toBe(200);
    expect(listing(outside())).toEqual(before);
    expect(listing(root)).toEqual({
      'au/': '',
      'au/Assets/': '',
      'au/Assets/new.png': 'new picture',
      'au/config.json': '{"auName":"new"}',
    });
  });

  it('refuses a lesson when the lesson folder is a link', async () => {
    rmSync(join(root, 'au'), { recursive: true });
    symlinkSync(outside(), join(root, 'au'));
    const before = listing();

    for (const answer of [
      await upload(lessonZip()),
      await send('POST', '/test-config', { Origin: EDITOR }, '{}'),
    ]) {
      expect(answer.status).toBe(409);
      expect(answer.body).toContain('is a link to another folder');
    }
    expect(listing()).toEqual(before);
  });

  it('serves a link only when it stays inside', async () => {
    symlinkSync(outside(), join(root, 'far'));
    symlinkSync(join(outside(), 'private.txt'), join(root, 'far.txt'));
    symlinkSync(join(root, 'RC5.yaml'), join(root, 'near.yaml'));

    expect((await send('GET', `${PLAYER}/near.yaml`)).body).toBe('old: true');
    for (const path of ['far.txt', 'far/private.txt', 'far/', 'far']) {
      const answer = await send('GET', `${PLAYER}/${path}`);
      expect(answer.status).toBe(404);
      expect(answer.body).not.toBe('private');
    }
  });
});

describe('the files that are served', () => {
  it.each([
    '../outside/private.txt',
    '%2e%2e/outside/private.txt',
    '..%2foutside%2fprivate.txt',
    '..%5coutside%5cprivate.txt',
    '.env',
    'au/.hidden',
    '.incoming-a/new/au/config.json',
    '%2eincoming-a/new/au/config.json',
    'au/../.incoming-a/new/au/config.json',
    'missing.txt',
    '%00',
    '%',
  ])('does not serve %s', async (path) => {
    put(join(root, '.env'), 'private');
    put(join(root, '.incoming-a', 'new', 'au', 'config.json'), 'private');
    put(join(root, 'au', '.hidden'), 'private');
    const answer = await send('GET', `${PLAYER}/${path}`);

    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(answer.status).toBeLessThan(500);
    expect(answer.body).not.toBe('private');
  });

  it('loads a lesson with dot files, and shows a picture in a dot folder', async () => {
    const assets = `${LESSON}/Assets`;
    const answer = await upload(
      lessonZip({
        [`${assets}/.DS_Store`]: 'folder settings',
        [`${assets}/.images/photo.png`]: 'photo',
        [`${assets}/.images/.cover.png`]: 'cover',
      }),
    );
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toMatchObject({ assetsCount: 4 });

    const served = `${PLAYER}/au/Assets`;
    expect((await send('GET', `${served}/new.png`)).body).toBe('new picture');
    expect((await send('GET', `${served}/.images/photo.png`)).body).toBe(
      'photo',
    );
    for (const name of ['.DS_Store', '.images/.cover.png']) {
      expect((await send('GET', `${served}/${name}`)).status).toBe(404);
    }
  });

  it('leaves the files of the player to the player', async () => {
    const answer = await send('GET', `${PLAYER}/au/main.js`);

    expect(answer.status).toBe(200);
    expect(existsSync(join(root, 'au', 'main.js'))).toBe(false);
  });
});
