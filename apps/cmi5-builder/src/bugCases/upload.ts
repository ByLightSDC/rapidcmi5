import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';

type Reply = { status: number; body: unknown };

export async function runUpload(
  reply: (step: 'lookup' | 'transfer' | 'job') => Reply,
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
      const { status, body } = reply(step);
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
    });
    await mkdir(join(root, 'course'));
    await writeFile(
      join(root, 'course', 'RC5.yaml'),
      'courseTitle: Example\ncourseId: https://example.com/demo\nblocks: []\n',
    );
    await mkdir(join(root, 'player'));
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
            'build-opendash',
            'course',
            'player',
            `http://127.0.0.1:${address.port}`,
          ],
          {
            cwd: root,
            timeout: 4000,
            env: {
              NODE_PATH: resolve(__dirname, '../../../../node_modules'),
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
