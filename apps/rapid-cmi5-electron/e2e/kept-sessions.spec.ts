import { firstEditor } from './first-editor';
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { makeProject, test, type Profile } from './app-profile';

// A program with the name of Codex counts the seconds, as a slow task would.
// Each start of it and of the shell in the Terminal notes its process, so that
// the case asks the system, and not the app, what still runs.

/** Puts both programs in place and starts the app. */
async function start({ folder, launch }: Profile) {
  const programs = path.join(folder, 'programs');
  const listOf = (name: string) => path.join(folder, `${name}.txt`);
  fs.mkdirSync(programs);
  fs.writeFileSync(
    path.join(programs, 'codex'),
    `#!/bin/bash\necho $$ >> "${listOf('codex')}"\nfor ((n = 1; ; n++)); do echo "second $n."; sleep 1; done\n`,
    { mode: 0o755 },
  );
  fs.writeFileSync(path.join(folder, '.profile'), `PATH="${programs}:$PATH"\n`);
  // Only the shell of the Terminal reads this file.
  fs.writeFileSync(
    path.join(folder, '.bashrc'),
    `echo $$ >> "${listOf('shell')}"\n`,
  );
  const app = await launch({ HOME: folder, SHELL: '/bin/bash' });
  const started = (name: string) =>
    fs.existsSync(listOf(name))
      ? fs.readFileSync(listOf(name), 'utf8').trim().split('\n').map(Number)
      : [];
  const running = (name: string) =>
    started(name).filter((pid) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    });
  return { app, window: await firstEditor(app), started, running };
}

/** The button of AI Tools. Its name also says that the assistant works. */
const aiTools = /^AI Tools/;

const press = async (
  window: Page,
  name: string | RegExp,
  { pressed }: { pressed?: boolean } = {},
) => {
  await window.getByRole('button', { name, exact: true, pressed }).click();
  // A tooltip under the resting pointer would cover the next button.
  await window.mouse.move(0, 0);
};
/** The last second that the visible terminal shows. */
const lastSecond = async (window: Page) => {
  const rows = window.locator('.xterm-rows:visible');
  const seconds = (await rows.innerText()).matchAll(/second (\d+)\./g);
  return Math.max(0, ...[...seconds].map(([, second]) => Number(second)));
};

/**
 * Opens AI Tools and waits until one program runs. The development build of
 * React mounts each part twice, so a first program is stopped at once.
 */
async function openCodex(window: Page, running: (name: string) => number[]) {
  await press(window, aiTools);
  await expect.poll(() => lastSecond(window)).toBeGreaterThan(0);
  await expect.poll(() => running('codex')).toHaveLength(1);
}

test.skip(process.platform === 'win32', 'The stand-in is a shell script.');

test('a slow task goes on while its panel is hidden, in another view and behind the Terminal', async ({
  profile,
}) => {
  const { window, started, running } = await start(profile);
  const now = (name: string) => ({
    started: started(name),
    running: running(name),
  });
  await openCodex(window, running);
  const codex = now('codex');

  await press(window, 'Hide');
  await expect(window.locator('.xterm:visible')).toHaveCount(0);
  await makeProject(window, 'first');
  // A new project gets its first course, which takes a while on a busy computer.
  await expect(
    window.getByRole('button', { name: 'create new course' }),
  ).toBeVisible({ timeout: 20_000 });

  await press(window, 'Terminal');
  const terminal = window.locator('.xterm:visible textarea');
  await expect(terminal).toBeFocused();
  const rows = window.locator('.xterm-rows:visible');
  // The shell takes keys from its first prompt on.
  await expect(rows).toContainText('$');
  await window.keyboard.type('echo kept-$((40 + 2))\n');
  await expect(rows).toContainText('kept-42');
  await expect.poll(() => running('shell')).toHaveLength(1);
  const shell = now('shell');

  await press(window, aiTools);
  const second = await lastSecond(window);
  await expect(rows).toContainText('second 1.');
  await expect.poll(() => lastSecond(window)).toBeGreaterThan(second);
  await press(window, 'Terminal');
  await expect(rows).toContainText('kept-42');

  for (let time = 0; time < 5; time++) {
    // The open panel has a button with the same name, which is never pressed.
    await press(window, 'Terminal', { pressed: true });
    await press(window, 'Terminal');
  }
  expect(now('codex')).toEqual(codex);
  expect(now('shell')).toEqual(shell);
});

test('End, a reload and closing the app each leave no process', async ({
  profile,
}) => {
  const { app, window, running } = await start(profile);
  await openCodex(window, running);

  await press(window, 'End');
  await press(window, 'Cancel');
  expect(running('codex')).toHaveLength(1);
  await press(window, 'End');
  await press(window, 'End session');
  await expect.poll(() => running('codex')).toEqual([]);

  await openCodex(window, running);
  await window.reload();
  await expect.poll(() => running('codex')).toEqual([]);

  await openCodex(window, running);
  await app.close();
  await expect.poll(() => running('codex')).toEqual([]);
});
