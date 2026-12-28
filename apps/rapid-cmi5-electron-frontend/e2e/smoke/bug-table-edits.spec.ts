import { expect, Page } from '@playwright/test';
import {
  append,
  button,
  editor,
  entry,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

const table = (rows: string[][], attributes = 'class="rc5-table"') => {
  const row = (tag: string, cells: string[]) =>
    `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
  const [head, ...body] = rows;
  return (
    `<table ${attributes}><thead>${row('th', head)}</thead>` +
    `<tbody>${body.map((cells) => row('td', cells)).join('')}</tbody></table>`
  );
};
const head = ['Lake', 'Depth'];
const como = ['Como', 'one'];
const garda = ['Garda', 'two'];
const iseo = ['Iseo', 'three'];
const lakes = [head, como, garda, iseo];
const namesOf = (rows: string[][]) => rows.map(([name]) => [name]);

const plain = (block: string, end = 'Outro') => `Intro\n\n${block}\n\n${end}`;
const settings = `---\ntitle: Trip\nanimations:\n${entry(1, 'a')}\n---\n\n`;
const tip = (content: string) => `:::tip\nInside\n\n${content}\n:::`;
const places = {
  'on the slide': plain,
  'in a tip': (content: string, end?: string) => plain(tip(content), end),
  'in an animation': (content: string, end?: string) =>
    settings + plain(`:::anim{#anim_a}\nInside\n\n${content}\n:::`, end),
  'in a layout box': (content: string, end?: string) =>
    plain(`:::layout\nInside\n\n${content}\n:::`, end),
  'in a tip in an animation': (content: string, end?: string) =>
    settings + plain(`::::anim{#anim_a}\n${tip(content)}\n::::`, end),
};

/** The slide as it is stored, without the key that the editor gives a node. */
const stored = async (page: Page) =>
  (await readProjectFile(page, slidePath))?.replace(
    /targetNodeKey: .*/,
    'targetNodeKey: ""',
  );
/** The table of the slide as it is stored. */
const storedTable = async (page: Page) =>
  /<table[^]*<\/table>/.exec((await stored(page)) ?? '')?.[0];

const cell = (page: Page, text: string) =>
  editor(page)
    .first()
    .locator('td, th')
    .filter({ has: page.getByText(text, { exact: true }) })
    .last();

/** Chooses an item in the menu of the row or the column of a cell. */
async function choose(
  page: Page,
  text: string,
  part: 'Row' | 'Column',
  item: string,
) {
  await cell(page, text).hover();
  const index = await cell(page, text).evaluate((element) =>
    element instanceof HTMLTableCellElement ? element.cellIndex - 1 : -1,
  );
  const trigger =
    part === 'Row'
      ? cell(page, text).locator('xpath=..').locator('[data-row-trigger]')
      : editor(page).first().locator(`th[data-col-trigger="${index}"]`).last();
  await trigger.hover();
  await trigger.getByTitle(`${part} menu`).click();
  await page.getByTitle(item, { exact: true }).click();
}
const deleteDepth = (page: Page) =>
  choose(page, 'two', 'Column', 'Delete this column');
const deleteLastRow = (page: Page) =>
  choose(page, 'Iseo', 'Row', 'Delete this row');

/** The rows of the table that the editor shows. */
const shown = (page: Page) =>
  editor(page)
    .first()
    .locator('table')
    .last()
    .locator('tr')
    .evaluateAll((rows) =>
      rows
        .map((row) =>
          [...row.children]
            .filter((part) => part.querySelector('[contenteditable="true"]'))
            .map((part) => part.textContent?.trim() ?? ''),
        )
        .filter((cells) => cells.length > 0),
    );
const expectShown = (page: Page, rows: string[][]) =>
  expect.poll(() => shown(page)).toEqual(rows);

for (const [place, write] of Object.entries(places)) {
  test(`edits of a table ${place} are saved at once`, async ({ page }) => {
    await openSlide(page, write(table(lakes)));
    await deleteDepth(page);
    await expectShown(page, namesOf(lakes));
    await save(page);
    expect(await storedTable(page)).toBe(table(namesOf(lakes)));

    await deleteLastRow(page);
    const rows = namesOf([head, como, garda]);
    await expectShown(page, rows);
    await save(page);
    expect(await storedTable(page)).toBe(table(rows));
  });
}

test('the settings and the removal of a table in a tip are saved at once', async ({
  page,
}) => {
  await openSlide(page, places['in a tip'](table(lakes)));
  await editor(page).first().getByLabel('Edit Table Styles').last().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Enable alternating row colors').check();
  await dialog.getByRole('button', { name: 'S', exact: true }).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  await save(page);
  const styled = await storedTable(page);
  expect(styled).toContain('data-striped="true"');
  expect(styled).toContain('data-content-width="small"');

  await editor(page)
    .first()
    .getByLabel('Edit Table Styles')
    .last()
    .locator('xpath=..')
    .getByLabel('delete')
    .click();
  await expect(editor(page).first().locator('table')).toHaveCount(0);
  await save(page);
  const text = await stored(page);
  expect(text).not.toContain('<table');
  expect(text).toContain('Intro');
  expect(text).toContain('Outro');
});

for (const place of ['on the slide', 'in a tip', 'in an animation'] as const) {
  const write = places[place];
  const edits: [string, (page: Page) => Promise<void>, string[][]][] = [
    ['a deleted column', deleteDepth, namesOf(lakes)],
    [
      'text typed in a cell',
      async (page) => {
        await cell(page, 'Garda').getByText('Garda', { exact: true }).click();
        await page.keyboard.press('End');
        await page.keyboard.type(' lake');
        await editor(page).getByText('Outro', { exact: true }).click();
      },
      [head, como, ['Garda lake', 'two'], iseo],
    ],
  ];
  for (const [name, change, rows] of edits) {
    test(`Undo and Redo of ${name} ${place} change the file too`, async ({
      page,
    }) => {
      await openSlide(page, write(table(lakes)));
      await change(page);
      await expectShown(page, rows);
      await save(page);
      expect(await storedTable(page)).toBe(table(rows));

      await expect(button(page, 'Undo')).toBeEnabled();
      for (const [control, expected] of [
        ['Undo', lakes],
        ['Redo', rows],
      ] as const) {
        // One press can take back less than the edit, and what the editor shows
        // has to be what a save stores after each of them.
        for (let press = 0; press < 5; press += 1) {
          if (await button(page, control).isDisabled()) break;
          await button(page, control).click();
          // The mark for an edit follows after a second.
          await page.waitForTimeout(1_200);
          if (await button(page, 'Save Files').isEnabled()) await save(page);
          const now = await shown(page);
          expect(await storedTable(page)).toBe(table(now));
          if (JSON.stringify(now) === JSON.stringify(expected)) break;
        }
        // An animation has a history of its own, which these buttons do not use
        // while the cursor is in the slide.
        if (place !== 'in an animation') await expectShown(page, expected);
      }
    });
  }
}

test('a new table in a tip is saved at once', async ({ page }) => {
  await openSlide(page, plain(':::tip\nInside\n:::'));
  await editor(page).getByText('Inside', { exact: true }).click();
  await page.keyboard.press('End');
  await button(page, 'Insert Table').click();
  const empty = Array(3).fill(['', '', '']);
  await expectShown(page, empty);
  await save(page);
  // An empty line comes with the table, so that the author can go on below it.
  expect(await stored(page)).toBe(places['in a tip'](`${table(empty)}\n\n`));
});

test('the source shows a column that was just deleted in a tip', async ({
  page,
}) => {
  const write = places['in a tip'];
  await openSlide(page, write(table(lakes)));
  await deleteDepth(page);
  await expectShown(page, namesOf(lakes));
  await button(page, 'Edit Markdown').click();
  const source = page.locator('.cm-content').first();
  await expect(source).toContainText('Garda');
  await expect(source).not.toContainText('two');
  await button(page, 'Edit Rich Text').click();
  await expectShown(page, namesOf(lakes));
  await append(page, 'Outro', ' end');
  await save(page);
  expect(await stored(page)).toBe(write(table(namesOf(lakes)), 'Outro end'));
});

for (const place of ['on the slide', 'in a tip'] as const) {
  test(`a table ${place} keeps the styles of its cells`, async ({ page }) => {
    const write = places[place];
    const styled =
      '<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody>' +
      '<tr><td style="width: 30%; padding: 4px; vertical-align: top; color: navy">Como</td></tr>' +
      '</tbody></table>';
    await openSlide(page, write(styled));
    await expectShown(page, [['Lake'], ['Como']]);
    // The mark for an edit follows after a second, so it is awaited here.
    await page.waitForTimeout(1_500);
    await expect(button(page, 'Save Files')).toBeDisabled();
    await append(page, 'Outro', ' end');
    await save(page);
    expect(await stored(page)).toBe(write(styled, 'Outro end'));
  });
}
