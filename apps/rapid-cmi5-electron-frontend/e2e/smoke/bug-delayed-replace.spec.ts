import { expect, Page, test } from '@playwright/test';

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

// The picker returns a real folder confined to this test's browser context.
async function createProject(page: Page) {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('work', {
          create: true,
        }),
    });
  });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('create-repo-button').click();
  await page.getByTestId('field-repoDirName').fill('visits');
  await page.getByTestId('field-repoBranch').fill('main');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await button(page, 'create new course').click();
  await page.getByTestId('field-courseName').fill('Tours');
  await page.getByTestId('field-courseId').fill('https://example.com/tours');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(editor(page)).toBeVisible();
}

async function openSlide(page: Page, text: string) {
  await createProject(page);
  await button(page, 'Edit Markdown').click();
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Edit Rich Text').click();
  await expect(editor(page)).toContainText('After');
}

function readSlide(page: Page) {
  return page.evaluate(async () => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['work', 'visits', 'tours', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    return (await (await folder.getFileHandle('slide-1.md')).getFile()).text();
  });
}

// Stops the page clock so the delayed replacement waits until the test moves it on.
// The margin keeps the pause in the future while the page clock still runs.
async function pauseClock(page: Page) {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5_000);
}

// Runs the held replacement, waits until the old block is gone and saves the slide.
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

// Applies a third column and holds the replacement before its first step.
async function startThreeColumns(page: Page, after: string) {
  await openSlide(page, `Before\n\n${grid}\n\nMiddle\n\n${after}`);
  await page.getByRole('grid', { name: 'Grid layout container' }).hover();
  await button(page, 'Edit Grid Layout').click();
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

  // Moving the cursor while a grid layout is applied moves the grid to the cursor.
  test.fail(true, 'The new grid is inserted at the cursor.');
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

  // Selecting text while a grid layout is applied replaces that text with the grid.
  test.fail(true, 'The new grid replaces the selected text.');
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

  // Clicking into a table while a grid layout is applied flattens the grid into the cell.
  test.fail(
    true,
    'The table cell takes the grid text and the grid is removed.',
  );
  expect(structure).toEqual(['gridContainer', 'grid', 'grid', 'grid']);
});

const layout = ':::layout\nInside one\n\nInside two\n:::';
const freedOrder = /Before|Inside one|Inside two|Middle|After/g;

// Clears a layout below a paragraph and holds the move before it starts.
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

  // Moving the cursor while a layout is cleared moves its content to the cursor.
  test.fail(true, 'The freed content is inserted at the cursor.');
  expect(pieces).toEqual([
    'Before',
    'Inside one',
    'Inside two',
    'Middle',
    'After',
  ]);
});
