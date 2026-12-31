import { contrastFailures, contrastSlide } from '../../../test/blockContrast';
import { expect, test } from './support/test';
for (const mode of ['light', 'dark'] as const) {
  test(
    'text and icons on ten block fills in ' + mode,
    async ({ page, openLesson }) => {
      await page.emulateMedia({ colorScheme: mode });
      await openLesson({ text: contrastSlide });
      const root = page.locator('main');
      await expect(
        root.locator('[data-block-surface][data-bgcolor]'),
      ).toHaveCount(20);
      const result = await contrastFailures(root);
      expect(result.count).toBeGreaterThan(100);
      expect(result.failures).toEqual([]);
    },
  );
}
