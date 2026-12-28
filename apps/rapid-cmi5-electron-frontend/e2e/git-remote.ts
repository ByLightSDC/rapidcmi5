import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type GitRemote = ReturnType<typeof createGitRemote>;

/** Makes an empty Git repository that a test uses as the remote. */
export function createGitRemote() {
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

  /** Answers a request that reads the repository, as a Git server does. */
  const answer = (url: string, body: Buffer | null) => {
    const { pathname, searchParams } = new URL(url, 'http://127.0.0.1');
    const isListing = pathname.endsWith('/info/refs');
    const service = searchParams.get('service') ?? path.basename(pathname);
    if (service !== 'git-upload-pack') return null;
    const output = execFileSync(
      'git',
      [
        'upload-pack',
        '--stateless-rpc',
        ...(isListing ? ['--advertise-refs'] : []),
        dir,
      ],
      { input: body ?? Buffer.alloc(0) },
    );
    return {
      contentType: `application/x-${service}-${isListing ? 'advertisement' : 'result'}`,
      body: isListing
        ? Buffer.concat([
            Buffer.from('001e# service=git-upload-pack\n0000'),
            output,
          ])
        : output,
    };
  };

  const remove = () => fs.rmSync(dir, { recursive: true, force: true });
  return { dir, git, commit, answer, remove };
}
