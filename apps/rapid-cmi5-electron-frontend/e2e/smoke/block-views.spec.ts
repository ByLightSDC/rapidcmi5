import { lessonPreview } from '../screens';
import { clickGrip } from './support/properties';
import { expect } from '@playwright/test';
import {
  editor,
  openSlide,
  test,
  undoUntil,
  layoutBoxes,
  saved,
} from './support/clearAnimation';

test('code blocks keep the typed code, history and clipboard text', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openSlide(page, 'Intro\n\n```js\nconst total = 3;\n```\n\nOutro');
  const block = editor(page).getByRole('group', { name: 'Code block' });
  const code = block.locator('.cm-content');
  await code.click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  const numbers = block.getByRole('button', { name: 'Line numbers' });
  const wrap = block.getByRole('button', { name: 'Wrap lines' });
  await expect(numbers).toHaveCount(0);
  await expect(wrap).toHaveCount(0);
  await block.getByRole('button', { name: 'Copy code', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('const total = 3;x');
  await code.click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(code).toHaveText('const total = 3;');
  await expect(block.locator('.cm-lineNumbers')).toBeVisible();
  await expect(code).toHaveClass(/cm-lineWrapping/);
});

test('Add column keeps typed content, the selected layout and Undo', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n::::gridContainer{#devices .wide}\n:::grid\nRouter\n:::\n::::\n\nOutro',
  );
  const grid = editor(page).getByRole('grid');
  const first = grid.getByRole('textbox', { name: 'Column 1 content' });
  const add = grid.getByRole('button', { name: 'Add column' });
  await expect(add).toBeVisible({ timeout: 3500 });
  await first.getByText('Router').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' address');
  await add.click();
  await expect(grid.getByRole('gridcell')).toHaveCount(2);
  await expect(first).toContainText('Router address');
  await grid.getByRole('button', { name: 'Columns settings' }).click();
  await page.getByRole('menuitem', { name: 'Edit columns' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('button', { name: 'Two Columns' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await undoUntil(
    () => expect(grid.getByRole('gridcell')).toHaveCount(1, { timeout: 500 }),
    page,
  );
  await expect(first).toContainText('Router address');
});

test('the diagram header edits, aligns and converts the diagram', async ({
  page,
}) => {
  const graph = 'graph LR\n A --> B';
  await openSlide(page, 'Intro\n\n```mermaid\n' + graph + '\n```\n\nOutro');
  const settings = editor(page).getByRole('button', {
    name: 'Diagram settings',
  });
  await expect(settings).toBeVisible({ timeout: 5000 });
  await editor(page).getByRole('button', { name: 'Edit diagram' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await settings.click();
  await page.getByRole('menuitem', { name: 'Align Right' }).click();
  await settings.click();
  await page.getByRole('menuitem', { name: 'Show as code' }).click();
  await expect(editor(page).locator('.cm-content')).toContainText('A --> B');
});

for (const withTitle of [true, false]) {
  test(`only an opening intro gets a rule with title ${withTitle}`, async ({
    page,
  }) => {
    await openSlide(
      page,
      (withTitle ? '# A title\n\n' : '') +
        'First paragraph\n\nSecond paragraph\n\nOutro',
    );
    const paragraph = (name: string) =>
      editor(page)
        .getByText(name, { exact: true })
        .locator('xpath=ancestor-or-self::p[1]');
    await expect(paragraph('First paragraph')).toHaveCSS(
      'border-bottom-style',
      withTitle ? 'solid' : 'none',
    );
    await expect(paragraph('Second paragraph')).toHaveCSS(
      'border-bottom-style',
      'none',
    );

    if (withTitle) {
      const intro = editor(page).locator('h1 + p');
      const words = intro.getByText('First paragraph', { exact: true });
      await words.click();
      await words.selectText();
      await expect
        .poll(() => page.evaluate(() => window.getSelection()?.toString()))
        .toBe('First paragraph');
      await page.keyboard.press('Backspace');
      await expect(intro).toHaveText('');
      await expect(intro).toHaveCSS('border-bottom-style', 'none');
      await expect(intro).toHaveCSS('padding-bottom', '0px');
      await page.keyboard.insertText('New introduction');
      await expect(intro).toHaveCSS('border-bottom-style', 'solid');
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      const reading = lessonPreview(page)
        .getByText('New introduction')
        .locator('xpath=ancestor-or-self::p[1]');
      await expect(reading).toHaveCSS('border-bottom-style', 'none');
      await expect(reading).toHaveCSS('padding-bottom', '0px');
    }
  });
}

test('new column cards stack on a phone in Edit and Preview', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n::::gridContainer{preset="cards"}\n:::grid\nBroad\n:::\n\n:::grid\nSpecific\n:::\n::::\n\nOutro',
  );
  const size = page.viewportSize();
  const grid = editor(page).getByRole('grid');
  const columns = grid
    .getByRole('gridcell')
    .or(lessonPreview(page).getByTestId('directive-grid-cell'));
  const top = async (index: number) =>
    columns.nth(index).evaluate((node) => node.getBoundingClientRect().top);
  await expect(columns).toHaveCount(2);
  expect(await top(0)).toBe(await top(1));
  await page.setViewportSize({ width: 390, height: 900 });
  await expect.poll(() => top(1)).toBeGreaterThan(await top(0));
  const preview = page.getByRole('button', { name: 'Preview', exact: true });
  await preview.click();
  await expect(lessonPreview(page).getByRole('main')).toBeVisible();
  await expect.poll(() => top(1)).toBeGreaterThan(await top(0));
  if (size) await page.setViewportSize(size);
});

test('a short layout 3 quote stays centred and a single column fills the slide', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n::::quotes{preset="3"}\n:::quoteContent{author="Sam"}\nHello\n:::\n::::\n\n| Lake |\n| --- |\n| Como |\n\nOutro',
  );
  const measure = async (root = editor(page)) => {
    const quote = root.locator('.quote-text');
    const cell = root.getByText('Lake', { exact: true }).first();
    await expect(quote).toHaveText('Hello');
    await expect(cell).toBeVisible();
    const inset = await quote.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const frame = element.closest('[role="quote"]')?.getBoundingClientRect();
      if (!frame) throw new Error('Missing quote.');
      return (
        Math.min(box.left - frame.left, frame.right - box.right) / frame.width
      );
    });
    expect.soft(inset).toBeGreaterThan(0.3);
    return cell.evaluate(
      (node) => node.closest('th')?.getBoundingClientRect().width ?? 0,
    );
  };
  const editing = await measure();
  const preview = page.getByRole('button', { name: 'Preview', exact: true });
  await preview.click();
  await expect(lessonPreview(page).getByRole('main')).toBeVisible();
  const reading = await measure(lessonPreview(page));
  expect(reading).toBeGreaterThan(500);
  expect(editing).toBeGreaterThan(500);
  const width = await lessonPreview(page)
    .getByRole('main')
    .evaluate((node) => node.clientWidth);
  expect(Math.abs(width - reading)).toBeLessThan(5);
});

