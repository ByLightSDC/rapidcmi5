import { expect, type Locator, type Page } from './test';

export async function chooseBlockSetting(
  page: Page,
  block: Locator | Page,
  name: string,
) {
  const direct = block.getByRole('button', { name, exact: true });
  const menu = block.locator(
    '[data-rc-block-actions][aria-label$=" settings"]',
  );
  if (await menu.count()) {
    await menu.click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  } else await direct.click();
}

/** A nested block has its own dialog. The main editor has a pane or a tray. */
export async function chooseBlockWidth(
  page: Page,
  block: Locator | Page,
  width: 'S' | 'M' | 'Cancel',
) {
  await chooseBlockSetting(page, block, 'Block properties');
  const panel = page
    .getByRole('dialog', { name: /^(Block Appearance|Properties)$/ })
    .or(page.getByRole('complementary', { name: 'Properties' }));
  await expect(panel).toBeVisible();
  const close = panel.getByRole('button', { name: 'Close properties' });
  const inPane = await close.isVisible();
  if (width !== 'Cancel' || !inPane)
    await panel.getByRole('button', { name: width, exact: true }).click();
  if (inPane) await close.click();
  else if (width !== 'Cancel')
    await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toBeHidden();
}
