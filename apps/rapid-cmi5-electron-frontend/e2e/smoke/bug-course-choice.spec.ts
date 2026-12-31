import { expect, Page, test } from './support/test';
import {
  chooseMoreTool,
  startNewCourse,
  openCourseOptions,
  createProject as submitProject,
  openRecent,
} from '../screens';

/** Makes the project with this course, which is then open. */
async function createProject(page: Page, course: string) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  await submitProject(page, { name: 'workshop', course });
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
}

function directory(page: Page) {
  return page.getByRole('combobox', { name: 'Course Directory' });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function addCourse(page: Page, name: string) {
  await startNewCourse(page);
  await page.getByTestId('field-courseName').fill(name);
  await openCourseOptions(page);
  await page.getByTestId('field-courseId').fill('https://example.com/' + name);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(editor(page)).toBeVisible();
}

async function createFirstCourse(page: Page) {
  await createProject(page, 'maps');
  await expect(editor(page)).toContainText('Slide');
}

async function saveFirstCourse(page: Page) {
  await createFirstCourse(page);
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill('# Map reading\n');
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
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
  await openRecent(page, 'workshop');
  await expect(editor(page)).toContainText('Map reading');
  await expect(directory(page)).toHaveValue('maps');
});

test('creating the first course names the course being edited', async ({
  page,
}) => {
  await createFirstCourse(page);
  await expect(directory(page)).toHaveValue('maps');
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
    .getByRole('menuitem', { name: 'Delete Course' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('routes');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toContainText('Map reading');
  await expect(directory(page)).toHaveValue('maps');
});

test('the course field shows the title and describes the folder', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await createProject(page, 'Network foundations');
  const field = directory(page);
  await expect(field).toHaveValue('Network foundations');
  await expect(field).toHaveAccessibleDescription('network-foundations');
  await page.evaluate(() => document.fonts.ready);
  expect(await field.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await field.hover();
  await expect(page.getByRole('tooltip')).toHaveText(
    /Network foundations\s*network-foundations/,
  );
  await field.press('Enter');
  const option = page.getByRole('option', { name: 'Network foundations' });
  await expect(option).toHaveAccessibleDescription('network-foundations');
});
