import { firstEditor } from './first-editor';
import { expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { makeProject, test } from './app-profile';

test('the first project is made while there is no projects folder', async ({
  profile,
}) => {
  const { projects } = profile;
  fs.rmSync(path.dirname(projects), { recursive: true });
  const app = await profile.launch();
  const window = await firstEditor(app);
  // The setup of the coding agents makes the folder at each start and writes
  // this file last. Without the folder, the project cannot count on that setup.
  const lastOfSetup = path.join(projects, 'AGENTS.md');
  await expect
    .poll(() => fs.statSync(lastOfSetup, { throwIfNoEntry: false })?.size)
    .toBeGreaterThan(0);
  fs.rmSync(projects, { recursive: true });

  await makeProject(window, 'first');

  await expect(window.getByRole('dialog')).toBeHidden();
  await expect(
    window.getByRole('heading', { level: 1, name: 'first', exact: true }),
  ).toBeVisible();
  expect(fs.readdirSync(path.join(projects, 'first', '.git'))).toContain(
    'HEAD',
  );
});
