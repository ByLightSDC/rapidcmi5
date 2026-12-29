import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

export type GitRemote = ReturnType<typeof createGitRemote>;

/** A made-up user of a remote. */
interface Account {
  user: string;
  password: string;
}

/**
 * Makes an empty Git repository that a test uses as the remote. With an
 * account, the remote is private and answers only a request signed in with it.
 */
export function createGitRemote(account?: Account) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-remote-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '--quiet', '-b', 'work');
  git('config', 'user.name', 'Author');
  git('config', 'user.email', 'author@example.com');

  /** Commits these files, as another author would push them. */
  const commit = (files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    git('add', '--all');
    git('commit', '--quiet', '-m', 'Remote change');
    return git('rev-parse', 'HEAD');
  };

  /** Every sign-in that came with a request, in the order of the requests. */
  const signIns: string[] = [];

  /** Answers a request as a Git server does. A push is refused unless allowed. */
  const answer = (
    url: string,
    body: Buffer | null,
    canPush = false,
    signIn?: string,
  ) => {
    if (signIn) signIns.push(signIn);
    if (account && signIn !== signInOf(account))
      return {
        status: 401,
        contentType: 'text/plain',
        body: Buffer.from('Sign in to read this repository.'),
      };
    const { pathname, searchParams } = new URL(url, 'http://127.0.0.1');
    const isListing = pathname.endsWith('/info/refs');
    const service = searchParams.get('service') ?? path.basename(pathname);
    if (
      service !== 'git-upload-pack' &&
      !(canPush && service === 'git-receive-pack')
    )
      return null;
    const output = execFileSync(
      'git',
      [
        service.slice('git-'.length),
        '--stateless-rpc',
        ...(isListing ? ['--advertise-refs'] : []),
        dir,
      ],
      { input: body ?? Buffer.alloc(0) },
    );
    return {
      status: 200,
      contentType: `application/x-${service}-${isListing ? 'advertisement' : 'result'}`,
      body: isListing
        ? Buffer.concat([
            Buffer.from(
              `${(service.length + 15).toString(16).padStart(4, '0')}# service=${service}\n0000`,
            ),
            output,
          ])
        : output,
    };
  };

  const remove = () => fs.rmSync(dir, { recursive: true, force: true });
  return { dir, git, commit, answer, signIns, remove };
}

/** The header that a request signs in with. */
const signInOf = ({ user, password }: Account) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

/** Serves the remote for reading on a free port of this computer. */
export async function serveGitRemote(remote: GitRemote) {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const answer = remote.answer(
        request.url ?? '/',
        Buffer.concat(chunks),
        false,
        request.headers.authorization,
      );
      if (!answer) {
        response.writeHead(403).end();
        return;
      }
      if (answer.status === 401)
        response.setHeader('www-authenticate', 'Basic realm="Git"');
      response.writeHead(answer.status, { 'content-type': answer.contentType });
      response.end(answer.body);
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  const address = server.address();
  if (typeof address !== 'object' || !address)
    throw new Error('The Git server has no port.');
  return {
    url: `http://127.0.0.1:${address.port}/course.git`,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
