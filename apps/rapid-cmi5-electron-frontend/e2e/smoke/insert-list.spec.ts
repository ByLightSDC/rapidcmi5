import { chooseInsert } from '../screens';
import { expect, Page } from '@playwright/test';
import {
  button,
  editor,
  openSlide,
  save,
  slidePath,
  startEmptyParagraph,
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
  await chooseInsert(page, 'Block Library');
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
  await form
    .getByRole('button', {
      name: mimeType.startsWith('audio/') ? 'Insert audio' : 'Insert image',
    })
    .click();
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
  await chooseInsert(page, 'Block Library');
  await button(page, 'Enable auto-hide').click();
  await putCursorAfter(page, 'Middle');
  await expect(library(page)).toBeHidden();
  await chooseInsert(page, 'Block Library');
  await expect(search(page)).toBeFocused();
});

test('the compact Insert search keeps the cursor through a media dialog', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await putCursorAfter(page, 'Middle');
  await button(page, 'Insert').click();
  const field = page.getByRole('combobox', { name: 'Search blocks' });
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('outline-style', 'none');
  await expect(field.locator('..')).toHaveCSS('outline-style', 'solid');
  await page.keyboard.type('Image');
  await page.keyboard.press('Enter');
  await upload(page, 'place.svg', 'image/svg+xml');
  await expect(page.getByRole('dialog')).toBeHidden();
  await save(page);
  expect(await readBetween(page)).toMatch(/^<img [^>]*place\.svg"[^>]*>$/);
});

test('slash opens Insert only on an empty paragraph and Escape retains the slash', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await startEmptyParagraph(page, 1);
  await page.keyboard.press('/');
  const searchBox = page.getByRole('combobox', { name: 'Search blocks' });
  await expect(searchBox).toBeFocused();
  await page.keyboard.type('Tab');
  await page.keyboard.press('Escape');
  await expect(searchBox).toBeHidden();
  await page.keyboard.type('one/two');
  await save(page);
  expect(await readBetween(page)).toBe('/Tabone/two');
});

test('slash search inserts the marked option at the empty line and Undo restores the text', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await startEmptyParagraph(page, 1);
  await page.keyboard.press('/');
  await expect(
    page.getByRole('combobox', { name: 'Search blocks' }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('Divider');
  await page.keyboard.press('Enter');
  await expect(editor(page).locator('hr')).toHaveCount(1);
  await button(page, 'Undo').click();
  await expect(editor(page).locator('hr')).toHaveCount(0);
  await expect(editor(page)).toContainText('Middle');
  await expect(editor(page)).toContainText('Outro');
});

for (const dismiss of ['Escape', 'outside', 'Enter']) {
  test(`slash keeps a path and its spaces on ${dismiss}`, async ({ page }) => {
    await openSlide(page, paragraphs.join('\n\n'));
    await startEmptyParagraph(page, 1);
    await page.keyboard.press('/');
    await expect(
      page.getByRole('combobox', { name: 'Search blocks' }),
    ).toBeFocused();
    await page.keyboard.type('etc/hosts holds names');
    if (dismiss === 'outside') await page.mouse.click(2, 2);
    else await page.keyboard.press(dismiss);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('.');
    await save(page);
    expect(await readBetween(page)).toBe('/etc/hosts holds names.');
  });
}

test('slash commands are plain text in a table cell', async ({ page }) => {
  await openSlide(
    page,
    'Intro\n\n| Name | Place |\n| --- | --- |\n| One |  |\n\nOutro',
  );
  const cell = page.locator('td [contenteditable=true]').last();
  await cell.click();
  await page.keyboard.type('/quiz');
  await expect(
    page.getByRole('combobox', { name: 'Search blocks' }),
  ).toBeHidden();
  await expect(cell).toHaveText('/quiz');
  await editor(page).getByText('Outro').click();
  await save(page);
  expect(await readSlide(page)).toContain('/quiz');
});

test('Insert explains unavailable layouts in a tab and a callout', async ({
  page,
}) => {
  await openSlide(
    page,
    '::::tabs\n:::tabContent{title="One"}\nInside\n:::\n::::\n\n:::tip\nAdvice\n:::\n\nOutro',
  );
  await putCursorAfter(page, 'Inside');
  await page.keyboard.press('Enter');
  await page.keyboard.press('/');
  const dialog = page.getByRole('dialog', { name: 'Search blocks' });
  await expect(dialog).toBeVisible();
  for (const name of ['Divider', 'Accordion', 'Layout Box', 'Columns']) {
    const option = dialog.getByRole('option', { name, exact: true });
    await expect(option).toBeDisabled();
    await expect(option).toContainText('Choose a line outside the tab.');
  }
  await page.keyboard.press('Escape');
  await putCursorAfter(page, 'Advice');
  await button(page, 'Insert').click();
  const accordion = dialog.getByRole('option', {
    name: 'Accordion',
    exact: true,
  });
  await expect(accordion).toBeDisabled();
  await expect(accordion).toContainText('Choose a line outside the callout.');
});

test('one Insert list offers all nine former button actions', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await button(page, 'Insert').click();
  const dialog = page.getByRole('dialog', { name: 'Search blocks' });
  for (const name of [
    'Accordion',
    'Download file',
    'Columns',
    'Layout Box',
    'Attributed quote',
    'Statement',
    'Guided steps',
    'Table',
    'Tabs',
  ]) {
    await expect(dialog.getByRole('option', { name, exact: true })).toHaveCount(
      1,
    );
  }
  await dialog.getByRole('option', { name: 'Table', exact: true }).click();
  await expect(editor(page).first().getByRole('table')).toBeVisible();
});

