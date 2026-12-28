import { expect, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';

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

async function append(page: Page, paragraph: string, suffix: string) {
  await editor(page).getByText(paragraph, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(suffix);
  await expect(
    editor(page).getByText(paragraph + suffix, { exact: true }),
  ).toBeVisible();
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

// The tip is shown as a title above a message, so only its title can be read.
function tipTitle(page: Page) {
  return page.getByRole('textbox', { name: 'Admonition Title' });
}

// The tip says why its body is empty, so the message is part of the text the author sees.
const slideWithTip =
  'Intro firstA  b' +
  'This content cannot be shown or edited here. It is kept as it is. ' +
  'To change it, open the source view with Edit Markdown.' +
  'Outro';

// The tip body holds a block the editor cannot show, so none of it can be edited in rich text.
const editorTip = [
  ':::tip{title="A  b"}',
  'Plain *italic*!  two',
  '',
  '::nope{a="b"}',
  '',
  '```js',
  'let a = 1',
  '```',
  '',
  '<audio src="a.mp3" />',
  ':::',
].join('\n');

// The same tip with other quotes, escapes, fences and tags than the editor writes.
const otherTip = [
  ":::tip{title='A  b'}",
  'Plain _italic_\\!  two',
  '',
  "::nope{a='b'}",
  '',
  '~~~js',
  'let a = 1',
  '~~~',
  '',
  '<audio  src="a.mp3"></audio>',
  ':::',
].join('\n');

// The tip is what each case compares, so the paragraphs around it are checked whole.
function expectAround(saved: string | null, first: string, last: string) {
  expect(saved?.slice(0, first.length + 2)).toBe(`${first}\n\n`);
  expect(saved?.slice(-(last.length + 2))).toBe(`\n\n${last}`);
}

async function openTip(page: Page, tip: string) {
  await openSlide(page, ['Intro', tip, 'Outro'].join('\n\n'));
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
  await expect(tipTitle(page)).toHaveText('A  b');
}

async function saveAroundTip(page: Page, tip: string) {
  await openTip(page, tip);
  await append(page, 'Intro', ' first');
  await save(page);
  expectAround(await readProjectFile(page, slidePath), 'Intro first', 'Outro');
  await append(page, 'Outro', ' last');
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expectAround(saved, 'Intro first', 'Outro last');
  return saved;
}

test('a hidden tip written as the editor writes it survives edits elsewhere and two saves', async ({
  page,
}) => {
  const saved = await saveAroundTip(page, editorTip);
  expect(saved).toBe(['Intro first', editorTip, 'Outro last'].join('\n\n'));
});

test('a hidden tip in another spelling survives edits elsewhere and two saves', async ({
  page,
}) => {
  const saved = await saveAroundTip(page, otherTip);
  // The author's quotes, escapes, fences and tags in a block they cannot see are rewritten on save.
  test.fail(true, 'A block the editor cannot show is written in its spelling.');
  expect(saved).toBe(['Intro first', otherTip, 'Outro last'].join('\n\n'));
});

async function saveAfter(page: Page) {
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expectAround(saved, 'Intro first', 'Outro');
  return saved;
}

// The whole slide is cut and pasted back, so the saved tip is the pasted copy.
async function saveAfterClipboard(page: Page, tip: string) {
  await openTip(page, tip);
  await append(page, 'Intro', ' first');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+x');
  await expect(tipTitle(page)).toHaveCount(0);
  await expect(editor(page)).toHaveText('');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(tipTitle(page)).toHaveText('A  b');
  await expect(editor(page)).toHaveText(slideWithTip);
  return saveAfter(page);
}

test('a hidden tip written as the editor writes it survives a cut and paste', async ({
  page,
}) => {
  const saved = await saveAfterClipboard(page, editorTip);
  expect(saved).toBe(['Intro first', editorTip, 'Outro'].join('\n\n'));
});

test('a hidden tip in another spelling survives a cut and paste', async ({
  page,
}) => {
  const saved = await saveAfterClipboard(page, otherTip);
  // The author's spelling of a block they cannot see is rewritten when the block is pasted.
  test.fail(
    true,
    'A pasted block the editor cannot show is written in its spelling.',
  );
  expect(saved).toBe(['Intro first', otherTip, 'Outro'].join('\n\n'));
});

// The caret is at the end of Intro, so Delete removes the tip that follows it.
async function saveAfterUndo(page: Page, tip: string) {
  await openTip(page, tip);
  await append(page, 'Intro', ' first');
  await page.keyboard.press('Delete');
  await expect(tipTitle(page)).toHaveCount(0);
  await expect(editor(page)).toHaveText('Intro firstOutro');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tipTitle(page)).toHaveText('A  b');
  await expect(editor(page)).toHaveText(slideWithTip);
  return saveAfter(page);
}

test('a hidden tip written as the editor writes it survives a delete and undo', async ({
  page,
}) => {
  const saved = await saveAfterUndo(page, editorTip);
  expect(saved).toBe(['Intro first', editorTip, 'Outro'].join('\n\n'));
});

test('a hidden tip in another spelling survives a delete and undo', async ({
  page,
}) => {
  const saved = await saveAfterUndo(page, otherTip);
  // The author's spelling of a block they cannot see is rewritten when an undo brings it back.
  test.fail(
    true,
    'A restored block the editor cannot show is written in its spelling.',
  );
  expect(saved).toBe(['Intro first', otherTip, 'Outro'].join('\n\n'));
});

const table = (cell: string) =>
  '<table class="rc5-table"><thead><tr><th>Head</th><th>Other</th></tr></thead>' +
  `<tbody><tr><td>${cell}</td><td>c</td></tr></tbody></table>`;

async function editNeighbourCell(page: Page, cell: string) {
  const slide = ['Intro', table(cell), 'Outro'].join('\n\n');
  await openSlide(page, slide);
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
  await append(page, 'c', 'd');
  // Leaving the cell writes its text back to the table.
  await editor(page).getByText('Outro', { exact: true }).click();
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expect(saved).toContain('<td>cd</td>');
  return { saved, slide };
}

test('a supported element in a cell survives an edit of the next cell', async ({
  page,
}) => {
  const { saved, slide } = await editNeighbourCell(page, 'a <kbd>x</kbd> b');
  expect(saved).toBe(slide.replace('<td>c</td>', '<td>cd</td>'));
});

test('an unsupported element in a cell survives an edit of the next cell', async ({
  page,
}) => {
  const { saved, slide } = await editNeighbourCell(
    page,
    'a <custom note="x" /> b',
  );
  // The author loses an element the table cannot show while the words around it stay.
  test.fail(true, 'An unsupported element in a cell is dropped on save.');
  expect(saved).toBe(slide.replace('<td>c</td>', '<td>cd</td>'));
});
