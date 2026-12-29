import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

type Kind = 'lab' | 'labName' | 'mapping' | 'moodle' | 'openDash';
type Lab = { uuid: string; name: string; promptClass?: boolean };
type Lesson = { name: string; block?: string; slides: (Lab | string)[] };

const COURSE_ID = 'https://example.com/demo';
const LIMIT = 30000;
const repository = resolve(__dirname, '../../../..');

const lessonWithLab = (name: string, block?: string): Lesson => ({
  name,
  block,
  slides: [{ uuid: `${name}-lab`, name: `${name} lab` }],
});
const LESSONS = ['First', 'Middle', 'Last'].map((name) => lessonWithLab(name));
const lessonId = (name: string) => `${COURSE_ID}/block/${name.toLowerCase()}`;

const slideText = (slide: Lab | string) =>
  typeof slide === 'string'
    ? slide
    : `:::scenario\n\`\`\`json\n${JSON.stringify(slide)}\n\`\`\`\n:::\n`;

let top: string;
let cli: string;
let server: Server;
let address: string;

/** The mappings that the service holds, by lesson id. */
let mappings: Map<string, string>;
let writes: string[];
let matches: Lab[] | undefined;
let moodleCalls: string[];
/** Gives a status to answer instead of the normal answer. */
let fail: (kind: Kind, id: string) => number | undefined;

function answer(method: string, url: URL, sent: string) {
  const path = decodeURIComponent(url.pathname);
  const mappingId = path.split('/auMapping/')[1];
  if (/auMapping/.test(path)) {
    if (method === 'GET') {
      const lab = mappings.get(mappingId);
      return lab
        ? { status: 200, body: { auId: mappingId, scenarios: [lab] } }
        : { status: 404, body: {} };
    }
    const body = JSON.parse(sent);
    const id = mappingId ?? body.auId;
    const status = fail('mapping', id);
    if (status) return { status, body: 'sample-response-value' };
    mappings.set(id, body.scenarios[0]);
    writes.push(id);
    return { status: 200, body: { name: 'link' } };
  }
  if (path.includes('/webservice/')) {
    const isFile = path.endsWith('upload.php');
    const step = isFile
      ? 'upload'
      : (new URLSearchParams(sent).get('wsfunction') ?? '');
    moodleCalls.push(step);
    const status = fail('moodle', step);
    if (status) {
      return { status, body: { exception: 'sample-response-value' } };
    }
    return { status: 200, body: isFile ? [{ itemid: 1 }] : { projects: [] } };
  }
  if (path.includes('/service-arch-api/')) {
    return {
      status: fail('openDash', method) ?? 200,
      body: method === 'GET' ? { data: [] } : { state: 'completed' },
    };
  }
  const name = url.searchParams.get('name');
  const id = name ?? path.split('/').filter(Boolean).pop() ?? '';
  const status = fail(name === null ? 'lab' : 'labName', id);
  if (status) return { status, body: 'sample-response-value' };
  if (name === null) return { status: 200, body: { uuid: id } };
  const offset = Number(url.searchParams.get('offset'));
  const labs = matches ?? [{ name, uuid: `by name ${name}` }];
  return {
    status: 200,
    body: {
      totalCount: labs.length,
      data: labs.slice(offset, offset + 1),
    },
  };
}

