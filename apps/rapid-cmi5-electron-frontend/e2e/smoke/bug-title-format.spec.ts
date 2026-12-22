import { expect, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';

function slide(title: string, author: string) {
  return [
    'Intro paragraph',
    '',
    `:::note{${title}}`,
    'Note body',
    ':::',
    '',
    '::::quotes{preset="1"}',
    `:::quoteContent{${author}}`,
    'Quote body',
    ':::',
    '::::',
    '',
    'Outro paragraph',
  ].join('\n');
}

// The colour is the toolbar's default and the effect is the Box shape in black.
const formatted =
  '"<span style=&#x22;color: #FFFFFF;&#x22;>Red</span> ~~Gone~~ :fx[Fx]{type=&#x22;box&#x22; color=&#x22;#000000&#x22;}"';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

function titleFields(page: Page) {
  return page.getByRole('textbox', {
    name: /^(Admonition Title|Author Name)$/,
  });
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

async function selectCharacters(
  page: Page,
  index: number,
  skip: number,
  length: number,
) {
  await titleFields(page).nth(index).click();
  await page.keyboard.press('Home');
  for (let step = 0; step < skip; step++) {
    await page.keyboard.press('ArrowRight');
  }
  for (let step = 0; step < length; step++) {
    await page.keyboard.press('Shift+ArrowRight');
  }
}

// Types three words into an empty field and gives each its own formatting from the toolbar.
async function formatTitle(page: Page, index: number) {
  const field = titleFields(page).nth(index);
  await expect(field).toHaveText('');
  await field.click();
  await page.keyboard.type('Red Gone Fx');
  await expect(field).toHaveText('Red Gone Fx');
  await selectCharacters(page, index, 0, 3);
  await button(page, 'Apply Text Color').click();
  await selectCharacters(page, index, 4, 4);
  const more = button(page, 'More Text Tools...');
  if (await more.isVisible()) await more.click();
  await page.getByRole('radio', { name: 'Strikethrough' }).click();
  await selectCharacters(page, index, 9, 2);
  await button(page, 'Text Fx').click();
  await page
    .getByRole('group', { name: 'shape type' })
    .getByRole('button', { name: 'Box', exact: true })
    .click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Text Fx' })).toBeHidden();
  await expectFormatted(page, index);
  await editor(page).getByText('Outro paragraph', { exact: true }).click();
}

async function expectFormatted(page: Page, index: number) {
  const field = titleFields(page).nth(index);
  await expect(field).toHaveText('Red Gone Fx');
  await expect(field.locator('span[style*="color"]')).toHaveText('Red');
  await expect(field.locator('[class*="strikethrough"]')).toHaveText('Gone');
  await expect(
    field.getByRole('textbox', { name: 'Text effect content' }),
  ).toHaveText('Fx');
}

// Checks how the reopened title draws each word, including the effect's black outline.
async function expectRendered(page: Page, index: number) {
  await expectFormatted(page, index);
  const field = titleFields(page).nth(index);
  await expect(field.locator('span[style*="color"]')).toHaveCSS(
    'color',
    'rgb(255, 255, 255)',
  );
  await expect(field.locator('[class*="strikethrough"]')).toHaveCSS(
    'text-decoration-line',
    'line-through',
  );
  const strokes = field.locator('svg.rough-annotation path');
  await expect(strokes).not.toHaveCount(0);
  await expect(
    strokes.and(page.locator(':not([stroke="#000000"])')),
  ).toHaveCount(0);
}

test('formatting typed into empty titles is saved and reopened', async ({
  page,
}) => {
  const source = slide('title=""', 'author=""');
  await createFirstCourse(page);
  await button(page, 'Edit Markdown').click();
  const code = page.locator('.cm-content').first();
  await code.fill(source);
  await expect(code.locator('.cm-line')).toHaveText(source.split('\n'));
  await button(page, 'Edit Rich Text').click();
  await expect(titleFields(page)).toHaveCount(2);
  await save(page);
  expect(await readProjectFile(page, slidePath)).toBe(slide('title', 'author'));

  await formatTitle(page, 0);
  await formatTitle(page, 1);
  await save(page);
  expect(await readProjectFile(page, slidePath)).toBe(
    slide(`title=${formatted}`, `author=${formatted}`),
  );

  await openProject(page);
  await expect(editor(page)).toContainText('Outro paragraph');
  await expectRendered(page, 0);
  await expectRendered(page, 1);
});
