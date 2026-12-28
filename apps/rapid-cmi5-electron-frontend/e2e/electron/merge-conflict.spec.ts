import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import git from 'isomorphic-git';
import {
  clickModalButton,
  createRepo,
  electronTestArgs,
  electronTestEnv,
  navigateToCodeEditor,
  navigateToGitEditor,
  openSaveModal,
  uncheckAutoCommit,
  waitForModalToClose,
} from '../e2e-utils.';
import { createGitRemote, type GitRemote } from '../git-remote';
import { showTool } from '../screens';

// The whole way of a conflict on desktop, from the pull to Merge Changes. The
// calls cross the real bridge between the window and the main process, because
// an error loses its name there and a stand-in for the bridge would keep it.

const author = { name: 'Author', email: 'author@example.com' };
const projectName = 'merge-conflict';
const project = `/localFileSystem/${projectName}`;
const notes = 'notes.md';

let app: ElectronApplication | undefined;
let server: Server;
let remote: GitRemote;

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
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const answer = remote.answer(request.url ?? '/', Buffer.concat(chunks));
      if (!answer) {
        response.writeHead(403).end();
        return;
      }
      response.setHeader('content-type', answer.contentType);
      response.end(answer.body);
    });
  });

/** Starts the app with a new project whose remote holds the same commit. */
async function openLinkedProject() {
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
  remote.git('fetch', '--quiet', dir, 'work');
  remote.git('reset', '--quiet', '--hard', 'FETCH_HEAD');
  return { window, dir };
}

async function openPullDialog(window: Page) {
  await window.getByRole('button', { name: 'Pull from Remote' }).click();
  const dialog = window.getByRole('dialog');
  await dialog.getByTestId('field-repoUsername').fill('test');
  await dialog.getByTestId('field-repoPassword').fill('test');
  return dialog;
}

test.beforeEach(async () => {
  remote = createGitRemote();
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
  remote.remove();
});

test('A conflict is shown after a pull and finished with Merge Changes', async () => {
  const { window, dir } = await openLinkedProject();

  // Each side changes the same line.
  const theirs = remote.commit({ [notes]: 'The text of the remote\n' });
  const own = await commitInApp(window, dir, 'The text of the author\n');

  await navigateToGitEditor(window);
  const dialog = await openPullDialog(window);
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

test('A save after a pull keeps what the remote changed in the open course', async () => {
  const { window, dir } = await openLinkedProject();
  const slide = 'introduction/introduction/slide-1.md';
  const readFile = (name: string) =>
    fs.readFileSync(path.join(dir, name), 'utf8');
  const pull = async () => {
    const dialog = await openPullDialog(window);
    await dialog.getByTestId('submit-button').click();
    await expect(dialog).toBeHidden();
  };

  // The slide is also open in Project Files, which shows the pulled text.
  await navigateToCodeEditor(window);
  const tree = window.getByRole('tree');
  await tree.getByText('introduction', { exact: true }).first().click();
  await tree.getByText('introduction', { exact: true }).last().click();
  await tree.getByText('slide-1.md', { exact: true }).click();
  const lines = window.locator('.monaco-editor .view-lines');
  await expect(lines).toContainText('Slide');

  const courseFile = 'introduction/RC5.yaml';
  await navigateToGitEditor(window);
  remote.commit({
    [slide]: 'A first text of the remote\n',
    [courseFile]: readFile(courseFile).replace(
      'courseTitle: introduction',
      'courseTitle: Remote title',
    ),
  });
  await pull();
  // The text that came with the pull is not work that is still to be saved.
  remote.commit({ [slide]: 'The text of the remote\n' });
  await pull();
  await navigateToCodeEditor(window);
  await expect(lines).toContainText('The text of the remote');

  await showTool(window, 'design');
  const editor = window.getByRole('textbox', { name: 'editable markdown' });
  await expect(editor).toContainText('The text of the remote');
  await editor.getByText('The text of the remote').click();
  await window.keyboard.press('End');
  await window.keyboard.type(' and of the author');
  await openSaveModal(window);
  await uncheckAutoCommit(window);
  await window.getByRole('checkbox', { name: 'Push to Remote' }).uncheck();
  await clickModalButton(window, 'Save');
  await waitForModalToClose(window);

  expect(readFile(slide)).toContain('The text of the remote and of the author');
  expect(readFile(courseFile)).toContain('courseTitle: Remote title');
});
