import { chooseBlockSetting } from './support/properties';
import { editor, openSlide, test } from './support/clearAnimation';
import { expect } from './support/test';

const heading = 'ProjectOverview'.repeat(6);
const tabs = `::::tabs\n:::tabContent{title="Short"}\nFirst\n:::\n\n:::tabContent{title="${heading}"}\nSecond\n:::\n::::`;

test('a long tab shows its full title on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSlide(page, 'Intro\n\n' + tabs + '\n\nOutro');
  const tab = page.getByRole('tab', { name: heading });
  await expect(tab).toBeVisible();
  const bounds = await tab.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    const rect = el.getBoundingClientRect();
    const label = text.getBoundingClientRect();
    return { above: rect.top - label.top, below: label.bottom - rect.bottom };
  });
  expect(bounds.above).toBeLessThanOrEqual(1);
  expect(bounds.below).toBeLessThanOrEqual(1);
});

for (const [label, width, style, action] of [
  ['a selected header', 1366, '', 'Column menu'],
  [
    'a rounded corner',
    1366,
    'border-radius: 10px; border-collapse: separate; border-spacing: 0; overflow: hidden;',
    'Row menu',
  ],
  ['a phone', 390, '', 'Row menu'],
] as const) {
  test(`the table menu is reachable with ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openSlide(
      page,
      `Intro\n\n<table class="rc5-table" style="${style}"><thead><tr><th>Lake</th><th>Depth</th><th>City</th><th>Region</th><th>Country</th></tr></thead><tbody><tr><td>Como</td><td>One</td><td>Town</td><td>Region</td><td>Country</td></tr></tbody></table>\n\nOutro`,
    );
    const root = editor(page).first();
    await root.getByText('Depth', { exact: true }).click();
    if (action === 'Column menu')
      await expect(
        root.getByRole('button', { name: 'split', exact: true }),
      ).toBeVisible();
    const trigger = root.getByTitle(action, { exact: true }).nth(1);
    const hit = await trigger.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return (
        left >= 0 &&
        left + width <= window.innerWidth &&
        el.contains(
          document.elementFromPoint(left + width / 2, top + height / 2),
        )
      );
    });
    expect(hit).toBe(true);
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });
}

test('the colour window leaves the block visible and marks its current swatch', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1831, height: 1100 });
  await openSlide(
    page,
    'Intro\n\n::::accordion\n:::accordionContent{title="Read"}\nExplore\n:::\n::::\n\nOutro',
  );
  const block = page.getByTestId('directive-accordion');
  const open = async () => {
    await block.hover();
    await chooseBlockSetting(page, block, 'Background Color');
  };
  await open();
  const colour = page.getByRole('button', { name: /^Pick #/ }).first();
  await expect(colour).toBeVisible();
  const popup = colour.locator(
    'xpath=ancestor::*[contains(@class,"MuiPopover-paper")][1]',
  );
  const card = await block.boundingBox();
  await expect
    .poll(async () => {
      const bounds = await popup.boundingBox();
      if (!bounds || !card) return false;
      return (
        bounds.x + bounds.width <= card.x ||
        bounds.y + bounds.height <= card.y ||
        bounds.x >= card.x + card.width ||
        bounds.y >= card.y + card.height
      );
    })
    .toBe(true);
  await colour.click();
  await open();
  await expect(colour).toHaveAttribute('aria-pressed', 'true');
  await colour.hover();
  await expect(page.getByRole('tooltip').filter({ hasText: /^#/ })).toHaveCount(
    0,
  );
});

test('the columns menu and dialog use the insertion name', async ({ page }) => {
  await openSlide(
    page,
    '::::gridContainer\n:::grid\nWater\n:::\n::::\n\nOutro',
  );
  const columns = page.getByRole('grid', { name: 'Columns', exact: true });
  await expect(columns).toBeVisible({ timeout: 3000 });
  await expect(
    columns.getByRole('textbox', { name: 'Column 1 content' }),
  ).toHaveText('Water');
  await chooseBlockSetting(page, columns, 'Edit columns');
  await expect(
    page.getByRole('dialog', { name: 'Columns layout' }),
  ).toBeVisible();
});

test('guided step buttons have the same reading labels in the editor', async ({
  page,
}) => {
  await openSlide(
    page,
    '::::steps\n:::stepContent{title="First"}\nWater\n:::\n\n:::stepContent{title="Second"}\nLand\n:::\n::::\n\nOutro',
  );
  await expect(page.getByTestId('reset-step')).toHaveAccessibleName(
    'Start again',
    { timeout: 3000 },
  );
  await expect(page.getByTestId('previous-step')).toHaveAccessibleName(
    'Previous step',
  );
});
