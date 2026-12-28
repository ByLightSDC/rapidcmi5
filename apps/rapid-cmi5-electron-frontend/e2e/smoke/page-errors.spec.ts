import { Page } from '@playwright/test';
import { test } from './support/test';

// These cases check the shared smoke support. Each one raises an error in a
// page of its own, and nothing else in it can fail.
async function showButton(page: Page) {
  await page.setContent(
    `<button onclick="throw new Error('Raised on purpose.')">Raise</button>`,
  );
}

async function raiseError(page: Page) {
  const raised = page.waitForEvent('pageerror');
  await page.getByRole('button').click();
  await raised;
}

test('an error in a page fails its test', async ({ page }) => {
  await showButton(page);
  // The failure is what this case checks, so a pass turns the run red.
  test.fail(true, 'The error in the page must fail this case.');
  await raiseError(page);
});

test.describe('with the text of the error named', () => {
  test.use({ expectedPageErrors: ['Raised on purpose.'] });

  test('the test goes on', async ({ page }) => {
    await showButton(page);
    await raiseError(page);
  });
});
