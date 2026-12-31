import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRepo, electronTestArgs, electronTestEnv } from '../e2e-utils.';
import { showTool } from '../screens';

// What Changes has shown crosses the real bridge between the window and the
// main process twice, and Git itself then tells what the commit holds.

let app: ElectronApplication | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('Changes commits what it has shown, and nothing that came later', async () => {
  app = await electron.launch({
    args: electronTestArgs(),
    env: electronTestEnv(),
  });
  await app.evaluate(({ session }) =>
    session.defaultSession.clearStorageData(),
  );
  const window = await firstEditor(app);
  await createRepo(
    window,
    'changes-commit',
    'work',
    'Author',
    'author@example.com',
  );
  const userData = await app.evaluate((main) => main.app.getPath('userData'));
  const dir = path.join(
    userData,
    'RapidCMI5Test/localFileSystem/changes-commit',
  );
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const write = (name: string, text: string) =>
    fs.writeFileSync(path.join(dir, name), text);
  const button = (name: string) =>
    window.getByRole('button', { name, exact: true });
  const commit = async (message: string, whileOpen: () => void) => {
    await expect(button('Commit')).toBeEnabled();
    await window.getByRole('textbox', { name: 'Commit message' }).fill(message);
    whileOpen();
    await button('Commit').click();
    return window
      .getByRole('form', { name: 'Commit changes' })
      .getByRole('alert');
  };

  // More files than one report of the comparison covers.
  for (let i = 0; i < 60; i++) write(`note-${i}.md`, `Note ${i}`);
  await showTool(window, 'changes');
  await expect(await commit('All', () => undefined)).toBeHidden();
  await expect(
    window.getByText('No changes since your last commit.'),
  ).toBeVisible();
  expect(git('status', '--porcelain')).toBe('');
  const first = git('rev-parse', 'HEAD');

  write('note-1.md', 'Edited');
  await button('Check again').click();
  await expect(
    window.getByRole('status').filter({ hasText: /^1 change$/ }),
  ).toBeVisible();
  const refused = await commit('Edit', () => write('note-1.md', 'Later'));
  await expect(refused).toContainText(/note-1\.md.*Nothing was committed/);
  expect(git('rev-parse', 'HEAD')).toBe(first);
  await expect(
    window.getByRole('textbox', { name: 'Commit message' }),
  ).toHaveValue('Edit');
  await expect(
    window.getByRole('status').filter({ hasText: /^1 change$/ }),
  ).toBeVisible();

  await expect(
    await commit('Edit', () => write('late.md', 'Late')),
  ).toBeHidden();
  await expect(window.getByRole('button', { name: /late.md/ })).toBeVisible();
  expect(git('rev-parse', 'HEAD^')).toBe(first);
  expect(git('show', 'HEAD:note-1.md')).toBe('Later');
  expect(git('status', '--porcelain')).toBe('?? late.md');
  expect(git('fsck')).toBe('');

  // The window stops a comparison that nobody waits for. The large file gives
  // the request the time to arrive before the last file.
  write('large.bin', '');
  fs.truncateSync(path.join(dir, 'large.bin'), 200_000_000);
  await expect(
    window.evaluate(`fsApi.readReview('/localFileSystem/changes-commit', () => {
      throw new Error('Nobody waits for this.');
    })`),
  ).rejects.toThrow('The comparison was stopped.');
});
