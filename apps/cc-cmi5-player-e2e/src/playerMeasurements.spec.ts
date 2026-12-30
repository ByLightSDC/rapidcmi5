import { openConsole } from './support/consoleWindow';
import { expect, test } from './support/test';

for (const width of [1440, 1024, 390]) {
  test.describe(`Player at ${width} pixels`, () => {
    const touch = width === 390;
    test.use({ viewport: { width, height: 940 }, hasTouch: touch });

    if (!touch) {
      test('the first slide and machine rows keep their compact layout', async ({
        page,
        openLesson,
      }) => {
        await openLesson();
        const button = page.getByTestId('scenario-console-button').first();
        await expect(button).toBeVisible();
        const machine = page
          .getByRole('listitem')
          .filter({ has: button })
          .first();
        const first = page.getByTestId('player-slide-tab-0');
        await expect.soft(first).not.toHaveCSS('box-shadow', 'none');
        await expect
          .soft(first.locator('span').first())
          .toHaveCSS('font-weight', '500');
        expect.soft((await first.boundingBox())?.y).toBeCloseTo(193, 0);
        expect
          .soft((await machine.boundingBox())?.height)
          .toBeLessThanOrEqual(44);
      });
    }

    test('header and lab icons keep full size targets', async ({
      page,
      openLesson,
    }) => {
      await openLesson();
      const button = page.getByTestId('scenario-console-button').first();
      await expect(button).toBeVisible();
      const menu = page.getByRole('banner').getByRole('button').first();
      await expect.soft(menu.locator('svg')).toHaveCSS('width', '18px');
      for (const control of [
        button,
        menu,
        page.getByRole('button', { name: 'Show Clock' }),
      ]) {
        const bounds = await control.boundingBox();
        expect
          .soft(Math.min(bounds?.height ?? 0, bounds?.width ?? 0))
          .toBeGreaterThanOrEqual(touch ? 44 : 40);
      }
    });
  });
}

test('reading, student and floating window controls use the player icons', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  const banner = page.getByRole('banner');
  const reading = banner.getByRole('button', { name: 'Reading settings' });
  await expect(reading).toBeVisible();
  await expect(reading).toHaveText('Aa');
  const student = banner.getByRole('button', { name: 'Student Information' });
  await expect(student.locator('circle')).toHaveCount(2);
  const dock = await openConsole(page, 'Workstation');
  const float = dock.getByRole('button', { name: 'Float console' });
  await expect(float).toBeVisible();
  await expect(float.locator('svg')).toHaveClass(/lucide-float-console/);
  await expect(reading.getByText('Aa')).toHaveCSS('font-size', '18px');
  await expect(reading.getByText('Aa')).toHaveCSS('font-weight', '600');
});
