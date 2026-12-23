import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import git from 'isomorphic-git';
import { fixtureFiles, fixturePaths } from '@rapid-cmi5/storage-contract';
import {
  cloneRepo,
  electronTestArgs,
  electronTestEnv,
  navigateToGitEditor,
} from '../e2e-utils.';

// The whole way of a conflict on desktop, from the pull to Merge Changes. The
// calls cross the real bridge between the window and the main process, because
// an error loses its name there and a stand-in for the bridge would keep it.

const author = { name: 'Author', email: 'author@example.com' };
const projectName = 'merge-conflict';
const slide = fixturePaths.firstSlide;

let app: ElectronApplication | undefined;
let server: Server;
let remote: string;

const remoteGit = (...args: string[]) =>
  execFileSync('git', ['-C', remote, ...args], { encoding: 'utf8' }).trim();

function commitRemote(files: Record<string, string | Uint8Array>) {
  for (const [file, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(remote, file)), { recursive: true });
    fs.writeFileSync(path.join(remote, file), data);
  }
  remoteGit('add', '.');
  remoteGit('commit', '-m', 'Remote change');
  return remoteGit('rev-parse', 'HEAD');
}

/** Serves the remote repository for reading, as a Git server does. */
const createGitServer = () =>
  createServer((request, response) => {
    const { pathname, searchParams } = new URL(
      request.url ?? '/',
      'http://127.0.0.1',
    );
    const isListing = pathname.endsWith('/info/refs');
    const service = searchParams.get('service') ?? path.basename(pathname);
    if (service !== 'git-upload-pack') {
      response.writeHead(403).end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const output = execFileSync(
        'git',
        [
          'upload-pack',
          '--stateless-rpc',
          ...(isListing ? ['--advertise-refs'] : []),
          remote,
        ],
        { input: Buffer.concat(chunks) },
      );
      response.setHeader(
        'content-type',
        `application/x-${service}-${isListing ? 'advertisement' : 'result'}`,
      );
      if (isListing) response.write('001e# service=git-upload-pack\n0000');
      response.end(output);
    });
  });

test.beforeEach(async () => {
  remote = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-merge-remote-'));
  remoteGit('init', '-b', 'main');
  remoteGit('config', 'user.name', author.name);
  remoteGit('config', 'user.email', author.email);
  commitRemote(fixtureFiles);
  server = createGitServer();
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
});

test.afterEach(async () => {
  await app?.close();
  app = undefined;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(remote, { recursive: true, force: true });
});

test('A conflict is shown after a pull and finished with Merge Changes', async () => {
  test.fail(true, 'The desktop app never tries the merge.');

  const address = server.address();
  if (typeof address !== 'object' || !address)
    throw new Error('The Git server has no port.');

  app = await electron.launch({
    args: electronTestArgs(),
    env: electronTestEnv(),
  });
  await app.evaluate(({ session }) =>
    session.defaultSession.clearStorageData(),
  );
  const window = await app.firstWindow();
  await window.waitForLoadState('domcontentloaded');
  await cloneRepo(
    window,
    projectName,
    `http://127.0.0.1:${address.port}/course.git`,
    'main',
    'test',
    'test',
    author.name,
    author.email,
    false,
  );

  // The author's commit is made on disk, as another Git program makes it.
  const userData = await app.evaluate((main) => main.app.getPath('userData'));
  const dir = path.join(
    userData,
    'RapidCMI5Test',
    'localFileSystem',
    projectName,
  );
  fs.writeFileSync(path.join(dir, slide), 'The text of the author\n');
  await git.add({ fs, dir, filepath: slide });
  const own = await git.commit({ fs, dir, message: 'Own', author });
  const theirs = commitRemote({ [slide]: 'The text of the remote\n' });

  await navigateToGitEditor(window);
  await window.getByRole('button', { name: 'Pull from Remote' }).click();
  const dialog = window.getByRole('dialog');
  await dialog.getByTestId('field-repoUsername').fill('test');
  await dialog.getByTestId('field-repoPassword').fill('test');
  await dialog.locator('#allowConflicts').check();
  await dialog.getByTestId('submit-button').click();
  await expect(dialog.getByRole('alert')).toContainText('conflicts');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  const row = window.getByRole('row').filter({ hasText: slide });
  await expect(row.getByText('Merge Conflict')).toBeVisible();
  expect(fs.readFileSync(path.join(dir, slide), 'utf8')).toContain('<<<<<<<');

  fs.writeFileSync(path.join(dir, slide), 'The text of both\n');
  await row.getByRole('checkbox').check();
  await window.getByRole('button', { name: 'Merge Changes' }).click();
  await expect(
    window.getByRole('button', { name: 'Commit Changes' }),
  ).toBeVisible();

  const [{ oid, commit }] = await git.log({ fs, dir, depth: 1 });
  expect(commit.parent).toEqual([own, theirs]);
  const { blob } = await git.readBlob({ fs, dir, oid, filepath: slide });
  expect(Buffer.from(blob).toString('utf8')).toBe('The text of both\n');
});
