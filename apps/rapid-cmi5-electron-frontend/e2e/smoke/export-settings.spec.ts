import { publishFromOutline } from '../screens';
import { createFirstCourse } from './support/project';
import { block, openBlock } from './support/quiz';
import { expect, Page, test } from './support/test';

const fileName = (page: Page) =>
  page.getByRole('textbox', { name: 'File name' });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });

async function openAppearance(page: Page) {
  await page.getByRole('button', { name: /Player appearance/ }).click();
  await settings(page)
    .getByRole('button', { name: 'Course Appearance' })
    .click();
}

test('Export closes when Settings opens Course Appearance', async ({
  page,
}) => {
  await createFirstCourse(page);
  await publishFromOutline(page);
  await openAppearance(page);
  await expect(page.getByText('Export course', { exact: true })).toBeHidden({
    timeout: 3000,
  });
  await expect(
    page.getByRole('button', { name: 'Close Course Appearance' }),
  ).toBeVisible();
});

test('Export closes when Settings opens a lab on its slide', async ({
  page,
}) => {
  await openBlock(page, block('scenario', { name: 'Lake', uuid: 'lake' }));
  await publishFromOutline(page);
  await page.getByRole('button', { name: /Lab connections/ }).click();
  await settings(page).getByRole('button', { name: 'Edit on slide' }).click();
  await expect(page.getByText('Export course', { exact: true })).toBeHidden({
    timeout: 3000,
  });
  await expect(settings(page)).toBeHidden();
});

test('the author can keep an edited export name or drop it to enter the editor', async ({
  page,
}) => {
  await createFirstCourse(page);
  await publishFromOutline(page);
  await fileName(page).fill('Tides');
  await openAppearance(page);
  await page
    .getByRole('button', { name: 'Keep editing' })
    .click({ timeout: 5000 });
  await expect(fileName(page)).toHaveValue('Tides');
  await openAppearance(page);
  await page.getByRole('button', { name: 'Drop changes' }).click();
  await expect(page.getByText('Export course', { exact: true })).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Close Course Appearance' }),
  ).toBeVisible();
});

test('renaming in Settings updates the Export title, preview and suggested name', async ({
  page,
}) => {
  await createFirstCourse(page);
  await publishFromOutline(page);
  await page.getByRole('button', { name: /Player appearance/ }).click();
  await settings(page).getByText('Course details', { exact: true }).click();
  await settings(page).getByRole('button', { name: 'Rename course' }).click();
  await page.getByTestId('renamer').getByRole('textbox').fill('Tides');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(
    settings(page).getByText('Tides', { exact: true }),
  ).toBeVisible();
  await settings(page).getByRole('button', { name: 'Done' }).click();
  await expect(fileName(page)).toHaveValue('tides');
  await expect(
    page.getByRole('dialog').getByText('Tides', { exact: true }),
  ).toHaveCount(2, { timeout: 3000 });
});

test('Export distinguishes section titles from check details', async ({
  page,
}) => {
  await createFirstCourse(page);
  await publishFromOutline(page);
  const dialog = page.getByRole('dialog');
  const size = (text: string) =>
    dialog
      .getByText(text, { exact: true })
      .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  const details = await size('Change what learners see.');
  for (const title of ['Student cmi5 package', 'Lessons in this file']) {
    expect(await size(title)).toBeGreaterThan(details);
  }
});
