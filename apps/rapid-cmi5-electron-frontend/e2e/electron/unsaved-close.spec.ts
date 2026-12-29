import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import { _electron, expect, test } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  clickModalButton,
  createRepo,
  electronTestArgs,
  electronTestEnv,
  observeUnload,
  openSaveModal,
  selectRecentRepo,
  uncheckAutoCommit,
  waitForModalToClose,
} from '../e2e-utils.';

const restart = { isSilent: false, isForceRunAfter: true };
const later = { isSilent: true, isForceRunAfter: false };

/** Starts the app with an updater whose installer only records its calls. */
async function launch() {
  const log = test.info().outputPath('exit.log');
  writeFileSync(log, '');
  const events = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const app = await _electron.launch({
    args: [
      `--user-data-dir=${test.info().outputPath('profile')}`,
      '-r',
      './apps/rapid-cmi5-electron-frontend/e2e/electron/downloaded-update.js',
      ...electronTestArgs(),
    ],
    env: { ...electronTestEnv(), EXIT_LOG: log },
  });
  const child = app.process();
  const finished = new Promise((resolve) => child.once('exit', resolve));
  return { app, child, events, finished };
}

for (const exit of [
  'close',
  'quit',
  'restart',
  'save after stay',
  'clean restart',
]) {
  test(`${exit} respects the author's choice about unsaved text`, async () => {
    const { app, child, events, finished } = await launch();
    try {
      const page = await firstEditor(app);
      observeUnload(app);
      await createRepo(page, 'atlas', 'main', 'Author', 'author@example.com');
      const slide = page.getByRole('textbox', { name: 'editable markdown' });
      await expect(slide).toBeVisible();
      const leave = (action: string, answer: number) =>
        app.evaluate(
          ({ app, BrowserWindow }, { action, answer }) => {
            app.emit('answer-for-test', answer);
            setImmediate(() => {
              if (action === 'close') BrowserWindow.getAllWindows()[0].close();
              else if (action === 'quit') app.quit();
              else app.emit('download-for-test');
            });
          },
          { action, answer },
        );
      const question = {
        buttons: ['Stay', 'Close without saving'],
        defaultId: 0,
        cancelId: 0,
      };
      if (exit === 'clean restart') {
        await leave(exit, 0);
        expect(await finished).toBe(0);
        expect(events()).toEqual([restart]);
        return;
      }

      await slide.click();
      await page.keyboard.press('Control+End');
      await page.keyboard.type('Before leaving');
      await expect(slide).toContainText('Before leaving');
      await leave(exit, 0);
      await expect
        .poll(() => events().length > 0 || page.isClosed())
        .toBe(true);
      expect(events()).toEqual([question]);
      await page.keyboard.type(' and after staying');
      await expect(slide).toContainText('Before leaving and after staying');

      if (exit === 'save after stay') {
        await openSaveModal(page);
        await uncheckAutoCommit(page);
        await clickModalButton(page, 'Save');
        await waitForModalToClose(page);
        await leave('close', 1);
        expect(await finished).toBe(0);
        expect(events()).toEqual([question, later]);
        const saved = test
          .info()
          .outputPath(
            'profile/RapidCMI5Test/localFileSystem/atlas/introduction/introduction/slide-1.md',
          );
        expect(readFileSync(saved, 'utf8')).toContain(
          'Before leaving and after staying',
        );
      } else {
        await leave(exit, 1);
        expect(await finished).toBe(0);
        expect(events()).toEqual([
          question,
          question,
          ...(exit === 'restart' ? [restart] : []),
        ]);
      }
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  });
}

test('an update that cannot be installed brings the editor back', async () => {
  const { app, child, events, finished } = await launch();
  try {
    const page = await firstEditor(app);
    await createRepo(page, 'atlas', 'main', 'Author', 'author@example.com');
    const reopened = app.waitForEvent('window');
    await app.evaluate(({ app }) => {
      app.emit('download-for-test', 'early');
    });
    const editor = await reopened;
    await expect.poll(events).toEqual([
      restart,
      {
        error: 'Could not install the update',
        advice: 'You can keep working in this version of RapidCMI5.',
      },
    ]);

    // The project of the closed window is free for the new one.
    await selectRecentRepo(editor, 'atlas');
    await expect(
      editor.getByRole('textbox', { name: 'editable markdown' }),
    ).toBeVisible();
    expect(child.exitCode).toBeNull();
    await app.evaluate(({ BrowserWindow }) => {
      const [window, ...others] = BrowserWindow.getAllWindows();
      if (others.length > 0) throw new Error('More than one window is open.');
      setImmediate(() => window.close());
    });
    expect(await finished).toBe(0);
    expect(events().at(-1)).toEqual(later);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

test('an update that fails while the app quits asks to start it again', async () => {
  const { app, child, events, finished } = await launch();
  try {
    await firstEditor(app);
    let reopened = false;
    app.on('window', () => (reopened = true));
    await app.evaluate(({ app }) => {
      app.emit('download-for-test', 'late');
    });
    expect(await finished).toBe(0);
    expect(events()).toEqual([
      restart,
      {
        error: 'Could not install the update',
        advice: 'RapidCMI5 is closing. Start it again to keep working.',
      },
    ]);
    expect(reopened).toBe(false);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});
