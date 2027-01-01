import { createFirstCourse } from './support/project';
import { expect, test } from './support/test';
import {
  openCourse,
  openSlide,
  richText,
  typeAfter,
  save,
} from './support/slides';

test('Undo includes the first letter on a fresh slide', async ({ page }) => {
  await createFirstCourse(page);
  const body = richText(page).locator(':scope > p');
  await body.click();
  await page.keyboard.type('Lake');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(body).toHaveText('');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(body).toHaveText('Lake');
});

test('Undo groups continuous typing and stops at a new line', async ({
  page,
}) => {
  // The browser reports a moved caret a moment after the key.
  const moveTo = async (key: 'Home' | 'End') => {
    await page.keyboard.press(key);
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
  };
  await openCourse(page, ['Start', 'Other']);
  await typeAfter(page, 'Start', ' here');
  await richText(page).getByText('Start here').click();
  await moveTo('Home');
  await page.keyboard.type('Before ');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(richText(page)).toHaveText('Start here');
  await moveTo('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Next');
  const undo = () => page.keyboard.press('ControlOrMeta+z');
  await undo();
  await expect(richText(page)).toHaveText('Start here');
  await expect(richText(page).locator('p')).toHaveCount(2);
  await undo();
  await expect(richText(page).locator('p')).toHaveCount(1);
  await save(page);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(richText(page)).toHaveText('Start');
});

test('a pause, paste and another slide start separate typing steps', async ({
  page,
}) => {
  await openCourse(page, ['Start', 'Other']);
  await typeAfter(page, 'Start', ' now');
  // Lexical separates typing after a second of inactivity.
  await page.waitForTimeout(1100);
  await page.keyboard.type(' again');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText(' pasted'));
  await page.keyboard.press('ControlOrMeta+v');
  const text = richText(page);
  await expect(text).toHaveText('Start now again pasted');
  await page.keyboard.type(' after');
  const undo = () => page.keyboard.press('ControlOrMeta+z');
  await undo();
  await expect(text).toHaveText('Start now again pasted');
  await undo();
  await expect(text).toHaveText('Start now again');
  await undo();
  await expect(text).toHaveText('Start now');
  await save(page);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Other', ' slide');
  await undo();
  await expect(text).toHaveText('Other');
  await undo();
  await expect(text).toHaveText('Other');
  await openSlide(page, 1, 2);
  await expect(text).toHaveText('Start now');
});
