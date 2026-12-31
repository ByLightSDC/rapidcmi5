import { expect, test } from './support/test';

test('reading settings keep one visual and one accessible formula', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    labs: [],
    isSetUp: false,
    text: 'Speed $v=d/t$.\n\n$$\nv = \\frac{10}{5} = 2\n$$',
  });
  const formulas = page.getByRole('main').locator('.katex');
  await expect(formulas).toHaveCount(2);
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Large' }).click();
  await page.keyboard.press('Escape');
  for (const media of ['screen', 'print'] as const) {
    await page.emulateMedia({ media });
    await expect(formulas.locator('math mfrac > mn')).toHaveText(['10', '5']);
    await expect(formulas.locator('.katex-html[aria-hidden=true]')).toHaveCount(
      2,
    );
    for (const math of await formulas.all()) {
      await expect(math.locator('.katex-mathml')).toHaveCSS(
        'position',
        'absolute',
      );
      await expect(math.locator('.katex-mathml')).toHaveCSS('width', '1px');
      await expect(math.locator('.katex-html')).toBeVisible();
    }
    await expect(formulas.locator('.frac-line')).toBeVisible();
  }
});