beforeAll(async () => {
  top = await mkdtemp(join(tmpdir(), 'build-options-'));
  cli = join(top, 'builder.cjs');
  buildSync({
    entryPoints: [resolve(__dirname, '../main.ts')],
    platform: 'node',
    bundle: true,
    packages: 'external',
    tsconfig: join(repository, 'tsconfig.base.json'),
    outfile: cli,
  });
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const { status, body } = answer(
        request.method ?? '',
        new URL(request.url ?? '', 'http://localhost'),
        Buffer.concat(chunks).toString(),
      );
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, LIMIT);

afterAll(async () => {
  await new Promise((done) => server.close(done));
  await rm(top, { recursive: true, force: true });
});

beforeEach(() => {
  mappings = new Map();
  writes = [];
  matches = undefined;
  moodleCalls = [];
  fail = () => undefined;
});

/** Writes a course and returns the function that runs a command on it. */
async function prepare(lessons: Lesson[] = LESSONS, metadata?: string) {
  const root = await mkdtemp(join(top, 'run-'));
  await mkdir(join(root, 'player'));
  for (const file of ['index.html', 'cfg.json', 'favicon.ico']) {
    await writeFile(join(root, 'player', file), '{}');
  }
  const blocks = new Map<string, object[]>();
  for (const [index, { name, block = 'Block', slides }] of lessons.entries()) {
    const folder = `lesson-${index}`;
    await mkdir(join(root, 'course', folder), { recursive: true });
    const files = slides.map((slide, position) => ({
      slideTitle: `Slide ${position}`,
      filepath: `course/${folder}/${position}.md`,
      text: slideText(slide),
    }));
    for (const { filepath, text } of files) {
      await writeFile(join(root, filepath), text);
    }
    blocks.set(block, [
      ...(blocks.get(block) ?? []),
      {
        auName: name,
        dirPath: `course/${folder}`,
        slides: files.map(({ slideTitle, filepath }) => ({
          slideTitle,
          filepath,
        })),
      },
    ]);
  }
  await writeFile(
    join(root, 'course', 'RC5.yaml'),
    // JSON is valid YAML.
    JSON.stringify({
      courseTitle: 'Example',
      courseId: COURSE_ID,
      blocks: [...blocks].map(([blockName, aus]) => ({ blockName, aus })),
    }),
  );
  if (metadata) await writeFile(join(root, 'meta.yaml'), metadata);

  const run = (command: string, options: string[], env: object = {}) =>
    new Promise<{ code: number; output: string }>((finish, reject) => {
      const target = command === 'build' ? [] : [address];
      execFile(
        process.execPath,
        [cli, command, 'course', 'player', ...target, ...options],
        {
          cwd: root,
          timeout: 20000,
          env: {
            NODE_PATH: join(repository, 'node_modules'),
            JWT: 'sample-mapping-value',
            JWT_OPENDASH: 'sample-upload-value',
            JWT_DEVOPS_API: 'sample-mapping-value',
            MOODLE_WS_TOKEN: 'sample-upload-value',
            ...env,
          },
        },
        (error, stdout, stderr) => {
          if (error && typeof error.code !== 'number') return reject(error);
          finish({
            code: typeof error?.code === 'number' ? error.code : 0,
            output: stdout + stderr,
          });
        },
      );
    });
  return { root, run };
}

const middleHas = (status: number) => (kind: Kind, id: string) =>
  kind.startsWith('lab') && id.startsWith('Middle') ? status : undefined;

describe('lab mappings', () => {
  it.each(['build', 'build-opendash', 'build-moodle'])(
    '%s maps the lessons after one whose lab is not found',
    async (command) => {
      fail = middleHas(404);
      const { run } = await prepare();
      const result = await run(command, ['--apply-au-mappings', address]);

      expect(writes).toEqual([lessonId('First'), lessonId('Last')]);
      expect(result.output).toContain(
        '1 of 3 lessons with a lab could not be mapped:\n' +
          '- Could not map lesson Middle: no lab named "Middle lab" was found. ' +
          'The lab name must match exactly, including capitals and spaces. ' +
          'Choose the lab again in the lesson.\n',
      );
      expect(result.code).toBe(1);
    },
    LIMIT,
  );

  it.each([401, 503])(
    'gives the status when the lookup ends with %i',
    async (status) => {
      fail = middleHas(status);
      const { run } = await prepare();
      const result = await run('build', ['--apply-au-mappings', address]);

      expect(writes).toEqual([lessonId('First'), lessonId('Last')]);
      expect(result.output).toContain(
        `Could not map lesson Middle: its lab could not be looked up (HTTP ${status})`,
      );
      expect(result.output).not.toMatch(
        /sample-(mapping|response)-value|authorization|bearer/i,
      );
      expect(result.code).toBe(1);
    },
    LIMIT,
  );

  it(
    'lists every failed lesson, with its block when the name is not unique',
    async () => {
      fail = (kind, id) =>
        kind === 'mapping' && id.includes('/one/') ? 403 : undefined;
      const { run } = await prepare([
        lessonWithLab('Start', 'One'),
        lessonWithLab('Next', 'One'),
        lessonWithLab('Start', 'Two'),
      ]);
      const result = await run('build', ['--apply-au-mappings', address]);

      expect(writes).toEqual([`${COURSE_ID}/two/start`]);
      expect(result.output).toContain(
        '2 of 3 lessons with a lab could not be mapped:\n' +
          '- Could not map lesson Start of block One (HTTP 403)\n' +
          '- Could not map lesson Next (HTTP 403)\n',
      );
      expect(result.code).toBe(1);
    },
    LIMIT,
  );

  it(
    'leaves a lesson with two labs of the same name unmapped',
    async () => {
      fail = (kind) => (kind === 'lab' ? 404 : undefined);
      matches = [
        { name: 'First lab', uuid: 'one' },
        { name: 'First lab', uuid: 'two' },
      ];
      const { run } = await prepare([lessonWithLab('First')]);
      const result = await run('build', ['--apply-au-mappings', address]);
      expect(result.output).toMatch(
        /First.*More than one lab.*First lab.*choose.*again/i,
      );
      expect(result.code).toBe(1);
      expect(writes).toEqual([]);
    },
    LIMIT,
  );

  it(
    'reports an incomplete search when another page repeats the same lab',
    async () => {
      fail = (kind) => (kind === 'lab' ? 404 : undefined);
      const lab = { name: 'First lab', uuid: 'one' };
      matches = [lab, lab];
      const { run } = await prepare([lessonWithLab('First')]);
      const result = await run('build', ['--apply-au-mappings', address]);
      expect(result.output).toMatch(
        /Could not check all labs.*First lab.*First/,
      );
      expect(result.code).toBe(1);
      expect(writes).toEqual([]);
    },
    LIMIT,
  );

  it(
    'finds a lab by its name and skips a lesson without a lab',
    async () => {
      matches = [
        { name: 'First lab exercise', uuid: 'other' },
        { name: 'First lab', uuid: 'by name First lab' },
      ];
      fail = (kind, id) =>
        kind === 'lab' && id === 'First-lab' ? 404 : undefined;
      const { run } = await prepare([
        lessonWithLab('First'),
        { name: 'Middle', slides: ['# Text'] },
        lessonWithLab('Last'),
      ]);
      const result = await run('build', ['--apply-au-mappings', address]);

      expect([...mappings]).toEqual([
        [lessonId('First'), 'by name First lab'],
        [lessonId('Last'), 'Last-lab'],
      ]);
      expect(result.code).toBe(0);
    },
    LIMIT,
  );
});

describe('build-moodle', () => {
  it(
    'maps the lessons after the upload',
    async () => {
      const { run } = await prepare();
      const result = await run('build-moodle', [
        '--apply-au-mappings',
        address,
      ]);

      expect(moodleCalls).toContain('local_rapidcmi5_deploy_package');
      expect(writes).toEqual(['First', 'Middle', 'Last'].map(lessonId));
      expect(result.code).toBe(0);
    },
    LIMIT,
  );

  it.each(['JWT_DEVOPS_API', 'MOODLE_WS_TOKEN'])(
    'stops before the build when %s is missing for the mappings',
    async (variable) => {
      const { root, run } = await prepare();
      const result = await run(
        'build-moodle',
        ['--apply-au-mappings', address],
        {
          [variable]: '',
        },
      );

      expect(result.output).toContain(`--apply-au-mappings needs ${variable}.`);
      expect(moodleCalls).toEqual([]);
      expect(existsSync(join(root, 'player', 'cmi5.xml'))).toBe(false);
      expect(result.code).toBe(1);
    },
    LIMIT,
  );

  it(
    'stops when the endpoint of the mappings is empty',
    async () => {
      const { run } = await prepare();
      const result = await run('build-moodle', ['--apply-au-mappings', '']);

      expect(result.output).toContain('--apply-au-mappings needs an endpoint.');
      expect(moodleCalls).toEqual([]);
      expect(result.code).toBe(1);
    },
    LIMIT,
  );

  it(
    'uploads without the mapping variable when no mapping is asked for',
    async () => {
      const { run } = await prepare();
      const result = await run('build-moodle', [], { JWT_DEVOPS_API: '' });

      expect(moodleCalls).toContain('local_rapidcmi5_deploy_package');
      expect(writes).toEqual([]);
      expect(result.code).toBe(0);
    },
    LIMIT,
  );

  it(
    'maps nothing when the upload fails',
    async () => {
      fail = (kind) => (kind === 'moodle' ? 500 : undefined);
      const { run } = await prepare();
      const result = await run('build-moodle', [
        '--apply-au-mappings',
        address,
      ]);

      expect(moodleCalls).toHaveLength(1);
      expect(writes).toEqual([]);
      expect(result.code).toBe(1);
    },
    LIMIT,
  );

  it.each(['upload', 'local_rapidcmi5_deploy_package'])(
    'maps nothing when %s answers with an exception and HTTP 200',
    async (step) => {
      fail = (kind, id) => (kind === 'moodle' && id === step ? 200 : undefined);
      const { run } = await prepare();
      const result = await run('build-moodle', [
        '--apply-au-mappings',
        address,
      ]);

      expect(moodleCalls.at(-1)).toBe(step);
      expect(writes).toEqual([]);
      expect(result.output).toContain('Moodle did not accept the');
      expect(result.output).not.toContain('sample-response-value');
      expect(result.code).toBe(1);
    },
    LIMIT,
  );

  it(
    'adds only the missing mapping when it runs again',
    async () => {
      fail = middleHas(404);
      const { run } = await prepare();
      const options = ['--apply-au-mappings', address];
      expect((await run('build-moodle', options)).code).toBe(1);

      fail = () => undefined;
      writes = [];
      matches = undefined;
      expect((await run('build-moodle', options)).code).toBe(0);
      expect(writes).toEqual([lessonId('Middle')]);
      expect(mappings.size).toBe(3);
    },
    LIMIT,
  );
});

describe('the class prompt of a generated lab slide', () => {
  const ownLab = (promptClass: boolean): (Lab | string)[] => [
    '# Text',
    { uuid: 'own', name: 'Own lab', promptClass },
  ];

  it.each([
    ['true in the metadata', 'true', ['# Text'], true],
    ['false in the metadata', 'false', ['# Text'], false],
    ['no value', undefined, ['# Text'], false],
    ['a number', '7', ['# Text'], false],
    ['true in the lab of the author', undefined, ownLab(true), true],
    ['false over the lab of the author', 'false', ownLab(true), false],
    ['true over the lab of the author', 'true', ownLab(false), true],
  ])(
    'is written for %s',
    async (_title, asked, slides, expected) => {
      const { root, run } = await prepare(
        [{ name: 'Lesson', slides }],
        'scenarioOverride:\n  uuid: lab\n  name: Lab\n' +
          (asked === undefined ? '' : `  promptClassId: ${asked}\n`),
      );
      const result = await run('build', ['--course-meta', 'meta.yaml']);
      expect(result.code).toBe(0);

      const config = JSON.parse(
        await readFile(
          join(
            root,
            'player/compiled_course/blocks/course/lesson-0/config.json',
          ),
          'utf8',
        ),
      );
      const json = config.slides[0].content.split('```json')[1].split('```')[0];
      expect(JSON.parse(json)).toEqual({
        uuid: 'lab',
        name: 'Lab',
        promptClass: expected,
      });
    },
    LIMIT,
  );
});
