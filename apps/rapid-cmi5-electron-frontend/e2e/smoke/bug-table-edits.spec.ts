import { openBlockActions } from './support/properties';
import { lessonPreview, chooseMoreTool, chooseInsert } from '../screens';
import { expect, Locator, Page } from '@playwright/test';
import {
  append,
  button,
  editor,
  entry,
  openSlide,
  read,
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
/** A block that holds its text in a section. */
const section =
  (block: string, part: string, attributes = '') =>
  (content: string, end?: string) =>
    plain(
      `::::${block}\n:::${part}${attributes}\nInside\n\n${content}\n:::\n::::`,
      end,
    );
const everyPlace = {
  ...places,
  'in a tip in a tip': (content: string, end?: string) =>
    plain(`::::tip\n${tip(content)}\n::::`, end),
  'in an accordion': section(
    'accordion',
    'accordionContent',
    '{title="Visit"}',
  ),
  'in tabs': section('tabs', 'tabContent', '{title="Visit"}'),
  'in steps': section('steps', 'stepContent', '{title="Visit"}'),
  'in quotes': section('quotes{preset="1"}', 'quoteContent', '{author="Ann"}'),
  'in a grid': section('gridContainer', 'grid', '{size="6"}'),
};
/** The blocks that hold their text in sections. */
const sections = {
  tabs: ['tabs', 'tabContent', '{title="Tab"}'],
  steps: ['steps', 'stepContent', '{title="Step"}'],
  accordion: ['accordion', 'accordionContent', '{title="Fold"}'],
  quotes: ['quotes{preset="1"}', 'quoteContent', '{author="Ann"}'],
  grid: ['gridContainer', 'grid', '{size="6"}'],
} as const;
type Section = keyof typeof sections;
const kinds = Object.keys(sections) as Section[];
/** Puts content in a block with one section, whose marks are the colons. */
const inSection = (kind: Section, content: string, colons: string) => {
  const [block, part, attributes] = sections[kind];
  return `${colons}:${block}\n${colons}${part}${attributes}\n${content}\n${colons}\n${colons}:`;
};
const inTabs = (content: string, colons: string) =>
  inSection('tabs', content, colons);
const inGrid = (content: string, colons: string) =>
  inSection('grid', content, colons);
/** Blocks inside a block that keeps an Undo history of its own. */
const nestedPlaces = {
  'in a tip in tabs': (content: string) =>
    plain(
      `:::::tabs\n::::tabContent{title="Visit"}\n${tip(content)}\n::::\n:::::`,
    ),
  'in a layout box in steps': (content: string) =>
    plain(
      ':::::steps\n::::stepContent{title="Visit"}\n' +
        `:::layout\nInside\n\n${content}\n:::\n::::\n:::::`,
    ),
  'in a tip in an animation': places['in a tip in an animation'],
  'in tabs in an animation': (content: string) =>
    settings +
    plain(
      ':::::anim{#anim_a}\n::::tabs\n:::tabContent{title="Visit"}\n' +
        `Inside\n\n${content}\n:::\n::::\n:::::`,
    ),
  'in a grid in tabs': (content: string) =>
    plain(inTabs(inGrid(`Inside\n\n${content}`, ':::'), ':::::')),
  'in a tip in a grid in tabs': (content: string) =>
    plain(inTabs(inGrid(tip(content), '::::'), '::::::')),
};

/** The slide as it is stored, without the key that the editor gives a node. */
const stored = async (page: Page) =>
  (await readProjectFile(page, slidePath))?.replace(
    /targetNodeKey: .*/,
    'targetNodeKey: ""',
  );
/** Checks the whole slide. The order of the settings of an animation can change. */
const expectStored = async (page: Page, text: string) =>
  expect(read((await stored(page)) ?? null)).toEqual(read(text));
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
  const menu = trigger.getByTitle(`${part} menu`);
  await menu.hover();
  await menu.click();
  await page.getByTitle(item, { exact: true }).click();
}
const deleteDepth = (page: Page) =>
  choose(page, 'two', 'Column', 'Delete this column');
const deleteLastRow = (page: Page) =>
  choose(page, 'Iseo', 'Row', 'Delete this row');

