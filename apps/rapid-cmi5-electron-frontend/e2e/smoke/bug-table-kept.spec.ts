import { chooseMoreTool } from '../screens';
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

const table =
  '<table id="lakes" aria-label="Lakes &#x26; depths" class="rc5-table">' +
  '<caption style="caption-side: bottom"><strong>Deep</strong> lakes, 1 &#x3C; 2</caption>' +
  '<thead><tr><th>Lake</th><th>Depth</th></tr></thead><tbody>' +
  '<tr><td style="text-align: left">Como</td><td>one</td></tr></tbody></table>';
const markdownTable =
  '| Lake | Depth |\n| :-: | --: |\n| **Como** | one |\n| Garda | two |';

/** Writes a table with the lakes in one column and this style in each cell of another. */
const depths = (style: string, lakeStyle = '', como = 'Como') => {
  const row = (tag: string, lake: string, depth: string) =>
    `<tr><${tag}${lakeStyle}>${lake}</${tag}><${tag}${style}>${depth}</${tag}></tr>`;
  return (
    `<table class="rc5-table"><thead>${row('th', 'Lake', 'Depth')}</thead>` +
    `<tbody>${row('td', como, 'one')}${row('td', 'Garda', 'two')}</tbody></table>`
  );
};
const align = (value: string) => ` style="text-align: ${value}"`;

const slide = (block: string, end = 'Outro') => `Intro\n\n${block}\n\n${end}`;
const places: [string, (content: string, end?: string) => string][] = [
  ['on the slide', slide],
  [
    'in a tip',
    (content, end) => slide(`:::tip\nInside\n\n${content}\n:::`, end),
  ],
];
const [[, onSlide], [, inTip]] = places;

const stored = (page: Page) => readProjectFile(page, slidePath);

/** Presses a button in the menu of the column with this heading. */
async function alignColumn(page: Page, heading: string, title: string) {
  const cell = editor(page).first().locator('th').filter({ hasText: heading });
  await cell.last().hover();
  const index = await cell
    .last()
    .evaluate((element) =>
      element instanceof HTMLTableCellElement ? element.cellIndex - 1 : -1,
    );
  const trigger = editor(page)
    .first()
    .locator(`th[data-col-trigger="${index}"]`)
    .last();
  await trigger.hover();
  await trigger.getByTitle('Column menu').click();
  await page.getByTitle(title, { exact: true }).click();
  await page.keyboard.press('Escape');
}

/** The side on which the editor shows the text of a cell. */
const shownAlign = (page: Page, text: string) =>
  editor(page)
    .first()
    .getByText(text, { exact: true })
    .last()
    .evaluate((element) => getComputedStyle(element).textAlign);

for (const [place, write] of places) {
  test(`a table ${place} is saved as it was written`, async ({ page }) => {
    await openSlide(page, write(table));
    await append(page, 'Outro', ' end');
    await save(page);
    expect(await stored(page)).toBe(write(table, 'Outro end'));
  });

  test(`a Markdown table ${place} keeps the alignment of its columns`, async ({
    page,
  }) => {
    await openSlide(page, write(markdownTable));
    expect(await shownAlign(page, 'Garda')).toBe('center');
    await append(page, 'Outro', ' end');
    await save(page);
    const saved = depths(
      align('right'),
      align('center'),
      '<strong>Como</strong>',
    );
    expect(await stored(page)).toBe(write(saved, 'Outro end'));
  });

  test(`the source of a table ${place} shows its caption`, async ({ page }) => {
    await openSlide(page, write(table));
    await append(page, 'Outro', ' end');
    await chooseMoreTool(page, 'Edit Markdown');
    await expect(page.locator('.cm-content').first()).toContainText(
      '<caption style="caption-side: bottom"><strong>Deep</strong> lakes',
    );
    await button(page, 'Back to editor').click();
    await append(page, 'Outro end', ' now');
    await save(page);
    expect(await stored(page)).toBe(write(table, 'Outro end now'));
  });
}

test('a column on the slide is aligned with its menu', async ({ page }) => {
  await openSlide(page, onSlide(depths('')));
  for (const [title, side] of [
    ['Align center', 'center'],
    ['Align left', 'left'],
    ['Align right', 'right'],
  ]) {
    await alignColumn(page, 'Depth', title);
    await expect.poll(() => shownAlign(page, 'two')).toBe(side);
    await save(page);
    expect(await stored(page)).toBe(onSlide(depths(align(side))));
  }
});

test('a column that was aligned in a tip is saved with the tip', async ({
  page,
}) => {
  await openSlide(page, inTip(depths('')));
  await alignColumn(page, 'Depth', 'Align center');
  await expect.poll(() => shownAlign(page, 'two')).toBe('center');
  await append(page, 'Inside', ' now');
  await append(page, 'Outro', ' end');
  await save(page);
  expect(await stored(page)).toBe(
    inTip(depths(align('center')), 'Outro end').replace('Inside', 'Inside now'),
  );
});
