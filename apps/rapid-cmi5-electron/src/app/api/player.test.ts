import { type ChildProcess, execFile, fork } from 'child_process';
import { build } from 'esbuild';
import { once } from 'events';
import fs from 'fs';
import http from 'http';
import JSZip from 'jszip';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import YAML from 'yaml';
import type { cmi5Builder } from './cmi5Builder/build';
import type { ElectronFsHandler } from './fileSystem/fileSystem';
import type { TestedLesson, testInPlayer } from './testInPlayer';

// The files, the packages and the player's server are real. Only Electron itself
// and the list of recent projects are replaced.

interface Desktop {
  cmi5Builder: typeof cmi5Builder;
  ElectronFsHandler: typeof ElectronFsHandler;
  testInPlayer: typeof testInPlayer;
}

const repository = path.resolve(__dirname, '../../../../..');
const playerApp = 'apps/cc-cmi5-player';
const serverScript =
  'packages/rapid-cmi5/src/lib/design-tools/course-builder/modals/courses/cmi5PlayerTests/test/playerServer.cjs';

const root = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-desktop-player-')),
);
const userData = path.join(root, 'user');
const projects = path.join(userData, 'RapidCMI5', 'localFileSystem');
const project = path.join(projects, 'atlas');
const builds = path.join(root, 'temp', 'rapid-cmi5-builds');
const installed = path.join(root, 'app', 'assets', 'cc-cmi5-player-dist');
/** A checkout of its own, so that the lesson a developer has loaded stays. */
const checkout = path.join(root, 'checkout');
/** What the player shows. */
const shown = path.join(checkout, playerApp, 'src/test');

const bundle = path.join(root, 'app', 'desktop.js');

let desktop: Desktop;
let player: ChildProcess | undefined;
let playerUrl: string;

