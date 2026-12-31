import path from 'node:path';
import { expect, Locator, Page, test } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

const storybookDir = path.resolve(
  workspaceRoot,
  process.env.STORYBOOK_DIR ?? 'dist/storybook/rapid-cmi5-electron-frontend',
);
const origin = 'http://storybook.test';

// A phone, or a desktop window at 400 percent zoom.
test.use({ viewport: { width: 320, height: 568 } });

async function openStory(page: Page, story: string) {
  // The browser reads the build from disk, so nothing has to serve it.
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      path: path.join(storybookDir, new URL(route.request().url()).pathname),
    }),
  );
  await page.goto(
    `${origin}/iframe.html?id=shell-workspace-frame--${story}&viewMode=story`,
  );
  await expect(page.getByRole('banner')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** What a press in the middle of the control would reach instead of it. */
function coverOf(control: Locator) {
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );
    return top !== null && element.contains(top)
      ? 'nothing'
      : `${top?.outerHTML.slice(0, 200)}`;
  });
}

test.describe('with a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const story of [
    'long-name-with-failed-save',
    'read-only',
    'nav-disabled',
  ]) {
    test(`every header control of ${story} fits whole`, async ({ page }) => {
      await openStory(page, story);
      const buttons = page.getByRole('banner').getByRole('button');
      expect(await buttons.count()).toBeGreaterThan(2);
      for (const button of await buttons.all()) {
        const box = await button.boundingBox();
        const name = await button.getAttribute('aria-label');
        expect(box?.x, `${name}, left edge`).toBeGreaterThanOrEqual(0);
        expect(
          (box?.x ?? 0) + (box?.width ?? 0),
          `${name}, right edge`,
        ).toBeLessThanOrEqual(320);
        expect(box?.width, `${name}, width`).toBeGreaterThanOrEqual(44);
        expect(box?.height, `${name}, height`).toBeGreaterThanOrEqual(44);
      }
    });
  }
});

test.describe('focus that enters the editor from the raised panel', () => {
  test.beforeEach(async ({ page }) => {
    await openStory(page, 'web-folder-project');
    await page.getByRole('button', { name: /^Course menu, / }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Project Files' }).click();
    await expect(
      page.getByRole('heading', { name: 'Project Files' }),
    ).toBeVisible();
    // The menu leaves the accessibility tree before it has left the screen.
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
  });

  test('is not covered after Tab', async ({ page }) => {
    await page.getByRole('button', { name: 'First item of files' }).focus();
    await page.keyboard.press('Tab');
    const control = page.getByRole('button', {
      name: 'A control in the editor',
    });
    await expect(control).toBeFocused();
    expect(await coverOf(control)).toBe('nothing');
  });

  test('is not covered after Skip to editor', async ({ page }) => {
    await page.getByRole('link', { name: 'Skip to editor' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Editor' })).toBeFocused();
    expect(
      await coverOf(
        page.getByRole('button', { name: 'A control in the editor' }),
      ),
    ).toBe('nothing');
  });
});
