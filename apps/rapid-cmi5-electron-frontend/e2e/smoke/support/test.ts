// Every smoke spec takes `test` from here, so that an uncaught error in a page
// fails its test at once. Without this the dev server's error window covers the
// page, and the test fails much later at a click that says nothing about why.
import { BrowserContext, test as base } from '@playwright/test';

export * from '@playwright/test';

/**
 * Fails the running test when a page of the context has an uncaught error or
 * an unhandled rejection, unless its text holds one of the expected parts. A
 * spec needs this only for a context that it creates itself.
 */
export function failOnPageError(
  context: BrowserContext,
  expected: string[] = [],
) {
  context.on('weberror', (report) => {
    const error = report.error();
    // A rejection with a value that is not an error has no name.
    const text = [error.name, error.message].filter(Boolean).join(': ');
    if (expected.some((part) => text.includes(part))) return;
    const detail = error.stack?.includes(error.message)
      ? error.stack
      : `${text}\n${error.stack}`;
    // A throw in a listener stops the running test with this message.
    throw new Error(`Page error at ${report.page()?.url()}\n${detail}`);
  });
}

export const test = base.extend<{
  /** Parts of the texts of the page errors that a spec provokes on purpose. */
  expectedPageErrors: string[];
}>({
  expectedPageErrors: [[], { option: true }],
  context: async ({ context, expectedPageErrors }, provide) => {
    failOnPageError(context, expectedPageErrors);
    await provide(context);
  },
});
