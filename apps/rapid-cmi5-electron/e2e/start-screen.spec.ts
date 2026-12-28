import { settleOpening } from '@rapid-cmi5/storage-contract';
import { expect } from '@playwright/test';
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
  const window = await app.firstWindow();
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
  const window = await app.firstWindow();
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
  const window = await app.firstWindow();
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

test('a chosen folder that is no project is read as a failed opening', async ({
  profile,
}) => {
  const app = await profile.launch();
  const window = await app.firstWindow();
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
