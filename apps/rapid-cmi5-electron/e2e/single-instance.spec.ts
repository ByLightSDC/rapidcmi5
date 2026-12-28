import { expect } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { mainScript, projectId, save, test, type Profile } from './app-profile';

const saved = ({ projects }: Profile) =>
  fs.readFileSync(path.join(projects, projectId, 'a.md'), 'utf8');

/** The last file that starting the app makes, when it is missing. */
const lastOfSetup = ({ projects }: Profile) => path.join(projects, 'AGENTS.md');
const isSetUp = (profile: Profile) => fs.existsSync(lastOfSetup(profile));

/** Files that an earlier version of the app made, or the author changed. */
const olderFiles: Record<string, string> = {
  '.mcp.json':
    '{"mcpServers":{"rapidcmi5":{"type":"http","url":"http://127.0.0.1:9/mcp"}}}',
  'CLAUDE.md': 'Older notes',
};
const readOlderFiles = ({ projects }: Profile) =>
  Object.fromEntries(
    Object.keys(olderFiles).map((file) => [
      file,
      fs.readFileSync(path.join(projects, file), 'utf8'),
    ]),
  );

/** Waits for the first start. Then takes its last file away, so that another start shows, and puts the older files in place. */
async function awaitSetup(profile: Profile) {
  await expect.poll(() => isSetUp(profile)).toBe(true);
  fs.rmSync(lastOfSetup(profile));
  for (const [file, text] of Object.entries(olderFiles))
    fs.writeFileSync(path.join(profile.projects, file), text);
}

test('starting the app again shows the open one and changes nothing', async ({
  profile,
}) => {
  const app = await profile.launch();
  await awaitSetup(profile);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].hide(),
  );

  // Playwright cannot launch an app that exits at once, so it is started here.
  const second = spawn(
    app.process().spawnfile,
    [mainScript, `--user-data-dir=${profile.folder}`],
    { cwd: workspaceRoot, stdio: 'ignore' },
  );
  const exit = new Promise((resolve) => second.once('exit', resolve));
  try {
    await expect
      .poll(() => second.exitCode, { message: 'the second start ends' })
      .toBe(0);
  } finally {
    second.kill('SIGKILL');
    await exit;
  }

  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => window.isVisible()),
      ),
    )
    .toEqual([true]);
  expect(isSetUp(profile)).toBe(false);
  expect(readOlderFiles(profile)).toEqual(olderFiles);
  expect(await save(app, 'still saves')).toBeNull();
  expect(saved(profile)).toBe('still saves');
});

test('the app starts again after it was killed', async ({ profile }) => {
  const app = await profile.launch();
  const exit = new Promise((resolve) => app.process().once('exit', resolve));
  app.process().kill('SIGKILL');
  await exit;

  expect(await save(await profile.launch(), 'after a kill')).toBeNull();

  expect(saved(profile)).toBe('after a kill');
});

test('an updated app starts once the app it replaces has ended', async ({
  profile,
}) => {
  const app = await profile.launch();
  await awaitSetup(profile);
  const asked = app.evaluate(
    ({ app }) =>
      new Promise<void>((resolve) =>
        app.once('second-instance', () => resolve()),
      ),
  );
  const atExit = new Promise((resolve) =>
    app.process().once('exit', () => resolve(isSetUp(profile))),
  );

  // The updater of the Linux app starts the new version with this mark, and
  // only then asks the old one to quit.
  const updated = profile.launch({ APPIMAGE_SILENT_INSTALL: 'true' });
  await asked;
  expect(await save(app, 'before the update')).toBeNull();
  await app.close();

  expect(await atExit).toBe(false);
  expect(saved(profile)).toBe('before the update');
  expect(await save(await updated, 'after the update')).toBeNull();
  expect(saved(profile)).toBe('after the update');
  await expect
    .poll(() => isSetUp(profile), { message: 'the new app has started' })
    .toBe(true);
  expect(readOlderFiles(profile)).toEqual(olderFiles);
});
