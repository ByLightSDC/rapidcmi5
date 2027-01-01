import { firstEditor } from './first-editor';
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  courseButton,
  enableDeveloperTools,
  makeProject,
  test,
  type Profile,
} from './app-profile';

// A program with the name of Codex counts the seconds, as a slow task would.
// Each start of it and of the shell in the Terminal notes its process, so that
// the case asks the system, and not the app, what still runs.

const longLine = '0123456789'.repeat(8);

/** Puts both programs in place and starts the app. */
async function start({ folder, launch }: Profile) {
  const programs = path.join(folder, 'programs');
  const listOf = (name: string) => path.join(folder, `${name}.txt`);
  fs.mkdirSync(programs);
  fs.writeFileSync(
    path.join(programs, 'codex'),
    `#!/bin/bash\necho $$ >> "${listOf('codex')}"\necho ${longLine}\nfor ((n = 1; ; n++)); do echo "second $n."; sleep 1; done\n`,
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
  await enableDeveloperTools(window);
  await openCodex(window, running);
  const codex = now('codex');

  await press(window, 'Hide AI Tools');
  await expect(window.locator('.xterm:visible')).toHaveCount(0);
  await makeProject(window, 'first');
  // A new project gets its first course, which takes a while on a busy computer.
  await expect(courseButton(window)).toBeVisible({ timeout: 20_000 });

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
  await enableDeveloperTools(window);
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

test('AI Tools wraps long output and keeps the width the author chooses', async ({
  profile,
}) => {
  const { app, window, running } = await start(profile);
  const resize = async (width: number) => {
    await app.evaluate(
      ({ BrowserWindow }, next) =>
        BrowserWindow.getAllWindows()[0].setSize(next, 900),
      width,
    );
    await expect.poll(() => window.evaluate(() => innerWidth)).toBe(width);
  };
  await resize(1440);
  await makeProject(window, 'network');
  await enableDeveloperTools(window);
  await openCodex(window, running);
  const heading = window.getByRole('heading', {
    name: 'AI Tools',
    exact: true,
  });
  const panel = window.locator('[data-panel]').filter({ has: heading }).last();
  const width = () => panel.evaluate((node) => node.clientWidth);
  await expect.poll(width).toBe(432);
  const rows = panel.locator('.xterm-rows > div');
  await expect
    .poll(async () => (await rows.allTextContents()).join(''))
    .toContain(longLine);
  const lines = (await rows.allTextContents()).filter((line) =>
    line.includes('0123456789'),
  );
  expect(lines).toHaveLength(2);
  expect(lines.join('')).toBe(longLine);

  // The screen has a pointer of its own. A window that opens or closes above
  // this one makes it report a move without a pressed button, which ends the
  // drag. A drag that ended too early begins again at the edge.
  await expect(async () => {
    const { x, y } = await panel.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.left - 1, y: rect.top + rect.height / 2 };
    });
    await window.mouse.move(x, y);
    await window.mouse.down();
    try {
      await window.mouse.move(x + 60, y, { steps: 5 });
      // The panel follows the pointer a frame later, and letting go ends the drag.
      await expect.poll(width, { timeout: 2_000 }).toBeLessThan(400);
    } finally {
      await window.mouse.up();
    }
  }).toPass();
  const chosen = await width();
  await press(window, 'Hide AI Tools');
  await press(window, aiTools);
  await expect.poll(width).toBe(chosen);
  await press(window, 'Hide AI Tools');
  await resize(1024);
  await press(window, aiTools);
  const slide = window.getByRole('textbox', { name: 'editable markdown' });
  await slide.click();
  await window.keyboard.type('A short route');
  await expect(slide).toContainText('A short route');
  await press(window, 'Save Files');
  const dialog = window.getByRole('dialog');
  await expect(
    window.getByRole('button', { name: 'Saving', exact: true }),
  ).toBeHidden();
  await expect(dialog).toBeHidden();
  const file = path.join(
    profile.projects,
    'network/maps/introduction/slide-1.md',
  );
  await expect
    .poll(() => fs.readFileSync(file, 'utf8'))
    .toContain('A short route');
});