/** Jest cannot load the ES modules that the course code imports, so the sources are bundled. */
async function loadDesktop(): Promise<Desktop> {
  const replaced: Record<string, string> = {
    electron: `export const app = {
        getPath: (name) => name === 'temp' ? ${JSON.stringify(path.join(root, 'temp'))} : ${JSON.stringify(userData)},
        isPackaged: false,
      };
      export const dialog = {};`,
    '../userSettings/recentProjects': `export const recentProjectsStore = { get: () => [] };
      export const addRecentProject = () => undefined;
      export const removeRecentProject = () => undefined;`,
  };
  await build({
    stdin: {
      contents: `export { cmi5Builder } from './cmi5Builder/build';
        export { ElectronFsHandler } from './fileSystem/fileSystem';
        export { testInPlayer } from './testInPlayer';`,
      resolveDir: __dirname,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: bundle,
    plugins: [
      {
        name: 'replace-electron',
        setup(builder) {
          builder.onResolve(
            { filter: /^(electron|\.\.\/userSettings\/recentProjects)$/ },
            (args) => ({ path: args.path, namespace: 'replaced' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'replaced' }, (args) => ({
            contents: replaced[args.path],
            loader: 'js',
          }));
        },
      },
    ],
  });
  return jest.requireActual(bundle);
}

async function startPlayer(): Promise<string> {
  for (const part of [
    `${playerApp}/webpack.config.js`,
    `${playerApp}/devServer`,
    'packages/common/package.json',
  ])
    fs.cpSync(path.join(repository, part), path.join(checkout, part), {
      recursive: true,
    });
  const started = fork(path.join(repository, serverScript), {
    cwd: checkout,
    env: {
      ...process.env,
      NODE_PATH: path.join(repository, 'node_modules'),
      NX_SKIP_NATIVE_FILE_CACHE: 'true',
    },
  });
  player = started;
  const [port] = await once(started, 'message');
  if (typeof port !== 'number') throw new Error(String(port));
  return `http://127.0.0.1:${port}/course/blocks/name/au/index.html`;
}

/** Writes files below a folder, which are given by their path. */
function put(folder: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(folder, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

/** Every file below a folder with its text. A link is only named. */
function filesOf(folder: string): Record<string, string> {
  if (!fs.existsSync(folder)) return {};
  return Object.fromEntries(
    fs
      .readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => {
        const file = path.join(entry.parentPath, entry.name);
        return [
          path.relative(folder, file).split(path.sep).join('/'),
          entry.isFile() ? fs.readFileSync(file, 'utf8') : 'link',
        ];
      }),
  );
}

interface CourseOptions {
  /** The folder that RC5.yaml names, which a renamed course still has. */
  recorded?: string;
  dirPath?: string;
  courseId?: string | null;
  pictures?: boolean;
  slide?: string;
}

/** Saves a course with one lesson, its pictures and its colours. */
function saveCourse(
  folder: string,
  {
    recorded = folder,
    dirPath = path.posix.join(recorded, 'unit'),
    courseId = 'https://example.com/course',
    pictures = true,
    slide = 'unit/start.md',
  }: CourseOptions = {},
) {
  const text = YAML.stringify({
    courseTitle: folder,
    courseId,
    colour: folder,
    blocks: [
      {
        blockName: 'First block',
        aus: [
          {
            auName: 'My unit',
            dirPath,
            slides: [
              {
                slideTitle: 'Start',
                filepath: path.posix.join(recorded, slide),
              },
            ],
          },
        ],
      },
    ],
  });
  put(path.join(project, folder), {
    'RC5.yaml': text,
    'unit/start.md': `# ${folder}`,
    ...(pictures && {
      'Assets/logo.png': `logo of ${folder}`,
      'unit/Assets/map.png': `map of ${folder}`,
    }),
  });
  return text;
}

const lessonOf = (course: string, more: Partial<TestedLesson> = {}) => ({
  project: 'atlas',
  course,
  lesson: `${course}/unit`,
  playerUrl,
  ...more,
});

const send = (sent: TestedLesson) =>
  desktop.testInPlayer(
    new desktop.ElectronFsHandler(false),
    new desktop.cmi5Builder(),
    sent,
  );

/** The slide that the player opens. */
const shownSlide = () =>
  JSON.parse(filesOf(shown)['au/config.json']).slides[0].content;

beforeAll(async () => {
  fs.mkdirSync(path.join(root, 'app'), { recursive: true });
  [desktop, playerUrl] = await Promise.all([loadDesktop(), startPlayer()]);
}, 60_000);

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  if (fs.existsSync(installed)) fs.chmodSync(installed, 0o755);
  for (const folder of [userData, shown, installed, path.join(root, 'temp')])
    fs.rmSync(folder, { recursive: true, force: true });
});

afterAll(async () => {
  if (player) {
    const stopped = once(player, 'exit');
    if (player.kill('SIGKILL')) await stopped;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a lesson for the player', () => {
  afterEach(() => expect(filesOf(builds)).toEqual({}));

  test('comes with the colours and pictures of its course, without an installed player', async () => {
    const course = saveCourse('tides');

    await send(lessonOf('tides'));

    const { 'au/config.json': config, ...others } = filesOf(shown);
    expect(JSON.parse(config)).toMatchObject({ auName: 'My unit' });
    expect(shownSlide()).toBe('# tides');
    expect(others).toEqual({
      'RC5.yaml': course,
      'Assets/logo.png': 'logo of tides',
      'au/Assets/map.png': 'map of tides',
    });
    expect(fs.existsSync(installed)).toBe(false);
  });

  test('replaces everything of the course before it', async () => {
    put(shown, {
      'RC5.yaml': 'old',
      'Assets/logo.png': 'old',
      'Assets/old.png': 'old',
      'au/config.json': '{}',
      'au/Assets/old.png': 'old',
    });
    saveCourse('tides');
    await send(lessonOf('tides'));
    expect(Object.values(filesOf(shown))).not.toContain('old');

    const plain = saveCourse('plain', { pictures: false });
    await send(lessonOf('plain'));
    expect(filesOf(shown)).toEqual({
      'RC5.yaml': plain,
      'au/config.json': expect.stringContaining('# plain'),
    });
  });

  for (const [name, course, options, lesson] of [
    ['the project folder itself', '.', {}, 'unit'],
    ['a deeper folder', 'group/tides', {}, 'group/tides/unit'],
    ['a renamed folder', 'renamed', { recorded: 'tides' }, 'tides/unit'],
    [
      'a lesson without a folder',
      'tides',
      { dirPath: '' },
      'first-block/my-unit',
    ],
  ] as const)
    test(`is found in ${name}`, async () => {
      const text = saveCourse(course, options);
      await send(lessonOf(course, { lesson }));
      expect(shownSlide()).toBe(`# ${course}`);
      expect(filesOf(shown)).toMatchObject({
        'RC5.yaml': text,
        'Assets/logo.png': `logo of ${course}`,
      });
    });

  test('has the file that a link inside the course leads to', async () => {
    saveCourse('tides');
    fs.symlinkSync(
      '../../Assets/logo.png',
      path.join(project, 'tides/unit/Assets/linked.png'),
    );
    await send(lessonOf('tides'));
    expect(filesOf(shown)['au/Assets/linked.png']).toBe('logo of tides');
  });
});

describe('a course that is not sent', () => {
  const earlier = { 'RC5.yaml': 'earlier', 'au/config.json': '{}' };

  beforeEach(() => {
    put(shown, earlier);
    put(root, { 'elsewhere/private.png': 'private' });
    put(project, { 'other/shared.png': 'shared' });
    saveCourse('tides');
  });
  afterEach(() => {
    expect(filesOf(shown)).toEqual(earlier);
    expect(filesOf(builds)).toEqual({});
  });

  for (const [name, target, reason] of [
    [
      'a file of the project',
      '../../other/shared.png',
      'leads out of the course folder',
    ],
    [
      'a folder of the project',
      '../../other',
      'leads out of the course folder',
    ],
    [
      'a file outside',
      '../../../../../../elsewhere/private.png',
      'leads out of the project',
    ],
    [
      'a folder outside',
      '../../../../../../elsewhere',
      'leads out of the project',
    ],
    ['nothing', 'gone.png', 'leads to a missing file'],
    ['its own folder', '.', 'leads back to a folder that it is in'],
  ])
    test(`has a link to ${name}`, async () => {
      fs.symlinkSync(target, path.join(project, 'tides/Assets/linked'));
      await expect(send(lessonOf('tides'))).rejects.toThrow(
        `The link "tides/Assets/linked" ${reason}, so the course cannot be tested in the player.`,
      );
    });

  test('is itself a link to a folder outside the project', async () => {
    saveCourse('moved');
    fs.renameSync(path.join(project, 'moved'), path.join(root, 'moved'));
    fs.symlinkSync(path.join(root, 'moved'), path.join(project, 'moved'));
    await expect(send(lessonOf('moved'))).rejects.toThrow(
      'leads out of the project',
    );
    fs.rmSync(path.join(root, 'moved'), { recursive: true });
  });

  for (const course of [
    '',
    '..',
    '../atlas/tides',
    'tides/.',
    'tides/..',
    '/tides',
  ])
    test(`is named by the path "${course}"`, async () => {
      await expect(send(lessonOf('tides', { course }))).rejects.toThrow(
        'This is not the path of a course folder.',
      );
    });

  for (const named of ['', '..', '../atlas', 'group/atlas', '/atlas'])
    test(`is in the project "${named}"`, async () => {
      await expect(send(lessonOf('tides', { project: named }))).rejects.toThrow(
        'This is not the name of a project folder.',
      );
    });

  test('is in a project that is a link', async () => {
    fs.symlinkSync(project, path.join(projects, 'linked'));
    await expect(
      send(lessonOf('tides', { project: 'linked' })),
    ).rejects.toThrow('is a link to another place');
  });

  for (const lesson of ['tides', 'tides/other', '../unit', ''])
    test(`does not have the lesson "${lesson}"`, async () => {
      await expect(send(lessonOf('tides', { lesson }))).rejects.toThrow(
        'The saved course does not have this lesson. Save the course and try again.',
      );
    });

  for (const [name, options, reason] of [
    ['no id', { courseId: null }, 'Save the course first.'],
    ['no slide file', { slide: 'gone.md' }, 'No slide file was found'],
  ] as const)
    test(`has ${name}`, async () => {
      saveCourse('tides', options);
      await expect(send(lessonOf('tides'))).rejects.toThrow(reason);
    });
});

describe('the answer to a course', () => {
  let server: http.Server;
  let asked: string[];
  let answer: { status: number; body: string; location?: string };

  beforeEach(async () => {
    asked = [];
    server = http.createServer((request, response) => {
      asked.push(`${request.method} ${request.url}`);
      const { status, body, location } = answer;
      response.writeHead(status, location ? { location } : {}).end(body);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    saveCourse('tides');
  });
  afterEach(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise((done) => server.close(done));
    expect(filesOf(builds)).toEqual({});
  });
  const address = () =>
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  test('is asked of the server of the player, whatever page is named', async () => {
    answer = { status: 200, body: '{"success":true}' };
    await send(lessonOf('tides', { playerUrl: `${address()}/a/b.html?c=1#d` }));
    const folder = encodeURIComponent('compiled_course/blocks/tides');
    expect(asked).toEqual([
      `POST /upload-lesson-zip?lessonDirPath=${folder}%2Funit&courseDirPath=${folder}`,
    ]);
  });

  for (const [name, given, reason] of [
    [
      'the reason of the player',
      { status: 413, body: '{"success":false,"error":"It is too large."}' },
      'It is too large.',
    ],
    ['another page', { status: 200, body: '<html>' }, 'is not one of the'],
    ['no success', { status: 200, body: 'null' }, 'is not one of the player'],
    [
      'a success with an error status',
      { status: 500, body: '{"success":true}' },
      '(status 500)',
    ],
  ] as const)
    test(`can be ${name}`, async () => {
      answer = given;
      await expect(
        send(lessonOf('tides', { playerUrl: address() })),
      ).rejects.toThrow(reason);
    });

  test('is not looked for at another address', async () => {
    answer = { status: 307, body: '', location: `${address()}/next` };
    await expect(
      send(lessonOf('tides', { playerUrl: address() })),
    ).rejects.toThrow('(status 307)');
    expect(asked).toHaveLength(1);
  });

  test('is missing when the player is not running', async () => {
    const stopped = address();
    await new Promise((done) => server.close(done));
    await expect(
      send(lessonOf('tides', { playerUrl: `${stopped}/index.html` })),
    ).rejects.toThrow(
      `The player cannot be reached at ${stopped} (ECONNREFUSED). Start it and try again.`,
    );
  });

  for (const [name, start] of [
    ['does not come', ''],
    ['stops halfway', 'HTTP/1.1 200 OK\r\nContent-Length: 16\r\n\r\n{'],
  ])
    test(`is not waited for without end when it ${name}`, async () => {
      server.removeAllListeners('request');
      server.on('request', ({ socket }) => socket.write(start));
      const limits: number[] = [];
      const { setTimeout: setLimit } = http.ClientRequest.prototype;
      jest
        .spyOn(http.ClientRequest.prototype, 'setTimeout')
        .mockImplementation(function (this: http.ClientRequest, limit, done) {
          limits.push(limit);
          return setLimit.call(this, 200, done);
        });
      await expect(
        send(lessonOf('tides', { playerUrl: `${address()}/index.html` })),
      ).rejects.toThrow(
        `The player at ${address()} does not answer. Restart it and try again.`,
      );
      expect(limits).toEqual([120_000]);
    });

  test('comes from the player itself when the app has a proxy', async () => {
    answer = { status: 200, body: '{"success":true}' };
    const reached: string[] = [];
    const proxy = http.createServer((request, response) => {
      reached.push(`${request.method} ${request.url}`);
      response.end('{"success":true}');
    });
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const { port } = proxy.address() as AddressInfo;
    // Node reads these settings only when a program starts.
    await promisify(execFile)(
      process.execPath,
      [
        '-e',
        `const desktop = require(process.argv[1]);
        desktop.testInPlayer(
          new desktop.ElectronFsHandler(false),
          new desktop.cmi5Builder(),
          JSON.parse(process.argv[2]),
        );`,
        bundle,
        JSON.stringify(lessonOf('tides', { playerUrl: address() })),
      ],
      {
        env: {
          PATH: process.env['PATH'],
          NODE_USE_ENV_PROXY: '1',
          HTTP_PROXY: `http://127.0.0.1:${port}`,
        },
      },
    );
    proxy.closeAllConnections();
    await new Promise((done) => proxy.close(done));
    expect(reached).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  test('is not asked of another computer', async () => {
    await expect(
      send(lessonOf('tides', { playerUrl: 'http://example.com/' })),
    ).rejects.toThrow('only to a player on this computer');
  });
});

describe('the preferences for the player', () => {
  const own = path.join(userData, 'player-config.json');
  const handler = () => new desktop.ElectronFsHandler(false);

  /** The preferences in a package that is exported now. */
  async function exported() {
    const { tempPath } = await new desktop.cmi5Builder().buildZip(
      path.join(project, 'tides'),
      () => handler().getExportTree('localFileSystem/atlas/tides'),
      'atlas',
      'tides',
      project,
    );
    const zip = await JSZip.loadAsync(fs.readFileSync(tempPath));
    const read = async (name: string) =>
      JSON.parse((await zip.file(name)?.async('string')) ?? 'null');
    const folder = 'compiled_course/blocks/tides/unit';
    return [await read('cfg.json'), await read(`${folder}/cfg.json`)];
  }

  beforeEach(() => {
    saveCourse('tides');
    put(installed, {
      'index.html': '<base href="/">',
      'favicon.ico': 'icon',
      'cfg.json': '{"server":"installed"}',
    });
    fs.chmodSync(path.join(installed, 'cfg.json'), 0o444);
    fs.chmodSync(installed, 0o555);
  });

  test('are the installed ones until some are saved', async () => {
    expect(await handler().readPlayerConfig()).toEqual({ server: 'installed' });
    expect(fs.existsSync(own)).toBe(false);
    fs.chmodSync(installed, 0o755);
    expect(await exported()).toEqual([
      { server: 'installed' },
      { server: 'installed' },
    ]);
  });

  for (const [name, sent] of [
    ['text', '{"server":"mine"}'],
    ['an object', { server: 'mine' }],
  ] as const)
    test(`are saved as ${name} beside an installation that is read-only`, async () => {
      await handler().writePlayerConfig(sent as Record<string, unknown>);

      expect(await handler().readPlayerConfig()).toEqual({ server: 'mine' });
      expect(filesOf(installed)['cfg.json']).toBe('{"server":"installed"}');
      // An update brings new files, and the folder of the copy is written to.
      fs.chmodSync(installed, 0o755);
      expect(await exported()).toEqual([
        { server: 'mine' },
        { server: 'mine' },
      ]);
    });

  // Some editors begin a file with this mark, which JSON does not allow.
  const mark = '\uFEFF';

  test('can be read when an editor marked the installed file', async () => {
    fs.chmodSync(path.join(installed, 'cfg.json'), 0o644);
    fs.writeFileSync(
      path.join(installed, 'cfg.json'),
      `${mark}{"server":"edited"}`,
    );
    expect(await handler().readPlayerConfig()).toEqual({ server: 'edited' });
  });

  test('can be read and exported when an editor marked the saved file', async () => {
    fs.writeFileSync(own, `${mark}{"server":"mine"}`);
    fs.chmodSync(installed, 0o755);
    expect(await handler().readPlayerConfig()).toEqual({ server: 'mine' });
    expect(await exported()).toEqual([{ server: 'mine' }, { server: 'mine' }]);
  });

  test('stay as they are when the disk is full', async () => {
    await handler().writePlayerConfig({ server: 'mine' });
    const before = fs.readFileSync(own, 'utf8');
    const opened = await fs.promises.open(__filename);
    const handle: typeof opened = Object.getPrototypeOf(opened);
    await opened.close();
    for (const target of [fs.promises, handle])
      jest
        .spyOn(target as typeof fs.promises, 'writeFile')
        .mockRejectedValue(new Error('The disk is full.'));

    await expect(
      handler().writePlayerConfig({ server: 'next' }),
    ).rejects.toThrow('Could not write "player-config.json".');
    expect(fs.readFileSync(own, 'utf8')).toBe(before);
  });

  test('are not replaced by the installed ones when they are damaged', async () => {
    fs.writeFileSync(own, '{"server":');
    fs.chmodSync(installed, 0o755);
    const reason =
      'Repair or remove the file "player-config.json" in the data folder of the app.';
    await expect(handler().readPlayerConfig()).rejects.toThrow(reason);
    await expect(exported()).rejects.toThrow(reason);
    expect(filesOf(builds)).toEqual({});
  });
});
