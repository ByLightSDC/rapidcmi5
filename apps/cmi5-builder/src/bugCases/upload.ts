import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';

type Reply = { status: number; body: unknown };

export async function runUpload(
  reply: (step: 'lookup' | 'transfer' | 'job') => Reply | 'disconnect',
  mode: 'upload' | 'mapping' | 'metadata' | 'clock' = 'upload',
) {
  const root = await mkdtemp(join(tmpdir(), 'course-upload-'));
  const server = createServer((request, response) => {
    const step =
      request.method === 'POST'
        ? 'transfer'
        : request.url?.includes('/jobs/')
          ? 'job'
          : 'lookup';
    request.resume();
    request.on('end', () => {
      const result = reply(step);
      if (result === 'disconnect') {
        response.destroy();
        return;
      }
      const { status, body } = result;
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    });
  });
  try {
    const cli = join(root, 'builder.cjs');
    buildSync({
      entryPoints: [resolve(__dirname, '../main.ts')],
      platform: 'node',
      bundle: true,
      packages: 'external',
      tsconfig: resolve(__dirname, '../../../../tsconfig.base.json'),
      outfile: cli,
      // Only the polling pauses advance the clock in the child process.
      banner:
        mode === 'clock'
          ? {
              js: `
        const wait = global.setTimeout;
        let elapsed = 0;
        Date.now = () => elapsed;
        global.setTimeout = (callback, ms, ...args) => {
          if (ms === 2000) {
            elapsed += ms;
            return wait(callback, 0, ...args);
          }
          return wait(callback, ms, ...args);
        };
      `,
            }
          : undefined,
    });
    await mkdir(join(root, 'course'));
    await writeFile(
      join(root, 'course', 'RC5.yaml'),
      'courseTitle: Example\ncourseId: https://example.com/demo\nblocks: []\n',
    );
    await mkdir(join(root, 'player'));
    if (mode === 'mapping') {
      await writeFile(
        join(root, 'course', 'RC5.yaml'),
        `courseTitle: Example
courseId: https://example.com/demo
blocks:
  - blockName: Introduction
    aus:
      - auName: First lesson
        dirPath: course/start
        rangeosScenarioUUID: sample
        slides: []
`,
      );
      for (const file of ['index.html', 'cfg.json', 'favicon.ico']) {
        await writeFile(join(root, 'player', file), '{}');
      }
    }
    await new Promise<void>((ready, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', ready);
    });
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected a TCP port');
    return await new Promise<{ code: number; output: string }>(
      (finish, reject) => {
        execFile(
          process.execPath,
          [
            cli,
            mode === 'mapping' ? 'build' : 'build-opendash',
            'course',
            'player',
            ...(mode === 'mapping' ? ['--apply-au-mappings'] : []),
            `http://127.0.0.1:${address.port}`,
            ...(mode === 'metadata' ? ['--course-meta', 'sample.yaml'] : []),
          ],
          {
            cwd: root,
            timeout: 4000,
            env: {
              NODE_PATH: resolve(__dirname, '../../../../node_modules'),
              JWT: 'sample-mapping-value',
              JWT_OPENDASH: 'sample-upload-value',
              JWT_DEVOPS_API: 'sample-mapping-value',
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
      },
    );
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
}
