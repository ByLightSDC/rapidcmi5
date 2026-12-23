import { expect, Locator, Page, test } from '@playwright/test';

async function launchSandbox(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

async function bounds(button: Locator) {
  const box = await button.boundingBox();
  if (!box) throw new Error('The button has no box.');
  return box;
}

/** Names the pairs of buttons whose boxes share any area. */
async function overlaps(buttons: Locator[]) {
  const boxes = await Promise.all(buttons.map(bounds));
  return boxes.flatMap((a, first) =>
    boxes.flatMap((b, second) =>
      second > first &&
      a.x < b.x + b.width &&
      b.x < a.x + a.width &&
      a.y < b.y + b.height &&
      b.y < a.y + a.height
        ? [`${first} and ${second}`]
        : [],
    ),
  );
}

for (const touch of [false, true]) {
  test.describe(touch ? 'with touch' : 'with a mouse', () => {
    test.use({ hasTouch: touch, isMobile: touch });

    test('the course actions stay apart at narrow drawer widths', async ({
      page,
    }) => {
      await launchSandbox(page);
      expect(
        await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
      ).toBe(touch);
      const actions = [
        'create new course',
        'create new lesson',
        'publish course',
        'course options',
      ].map((name) => page.getByRole('button', { name, exact: true }));
      const drawer = actions[0].locator(
        'xpath=ancestor::*[contains(@class, "MuiGrid2-container")]',
      );

      // The drawer takes a share of the window, so these window widths leave
      // the actions 338 pixels and the 345 pixels of the usual window.
      for (const [width, room] of [
        [1412, 338],
        [1440, 345],
      ]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect
          .poll(async () => Math.floor((await bounds(drawer)).width))
          .toBe(room);
        expect(await overlaps(actions)).toEqual([]);
        for (const action of actions) {
          const { x, width, height } = await bounds(action);
          const row = await bounds(drawer);
          expect(x + width).toBeLessThanOrEqual(row.x + row.width + 0.5);
          if (touch) {
            expect(width).toBeGreaterThanOrEqual(44);
            expect(height).toBeGreaterThanOrEqual(44);
          }
        }
      }

      // The usual window keeps the actions on one line for a mouse.
      const [first, second] = await Promise.all(
        actions.slice(0, 2).map(bounds),
      );
      if (!touch) expect(second.y).toBeLessThan(first.y + first.height);
    });
  });
}