const removeTable = async (page: Page) => {
  const settings = editor(page)
    .first()
    .getByRole('button', { name: 'Table settings', exact: true })
    .last();
  await openBlockActions(page, settings);
  await page.getByRole('menuitem', { name: 'Delete block' }).click();
};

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

/** Opens a slide with the table and returns the errors of the page from then on. */
async function openLakes(
  page: Page,
  place: string,
  write: (content: string) => string,
) {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await openSlide(page, write(table(lakes)));
  if (place === 'in an accordion')
    await expect(button(page, 'Visit')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  await expectShown(page, lakes);
  // The mark for an edit follows after a second. Opening is not an edit.
  await page.waitForTimeout(1_500);
  await expect(button(page, 'Save Files')).toBeDisabled();
  expect(errors).toEqual([]);
  return errors;
}

for (const [place, write] of Object.entries(everyPlace)) {
  test(`edits of a table ${place} are saved at once`, async ({ page }) => {
    const errors = await openLakes(page, place, write);
    await deleteDepth(page);
    await expectShown(page, namesOf(lakes));
    await save(page);
    expect(await storedTable(page)).toBe(table(namesOf(lakes)));

    await deleteLastRow(page);
    const rows = namesOf([head, como, garda]);
    await expectShown(page, rows);
    await save(page);
    expect(await storedTable(page)).toBe(table(rows));
    expect(errors).toEqual([]);
  });
}

// The last row can hide a change that is not saved, so these are other rows.
for (const [place, write] of Object.entries(nestedPlaces)) {
  test(`a deleted middle and first row ${place} are saved at once`, async ({
    page,
  }) => {
    const errors = await openLakes(page, place, write);
    for (const [name, rows] of [
      ['Garda', [head, como, iseo]],
      ['Como', [head, iseo]],
    ] as const) {
      await choose(page, name, 'Row', 'Delete this row');
      await expectShown(page, [...rows]);
      await save(page);
      await expectStored(page, write(table([...rows])));
      await expectShown(page, [...rows]);
    }
    expect(errors).toEqual([]);
  });
}

for (const outer of kinds) {
  test(`a table in any section inside ${outer} is shown, edited and previewed`, async ({
    page,
  }) => {
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    const rowsOf = (inner: Section) =>
      ['one', 'two', 'three'].map((depth) => [`${inner} ${depth}`]);
    const write = (tableOf: (inner: Section) => string[][]) =>
      plain(
        inSection(
          outer,
          kinds
            .map((inner) =>
              inSection(inner, table([['Lake'], ...tableOf(inner)]), ':::'),
            )
            .join('\n\n'),
          ':::::',
        ),
      );
    /** Opens what starts closed, the outer block first. */
    const unfold = async (view: Locator) => {
      const folds = view.getByRole('button', { name: 'Fold', exact: true });
      const count = outer === 'accordion' ? 2 : 1;
      for (let index = 0; index < count; index += 1) {
        await expect(folds.nth(index)).toBeVisible();
        if ((await folds.nth(index).getAttribute('aria-expanded')) !== 'true') {
          await folds.nth(index).click();
        }
      }
    };
    const expectRows = async (view: Locator, rows: string[][][]) => {
      await expect(view.getByText('An error was thrown')).toHaveCount(0);
      for (const [text] of rows.flat()) {
        await expect(view.getByText(text, { exact: true })).toBeVisible();
      }
    };

    await openSlide(page, write(rowsOf));
    const view = editor(page).first();
    await unfold(view);
    await expectRows(view, kinds.map(rowsOf));
    // Size containment on a table must not collapse its centred quote.
    await expect(cell(page, 'quotes two')).toBeVisible();
    // The mark for an edit follows after a second. Opening is not an edit.
    await page.waitForTimeout(1_500);
    await expect(button(page, 'Save Files')).toBeDisabled();

    const kept = (inner: Section) =>
      rowsOf(inner).filter(([text]) => !text.endsWith('two'));
    for (const inner of kinds) {
      await choose(page, `${inner} two`, 'Row', 'Delete this row');
      await expect(view.getByText(`${inner} two`, { exact: true })).toHaveCount(
        0,
      );
    }
    await save(page);
    await expectStored(page, write(kept));
    await expectRows(view, kinds.map(kept));

    await button(page, 'Preview').click();
    await expect(lessonPreview(page).getByRole('main')).toBeVisible();
    await unfold(lessonPreview(page));
    await expectRows(lessonPreview(page), kinds.map(kept));
    expect(errors).toEqual([]);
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

  await removeTable(page);
  await expect(editor(page).first().locator('table')).toHaveCount(0);
  await save(page);
  const text = await stored(page);
  expect(text).not.toContain('<table');
  expect(text).toContain('Intro');
  expect(text).toContain('Outro');
});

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

/** Presses Undo or Redo until the editor shows the rows, which it has to reach. */
async function pressUntilShown(
  page: Page,
  control: 'Undo' | 'Redo',
  rows: string[][],
  afterEach: () => Promise<void> = async () => undefined,
) {
  // One press can take back less than the edit.
  for (let press = 0; press < 5; press += 1) {
    await expect(button(page, control)).toBeEnabled();
    await button(page, control).click();
    // The mark for an edit follows after a second.
    await page.waitForTimeout(1_200);
    await afterEach();
    if (JSON.stringify(await shown(page)) === JSON.stringify(rows)) return;
  }
  await expectShown(page, rows);
}

for (const place of [
  'on the slide',
  'in a tip',
  'in a tip in a tip',
] as const) {
  const write = everyPlace[place];
  for (const [name, change, rows] of edits) {
    test(`Undo and Redo of ${name} ${place} change the file too`, async ({
      page,
    }) => {
      await openSlide(page, write(table(lakes)));
      await change(page);
      await expectShown(page, rows);
      await save(page);
      await expectStored(page, write(table(rows)));

      // What the editor shows has to be what a save stores after each press.
      const compare = async () => {
        if (await button(page, 'Save Files').isEnabled()) await save(page);
        await expectStored(page, write(table(await shown(page))));
      };
      await pressUntilShown(page, 'Undo', lakes, compare);
      await pressUntilShown(page, 'Redo', rows, compare);
    });
  }
}

/** Types in the block, saves, and checks that the whole table is still there. */
async function expectKeptAfterTyping(
  page: Page,
  write: (content: string) => string,
) {
  // Leaving the block writes all of it to the slide.
  await append(page, 'Inside', ' now');
  await editor(page).getByText('Outro', { exact: true }).click();
  await save(page);
  await expectStored(page, write(table(lakes)).replace('Inside', 'Inside now'));
  await expectShown(page, lakes);
}

for (const place of [
  'in a tip',
  'in a layout box',
  'in a tip in a tip',
  'in a tip in an animation',
  'in an animation',
  'in an accordion',
  'in tabs',
  'in steps',
  'in quotes',
  'in a grid',
  'in a tip in tabs',
  'in a layout box in steps',
  'in a tip in a grid in tabs',
] as const) {
  test(`Undo brings a removed table ${place} back for good`, async ({
    page,
  }) => {
    const write = { ...everyPlace, ...nestedPlaces }[place];
    await openLakes(page, place, write);
    await removeTable(page);
    await expectShown(page, []);
    await pressUntilShown(page, 'Undo', lakes);
    await expectKeptAfterTyping(page, write);
  });
}

for (const place of [
  'in a tip in tabs',
  'in a layout box in steps',
  'in a tip in a grid in tabs',
] as const) {
  test(`Undo brings a deleted column ${place} back after a save`, async ({
    page,
  }) => {
    const write = nestedPlaces[place];
    await openLakes(page, place, write);
    await deleteDepth(page);
    await save(page);
    await expectStored(page, write(table(namesOf(lakes))));
    await pressUntilShown(page, 'Undo', lakes);
    await expectKeptAfterTyping(page, write);
  });
}

const inAnimation = places['in an animation'];
for (const [name, change, rows] of edits) {
  // An animation has a history of its own, which the buttons use only while the
  // cursor is in it.
  test(`Undo and Redo of ${name} work inside an animation`, async ({
    page,
  }) => {
    await openSlide(page, inAnimation(table(lakes)));
    await change(page);
    await expectShown(page, rows);
    await editor(page).getByText('Inside', { exact: true }).click();
    await pressUntilShown(page, 'Undo', lakes);
    await pressUntilShown(page, 'Redo', rows);
    await editor(page).getByText('Outro', { exact: true }).click();
    await save(page);
    await expectStored(page, inAnimation(table(rows)));
  });
}

type SlideEdit = [string, (page: Page) => Promise<void>, string];
const slideEdits: SlideEdit[] = [
  ...edits.map(
    ([name, change, rows]): SlideEdit => [
      name,
      change,
      inAnimation(table(rows)),
    ],
  ),
  [
    'text beside a table',
    (page) => append(page, 'Inside', ' now'),
    inAnimation(table(lakes)).replace('Inside', 'Inside now'),
  ],
];
for (const [name, change, changed] of slideEdits) {
  test(`Undo on the slide takes ${name} in an animation out of the file`, async ({
    page,
  }) => {
    await openSlide(page, inAnimation(table(lakes)));
    await change(page);
    await editor(page).getByText('Outro', { exact: true }).click();
    await save(page);
    await expectStored(page, changed);

    for (let press = 0; press < 5; press += 1) {
      if (await button(page, 'Undo').isDisabled()) break;
      await button(page, 'Undo').click();
    }
    await expect(button(page, 'Undo')).toBeDisabled();
    await save(page);
    await expectStored(page, inAnimation(table(lakes)));
    // The animation shows the text that came back after the save.
    await expectShown(page, lakes);
    await expect(
      editor(page).getByText('Inside', { exact: true }),
    ).toBeVisible();
  });
}

test('a new table in a tip is saved at once', async ({ page }) => {
  await openSlide(page, plain(':::tip\nInside\n:::'));
  await editor(page).getByText('Inside', { exact: true }).click();
  await page.keyboard.press('End');
  await chooseInsert(page, 'Table');
  const empty = Array(3).fill(['', '', '']);
  await expectShown(page, empty);
  await save(page);
  // An empty line comes with the table, so that the author can go on below it.
  expect(await stored(page)).toBe(places['in a tip'](`${table(empty)}\n\n`));
});

for (const [name, write, source] of [
  ['HTML in a tip in tabs', nestedPlaces['in a tip in tabs'], table(lakes)],
  [
    'pipes in a tip in tabs',
    nestedPlaces['in a tip in tabs'],
    [
      '| Lake | Depth |',
      '| --- | --- |',
      '| Como | one |',
      '| Garda | two |',
      '| Iseo | three |',
    ].join('\n'),
  ],
  [
    'a tip in columns',
    (text: string) => plain(inGrid(tip(text), '::::')),
    table(lakes),
  ],
  [
    'a tip in an accordion',
    (text: string) => plain(inSection('accordion', tip(text), '::::')),
    table(lakes),
  ],
  ['columns in tabs', nestedPlaces['in a grid in tabs'], table(lakes)],
  [
    'a layout box in steps',
    nestedPlaces['in a layout box in steps'],
    table(lakes),
  ],
] as const) {
  test(`a table survives a change in Edit Markdown with ${name}`, async ({
    page,
  }) => {
    await openSlide(page, write(source));
    await expectShown(page, lakes);
    await chooseMoreTool(page, 'Edit Markdown');
    const markdown = page.locator('.cm-content').first();
    await expect(markdown).toContainText('Garda');
    await markdown.focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('!');
    await button(page, 'Back to editor').click();
    await expect(
      editor(page).getByText('Outro!', { exact: true }),
    ).toBeVisible();
    await expectShown(page, lakes);
    await save(page);
    expect(await stored(page)).toBe(
      write(table(lakes)).replace('Outro', 'Outro!'),
    );
  });
}

test('the source shows a column that was just deleted in a tip', async ({
  page,
}) => {
  const write = places['in a tip'];
  await openSlide(page, write(table(lakes)));
  await deleteDepth(page);
  await expectShown(page, namesOf(lakes));
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await expect(source).toContainText('Garda');
  await expect(source).not.toContainText('two');
  await button(page, 'Back to editor').click();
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
