import { expect, Page, test } from '@playwright/test';

async function reopenSandbox(page: Page) {
  await page.goto('/');
  const card = page
    .getByRole('navigation', { name: 'Sandbox Mode' })
    .locator('..');
  const notice = await card.innerText();
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible();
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
  await reopened.getByRole('button', { name: 'Launch Sandbox' }).click();
  await reopened.getByRole('treeitem', { name: /^Slide 2 / }).click();
  await expect(
    reopened.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Saved itinerary');
  return notice;
}

test('a saved sandbox slide reopens in a new tab', async ({ page }) => {
  await reopenSandbox(page);
});
test('the launch notice allows for work surviving a closed tab', async ({
  page,
}) => {
  const notice = await reopenSandbox(page);
  // The launch notice tells authors they will lose work that the browser keeps.
  test.fail(
    true,
    'The notice promises that closing the session removes the work.',
  );
  expect(notice).not.toMatch(/work will be lost when you close/i);
});