test('a wide table in a photo quote keeps its reading width and column proportions', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n::::quotes{preset="3"}\n:::quoteContent{author="Ann"}\n| Lake | Depth | Area |\n| --- | --- | --- |\n| Como | 1 | 2 |\n:::\n::::\n\nOutro',
  );
  const measure = async (root = editor(page)) => {
    const lake = root.getByText('Lake', { exact: true }).first();
    await expect(lake).toBeVisible();
    return lake.evaluate((node) => {
      const table = node.closest('table');
      const header = node.closest('th');
      if (!table || !header) throw new Error('Missing table header.');
      const width = table.getBoundingClientRect().width;
      return { width, share: header.getBoundingClientRect().width / width };
    });
  };
  const editing = await measure();
  expect(editing.width).toBeGreaterThan(400);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = await measure(lessonPreview(page));
  expect(preview.width).toBeGreaterThan(400);
  expect(editing.share).toBeCloseTo(preview.share, 2);
});

test('a table has a tinted header and a single menu for the whole block', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n| Device | Role |\n| --- | --- |\n| Router | Gateway |\n\nOutro',
  );
  const text = editor(page);
  const settings = text.getByRole('button', { name: 'Table settings' });
  await expect(settings).toBeVisible({ timeout: 5000 });
  const header = text
    .getByText('Device', { exact: true })
    .locator('xpath=ancestor::th[1]');
  await expect(header).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('border-left-width', '0px');
  const handles = text.locator('table thead');
  await page.mouse.move(0, 0);
  await text.getByText('Outro', { exact: true }).click();
  const before = await header.boundingBox();
  await expect(handles).toHaveCSS('opacity', '0');
  await header.hover();
  await expect(handles).toHaveCSS('opacity', '1');
  await settings.focus();
  await page.mouse.move(0, 0);
  await expect(handles).toHaveCSS('opacity', '1');
  expect(await header.boundingBox()).toEqual(before);
  await settings.click();
  await expect(
    page.getByRole('menuitem', { name: 'Delete block' }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await settings.click();
  await page.getByRole('menuitem', { name: 'Block properties' }).click();
  const pane = page.getByRole('complementary', { name: 'Properties' });
  await pane.getByRole('button', { name: 'Add row' }).click({ timeout: 4000 });
  await expect(
    text
      .getByText('Router', { exact: true })
      .locator('xpath=ancestor::table[1]')
      .locator('tbody > tr'),
  ).toHaveCount(3, { timeout: 2500 });
  await pane
    .getByRole('button', { name: 'Edit Table Styles' })
    .click({ timeout: 4000 });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('spinbutton', { name: 'Border width' }),
  ).toBeVisible();
  const heading = dialog.getByRole('heading', { name: 'Border', exact: true });
  const edges = await heading.evaluate((title) => {
    const panel = title.closest('.MuiPaper-root')!;
    const bounds = (selector: string) =>
      panel.querySelector(selector)!.getBoundingClientRect();
    return {
      heading: title.getBoundingClientRect().left,
      slider: bounds('.MuiSlider-root').left,
      fields: Array.from(
        panel.querySelectorAll('.MuiInputBase-root'),
        (field) => {
          const { left, right } = field.getBoundingClientRect();
          return { left, right };
        },
      ),
    };
  });
  const [width, color, style, radius] = edges.fields;
  expect(edges.slider).toBeCloseTo(edges.heading, 0);
  expect(color.left).toBeCloseTo(edges.heading, 0);
  expect(style.left).toBeCloseTo(edges.heading, 0);
  for (const field of [width, style, radius])
    expect(field.right).toBeCloseTo(color.right, 0);
  await expect(
    dialog.getByRole('heading', { name: 'Border', exact: true, level: 3 }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(
    pane.getByRole('button', { name: 'Edit Table Styles' }),
  ).toBeFocused();
});

test('Undo from the slide restores the original column count', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n::::gridContainer{#devices .wide}\n:::grid\nRouter\n:::\n::::\n\nOutro',
  );
  const grid = editor(page).getByRole('grid');
  const first = grid.getByRole('textbox', { name: 'Column 1 content' });
  const add = grid.getByRole('button', { name: 'Add column' });
  await expect(add).toBeVisible({ timeout: 3500 });
  await first.getByText('Router').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' address');
  await add.click();
  await expect(grid.getByRole('gridcell')).toHaveCount(2);
  await expect(first).toContainText('Router address');
  await editor(page).getByText('Intro', { exact: true }).click();
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z');
    await expect(grid.getByRole('gridcell')).toHaveCount(1, { timeout: 500 });
  }).toPass({ intervals: [100], timeout: 2200 });
  await expect(first).toContainText('Router address');
});

