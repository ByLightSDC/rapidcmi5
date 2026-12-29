import { firstEditor } from './first-editor';
import { settleOpening } from '@rapid-cmi5/storage-contract';
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  makeListedProject,
  openFolderButton,
  projectId,
  recentProject,
  recentProjects,
  settingsFile,
  test,
} from './app-profile';

test.beforeEach(({ profile }) => makeListedProject(profile));

test('a project whose folder is gone stays listed until the author removes it', async ({
  profile,
}) => {
  const app = await profile.launch();
  const window = await firstEditor(app);
  const list = recentProjects(window);
  await expect(recentProject(window, projectId)).toBeVisible();
  // The tutorial belongs to the storage of a browser.
  await expect(list.getByText('RapidCMI5 tutorial')).toHaveCount(0);

  const folder = path.join(profile.projects, projectId);
  const away = path.join(profile.folder, 'away');
  fs.renameSync(folder, away);
  await recentProject(window, projectId).click();
  await expect(
    list.getByText(/^Not found/).and(window.locator(':not([role="status"])')),
  ).toBeVisible();
  await expect(list.getByRole('button', { name: /^Locate/ })).toHaveCount(0);

  // The author puts the folder back and tries again.
  fs.renameSync(away, folder);
  await list
    .getByRole('button', { name: `Try again to open ${projectId}` })
    .click();
  await expect(window).toHaveTitle(`${projectId} · RapidCMI5`);
});

test('a project whose folder is gone before the start is still listed', async ({
  profile,
}) => {
  const folder = path.join(profile.projects, projectId);
  const away = path.join(profile.folder, 'away');
  fs.renameSync(folder, away);
  const app = await profile.launch();
  const window = await firstEditor(app);
  const list = recentProjects(window);
  await expect(recentProject(window, projectId)).toBeVisible();
  await expect(list.getByText('Create your first project')).toHaveCount(0);
  await recentProject(window, projectId).click();
  const problem = list
    .getByText(/^Not found/)
    .and(window.locator(':not([role="status"])'));
  await expect(problem).toBeVisible();

  await window.reload();
  await expect(problem).toHaveCount(0);
  await expect(recentProject(window, projectId)).toBeVisible();
  fs.renameSync(away, folder);
  await recentProject(window, projectId).click();
  await expect(window).toHaveTitle(`${projectId} · RapidCMI5`);
});

test('removing a project from the list leaves its folder', async ({
  profile,
}) => {
  const app = await profile.launch();
  const window = await firstEditor(app);
  const folder = path.join(profile.projects, projectId);
  const before = fs.readdirSync(folder);
  await window
    .getByRole('button', { name: `Project options for ${projectId}` })
    .click();
  await window.getByRole('menuitem', { name: /^Remove from list/ }).click();
  await expect(recentProject(window, projectId)).toHaveCount(0);
  await expect
    .poll(
      () =>
        JSON.parse(fs.readFileSync(settingsFile(profile), 'utf8'))
          .recentProjects,
    )
    .toEqual([]);
  expect(fs.readdirSync(folder)).toEqual(before);
});

/** Opens the listed project and deletes it from its menu. */
async function deleteListedProject(window: Page) {
  await recentProject(window, projectId).click();
  await expect(
    window.getByRole('heading', { level: 1, name: projectId, exact: true }),
  ).toBeVisible();
  await deleteOpenProject(window);
}

/** Deletes the open project from its menu. */
async function deleteOpenProject(window: Page) {
  await window.getByRole('button', { name: /^Project menu, / }).click();
  await window
    .getByRole('menuitem', { name: 'Delete project…', exact: true })
    .click();
  const dialog = window.getByRole('dialog');
  await window.getByTestId('field-name-confirmation').fill(projectId);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(recentProjects(window)).toBeVisible();
}

/** Skips where a folder without write permission does not stop a write. */
function needsFolderPermissions() {
  test.skip(
    process.platform === 'win32' || process.getuid?.() === 0,
    'Folder permissions stop neither Windows nor a privileged user from writing.',
  );
}

