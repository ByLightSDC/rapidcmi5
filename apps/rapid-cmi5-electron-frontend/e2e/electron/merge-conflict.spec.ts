import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import git from 'isomorphic-git';
import {
  createRepo,
  electronTestArgs,
  electronTestEnv,
  navigateToGitEditor,
} from '../e2e-utils.';

// The whole way of a conflict on desktop, from the pull to Merge Changes. The
// calls cross the real bridge between the window and the main process, because
// an error loses its name there and a stand-in for the bridge would keep it.

const author = { name: 'Author', email: 'author@example.com' };
const projectName = 'merge-conflict';
const project = `/localFileSystem/${projectName}`;
const notes = 'notes.md';

let app: ElectronApplication | undefined;
let server: Server;
let remote: string;

const remoteGit = (...args: string[]) =>
  execFileSync('git', ['-C', remote, ...args], { encoding: 'utf8' }).trim();

/** Has the page call the main process, as the editor does. */
const callApp = (window: Page, name: string, ...args: string[]) =>
  window.evaluate<unknown>(`window.fsApi.${name}(...${JSON.stringify(args)})`);

/** Saves the notes in the app, and commits every file of the project. */
async function commitInApp(window: Page, dir: string, text: string) {
  await callApp(window, 'writeFile', `${project}/${notes}`, text);
  for (const [file, , onDisk] of await git.statusMatrix({ fs, dir }))
    await callApp(window, onDisk ? 'gitAdd' : 'gitRemove', project, file);
  await callApp(
    window,
    'gitCommit',
    project,
    text.trim(),
    author.name,
    author.email,
  );
  return git.resolveRef({ fs, dir, ref: 'HEAD' });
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
  remoteGit('init', '-b', 'work');
  remoteGit('config', 'user.name', author.name);
  remoteGit('config', 'user.email', author.email);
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
  // The app makes the project itself. No sign-in is given, because the app
  // keeps one only where the system offers a keyring. The form takes only
  // https addresses, so the local server becomes the remote afterwards.
  await createRepo(
    window,
    projectName,
    'work',
    author.name,
    author.email,
    'https://fixture.test/course.git',
  );
  await callApp(
    window,
    'setGitConfig',
    project,
    'remote.origin.url',
    `http://127.0.0.1:${address.port}/course.git`,
  );

  const userData = await app.evaluate((main) => main.app.getPath('userData'));
  const dir = path.join(
    userData,
    'RapidCMI5Test',
    'localFileSystem',
    projectName,
  );
  await commitInApp(window, dir, 'The first text\n');
  remoteGit('fetch', '--quiet', dir, 'work');
  remoteGit('reset', '--quiet', '--hard', 'FETCH_HEAD');

  // Each side changes the same line.
  fs.writeFileSync(path.join(remote, notes), 'The text of the remote\n');
  remoteGit('commit', '--quiet', '--all', '-m', 'Remote change');
  const theirs = remoteGit('rev-parse', 'HEAD');
  const own = await commitInApp(window, dir, 'The text of the author\n');

  await navigateToGitEditor(window);
  await window.getByRole('button', { name: 'Pull from Remote' }).click();
  const dialog = window.getByRole('dialog');
  await dialog.getByTestId('field-repoUsername').fill('test');
  await dialog.getByTestId('field-repoPassword').fill('test');
  await dialog
    .getByRole('checkbox', { name: 'Attempt Merge with Conflicts' })
    .check();
  await dialog.getByTestId('submit-button').click();
  await expect(
    dialog.getByRole('alert').filter({ hasText: 'merge conflicts' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();

  expect(fs.readFileSync(path.join(dir, notes), 'utf8')).toContain('<<<<<<<');
  const row = window.getByRole('row').filter({ hasText: notes });
  await expect(row.getByText('Merge Conflict')).toBeVisible();

  await callApp(
    window,
    'writeFile',
    `${project}/${notes}`,
    'The text of both\n',
  );
  const stage = row.getByRole('checkbox');
  await expect(stage).not.toBeChecked();
  await stage.click();
  await expect(stage).toBeChecked();
  await window.getByRole('button', { name: 'Merge Changes' }).click();
  await expect(
    window.getByRole('button', { name: 'Commit Changes' }),
  ).toBeVisible();

  const [{ oid, commit }] = await git.log({ fs, dir, depth: 1 });
  expect(commit.parent).toEqual([own, theirs]);
  const { blob } = await git.readBlob({ fs, dir, oid, filepath: notes });
  expect(Buffer.from(blob).toString('utf8')).toBe('The text of both\n');
});
