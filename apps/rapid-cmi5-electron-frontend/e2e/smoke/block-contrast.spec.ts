import {
  contrastFailures,
  contrastSlide,
} from '../../../../test/blockContrast';
import { expect } from '@playwright/test';
import { editor, openSlide, test } from './support/clearAnimation';
for (const mode of ['light', 'dark']) {
  test('text and icons on ten block fills in ' + mode, async ({ page }) => {
    await openSlide(page, contrastSlide);
    if (mode === 'dark')
      await page.getByRole('button', { name: 'Use dark theme' }).click();
    const root = editor(page).first();
    await expect(
      root.locator('[data-block-surface][data-bgcolor]'),
    ).toHaveCount(20);
    const result = await contrastFailures(root);
    expect(result.count).toBeGreaterThan(100);
    expect(result.failures).toEqual([]);
  });
}
