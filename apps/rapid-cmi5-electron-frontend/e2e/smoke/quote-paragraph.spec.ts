import { chooseInsert } from '../screens';
import { expect, test, type Page } from './support/test';
import { readProjectFile } from './support/project';
import {
  openCourse,
  openSlide,
  richText,
  save,
  slidePath,
} from './support/slides';

test('a new quote keeps bold text in the same sentence when saved', async ({
  page,
}) => {
  await openCourse(page, ['Intro']);
  await richText(page).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await chooseInsert(page, 'Block quote');
  await expect(richText(page).locator('blockquote')).toBeVisible();
  await page.keyboard.type('We are ');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('never');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type(' done');
  await save(page);
  expect(await readProjectFile(page, slidePath(1))).toContain(
    '> We are **never** done',
  );
});

const chooseType = async (page: Page, name: string) => {
  await page.getByRole('combobox', { name: 'Block type' }).click();
  await page.getByRole('option', { name, exact: true }).click();
};

test('Paragraph takes the quote away', async ({ page }) => {
  await openCourse(page, ['Intro']);
  await richText(page).getByText('Intro').click();
  await chooseType(page, 'Quote');
  await expect(richText(page).locator('blockquote')).toBeVisible();
  await richText(page).getByText('Intro').click();
  await chooseType(page, 'Paragraph');
  await expect(richText(page).locator('blockquote')).toHaveCount(0);
});

test('Heading takes just the chosen line out of a Markdown quote', async ({
  page,
}) => {
  await openCourse(page, ['Start', '> First\n>\n> Middle\n>\n> Last']);
  await openSlide(page, 2, 2);
  const text = richText(page);
  await text.getByText('Middle').click();
  await chooseType(page, 'Heading 2');
  await expect(text.locator('blockquote')).toHaveText(['First', 'Last']);
  await expect(text.getByRole('heading', { level: 2 })).toHaveText('Middle');
});

test('typing goes on after Quote', async ({ page }) => {
  await openCourse(page, ['Intro']);
  await richText(page).getByText('Intro').click();
  await page.keyboard.press('End');
  await chooseType(page, 'Quote');
  await expect(richText(page)).toBeFocused();
  await page.keyboard.type(' more');
  await expect(richText(page)).toContainText('Intro more');
});

test('Enter leaves a quote only on its empty last line', async ({ page }) => {
  await openCourse(page, ['Start', '> Intro']);
  await openSlide(page, 2, 2);
  const text = richText(page);
  await text.getByText('Intro').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('More');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Outside');
  await expect(text.locator('blockquote p')).toHaveText(['Intro', 'More']);
  await expect(text.locator('blockquote + p')).toHaveText('Outside');
});
