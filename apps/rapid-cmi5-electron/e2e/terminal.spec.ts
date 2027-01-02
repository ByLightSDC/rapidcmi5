import { firstEditor } from './first-editor';
import { expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  enableDeveloperTools,
  makeProject,
  runInTerminal,
  test,
} from './app-profile';

test.skip(process.platform === 'win32', 'The commands are those of a shell.');

const env = { SHELL: '/bin/bash' };

test('the Terminal runs what the author types and follows the size of the window', async ({
  profile,
}) => {
  const app = await profile.launch({ ...env, HOME: profile.folder });
  const window = await firstEditor(app);
  const terminal = window.locator('.xterm-screen');
  const typed = async (command: string) => {
    await terminal.click();
    await window.keyboard.type(command);
    await window.keyboard.press('Enter');
  };
  /** The columns of the terminal, as the shell knows them. */
  const columns = async () => {
    const file = path.join(profile.folder, 'size.txt');
    fs.rmSync(file, { force: true });
    await typed(`stty size > '${file}'`);
    await expect
      .poll(() => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''))
      .toMatch(/^\d+ \d+\n$/);
    return Number(fs.readFileSync(file, 'utf8').split(' ')[1]);
  };

  await enableDeveloperTools(window);
  await window.getByRole('button', { name: 'Terminal', exact: true }).click();
  await typed('basename "$PWD" | tr a-z A-Z');
  await expect(terminal).toContainText('LOCALFILESYSTEM');

  const before = await columns();
  await app.evaluate(({ BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows();
    const [width, height] = window.getSize();
    window.setSize(width - 300, height);
  });
  await expect.poll(columns).toBeLessThan(before);

  await window
    .getByRole('button', { name: 'Hide terminal', exact: true })
    .click();
  await window.getByRole('button', { name: 'Terminal', exact: true }).click();
  await typed('exit 3');
  await expect(terminal).toContainText('[process exited: 3]');
});

test('the Terminal starts in the open project, and a running one stays in its own', async ({
  profile,
}) => {
  const app = await profile.launch({ ...env, HOME: profile.folder });
  const window = await firstEditor(app);
  const terminal = window.locator('.xterm-screen');
  const typed = async (command: string) => {
    await terminal.click();
    await window.keyboard.type(command);
    await window.keyboard.press('Enter');
  };
  const nameFolder = 'basename "$PWD" | tr a-z A-Z';
  await enableDeveloperTools(window);
  await makeProject(window, 'first');
  await window.getByRole('button', { name: 'Terminal', exact: true }).click();
  await typed(nameFolder);
  await expect(terminal).toContainText('FIRST');

  await window
    .getByRole('button', { name: 'Recent projects', exact: true })
    .click();
  await makeProject(window, 'second');
  await typed(`printf 'still '; ${nameFolder}`);
  await expect(terminal).toContainText('still FIRST');
  await typed('exit');
  await window.getByRole('button', { name: 'Start again' }).click();
  await typed(nameFolder);
  await expect(terminal).toContainText('SECOND');
});

test('the app closes while a program in the Terminal ignores the request to end', async ({
  profile,
}) => {
  const app = await profile.launch({ ...env, HOME: profile.folder });
  const window = await firstEditor(app);
  const file = path.join(profile.folder, 'started.txt');
  // The program takes the place of the shell, which would end at once.
  await runInTerminal(window, [
    'exec',
    '/bin/bash',
    '-c',
    `trap '' HUP; touch '${file}'; while sleep 1; do :; done`,
  ]);
  await expect.poll(() => fs.existsSync(file)).toBe(true);

  // Without a limit the app waits for the program, and the case for the app.
  await app.close();
});

test('the Terminal and the settings work after the page is loaded again', async ({
  profile,
}) => {
  const app = await profile.launch({ ...env, HOME: profile.folder });
  const window = await firstEditor(app);
  await window.reload();

  const file = path.join(profile.folder, 'typed.txt');
  await runInTerminal(window, ['/usr/bin/touch', file]);
  await expect.poll(() => fs.existsSync(file)).toBe(true);

  const author = { authorName: 'Author', authorEmail: 'author@example.com' };
  const saved = await window.evaluate(async (author) => {
    // The preload script of the app adds this member to the page.
    const { userSettingsApi } = window as unknown as {
      userSettingsApi: {
        setGitUserConfig(author: object): Promise<void>;
        getGitUserConfig(): Promise<object>;
      };
    };
    await userSettingsApi.setGitUserConfig(author);
    return userSettingsApi.getGitUserConfig();
  }, author);
  expect(saved).toEqual(author);
});

test('the app starts and says so in the panel when its terminal module does not load', async ({
  profile,
}) => {
  // The system refuses the compiled module, as it does when it is too old for it.
  const script = path.join(profile.folder, 'refuse-module.js');
  fs.writeFileSync(
    script,
    `const load = process.dlopen;
    process.dlopen = function (module, file, ...rest) {
      if (file.endsWith('pty.node'))
        throw new Error("version \`GLIBC_9.99' not found");
      return load.call(this, module, file, ...rest);
    };`,
  );
  const app = await profile.launch({ ...env, HOME: profile.folder }, script);
  const window = await firstEditor(app);
  const message = 'This computer cannot run the part of the app';
  await enableDeveloperTools(window);

  await window.getByRole('button', { name: 'Terminal', exact: true }).click();
  await expect(window.locator('.xterm-screen')).toContainText(message);
  await window
    .getByRole('button', { name: 'Hide terminal', exact: true })
    .click();

  await window.getByRole('button', { name: 'AI Tools', exact: true }).click();
  await expect(window.getByText('Codex did not start.')).toBeAttached();
  const answer = window.locator('.xterm-screen:visible');
  await expect(answer).toContainText(message);

  await window.getByRole('button', { name: 'Try again' }).click();
  await expect(window.getByText('Codex did not start.')).toBeAttached();
  await expect(answer).toContainText(message);
});
