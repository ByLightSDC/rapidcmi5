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

// The tip body holds a block the editor cannot show, so none of it can be edited in rich text.
async function saveAroundTip(page: Page, tip: string) {
  await openSlide(page, ['Intro', tip, 'Outro'].join('\n\n'));
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
  await append(page, 'Intro', ' first');
  await save(page);
  await append(page, 'Outro', ' last');
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expect(saved).toContain('Intro first');
  expect(saved).toContain('Outro last');
  return saved;
}

test('a hidden tip written as the editor writes it survives edits elsewhere and two saves', async ({
  page,
}) => {
  const tip = [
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
  const saved = await saveAroundTip(page, tip);
  expect(saved).toBe(['Intro first', tip, 'Outro last'].join('\n\n'));
});

test('a hidden tip in another spelling survives edits elsewhere and two saves', async ({
  page,
}) => {
  const tip = [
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
  const saved = await saveAroundTip(page, tip);
  // The author's quotes, escapes, fences and tags in a block they cannot see are rewritten on save.
  test.fail(true, 'A block the editor cannot show is written in its spelling.');
  expect(saved).toBe(['Intro first', tip, 'Outro last'].join('\n\n'));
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