for (const command of [
  'tip',
  'heading',
  'tabs',
  'accordion',
  'columns',
  'walkthrough',
  'table',
  'layoutbox',
  'bullets',
  'steps',
  'numbered',
  'paragraph',
  'blockquote',
  'code',
]) {
  test(
    'typing after /' + command + ' edits the new block',
    async ({ page }) => {
      await openSlide(page, 'Intro\n\nOutro');
      await startEmptyParagraph(page, 0);
      await page.keyboard.press('/');
      await expect(
        page.getByRole('combobox', { name: 'Search blocks' }),
      ).toBeFocused();
      await page.keyboard.type(command);
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('combobox', { name: 'Search blocks' }),
      ).toBeHidden();
      const root = editor(page).first();
      const block = root.locator(':scope > [data-lexical-decorator]');
      const lines: Record<string, string> = {
        heading: 'h2',
        paragraph: ':scope > p:nth-child(2)',
        bullets: 'ul li',
        numbered: 'ol li',
        blockquote: 'blockquote',
      };
      const textLine = lines[command] ? root.locator(lines[command]) : block;
      if (command === 'tip' || command === 'accordion')
        await expect(
          block.locator('.MuiAccordionSummary-root[aria-expanded]').first(),
        ).toHaveAttribute('aria-expanded', 'true', { timeout: 4500 });
      if (!lines[command])
        await expect(block.locator('[contenteditable=true]:focus')).toHaveCount(
          1,
          { timeout: 4500 },
        );
      await page.keyboard.type('Wildflower');
      await expect(textLine).toContainText('Wildflower', { timeout: 3500 });
      await root.getByText('Outro', { exact: true }).click();
      await save(page);
      const saved = await readSlide(page);
      expect(saved).toMatch(/Intro[\s\S]+Wildflower[\s\S]+Outro/);
    },
  );
}

for (const [name, choice] of [
  ['Statement', 'Left Aligned'],
  ['Attributed quote', 'Horizontal'],
]) {
  test(`the keyboard chooses a layout for ${name}`, async ({ page }) => {
    await openSlide(page, paragraphs.join('\n\n'));
    await putCursorAfter(page, 'Middle');
    await ways['the keyboard'](page, name);
    const dialog = page.getByRole('dialog');
    const layout = dialog.getByRole('button', { name: choice, exact: true });
    await expect(layout).toBeVisible({ timeout: 6000 });
    await layout.focus();
    await page.keyboard.press('Space');
    await expect(layout).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(editor(page)).toContainText('Middle');
  });
}

test('the block plus uses the hovered position after search', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await editor(page).getByText('Middle', { exact: true }).hover();
  await button(page, 'Insert after block').click();
  const search = page.getByRole('combobox', { name: 'Search blocks' });
  await search.fill('Warning');
  await page.keyboard.press('Enter');
  await save(page);
  expect(await readBetween(page)).toMatch(warning);
});

test('the writing line opens Insert or continues at the end', async ({
  page,
}) => {
  await openSlide(page, paragraphs.join('\n\n'));
  await button(page, 'Insert at end of slide').click();
  await expect(
    page.getByRole('combobox', { name: 'Search blocks' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Continue writing').click();
  await page.keyboard.type('More here');
  await save(page);
  expect((await readSlide(page))?.trim()).toBe(
    [...paragraphs, 'More here'].join('\n\n'),
  );
});
