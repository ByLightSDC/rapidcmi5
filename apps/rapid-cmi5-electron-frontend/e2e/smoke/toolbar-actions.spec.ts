import { expect } from '@playwright/test';
import { button, editor, openSlide, test } from './support/clearAnimation';
import { chooseMoreTool, openMoreTools } from '../screens';

test('More returns typing to the editor after formatting and focus to its button on Escape', async ({
  page,
}) => {
  await openSlide(page, 'First\n\nOutro');
  await editor(page).locator('p').first().click();
  await chooseMoreTool(page, 'Strikethrough');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' second');
  await expect(editor(page)).toContainText('First second');
  await openMoreTools(page);
  await page.keyboard.press('Escape');
  await expect(button(page, 'More formatting and Markdown')).toBeFocused();
});

test('the colour tools show their choices and first use asks for a text colour', async ({
  page,
}) => {
  await openSlide(page, 'First word\n\nOutro');
  await editor(page).locator('p').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await chooseMoreTool(page, 'Apply Text Color');
  const pick = button(page, 'Pick #0076ba');
  await expect(pick).toBeVisible();
  await expect(editor(page).locator('span[style*="color"]')).toHaveCount(0);
  await pick.click();
  await expect(editor(page).locator('span[style*="color"]').first()).toHaveCSS(
    'color',
    'rgb(0, 118, 186)',
  );
  await openMoreTools(page);
  await expect(
    button(page, 'Apply Text Color').locator('[aria-hidden=true]:not(svg)'),
  ).toHaveCSS('background-color', 'rgb(0, 118, 186)');
  await expect(
    button(page, 'Text Fx').locator('[aria-hidden=true]:not(svg)'),
  ).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.keyboard.press('Escape');
  await expect(
    button(page, 'Apply Text Background Color')
      .first()
      .locator('[aria-hidden=true]:not(svg)'),
  ).toHaveCount(0);
});

test('the names of focus, source and player actions match their labels', async ({
  page,
}) => {
  await openSlide(page, 'First\n\nOutro');
  await button(page, 'Focus').click();
  await button(page, 'Exit focus').click();
  await openMoreTools(page);
  if (!process.env.BASE_URL)
    await expect(button(page, 'Test in Player')).toHaveText('Test in Player');
  await button(page, 'Edit Markdown').click();
  await button(page, 'Back to editor').click();
  await expect(editor(page)).toBeVisible();
});