/** Makes a locked folder writable again, when it is still there. */
function unlock(folder: string) {
  try {
    fs.chmodSync(folder, 0o700);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

test('deleting the open project removes its folder and only its row', async ({
  profile,
}) => {
  // Another project whose name starts with the name of the deleted one.
  const neighbor = `${projectId}-2`;
  fs.cpSync(
    path.join(profile.projects, projectId),
    path.join(profile.projects, neighbor),
    { recursive: true },
  );
  const settings = JSON.parse(fs.readFileSync(settingsFile(profile), 'utf8'));
  settings.recentProjects.push({ ...settings.recentProjects[0], id: neighbor });
  fs.writeFileSync(settingsFile(profile), JSON.stringify(settings));
  const app = await profile.launch();
  const window = await firstEditor(app);
  await expect(recentProject(window, neighbor)).toBeVisible();

  await deleteListedProject(window);

  expect(fs.existsSync(path.join(profile.projects, projectId))).toBe(false);
  // The list is read once the other row shows, so a missing row means removed.
  await expect(recentProject(window, neighbor)).toBeVisible();
  await expect(recentProject(window, projectId)).toHaveCount(0);
  expect(fs.existsSync(path.join(profile.projects, neighbor))).toBe(true);
});

test('a project that cannot be deleted stays listed', async ({ profile }) => {
  needsFolderPermissions();
  // Nothing can be removed from a folder that cannot be written.
  const locked = path.join(profile.projects, projectId, 'locked');
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, 'kept.txt'), 'kept');
  fs.chmodSync(locked, 0o500);
  try {
    const app = await profile.launch();
    const window = await firstEditor(app);

    await deleteListedProject(window);

    expect(fs.existsSync(path.join(locked, 'kept.txt'))).toBe(true);
    await expect(recentProject(window, projectId)).toBeVisible();
  } finally {
    unlock(locked);
  }
});

test('a deleted project that cannot leave the list is reported', async ({
  profile,
}) => {
  needsFolderPermissions();
  const app = await profile.launch();
  const window = await firstEditor(app);
  await recentProject(window, projectId).click();
  await expect(window).toHaveTitle(`${projectId} · RapidCMI5`);
  // The settings file is replaced on each write, which its folder now refuses.
  // The folder of the projects is inside it and stays writable.
  fs.chmodSync(profile.folder, 0o500);
  try {
    await deleteOpenProject(window);

    await expect(
      window.getByText(
        'The project was deleted, but Recent projects could not be updated.',
      ),
    ).toBeVisible();
    expect(fs.existsSync(path.join(profile.projects, projectId))).toBe(false);
    await expect(recentProject(window, projectId)).toBeVisible();
  } finally {
    unlock(profile.folder);
  }
});

test('a chosen folder that is no project is read as a failed opening', async ({
  profile,
}) => {
  const app = await profile.launch();
  const window = await firstEditor(app);
  await expect(recentProject(window, projectId)).toBeVisible();
  // The folder is outside the folder that holds the projects.
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, profile.folder);
  await openFolderButton(window).click();
  expect(await settleOpening(window, expect)).toMatch(
    /^the editor showed the error ".+"$/,
  );
  await expect(
    recentProjects(window).locator('[data-pick-message]'),
  ).toBeVisible();
});

test('the start screen fits its window without scroll bars', async ({
  profile,
}) => {
  const app = await profile.launch();
  const window = await firstEditor(app);
  // The assistant and the terminal are on the page while they are hidden.
  await expect(window.locator('[aria-label="Assistant"]')).toBeAttached();
  const spare = await window.evaluate(() => {
    const page = document.documentElement;
    return [
      page.scrollWidth - page.clientWidth,
      page.scrollHeight - page.clientHeight,
    ];
  });
  expect(spare).toEqual([0, 0]);
});
