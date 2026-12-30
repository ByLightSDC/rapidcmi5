import { chooseMoreTool } from '../screens';
import { expect, Page, test } from './support/test';
import { createFirstCourse, readProjectFile } from './support/project';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function save(page: Page) {
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

async function openSlide(page: Page, text: string) {
  await page.clock.install();
  await createFirstCourse(page);
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Back to editor').click();
  await expect(editor(page)).toContainText('After');
}

async function readSlide(page: Page) {
  const saved = await readProjectFile(page, 'first/introduction/slide-1.md');
  if (saved === null) throw new Error('The slide was not saved.');
  return saved;
}

// Stops the page clock so that a delayed step would wait until the test moves it on.
// The margin keeps the pause in the future while the page clock still runs.
async function pauseClock(page: Page) {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5_000);
}

// Lets the page clock run on, waits until the old block is gone and saves the slide.
async function finishAndSave(page: Page, replaced: () => Promise<void>) {
  await page.clock.runFor(1_000);
  await replaced();
  await page.clock.resume();
  await page.clock.fastForward(1_500);
  await save(page);
  return readSlide(page);
}

function count(saved: string, piece: string) {
  return saved.split(piece).length - 1;
}

function order(saved: string, pattern: RegExp) {
  return [...saved.matchAll(pattern)].map((match) => match[0]);
}

const grid =
  ':::::gridContainer\n::::grid\nLeft\n::::\n\n::::grid\nRight\n::::\n:::::';
const added = 'Grid Content Goes Here';

// Applies a third column while the page clock is stopped.
async function startThreeColumns(page: Page, after: string) {
  await openSlide(page, `Before\n\n${grid}\n\nMiddle\n\n${after}`);
  await page.getByRole('grid', { name: 'Grid layout container' }).hover();
  await button(page, 'Columns settings').click();
  await page.getByRole('menuitem', { name: 'Edit Grid Layout' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Three Columns', { exact: true }).click();
  await pauseClock(page);
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function finishThreeColumns(page: Page) {
  const saved = await finishAndSave(page, async () => {
    await expect(editor(page)).toContainText(added);
    await expect
      .poll(async () => count(await editor(page).innerText(), 'Left'))
      .toBe(1);
  });
  for (const piece of ['Left', 'Right', added]) {
    expect(count(saved, piece)).toBe(1);
  }
  return saved;
}

const blockOrder = /Before|gridContainer|Middle|After/g;
const gridCells = /^:+(gridContainer|grid)$/gm;

function cells(saved: string) {
  return [...saved.matchAll(gridCells)].map((match) => match[1]);
}

test('applying grid columns keeps the grid in place', async ({ page }) => {
  await startThreeColumns(page, 'After');
  const saved = await finishThreeColumns(page);
  expect(order(saved, blockOrder)).toEqual([
    'Before',
    'gridContainer',
    'Middle',
    'After',
  ]);
  expect(cells(saved)).toEqual(['gridContainer', 'grid', 'grid', 'grid']);
});

test('moving the cursor while grid columns apply keeps the grid in place', async ({
  page,
}) => {
  await startThreeColumns(page, 'After');
  await editor(page).getByText('After', { exact: true }).click();
  await page.keyboard.press('End');
  const saved = await finishThreeColumns(page);
  expect(count(saved, 'gridContainer')).toBe(1);
  const blocks = order(saved, blockOrder);
  expect(blocks).toEqual(['Before', 'gridContainer', 'Middle', 'After']);
});

test('selecting a word while grid columns apply keeps the word', async ({
  page,
}) => {
  await startThreeColumns(page, 'After');
  await editor(page).getByText('Middle', { exact: true }).dblclick();
  const saved = await finishThreeColumns(page);
  expect(cells(saved)).toEqual(['gridContainer', 'grid', 'grid', 'grid']);
  const paragraphs = order(saved, /Before|Middle|After/g);
  expect(paragraphs).toEqual(['Before', 'Middle', 'After']);
});

test('clicking into a table while grid columns apply keeps the grid', async ({
  page,
}) => {
  await startThreeColumns(page, '| Head |\n| --- |\n| Cell |\n\nAfter');
  await editor(page).getByText('Cell', { exact: true }).click();
  const saved = await finishThreeColumns(page);
  expect(order(saved, /Before|Middle|Head|After/g)).toEqual([
    'Before',
    'Middle',
    'Head',
    'After',
  ]);
  const structure = cells(saved);
  expect(structure).toEqual(['gridContainer', 'grid', 'grid', 'grid']);
});

const layout = ':::layout\nInside one\n\nInside two\n:::';
const freedOrder = /Before|Inside one|Inside two|Middle|After/g;

// Clears a layout below a paragraph while the page clock is stopped.
async function startClearLayout(page: Page) {
  await openSlide(page, `Before\n\n${layout}\n\nMiddle\n\nAfter`);
  await editor(page).getByText('Inside one', { exact: true }).click();
  await pauseClock(page);
  await button(page, 'clear').click();
}

async function finishClearLayout(page: Page) {
  const saved = await finishAndSave(page, () =>
    expect(page.locator('[class*="layoutbox-ce-root"]')).toHaveCount(0),
  );
  expect(saved).not.toContain(':::layout');
  for (const piece of [
    'Before',
    'Inside one',
    'Inside two',
    'Middle',
    'After',
  ]) {
    expect(count(saved, piece)).toBe(1);
  }
  return saved;
}

test('clearing a layout keeps its content in place', async ({ page }) => {
  await startClearLayout(page);
  const saved = await finishClearLayout(page);
  expect(order(saved, freedOrder)).toEqual([
    'Before',
    'Inside one',
    'Inside two',
    'Middle',
    'After',
  ]);
});

test('moving the cursor while a layout clears keeps its content in place', async ({
  page,
}) => {
  await startClearLayout(page);
  await editor(page).getByText('After', { exact: true }).click();
  await page.keyboard.press('End');
  const saved = await finishClearLayout(page);
  const pieces = order(saved, freedOrder);
  expect(pieces).toEqual([
    'Before',
    'Inside one',
    'Inside two',
    'Middle',
    'After',
  ]);
});
