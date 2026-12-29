import type { Page } from '@playwright/test';

// Playwright includes the value passed to fill in the step title even when tracing is off.
export async function enterPassword(
  page: Page,
  site: string,
  password: string,
) {
  await page.locator('#password').evaluate(
    (field, input) => {
      if (
        !(field instanceof HTMLInputElement) ||
        field.type !== 'password' ||
        location.origin !== input.origin ||
        field.form?.method !== 'post' ||
        new URL(field.form.action).origin !== input.origin
      ) {
        throw new Error(
          'Expected a password form on the configured sign-in site.',
        );
      }
      field.value = input.password;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { origin: new URL(site).origin, password },
  );
}
