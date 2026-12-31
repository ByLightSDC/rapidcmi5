import { lessonPreview } from '../screens';
import { expect, test } from './support/test';
import { openBlock } from './support/quiz';
import { richText } from './support/slides';

test('a fraction has one visible calculation and accessible math', async ({
  page,
}) => {
  await openBlock(
    page,
    'Speed $v=d/t$ and area $m^2$.\n\n$$\nv = \\frac{10}{5} = 2\n$$',
  );
  for (const mode of ['editor', 'preview', 'print']) {
    if (mode === 'preview')
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
    if (mode === 'print') await page.emulateMedia({ media: 'print' });
    const slide = mode === 'editor' ? richText(page) : lessonPreview(page);
    const math = slide.locator('.katex');
    await expect(math).toHaveCount(3);
    await expect(math.locator('.katex-html[aria-hidden=true]')).toHaveCount(3);
    await expect(math.locator('math mfrac > mn')).toHaveText(['10', '5']);
    await expect(math.locator('math msup')).toHaveText('m2');
    for (const formula of await math.all()) {
      await expect(formula.locator('.katex-html')).toBeVisible();
      await expect(formula.locator('.katex-mathml')).toHaveCSS(
        'position',
        'absolute',
      );
      await expect(formula.locator('.katex-mathml')).toHaveCSS('width', '1px');
    }
    await expect(math.locator('.frac-line')).toBeVisible();
  }
});
