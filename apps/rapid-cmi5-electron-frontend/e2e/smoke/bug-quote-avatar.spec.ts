import { chooseMoreTool } from '../screens';
import { expect, Page, test } from './support/test';
import type { LexicalEditor } from 'lexical';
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

function quote(author: string, avatar: string, text: string) {
  return [
    `:::quoteContent{author="${author}" avatar="${avatar}"}`,
    text,
    ':::',
  ];
}

function slideWith(children: string[], outro: string) {
  return [
    'Intro paragraph',
    '',
    '::::quotes{preset="1"}',
    ...children,
    '::::',
    '',
    outro,
  ].join('\n');
}

function quoteSlide(lead: boolean, avatar: string, outro: string) {
  return slideWith(
    [...(lead ? ['Lead text', ''] : []), ...quote('Ada', avatar, 'Body text')],
    outro,
  );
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

// The browser reports a new selection to the editor after the key or click that made it.
// Until then the editor cuts its old selection, although the page already shows the new one.
// Quotes add nothing to the selected text, so they are counted to tell a larger range apart.
async function expectSelectedInQuotes(
  page: Page,
  expected: { text: string; quotes: number },
) {
  const quotes = page.getByRole('textbox', { name: 'Quote layout sections' });
  await expect
    .poll(() =>
      quotes.evaluate(
        (element: HTMLElement & { __lexicalEditor?: LexicalEditor }) => {
          const state = element.__lexicalEditor?.getEditorState();
          return state?.read(() => ({
            text: state._selection?.getTextContent(),
            quotes: state._selection
              ?.getNodes()
              .filter((node) => node.getType() === 'directive').length,
          }));
        },
      ),
    )
    .toEqual(expected);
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

// Writes the slide in Edit Markdown, returns to rich text and saves it.
async function openSlide(page: Page, source: string, authors: string[]) {
  await createFirstCourse(page);
  await chooseMoreTool(page, 'Edit Markdown');
  const code = page.locator('.cm-content').first();
  await code.fill(source);
  await expect(code.locator('.cm-line')).toHaveText(source.split('\n'));
  await button(page, 'Back to editor').click();
  await expect(page.getByRole('textbox', { name: 'Author Name' })).toHaveText(
    authors,
  );
  await save(page);
  expect(await readProjectFile(page, slidePath)).toBe(source);
}

// Opens a saved slide holding one quote whose avatar is the old image.
async function openQuote(page: Page, lead: boolean) {
  const source = quoteSlide(lead, oldAvatar, 'Outro paragraph');
  await openSlide(page, source, ['Ada']);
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

// Types at the end of the last paragraph, which the last blur left focused.
// It then saves, so the file shows that the save ran.
async function saveWithMarker(page: Page) {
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
  expect(saved).toBe(quoteSlide(false, newAvatar, 'Outro paragraph' + marker));
});

test('the old photo stays when the new one is undone and the author is left', async ({
  page,
}) => {
  await openQuote(page, false);
  await pickAvatar(page);
  await outro(page).click();
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+Z');
    await expect(
      editor(page)
        .getByAltText('Author Headshot')
        .and(page.locator('[src^="blob:"]')),
    ).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await blurField(page, 'Author Name');
  const saved = await saveWithMarker(page);
  expect(saved).toBe(quoteSlide(false, oldAvatar, 'Outro paragraph' + marker));
});

test('a new quote photo is saved when text comes before the quote', async ({
  page,
}) => {
  await openQuote(page, true);
  await pickAvatar(page);
  await blurField(page, body);
  await blurField(page, 'Author Name');
  const saved = await saveWithMarker(page);
  expect(saved).toBe(quoteSlide(true, newAvatar, 'Outro paragraph' + marker));
});

test('a new photo is saved for the quote left after cutting the first of two', async ({
  page,
}) => {
  const source = slideWith(
    [
      'Before first',
      '',
      ...quote('Ada', oldAvatar, 'First text'),
      '',
      'Between quotes',
      '',
      ...quote('Ben', './second.png', 'Body text'),
    ],
    'Outro paragraph',
  );
  await openSlide(page, source, ['Ada', 'Ben']);
  await editor(page).getByText('Before first', { exact: true }).click();
  await page.keyboard.press('Home');
  await page.keyboard.down('Shift');
  await editor(page).getByText('Between quotes', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.up('Shift');
  await expectSelectedInQuotes(page, {
    text: 'Before first\n\nBetween quotes',
    quotes: 1,
  });
  await page.keyboard.press('ControlOrMeta+X');
  await expect(editor(page)).not.toContainText('Between quotes');
  await page.keyboard.press('Delete');
  await expect(page.getByRole('textbox', { name: 'Author Name' })).toHaveText([
    'Ben',
  ]);
  await expect(
    page.getByRole('textbox', { name: 'Quote 1, content', exact: true }),
  ).toHaveText('Body text');
  await pickAvatar(page);
  await blurField(page, body);
  await blurField(page, 'Author Name');
  const saved = await saveWithMarker(page);
  expect(saved).toBe(
    slideWith(quote('Ben', newAvatar, 'Body text'), 'Outro paragraph' + marker),
  );
});
