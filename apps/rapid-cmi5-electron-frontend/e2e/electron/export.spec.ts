import { exportCourseFromHeader } from '../screens';
import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import {
  test as base,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import JSZip from 'jszip';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import {
  createRepo,
  electronTestArgs,
  electronTestEnv,
  selectRecentRepo,
} from '../e2e-utils.';

const project = 'e2e-export';
const course = 'introduction';

// The export copies the built player into the package. The desktop suite does
// not build the player, so these few files stand in for it.
const player = {
  'index.html': '<html><script src="main.js"></script></html>',
  'cfg.json': '{"base":"./"}',
  'favicon.ico': 'icon',
};

/** A copy of the built app on a thrown away profile, with a player to export. */
const test = base.extend<{ app: ElectronApplication }>({
  app: async ({ playwright }, runTest, info) => {
    // The player goes into a copy, so that no other run or build meets it. The
    // copy stays inside the repository, where the app finds its packages.
    const args = electronTestArgs();
    const main = args.pop() ?? '';
    const copy = info.outputPath('app');
    await cp(dirname(main), copy, { recursive: true });
    const folder = join(copy, 'assets', 'cc-cmi5-player-dist');
    await mkdir(folder, { recursive: true });
    for (const [name, content] of Object.entries(player))
      await writeFile(join(folder, name), content);

    const app = await playwright._electron.launch({
      args: [
        `--user-data-dir=${info.outputPath('profile')}`,
        ...args,
        join(copy, basename(main)),
      ],
      env: electronTestEnv(),
    });
    await runTest(app);
    await app.close();
  },
});

/** Reads the files the app stored for the course, keyed by their path. */
async function storedCourse(): Promise<Record<string, string>> {
  const folder = join(
    test.info().outputPath('profile'),
    'RapidCMI5Test',
    'localFileSystem',
    project,
    course,
  );
  const files: Record<string, string> = {};
  for (const entry of await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(folder, path).replaceAll('\\', '/')] = await readFile(
      path,
      'utf8',
    );
  }
  return files;
}

/** Exports the open course by its form, and reads the files of the course in the package. */
async function exportCourse(
  app: ElectronApplication,
  window: Page,
  name: string,
) {
  const zipPath = test.info().outputPath(name);
  // The save dialog belongs to the system, so its answer is given here.
  await app.evaluate(({ dialog, shell }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    shell.showItemInFolder = () => undefined;
  }, zipPath);

  await exportCourseFromHeader(window);
  const form = window.getByRole('dialog');
  await form.getByRole('textbox', { name: 'File name' }).fill('course');
  await form.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(form).toBeHidden({ timeout: 30_000 });

  const archive = await JSZip.loadAsync(await readFile(zipPath));
  const folder = `compiled_course/blocks/${course}/`;
  const exported: Record<string, string> = {};
  for (const path of Object.keys(await storedCourse())) {
    const file = archive.file(folder + path);
    if (file) exported[path] = await file.async('string');
  }
  return exported;
}

test('a course is exported twice, and again after the page is loaded again', async ({
  app,
}) => {
  // The case builds three packages.
  test.setTimeout(90_000);
  const window = await firstEditor(app);
  // A new profile has nothing cached, so the first load can take a while.
  await window.waitForLoadState();
  await createRepo(window, project, 'main', 'test', 'test@example.com');
  const stored = await storedCourse();
  expect(stored['RC5.yaml']).toContain('courseTitle: introduction');

  expect(await exportCourse(app, window, 'first.zip')).toEqual(stored);
  expect(await exportCourse(app, window, 'second.zip')).toEqual(stored);

  await window.reload();
  await selectRecentRepo(window, project);
  expect(await exportCourse(app, window, 'reloaded.zip')).toEqual(stored);
});
