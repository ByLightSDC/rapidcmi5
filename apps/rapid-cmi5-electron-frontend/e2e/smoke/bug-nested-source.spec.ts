import { expect, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';

// The tip body holds a block the editor cannot show, so the body looks empty.
const tip = ':::tip\nBefore\n\n::nope\n\nAfter\n:::';
const slide = ['Intro', tip, 'Outro'].join('\n\n');

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

// The slide is written to the project folder as another tool would, then opened.
async function openSlide(page: Page, text: string) {
  await createFirstCourse(page);
  expect(await readProjectFile(page, slidePath)).not.toBeNull();
  await page.evaluate(async (text) => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['local-project', 'first', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    const file = await folder.getFileHandle('slide-1.md');
    const writer = await file.createWritable();
    await writer.write(text);
    await writer.close();
  }, text);
  expect(await readProjectFile(page, slidePath)).toBe(text);
  await openProject(page);
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 30_000 });
}

async function save(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

// Focuses one field of the tip, then edits the first paragraph, which leaves the field.
async function visitTipField(page: Page, field: string) {
  await openSlide(page, slide);
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
  const box = editor(page).getByRole('textbox', { name: field, exact: true });
  await box.click();
  await expect(box).toBeFocused();
  await editor(page).getByText('Intro', { exact: true }).click();
  await expect(box).not.toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' first');
  await expect(
    editor(page).getByText('Intro first', { exact: true }),
  ).toBeVisible();
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expect(saved).toContain('Intro first');
  return saved;
}

test('leaving the title of a tip keeps a body the editor cannot show', async ({
  page,
}) => {
  const saved = await visitTipField(page, 'Admonition Title');
  expect(saved).toBe(slide.replace('Intro', 'Intro first'));
});

test('leaving the body of a tip keeps a body the editor cannot show', async ({
  page,
}) => {
  const saved = await visitTipField(page, 'Admonition Content');
  // The author loses every paragraph of a tip by clicking into its body and out again.
  test.fail(true, 'Leaving the body writes the tip back empty.');
  expect(saved).toBe(slide.replace('Intro', 'Intro first'));
});
