import { enterPassword } from '../support/signIn';
import { expect, type FrameLocator, type Page } from '@playwright/test';
import { moodleEnv } from './env';

const LAUNCH_LINK = 'a[href*="/mod/cmi5/launch.php"]';

/** Logs in via Moodle's standard `/login/index.php` form. */
export async function login(page: Page): Promise<void> {
  await page.goto('/login/index.php');
  await page.waitForLoadState('domcontentloaded');

  // Stock Moodle login form field ids.
  await page.locator('#username').fill(moodleEnv.botUser);
  await enterPassword(page, moodleEnv.baseUrl, moodleEnv.botPass);
  await page.locator('#loginbtn').click({ timeout: 15000 });

  await page.waitForLoadState('domcontentloaded');

  // If login failed Moodle re-renders the form with an error banner.
  const loginError = page.locator('#loginerrormessage');
  if (await loginError.isVisible())
    throw new Error(
      'Moodle login failed. Check MOODLE_BOT_USER and MOODLE_BOT_PASS.',
    );

  await expect(page.getByRole('button', { name: 'User menu' })).toBeVisible({
    timeout: 15_000,
  });
}

/** Navigates to the cmi5 activity page (`mod/cmi5/view.php?id=`). */
export async function gotoActivity(page: Page): Promise<void> {
  await page.goto(
    `/mod/cmi5/view.php?id=${encodeURIComponent(moodleEnv.activityId)}`,
  );
  await page.waitForLoadState('domcontentloaded');

  await expect(page.locator(LAUNCH_LINK).first()).toBeVisible({
    timeout: 15_000,
  });
}
export async function launchAu(
  page: Page,
  auName: string,
): Promise<FrameLocator> {
  const row = page
    .getByRole('row')
    .filter({ has: page.getByText(auName, { exact: true }) });
  const link = row.locator(LAUNCH_LINK).first();
  await expect(link).toBeVisible({ timeout: 15000 });
  await link.click();
  const frame = page.locator('iframe:visible');
  await expect(
    frame,
    'No player frame found. In the Moodle activity settings, change the launch method from New window to Embedded (iframe).',
  ).toBeVisible({ timeout: 15000 });
  return frame.contentFrame();
}
