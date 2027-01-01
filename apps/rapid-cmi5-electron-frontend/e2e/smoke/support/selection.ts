import type { Page } from '@playwright/test';

// The browser can deliver the next key before it notifies the editor of a
// selection change. Keep the real page selection and exercise that order.
export async function keyBeforeSelectionChange(page: Page, key: string) {
  await page.evaluate((key) => {
    const pending = new AbortController();
    const options = { capture: true, signal: pending.signal };
    window.addEventListener(
      'selectionchange',
      (event) => event.stopImmediatePropagation(),
      options,
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === key) pending.abort();
      },
      options,
    );
  }, key);
}
