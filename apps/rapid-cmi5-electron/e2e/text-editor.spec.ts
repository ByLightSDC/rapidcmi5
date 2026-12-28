import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject, test } from './app-profile';

test('the text editor works without a connection', async ({ profile }) => {
  const app = await profile.launch();
  const page = await app.firstWindow();
  const origin = new URL(page.url()).origin;
  await page
    .context()
    .route('**/*', (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
  await makeProject(page, 'workshop');
  await page.getByRole('button', { name: 'create new course' }).click();
  await page.getByTestId('field-courseName').fill('Maps');
  await page.getByTestId('field-courseId').fill('https://example.com/maps');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Project Files' }).click();
  const tree = page.getByRole('tree');
  await tree.getByText('maps', { exact: true }).click();
  await tree.getByText('RC5.yaml').click();
  const line = page.locator('.monaco-editor .view-line').first();
  await expect(line).toContainText(/course|blocks/i);
  await expect(page.locator('.monaco-editor .line-numbers').first()).toHaveText(
    '1',
  );
  await expect
    .poll(() =>
      page
        .locator('.monaco-editor .view-line span')
        .evaluateAll(
          (tokens) =>
            new Set(tokens.map((token) => getComputedStyle(token).color)).size,
        ),
    )
    .toBeGreaterThan(1);
  const original = await line.innerText();
  await line.click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('#');
  await expect(line).toHaveText('#' + original);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(line).toHaveText(original);
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('# Edited');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const file = join(profile.projects, 'workshop', 'maps', 'RC5.yaml');
  await expect.poll(() => readFileSync(file, 'utf8')).toMatch(/^# Edited\r?\n/);
});
