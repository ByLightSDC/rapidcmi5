import { expect, Page, test } from '@playwright/test';
import { createFirstCourse, readProjectFile } from './support/project';

const slidePath = 'first/introduction/slide-1.md';
const avatarPath = 'first/introduction/Assets/Images/face.png';
const oldAvatar = './old.png';
const newAvatar = './Assets/Images/face.png';
const marker = ' end';
// The body's label counts the paragraph before the quote too.
const body = /^Quote \d, content$/;

// A one pixel PNG stands in for the author's photo.
const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function quoteSlide(lead: boolean, avatar: string, outro: string) {
  return [
    'Intro paragraph',
    '',
    '::::quotes{preset="1"}',
    ...(lead ? ['Lead text', ''] : []),
    `:::quoteContent{author="Ada" avatar="${avatar}"}`,
    'Body text',
    ':::',
    '::::',
    '',
    outro,
  ].join('\n');
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

function outro(page: Page) {
  return editor(page).getByText('Outro paragraph', { exact: true });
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

// Opens a saved slide holding one quote whose avatar is the old image.
async function openQuote(page: Page, lead: boolean) {
  const source = quoteSlide(lead, oldAvatar, 'Outro paragraph');
  await createFirstCourse(page);
  await button(page, 'Edit Markdown').click();
  const code = page.locator('.cm-content').first();
  await code.fill(source);
  await expect(code.locator('.cm-line')).toHaveText(source.split('\n'));
  await button(page, 'Edit Rich Text').click();
  await expect(page.getByRole('textbox', { name: 'Author Name' })).toHaveText(
    'Ada',
  );
  await save(page);
  expect(await readProjectFile(page, slidePath)).toBe(source);
}

// Picks a new photo in the quote settings and waits until the editor shows it.
async function pickAvatar(page: Page) {
  const headshot = editor(page).getByAltText('Author Headshot');
  const picked = headshot.and(page.locator('[src^="blob:"]'));
  await expect(picked).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit Quotes Layout' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'face.png',
    mimeType: 'image/png',
    buffer: photo,
  });
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(picked).toBeVisible();
  expect(await readProjectFile(page, avatarPath)).not.toBeNull();
}

// Focuses a field of the quote and leaves it for the slide's last paragraph.
async function blurField(page: Page, name: string | RegExp) {
  await page.getByRole('textbox', { name }).click();
  await outro(page).click();
}

// Types after the last paragraph and saves, so the file shows that the save ran.
async function saveWithMarker(page: Page) {
  await outro(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(marker);
  await expect(editor(page)).toContainText('Outro paragraph' + marker);
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expect(saved).toContain('Outro paragraph' + marker);
  expect(saved).toContain('Body text');
  return saved;
}

test('a new quote photo is saved after leaving the body and then the author', async ({
  page,
}) => {
  await openQuote(page, false);
  await pickAvatar(page);
  await blurField(page, body);
  await blurField(page, 'Author Name');
  const saved = await saveWithMarker(page);
  expect(saved).toBe(quoteSlide(false, newAvatar, 'Outro paragraph' + marker));
});

test('a new quote photo is saved after leaving only the body', async ({
  page,
}) => {
  await openQuote(page, false);
  await pickAvatar(page);
  await blurField(page, body);
  const saved = await saveWithMarker(page);
  // Leaving the quote body puts the previous photo back in the slide, so the author loses the new one on save.
  test.fail(true, 'Leaving the quote body saves the previous photo.');
  expect(saved).toBe(quoteSlide(false, newAvatar, 'Outro paragraph' + marker));
});

test('a new quote photo is saved when text comes before the quote', async ({
  page,
}) => {
  await openQuote(page, true);
  await pickAvatar(page);
  await blurField(page, body);
  await blurField(page, 'Author Name');
  const saved = await saveWithMarker(page);
  // With a paragraph before the quote the new photo never reaches the quote, so the author loses it on save.
  test.fail(true, 'A paragraph before the quote receives the new photo.');
  expect(saved).toBe(quoteSlide(true, newAvatar, 'Outro paragraph' + marker));
});