for (const [kind, body, title, edit] of [
  ['quotes', 'quoteContent', 'Quote', 'Edit Quotes Layout'],
  ['statements', 'statement', 'Statement', 'Edit Statement Layout'],
]) {
  test(`the ${title} controls sit above the content at narrow widths`, async ({
    page,
  }) => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 800 });
    await openSlide(
      page,
      `Intro\n\n::::${kind}{preset="1"}\n:::${body}\nText in the block\n:::\n::::\n\nOutro`,
    );
    const block = page.getByTestId(`directive-${kind}`);
    const settings = block.getByRole('button', { name: `${title} settings` });
    await expect(settings).toBeVisible({ timeout: 3500 });
    const action = block.getByRole('button', { name: edit });
    const text = block.getByText('Text in the block', { exact: true });
    await expect(text).toBeVisible();
    const width = await block.evaluate((el) => el.clientWidth);
    expect(
      await text.evaluate(
        (el) =>
          el.closest('[data-lexical-editor]')?.getBoundingClientRect().width,
      ),
    ).toBeGreaterThan(width / 2);
    const bottom = await action.evaluate(
      (el) => el.getBoundingClientRect().bottom,
    );
    expect(
      await text.evaluate((el) => el.getBoundingClientRect().top),
    ).toBeGreaterThanOrEqual(bottom);
    await settings.click();
    await expect(
      page.getByRole('menuitem', { name: 'Background Color' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
    await settings.hover();
    const grip = page.getByRole('button', { name: title + ' block actions' });
    await clickGrip(page, grip);
    for (const name of ['Insert paragraph after', 'Delete block']) {
      await expect(page.getByRole('menuitem', { name })).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(grip).toBeFocused();
    await action.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    if (size) await page.setViewportSize(size);
  });
}

for (const [kind, first, second, block] of [
  ['dividers', '***', '***', 'hr'],
  [
    'tables',
    '| First |\n| --- |\n| One |',
    '| Second |\n| --- |\n| Two |',
    'table',
  ],
]) {
  for (const key of ['Enter', 'Backspace']) {
    test(`${key} between two ${kind} acts at the slide caret`, async ({
      page,
    }) => {
      await openSlide(page, ['Intro', first, second, 'Outro'].join('\n\n'));
      const body = editor(page);
      const blocks = body.locator(block);
      await expect(blocks).toHaveCount(2);
      await body.getByText('Outro', { exact: true }).click();
      await page.keyboard.press('Home');
      // The editor must see Home before it decides whether Left enters a cell.
      await expect
        .poll(() =>
          body.evaluate((element) => {
            const lexical = Reflect.get(element, '__lexicalEditor');
            const state = lexical.getEditorState();
            return state.read(() => {
              const caret = state._selection?.anchor;
              return caret && [caret.getNode().getTextContent(), caret.offset];
            });
          }),
        )
        .toEqual(['Outro', 0]);
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await expect
        .poll(() =>
          body.evaluate((element) => {
            const caret = window.getSelection();
            return caret?.anchorNode === element && caret.anchorOffset === 2;
          }),
        )
        .toBe(true);
      await page.keyboard.press(key);
      if (key === 'Enter') {
        await page.keyboard.type('Between');
        await expect(body.locator(':scope > :nth-child(3)')).toHaveText(
          'Between',
        );
        await expect(blocks).toHaveCount(2);
      } else {
        await expect(blocks).toHaveCount(1);
        await expect(body.locator(':scope > p')).toHaveText(['Intro', 'Outro']);
      }
      if (kind === 'tables') {
        await expect(blocks.last()).toContainText('Two');
        await expect(body.getByText('One', { exact: true })).toHaveCount(
          key === 'Enter' ? 1 : 0,
        );
      }
    });
  }
}

test('a layout box keeps its dimensions and text after Apply', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n:::layout{width="75%" height="120px"}\nMap\n:::\n\nOutro',
  );
  await layoutBoxes(page).getByText('Map').click();
  const configure = editor(page).getByRole('button', { name: 'Configure' });
  await configure.click();
  const dialog = page.getByRole('dialog', { name: 'Edit Layout Box' });
  const width = dialog.getByRole('textbox', { name: 'Width' });
  await expect(width).toBeFocused();
  await expect(width).toHaveValue('75%');
  await width.fill('50%');
  await page.keyboard.press('Escape');
  await expect(configure).toBeFocused();
  await configure.click();
  await expect(width).toHaveValue('75%');
  await dialog.getByRole('textbox', { name: 'Height' }).fill('160');
  await page.setViewportSize({ width: 420, height: 700 });
  await expect(width).toBeInViewport({ ratio: 1 });
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { body } = await saved(page);
  expect(body).toContain('width="75%"');
  expect(body).toContain('height="160px"');
  expect(body).toContain('Map');
});

test('a table without a border stays unchanged on Apply', async ({ page }) => {
  await openSlide(
    page,
    'Intro\n\n| Day | Role |\n| --- | --- |\n| Friday | Guide |\n\nOutro',
  );
  await editor(page).getByRole('button', { name: 'Table settings' }).click();
  await page.getByRole('menuitem', { name: 'Block properties' }).click();
  await page.getByRole('button', { name: 'Edit Table Styles' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('spinbutton', { name: 'Border width' }),
  ).toHaveValue('0');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeDisabled();
});

test('the link address gets focus and explains an empty submission', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await editor(page).getByText('Intro').click();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox', { name: /Address/ })).toBeFocused();
  await dialog.getByRole('button', { name: 'Apply link' }).click();
  await expect(dialog.getByText('Enter an address')).toBeVisible();
});
