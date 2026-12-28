import { expect, Page } from '@playwright/test';
import {
  append,
  button,
  editor,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

const YELLOW = 'background-color: #fffc66';
const CENTER = 'text-align: center';
/** A table with a cell for a lake, which can have a style. */
const table = (style = '', lake = 'Garda', attributes = 'class="rc5-table"') =>
  `<table ${attributes}><thead><tr><th>Lake</th><th>Depth</th></tr></thead>` +
  '<tbody><tr><td>Como</td><td>one</td></tr>' +
  `<tr><td${style && ` style="${style}"`}>${lake}</td><td>two</td></tr></tbody></table>`;
const places = {
  'on the slide': (content: string, end = 'Outro') =>
    `Intro\n\n${content}\n\n${end}`,
  'in a tip': (content: string, end = 'Outro') =>
    `Intro\n\n:::tip\nInside\n\n${content}\n:::\n\n${end}`,
};

const cell = (page: Page, text: string) =>
  editor(page)
    .first()
    .locator('td')
    .filter({ has: page.getByText(text, { exact: true }) })
    .last();
const enter = (page: Page, text: string) =>
  cell(page, text).getByText(text, { exact: true }).click();

/** Holds the mouse button down as an author does, so a control that goes away is missed. */
const align = (page: Page, text: string, label: string) =>
  cell(page, text).getByLabel(label).click({ delay: 100, timeout: 10_000 });
const openPicker = (page: Page, text: string) =>
  cell(page, text).getByLabel('split').click({ delay: 100, timeout: 10_000 });
const pick = async (page: Page, text: string, label = 'Pick #fffc66') => {
  await openPicker(page, text);
  await page.getByLabel(label).click({ delay: 100, timeout: 10_000 });
  await expect(page.getByLabel(label)).toBeHidden();
};

const look = (page: Page, text: string) =>
  cell(page, text).evaluate((element) => {
    const line = element.querySelector('p');
    if (!line) throw new Error('The cell shows no text');
    return {
      color: getComputedStyle(element).backgroundColor,
      align: getComputedStyle(line).textAlign,
    };
  });
const plain = { color: 'rgba(0, 0, 0, 0)', align: 'left' };
const yellow = { ...plain, color: 'rgb(255, 252, 102)' };
const centered = { ...plain, align: 'center' };

type Tool = [
  string,
  (page: Page, text: string) => Promise<void>,
  string,
  typeof plain,
];
const tools: Tool[] = [
  [
    'alignment',
    (page, text) => align(page, text, 'Align Center'),
    CENTER,
    centered,
  ],
  ['color', (page, text) => pick(page, text), YELLOW, yellow],
];

const expectStored = async (page: Page, text: string) =>
  expect(await readProjectFile(page, slidePath)).toBe(text);

for (const [place, write] of Object.entries(places)) {
  for (const [name, use, style, shown] of tools) {
    test(`the ${name} of a cell ${place} is saved`, async ({ page }) => {
      await openSlide(page, write(table()));
      await enter(page, 'Garda');
      await use(page, 'Garda');
      await expect.poll(() => look(page, 'Garda')).toEqual(shown);
      await save(page);
      await expectStored(page, write(table(style)));
    });

    test(`the ${name} of a cell ${place} is saved with text typed around it`, async ({
      page,
    }) => {
      await openSlide(page, write(table()));
      await enter(page, 'Garda');
      await page.keyboard.press('End');
      await page.keyboard.type(' lake');
      await use(page, 'Garda lake');
      // The cursor is back in the cell, so the author can go on.
      await page.keyboard.type(' now');
      await editor(page).getByText('Outro', { exact: true }).click();
      await expect.poll(() => look(page, 'Garda lake now')).toEqual(shown);
      await save(page);
      await expectStored(page, write(table(style, 'Garda lake now')));
    });

    test(`Undo and Redo of the ${name} of a cell ${place} change the file too`, async ({
      page,
    }) => {
      await openSlide(page, write(table()));
      await enter(page, 'Garda');
      await use(page, 'Garda');
      await editor(page).getByText('Outro', { exact: true }).click();
      await save(page);
      await expectStored(page, write(table(style)));

      /** What the editor shows has to be what a save stores after each press. */
      const pressUntil = async (
        control: 'Undo' | 'Redo',
        end: typeof plain,
      ) => {
        for (let press = 0; press < 5; press += 1) {
          await expect(button(page, control)).toBeEnabled();
          await button(page, control).click();
          // The mark for an edit follows after a second.
          await page.waitForTimeout(1_200);
          if (await button(page, 'Save Files').isEnabled()) await save(page);
          const now = await look(page, 'Garda');
          const isChanged = JSON.stringify(now) === JSON.stringify(shown);
          await expectStored(page, write(table(isChanged ? style : '')));
          if (JSON.stringify(now) === JSON.stringify(end)) return;
        }
        expect(await look(page, 'Garda')).toEqual(end);
      };
      await pressUntil('Undo', plain);
      await pressUntil('Redo', shown);
    });

    for (const how of ['the button', 'the keyboard']) {
      test(`Undo with ${how} takes back the ${name} of a cell ${place} with the cursor in it`, async ({
        page,
      }) => {
        await openSlide(page, write(table()));
        await enter(page, 'Garda');
        await use(page, 'Garda');
        await expect.poll(() => look(page, 'Garda')).toEqual(shown);
        await expect(button(page, 'Undo')).toBeEnabled();
        const undo = async () => {
          if (how === 'the button') await button(page, 'Undo').click();
          else await page.keyboard.press('Control+z');
          // The mark for an edit follows after a second.
          await page.waitForTimeout(1_200);
        };
        await undo();
        expect(await look(page, 'Garda')).toEqual(plain);
        await append(page, 'Outro', ' end');
        await save(page);
        await expectStored(page, write(table(), 'Outro end'));
      });
    }
  }

  /** Presses Undo as often as it takes for a change of the table with the cursor. */
  const undoInCell = async (page: Page, text: string) => {
    await enter(page, text);
    for (let press = 0; press < 2; press += 1) {
      await page.keyboard.press('Control+z');
      // The mark for an edit follows after a second.
      await page.waitForTimeout(1_200);
    }
  };

  test(`Undo in a cell ${place} leaves text elsewhere on the slide`, async ({
    page,
  }) => {
    await openSlide(page, write(table()));
    await append(page, 'Outro', ' end');
    await undoInCell(page, 'Garda');
    // The cursor is still in the cell.
    await page.keyboard.press('End');
    await page.keyboard.type(' lake');
    await save(page);
    await expectStored(page, write(table('', 'Garda lake'), 'Outro end'));
  });

  test(`Undo in a cell ${place} leaves the alignment in another table`, async ({
    page,
  }) => {
    const other = write(table('', 'Iseo'));
    await openSlide(page, `${write(table(), 'Between')}\n\n${other}`);
    await enter(page, 'Garda');
    await align(page, 'Garda', 'Align Center');
    await undoInCell(page, 'Iseo');
    expect(await look(page, 'Garda')).toEqual(centered);
    await save(page);
    await expectStored(page, `${write(table(CENTER), 'Between')}\n\n${other}`);
  });

  test(`the color of a cell ${place} is changed and removed without its other styles`, async ({
    page,
  }) => {
    const styles = 'width: 30%; padding: 4px; color: navy';
    await openSlide(page, write(table(styles)));
    await enter(page, 'Garda');
    await pick(page, 'Garda');
    await save(page);
    await expectStored(page, write(table(`${styles}; ${YELLOW}`)));
    await enter(page, 'Garda');
    await pick(page, 'Garda', 'No background color (clear)');
    await save(page);
    await expectStored(page, write(table(styles)));
  });
}

const inGrid = (content: string) =>
  `Intro\n\n::::gridContainer\n:::grid{size="6"}\nInside\n\n${content}\n:::\n::::\n\nOutro`;

// The sections of a grid keep their steps for Undo apart from those of the slide.
test('the tools of a cell in a grid are saved and Undo takes them back', async ({
  page,
}) => {
  const write = inGrid;
  await openSlide(page, write(table()));
  await enter(page, 'Garda');
  await pick(page, 'Garda');
  await save(page);
  await expectStored(page, write(table(YELLOW)));
  await enter(page, 'Garda');
  await align(page, 'Garda', 'Align Center');
  await expect
    .poll(() => look(page, 'Garda'))
    .toEqual({ ...yellow, align: 'center' });
  await expect(async () => {
    await page.keyboard.press('Control+z');
    expect(await look(page, 'Garda')).toEqual(yellow);
  }).toPass({ intervals: [500], timeout: 5_000 });
  await save(page);
  await expectStored(page, write(table(YELLOW)));
});

test('a second Undo from a cell in a grid stores the text that it shows', async ({
  page,
}) => {
  await openSlide(page, inGrid(table()));
  await enter(page, 'Garda');
  await page.keyboard.press('End');
  for (let letter = 0; letter < 'Garda'.length; letter += 1) {
    await page.keyboard.press('Backspace');
  }
  await enter(page, 'Como');
  await expect(cell(page, 'Garda')).toHaveCount(0);
  for (let press = 0; press < 2; press += 1) {
    await page.keyboard.press('Control+z');
    await expect(cell(page, 'Garda')).toBeVisible();
    // The mark for an edit follows after a second.
    await page.waitForTimeout(1_200);
  }
  // The cursor is still in the cell.
  await page.keyboard.press('End');
  await page.keyboard.type(' lake');
  await save(page);
  await expectStored(page, inGrid(table().replace('Como', 'Como lake')));
});

test('Undo of a new row in a grid leaves the screen and the file alike', async ({
  page,
}) => {
  await openSlide(page, inGrid(table()));
  await enter(page, 'Garda');
  await page.keyboard.press('End');
  await page.keyboard.type(' ABC');
  await editor(page).getByText('Outro', { exact: true }).click();
  await save(page);
  const typed = inGrid(table('', 'Garda ABC'));
  await expectStored(page, typed);

  const rows = editor(page).first().locator('tbody tr');
  await enter(page, 'Garda ABC');
  // The button under the table adds a row and puts the cursor in it.
  await editor(page).locator('tfoot button').click();
  await expect(rows).toHaveCount(4);
  for (let press = 0; press < 5; press += 1) {
    await page.keyboard.press('Control+z');
    // The mark for an edit follows after a second.
    await page.waitForTimeout(1_200);
  }
  await expect(rows).toHaveCount(3);
  // The presses after the first one take the typed text back, on the screen too.
  await expect(cell(page, 'Garda')).toBeVisible();
  if (await button(page, 'Save Files').isEnabled()) await save(page);
  await expectStored(page, inGrid(table()));
});

test('Redo outside a tip brings back an alignment that Undo took back in the cell', async ({
  page,
}) => {
  const write = places['in a tip'];
  await openSlide(page, write(table()));
  await enter(page, 'Garda');
  await align(page, 'Garda', 'Align Center');
  // A second press finds nothing more to take back.
  for (let press = 0; press < 2; press += 1) {
    await page.keyboard.press('Control+z');
    // The mark for an edit follows after a second.
    await page.waitForTimeout(1_200);
  }
  expect(await look(page, 'Garda')).toEqual(plain);
  await editor(page).getByText('Outro', { exact: true }).click();
  // In a block, the first press leaves the slide as it is.
  for (let press = 0; press < 2; press += 1) {
    await button(page, 'Redo').click();
    await page.waitForTimeout(1_200);
  }
  expect(await look(page, 'Garda')).toEqual(centered);
  await save(page);
  await expectStored(page, write(table(CENTER)));
});

test('a color typed in the picker is one step for Undo', async ({ page }) => {
  const write = places['on the slide'];
  await openSlide(page, write(table()));
  await enter(page, 'Garda');
  await openPicker(page, 'Garda');
  const input = page.locator('.MuiPopover-root input');
  for (const color of ['#FF0000', '#00FF00']) {
    await input.fill(color);
    await expect(input).toHaveValue(color);
  }
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();
  await save(page);
  await expectStored(page, write(table('background-color: #00ff00')));
  await button(page, 'Undo').click();
  await expect.poll(() => look(page, 'Garda')).toEqual(plain);
  await save(page);
  await expectStored(page, write(table()));
});
