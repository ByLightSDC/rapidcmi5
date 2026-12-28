import { expect, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject, recentProject, test } from './app-profile';

/** Makes a course in the open project, as an author does. */
async function makeCourse(page: Page) {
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
}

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
  await makeCourse(page);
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

test('the text editor marks a mistake in a JSON file', async ({ profile }) => {
  const app = await profile.launch();
  const page = await app.firstWindow();
  await makeProject(page, 'workshop');
  await makeCourse(page);
  writeFileSync(
    join(profile.projects, 'workshop', 'maps', 'faulty.json'),
    '{ "lakes": 3, }',
  );
  // The tree shows the files that are there when the project opens.
  await page.reload();
  await recentProject(page, 'workshop').click();
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  const refused = await page.evaluateHandle(() => {
    const loads: string[] = [];
    document.addEventListener('securitypolicyviolation', (event) =>
      loads.push(`${event.effectiveDirective} ${event.blockedURI}`),
    );
    return loads;
  });

  await page.getByRole('button', { name: 'Project Files' }).click();
  const tree = page.getByRole('tree');
  await tree.getByText('maps', { exact: true }).click();
  await tree.getByText('faulty.json').click();
  await expect(page.locator('.monaco-editor .squiggly-error')).toBeVisible();
  expect(await refused.jsonValue()).toEqual([]);
  expect(errors).toEqual([]);
});
