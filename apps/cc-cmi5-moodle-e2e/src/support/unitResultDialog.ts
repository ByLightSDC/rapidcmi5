import type { FrameLocator, Page } from '@playwright/test';

// A resumed lesson may already have earned its result. Only handle a dialog when it appears.
export async function reviewUnitResults(page: Page, player: FrameLocator) {
  const result = player.getByRole('dialog', {
    name: /^Lesson (passed|complete)$/,
  });
  await page.addLocatorHandler(result, async (dialog) => {
    await dialog.getByRole('button', { name: 'Keep reviewing' }).click();
  });
}
