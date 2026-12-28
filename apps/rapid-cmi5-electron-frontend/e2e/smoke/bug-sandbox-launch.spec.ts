import { expect, Page, test } from '@playwright/test';
import { openTutorial, recentProjects, tutorialButton } from '../screens';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(tutorialButton(page)).toBeVisible();
});

async function launchSandbox(page: Page) {
  await openTutorial(page);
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

test('the start screen says that the tutorial is kept in this browser', async ({
  page,
}) => {
  await expect(recentProjects(page)).toContainText('Kept only in this browser');
  await expect(
    page.getByText(/work will be lost when you close/i),
  ).toBeHidden();
});
