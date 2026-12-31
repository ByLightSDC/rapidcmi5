import { expect, Page } from '@playwright/test';
import { chooseMoreTool } from '../screens';
import { slideText } from './support/replaceText';
import { openCourse, openSlide, richText } from './support/slides';
import { test } from './support/test';

const header = '---\ntitle: Trip\n---\n\n';
const plain = 'Intro\n\nOutro';
const expectSlide = (page: Page, text: string) =>
  expect.poll(() => slideText(page)).toBe(text);

async function open(page: Page, text: string) {
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await expectSlide(page, text);
}

/** Puts another text in the text view and goes back to the slide. */
async function replaceInSource(page: Page, text: string) {
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-sourceView .cm-content');
  await source.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(text);
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expectSlide(page, text);
  await clickOutro(page);
}

const clickOutro = (page: Page) =>
  richText(page).getByText('Outro', { exact: true }).click();

test('Undo and Redo take the header with the text that brought it', async ({
  page,
}) => {
  await open(page, plain);
  await replaceInSource(page, header + plain);
  await page.keyboard.press('Control+z');
  await expectSlide(page, plain);
  await page.keyboard.press('Control+Shift+z');
  await expectSlide(page, header + plain);
});

test('Undo and Redo follow a text that has no header any more', async ({
  page,
}) => {
  await open(page, header + plain);
  await replaceInSource(page, 'Fresh\n\nOutro');
  await page.keyboard.press('Control+z');
  await expectSlide(page, header + plain);
  await page.keyboard.press('Control+Shift+z');
  await expectSlide(page, 'Fresh\n\nOutro');
});

test('Undo of the first animation leaves no header behind', async ({
  page,
}) => {
  await open(page, plain);
  await richText(page)
    .getByText('Intro', { exact: true })
    .click({ clickCount: 3 });
  await chooseMoreTool(page, 'Animation Library');
  await page
    .getByRole('button', { name: 'Add Animation', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Close Animation Library', exact: true })
    .click();
  await expect.poll(() => slideText(page)).toContain('animations:');
  await clickOutro(page);
  await expect(async () => {
    await page.keyboard.press('Control+z');
    expect(await slideText(page)).toBe(plain);
  }).toPass({ timeout: 15_000 });
});
