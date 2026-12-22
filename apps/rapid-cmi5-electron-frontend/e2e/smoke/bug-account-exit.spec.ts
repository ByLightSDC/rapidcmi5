import { test, expect, Page } from '@playwright/test';

// A fresh browser context starts from an empty sandbox. The page clock only
// moves by hand once the sandbox is open, so Clear Data is confirmed 800 ms
// after the first edit, while the editor's one second delay still holds it.

const typed = 'Typed before clearing data';
const typedLater = ' and before cancelling';

function saveButton(page: Page) {
  return page.getByRole('button', { name: 'Save Files', exact: true });
}

function slideEditor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function launchSandbox(page: Page) {
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  await expect(page.getByRole('tree', { name: 'directory tree' })).toBeVisible({
    timeout: 60_000,
  });
  // The save button replaces its spinner once Git has loaded the project.
  await expect(saveButton(page)).toBeVisible({ timeout: 60_000 });
}

/** Types at the end of the open slide, as an author does. */
async function typeOnSlide(page: Page, text: string) {
  await slideEditor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(text);
}

/** Opens Clear Data from the settings menu and answers its question. */
async function clearData(page: Page, answer: 'Cancel' | 'Clear Data') {
  await page.getByRole('button', { name: 'User Settings' }).click();
  // Menus and dialogs open and close with animations that run on timers.
  await page.clock.runFor(400);
  await page.getByRole('menuitem', { name: 'Clear Data' }).click();
  await page.clock.runFor(400);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('This action will reset all app data');
  await dialog.getByRole('button', { name: answer, exact: true }).click();
  await page.clock.runFor(400);
  await expect(dialog).toBeHidden();
}

test('Clear Data keeps an edit that is not saved yet', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await launchSandbox(page);
  // The clock starts a minute ahead, so that it is never in the past.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await expect(saveButton(page)).toBeDisabled();
  await typeOnSlide(page, typed);
  await expect(slideEditor(page)).toContainText(typed);

  await clearData(page, 'Clear Data');
  await expect(slideEditor(page)).toContainText(typed);
  // Nothing has been typed since, so only the pending edit can turn Save on.
  await page.clock.runFor(1_500);
  await expect(saveButton(page)).toBeEnabled();

  await typeOnSlide(page, typedLater);
  await expect(slideEditor(page)).toContainText(typed + typedLater);
  await clearData(page, 'Cancel');
  await expect(slideEditor(page)).toContainText(typed + typedLater);

  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Save Course?' }),
  ).toBeVisible();
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.clock.runFor(400);
  await expect(dialog).toBeHidden();

  // The reloaded page loads at its own pace.
  await page.clock.resume();
  await page.reload();
  await launchSandbox(page);
  await expect(slideEditor(page)).toContainText(typed + typedLater);
});
