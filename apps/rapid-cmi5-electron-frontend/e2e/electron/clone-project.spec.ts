import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { electronTestArgs, electronTestEnv } from '../e2e-utils.';
import { createGitRemote, serveGitRemote } from '../git-remote';
import {
  cloneDialog,
  cloneField,
  cloneProject,
  fillClone,
  pressClone,
  showTool,
  toRecentProjects,
} from '../screens';

// On the desktop the main process clones, and the window gets only what crosses
// the bridge between them. These cases go that whole way to a server on this
// computer, on a profile of their own.

const account = { user: 'author', password: 'made-up-for-the-clone' };

let app: ElectronApplication | undefined;
let profile: string;

async function openApp() {
  app = await electron.launch({
    args: [...electronTestArgs(), `--user-data-dir=${profile}`],
    env: electronTestEnv(),
  });
  const window = await firstEditor(app);
  return window;
}

const projectFile = (...names: string[]) =>
  path.join(profile, 'RapidCMI5Test', 'localFileSystem', ...names);

const expectOpened = async (window: Page, name: string) => {
  await expect(cloneDialog(window)).toBeHidden({ timeout: 30_000 });
  await expect(window).toHaveTitle(`${name} · RapidCMI5`);
};

/** The files of the profile that hold this text. */
const filesWith = (text: string) =>
  fs
    .readdirSync(profile, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => fs.readFileSync(file).includes(text));

test.beforeEach(() => {
  profile = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-clone-')),
  );
});

test.afterEach(async () => {
  await app?.close();
  app = undefined;
  fs.rmSync(profile, { recursive: true, force: true });
});

test('A server that cannot be reached is told, and the next try clones the default branch', async () => {
  const remote = createGitRemote();
  remote.commit({ 'notes.md': 'First\n' });
  const stopped = await serveGitRemote(remote);
  await stopped.close();
  const server = await serveGitRemote(remote);
  try {
    const window = await openApp();
    await cloneProject(window, { url: stopped.url, name: 'networks' });
    await expect(cloneDialog(window).getByRole('alert')).toBeVisible();
    expect(fs.existsSync(projectFile('networks'))).toBe(false);

    await fillClone(window, { url: server.url });
    await pressClone(window);
    await expectOpened(window, 'networks');
    expect(fs.readFileSync(projectFile('networks', 'notes.md'), 'utf8')).toBe(
      'First\n',
    );
    expect(
      fs.readFileSync(projectFile('networks', '.git', 'HEAD'), 'utf8'),
    ).toBe('ref: refs/heads/work\n');
    expect(remote.signIns).toEqual([]);

    // The folder is there now, so the same name is refused.
    await toRecentProjects(window);
    await cloneProject(window, { url: server.url, name: 'networks' });
    await expect(cloneField(window, 'name')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(cloneField(window, 'name')).toBeFocused();
  } finally {
    await server.close();
    remote.remove();
  }
});

test('A private repository asks for the sign-in until it is right, and the closed profile holds no plain text of it', async () => {
  const remote = createGitRemote(account);
  remote.commit({ 'notes.md': 'First\n' });
  const server = await serveGitRemote(remote);
  try {
    const window = await openApp();
    await cloneProject(window, { url: server.url, name: 'networks' });
    await expect(cloneField(window, 'user')).toHaveAccessibleDescription(
      /This server asks you to sign in/,
    );

    await fillClone(window, { ...account, password: 'mistyped' });
    await pressClone(window);
    await expect(cloneField(window, 'password')).toHaveAccessibleDescription(
      /This server refused the sign-in/,
    );

    await fillClone(window, { password: account.password });
    await pressClone(window);
    await expectOpened(window, 'networks');

    // The storage of the window is on the disk once the app has closed.
    await app?.close();
    app = undefined;
    expect(filesWith('notes.md')).not.toEqual([]);
    expect(filesWith(account.password)).toEqual([]);
  } finally {
    await server.close();
    remote.remove();
  }
});

test('Changes reads a packed clone before and after a local edit', async () => {
  const remote = createGitRemote();
  remote.commit({ 'notes.md': 'First\n' });
  const server = await serveGitRemote(remote);
  try {
    const window = await openApp();
    await cloneProject(window, { url: server.url, name: 'packed' });
    await expectOpened(window, 'packed');
    expect(
      fs.readdirSync(projectFile('packed', '.git', 'objects', 'pack')),
    ).toEqual(expect.arrayContaining([expect.stringMatching(/\.pack$/)]));
    await showTool(window, 'changes');
    await expect(
      window.getByText('No changes since your last commit.'),
    ).toBeVisible();
    fs.writeFileSync(projectFile('packed', 'notes.md'), 'Edited\n');
    await window.getByRole('button', { name: 'Check again' }).click();
    await expect(
      window.getByRole('button', { name: /notes\.md/ }),
    ).toBeVisible();
    await expect(
      window.getByRole('button', { name: 'Commit', exact: true }),
    ).toBeEnabled();
  } finally {
    await server.close();
    remote.remove();
  }
});
