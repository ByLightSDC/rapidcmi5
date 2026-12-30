import { expect, Page, test } from './support/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';

// The tip body holds a block the editor cannot show, so the body looks empty.
const tip = ':::tip\nBefore\n\n::nope\n\nAfter\n:::';
const slide = ['Intro', tip, 'Outro'].join('\n\n');

// One of every other block with parts. The editor cannot show the first part of each.
const blocks = [
  ['steps', 'stepContent{title="Visit"}', 'stepContent{title="Stay"}'],
  ['tabs', 'tabContent{title="Visit"}', 'tabContent{title="Stay"}'],
  [
    'accordion',
    'accordionContent{title="Visit"}',
    'accordionContent{title="Stay"}',
  ],
  ['gridContainer', 'grid{size="6"}', 'grid{size="6"}'],
  ['quotes', 'quoteContent{author="Alex"}', 'quoteContent{author="Sam"}'],
  ['statements', 'statement', 'statement'],
].map(([block, unread, read]) =>
  [
    `::::${block}`,
    `:::${unread}`,
    'Before\n\n::nope\n\nAfter',
    ':::',
    '',
    `:::${read}`,
    `Lake ${block}`,
    ':::',
    '::::',
  ].join('\n'),
);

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

// The editor says so in place of a part that it cannot show.
function messages(page: Page) {
  return editor(page).getByText('This content cannot be shown or edited here.');
}

// The box that the author would type in, inside the box of its block.
function field(page: Page, name: string) {
  return editor(page).getByLabel(name, { exact: true }).last();
}

// Edits the first paragraph and returns the slide file after a save.
async function editIntro(page: Page) {
  await editor(page).getByText('Intro', { exact: true }).click();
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
  await openSlide(page, slide);
  const title = editor(page).getByRole('textbox', {
    name: 'Admonition Title',
    exact: true,
  });
  await title.click();
  await expect(title).toBeFocused();
  const saved = await editIntro(page);
  await expect(title).not.toBeFocused();
  expect(saved).toBe(slide.replace('Intro', 'Intro first'));
});

test('leaving the body of a tip keeps a body the editor cannot show', async ({
  page,
}) => {
  await openSlide(page, slide);
  await field(page, 'Admonition Content').click();
  const saved = await editIntro(page);
  expect(saved).toBe(slide.replace('Intro', 'Intro first'));
  await expect(messages(page)).toBeVisible();
});

test('every block with parts keeps a part the editor cannot show', async ({
  page,
}) => {
  const text = ['Intro', ...blocks].join('\n\n');
  await openSlide(page, text);
  await expect(
    editor(page)
      .getByRole('textbox', { name: 'Accordion sections', exact: true })
      .getByRole('button', { name: 'Visit', exact: true }),
  ).toHaveAttribute('aria-expanded', 'true');
  for (const name of [
    'Visit step content',
    'Visit tab content',
    'Visit content',
    'Grid cell 1 content',
    'Quote 1, content',
    'Statement 1 content',
  ]) {
    await field(page, name).click();
  }

  // The other part of the same block still takes an edit.
  for (const block of ['gridContainer', 'quotes', 'statements']) {
    const read = editor(page).getByText(`Lake ${block}`, { exact: true });
    await read.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' shore');
  }

  const saved = await editIntro(page);
  expect(saved).toBe(
    text
      .replace('Intro', 'Intro first')
      .replace(/Lake (gridContainer|quotes|statements)/g, '$& shore'),
  );
  await expect(messages(page)).toHaveCount(blocks.length);
});
