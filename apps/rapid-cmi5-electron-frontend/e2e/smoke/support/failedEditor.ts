import { expect, Page } from '@playwright/test';

/** What the page reports while rich text fails to open. */
export const failedEditorError = 'Toolbar button unavailable';

/**
 * Opens rich text while the page cannot make a button, so that the editor
 * fails to load. A notice that opens in that time would take the page down, so
 * the notices have to be closed before.
 */
export async function failRichText(page: Page) {
  // Fail toolbar construction through React's render retries, then restore the DOM immediately.
  await page.evaluate((message) => {
    const create = document.createElement;
    delete document.documentElement.dataset.mountFailed;
    Object.defineProperty(document, 'createElement', {
      configurable: true,
      value(tag: string, options?: ElementCreationOptions) {
        if (tag === 'button') {
          document.documentElement.dataset.mountFailed = 'true';
          throw new Error(message);
        }
        return Reflect.apply(create, document, [tag, options]);
      },
    });
  }, failedEditorError);
  try {
    await page
      .getByRole('button', { name: 'Back to editor', exact: true })
      .click();
    await expect(page.getByText('Editor failed to load')).toBeVisible();
  } finally {
    await page.evaluate(() =>
      Reflect.deleteProperty(document, 'createElement'),
    );
  }
  await expect(page.locator('html')).toHaveAttribute(
    'data-mount-failed',
    'true',
  );
  // The dev server covers the page with its own report of the failure.
  await page.addStyleTag({
    content: '#webpack-dev-server-client-overlay { display: none; }',
  });
}
