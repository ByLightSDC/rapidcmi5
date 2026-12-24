import { execFileSync } from 'node:child_process';
import type http from 'isomorphic-git/http/web';

type Request = typeof http.request;

/** Answers Git requests from a repository on disk, as a Git server does. */
export function serveRepository(repository: string): Request {
  return async ({ url, method = 'GET', body }) => {
    const { searchParams, pathname } = new URL(url);
    const service = searchParams.get('service') ?? pathname.split('/').pop();
    if (!service) throw new Error('Missing fixture Git service');
    const isListing = method === 'GET';
    const chunks: Uint8Array[] = [];
    if (body) for await (const chunk of body) chunks.push(Buffer.from(chunk));
    const output = execFileSync(
      'git',
      [
        service.replace('git-', ''),
        '--stateless-rpc',
        ...(isListing ? ['--advertise-refs'] : []),
        repository,
      ],
      { input: Buffer.concat(chunks), stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const line = `# service=${service}\n`;
    const prefix = isListing
      ? `${(line.length + 4).toString(16).padStart(4, '0')}${line}0000`
      : '';
    return {
      url,
      method,
      statusCode: 200,
      statusMessage: 'OK',
      headers: {
        'content-type': `application/x-${service}-${isListing ? 'advertisement' : 'result'}`,
      },
      body: (async function* () {
        yield new Uint8Array(Buffer.concat([Buffer.from(prefix), output]));
      })(),
    };
  };
}
