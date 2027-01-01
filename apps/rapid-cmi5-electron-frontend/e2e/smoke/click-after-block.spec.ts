import { expect } from '@playwright/test';
import { slideText } from './support/replaceText';
import { openCourse, openSlide, richText } from './support/slides';
import { test } from './support/test';

const picture =
  '<img alt="Lake" id="photo" src="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMDAiIGhlaWdodD0iMjAwIi8+" />';

for (const [name, isUndone] of [
  ['a click on a picture', false],
  ['Undo brought the picture back', true],
] as const) {
  test(`letters go to the clicked line after ${name}`, async ({ page }) => {
    const text = `---\ntitle: Trip\n---\n\nIntro\n\n${picture}\n\nOutro`;
    await openCourse(page, ['First text', text, 'Last']);
    await openSlide(page, 2);
    await expect.poll(() => slideText(page)).toBe(text);
    const image = richText(page).getByRole('img', { name: 'Lake' });
    await image.click();
    if (isUndone) {
      await page.keyboard.press('Delete');
      await expect(image).toHaveCount(0);
      await page.keyboard.press('Control+z');
      await expect(image).toBeVisible();
    }

    // The button goes up at once, as with a tap on a touchpad.
    await richText(page).getByText('Outro', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' two');
    await expect.poll(() => slideText(page)).toBe(`${text} two`);
  });
}

for (const [clicked, kept] of [
  ['Omega', 'Alpha'],
  ['Alpha', 'Omega'],
]) {
  test(`Shift and a click on ${clicked} select from the picture`, async ({
    page,
  }) => {
    const text = `First\n\nAlpha\n\n${picture}\n\nOmega\n\nLast`;
    await openCourse(page, ['First text', text, 'Last']);
    await openSlide(page, 2);
    const slide = richText(page);
    await slide.getByRole('img', { name: 'Lake' }).click();
    await slide
      .getByText(clicked, { exact: true })
      .click({ modifiers: ['Shift'] });
    await page.keyboard.press('Delete');
    await expect.poll(() => slideText(page)).not.toContain('Lake');
    const lines = (await slideText(page))?.split('\n\n');
    expect(lines).toEqual(expect.arrayContaining(['First', kept, 'Last']));
    expect(lines).not.toContain(clicked);
  });
}

test('letters are bold after a quick click in bold text after a picture', async ({
  page,
}) => {
  const text = `---\ntitle: Trip\n---\n\n${picture}\n\nA **Strong** word`;
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await richText(page).getByRole('img', { name: 'Lake' }).click();
  await richText(page).getByText('Strong', { exact: true }).click();
  await page.keyboard.type('Q');
  await expect.poll(() => slideText(page)).toContain('Q');
  expect((await slideText(page))?.replace('Q', '')).toBe(text);
});
