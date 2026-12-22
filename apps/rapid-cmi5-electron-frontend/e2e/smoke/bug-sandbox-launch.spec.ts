import { expect, Page, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Launch Sandbox' }),
  ).toBeVisible();
});

async function launchSandbox(page: Page) {
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

test('a saved sandbox slide reopens in a new tab', async ({ page }) => {
  await launchSandbox(page);
  await page.getByRole('button', { name: 'Add Slide', exact: true }).click();
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill('# Saved itinerary\n');
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  const context = page.context();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/');
  await launchSandbox(reopened);
  await reopened.getByRole('treeitem', { name: /^Slide 2 / }).click();
  await expect(
    reopened.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Saved itinerary');
});

test('the launch notice allows for work surviving a closed tab', async ({
  page,
}) => {
  const card = page
    .getByRole('navigation', { name: 'Sandbox Mode' })
    .locator('..');
  const notice = await card.innerText();
  // The launch notice tells authors they will lose work that the browser keeps.
  test.fail(
    true,
    'The notice promises that closing the session removes the work.',
  );
  expect(notice).not.toMatch(/work will be lost when you close/i);
});
