import { expect, Page } from '@playwright/test';
import {
  button,
  editor,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

const paragraphs = ['Intro', 'Middle', 'Outro'];
/** An empty callout, as the slide saves it. */
const warning = /^:::warning\{title="Warning" collapse="closed"\}\s*:::$/;

const library = (page: Page) => page.locator('#block-library');
const search = (page: Page) =>
  library(page).getByRole('combobox', { name: 'Search blocks' });
const readSlide = (page: Page) => readProjectFile(page, slidePath);

/** Reads what the slide holds between the paragraphs around the cursor. */
async function readBetween(page: Page) {
  const text = (await readSlide(page)) ?? '';
  expect(text).toMatch(/^Intro\n\nMiddle[\s\S]*Outro\s*$/);
  return text.slice('Intro\n\nMiddle'.length, text.lastIndexOf('Outro')).trim();
}

async function putCursorAfter(page: Page, text: string) {
  await editor(page).getByText(text, { exact: true }).first().click();
  await page.keyboard.press('End');
}

async function openLibrary(page: Page) {
  if (await library(page).isVisible())
    await button(page, 'Close Block Library').click();
  await button(page, 'Block Library').click();
  await expect(search(page)).toBeFocused();
}

/** The ways to choose a block, each after the cursor is in the slide. */
const ways: Record<string, (page: Page, name: string) => Promise<void>> = {
  'the keyboard': async (page, name) => {
    await openLibrary(page);
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
  },
  'a search and a click': async (page, name) => {
    await openLibrary(page);
    await page.keyboard.type(name);
    await library(page).getByRole('option', { name }).first().click();
  },
};

for (const [way, choose] of Object.entries(ways)) {
  for (const [name, block] of [
    ['Warning', warning],
    ['Divider', /^\*\*\*$/],
  ] as const) {
    test(`${way} inserts a block at the cursor: ${name}`, async ({ page }) => {
      await openSlide(page, paragraphs.join('\n\n'));
      await putCursorAfter(page, 'Middle');
      await choose(page, name);
      await save(page);
      expect(await readBetween(page)).toMatch(block);
    });
  }

  test(`${way} inserts a block inside the tab that holds the cursor`, async ({
    page,
  }) => {
    await openSlide(
      page,
      '::::tabs\n:::tabContent{title="One"}\nInside\n:::\n::::\n\nOutro',
    );
    await putCursorAfter(page, 'Inside');
    await choose(page, 'Warning');
    await save(page);
    expect(await readSlide(page)).toMatch(
      /Inside\s+:::warning\{[^}]*\}\s*:::\s*:{4,}\s*:{5,}\s*Outro/,
    );
  });
}

async function upload(page: Page, name: string, mimeType: string) {
  const form = page.getByRole('dialog');
  await form
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name, mimeType, buffer: Buffer.from('<svg/>') });
  await form.getByRole('button', { name: 'insert' }).click();
}

const forms: [
  name: string,
  fill: (page: Page) => Promise<void>,
  block: RegExp,
][] = [
  [
    'Attributed quote',
    (page) => page.getByRole('button', { name: 'Apply' }).click(),
    /^::::quotes\{[\s\S]*\n::::$/,
  ],
  [
    'Image',
    (page) => upload(page, 'a.svg', 'image/svg+xml'),
    /^<img [^>]*a\.svg"[^>]*>$/,
  ],
  [
    'Audio',
    (page) => upload(page, 'a.mp3', 'audio/mpeg'),
    /^<audio [^>]*a\.mp3"/,
  ],
];
for (const [name, fill, block] of forms) {
  test(`a block with a form is inserted at the cursor: ${name}`, async ({
    page,
  }) => {
    await openSlide(page, paragraphs.join('\n\n'));
    await putCursorAfter(page, 'Middle');
    await ways['the keyboard'](page, name);
    await fill(page);
    await expect(page.getByRole('dialog')).toBeHidden();
    await save(page);
    expect(await readBetween(page)).toMatch(block);
  });
}

test('Escape clears the search, then goes back to the cursor', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await putCursorAfter(page, 'Middle');
  await openLibrary(page);
  await page.keyboard.type('tab');
  await page.keyboard.press('Escape');
  await expect(search(page)).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(library(page)).toBeHidden();
  await page.keyboard.type(' again');
  await save(page);
  expect(await readSlide(page)).toBe('Intro\n\nMiddle again\n\nOutro');
});

test('the search takes the focus after the theme is switched', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await page.getByRole('button', { name: /^Use (dark|light) theme$/ }).click();
  await putCursorAfter(page, 'Middle');
  await openLibrary(page);
});

test('the search takes the focus of a library that hides by itself', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await button(page, 'Block Library').click();
  await button(page, 'Enable auto-hide').click();
  await putCursorAfter(page, 'Middle');
  await expect(library(page)).toBeHidden();
  await button(page, 'Block Library').click();
  await expect(search(page)).toBeFocused();
});
