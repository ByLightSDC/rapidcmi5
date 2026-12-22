import { expect, Page, test } from '@playwright/test';

async function createProject(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  await page.getByTestId('create-repo-button').click();
  await page.getByTestId('field-repoDirName').fill('workshop');
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(
    page.getByText('Please create or open a course to begin editing'),
  ).toBeVisible();
}

function directory(page: Page) {
  return page.getByRole('combobox', { name: 'Course Directory' });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function addCourse(page: Page, name: string) {
  await page.getByRole('button', { name: 'create new course' }).click();
  await page.getByTestId('field-courseName').fill(name);
  await page.getByTestId('field-courseId').fill('https://example.com/' + name);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(editor(page)).toBeVisible();
}

async function createFirstCourse(page: Page) {
  await createProject(page);
  await addCourse(page, 'maps');
  await expect(editor(page)).toContainText('Slide');
}

async function saveFirstCourse(page: Page) {
  await createFirstCourse(page);
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill('# Map reading\n');
  await page
    .getByRole('button', { name: 'Edit Rich Text', exact: true })
    .click();
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toContainText('Map reading');
}

test('reopening a project names the course being edited', async ({ page }) => {
  await saveFirstCourse(page);
  await page.reload();
  await page
    .getByTestId('recent-projects-card')
    .getByRole('button', { name: /^workshop/ })
    .click();
  await expect(editor(page)).toContainText('Map reading');
  await expect(directory(page)).toHaveValue('maps');
});

test('creating the first course names the course being edited', async ({
  page,
}) => {
  await createFirstCourse(page);
  const name = await directory(page).inputValue();
  // The author sees a blank directory while editing the first course.
  test.fail(true, 'The new course is missing from the selector.');
  expect(name).toBe('maps');
});

test('deleting a course names the course that opens in its place', async ({
  page,
}) => {
  await saveFirstCourse(page);
  await addCourse(page, 'routes');
  await expect(editor(page)).toContainText('Slide');
  await directory(page).click();
  await page.getByRole('option', { name: 'routes', exact: true }).click();
  await expect(directory(page)).toHaveValue('routes');
  await page.getByRole('button', { name: 'course options' }).click();
  await page
    .getByRole('menu')
    .getByRole('button', { name: 'Delete Course' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('routes');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toContainText('Map reading');
  const name = await directory(page).inputValue();
  // The selector still names the deleted course while the author edits another one.
  test.fail(true, 'Course Directory names the deleted course.');
  expect(name).toBe('maps');
});
