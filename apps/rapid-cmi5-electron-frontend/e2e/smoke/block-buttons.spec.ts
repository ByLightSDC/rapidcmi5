import { chooseBlockWidth } from './support/properties';

import { chooseMoreTool } from '../screens';
import { slideText } from './support/replaceText';
import {
  openCourse,
  openSlide as goToSlide,
  richText,
  save,
} from './support/slides';
import { expect, test, type Locator, type Page } from './support/test';

const slide = `:::tip{title="Folds" collapse="open"}
This one folds.
:::

::::accordion
:::accordionContent{title="Harbour"}
Boats wait here.
:::
::::

::::tabs
${['Harbour', 'Lighthouse', 'Weather station', 'Boat house', 'Tide tables']
  .map((title) => `:::tabContent{title="${title}"}\nAbout this place.\n:::`)
  .join('\n\n')}
::::

::::gridContainer
:::grid
Left cell
:::

:::grid
Right cell
:::
::::`;

const cells = (texts: string[], colons = ':::') =>
  `${colons}:gridContainer
${texts.map((text) => `${colons}grid\n${text}\n${colons}`).join('\n\n')}
${colons}:`;

const callout = ':::tip{title="Tides"}\nCheck the tide.\n:::';

async function openSlide(page: Page, markdown = slide, shown = 'Right cell') {
  await openCourse(page, ['Ready']);
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(markdown);
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  await expect(richText(page).getByText(shown).first()).toBeVisible();
}

/** Whether a click at the middle of the element, or at its right end, reaches it. */
const isFree = (element: Locator) =>
  element.evaluate((node) => {
    node.scrollIntoView({ block: 'center' });
    const box = node.getBoundingClientRect();
    const y = box.top + box.height / 2;
    return [box.left + box.width / 2, box.right - 2].every((x) => {
      const top = document.elementFromPoint(x, y);
      return !!top && (node.contains(top) || top.contains(node));
    });
  });

test('the buttons of a block leave its title, tabs and cells free', async ({
  page,
}) => {
  await openSlide(page);
  const text = richText(page);
  for (const icon of await text
    .locator('.MuiAccordionSummary-expandIconWrapper')
    .all()) {
    expect(await isFree(icon)).toBe(true);
  }
  for (const tab of await text.getByRole('tab').all()) {
    expect(await isFree(tab)).toBe(true);
  }
  const cell = text.getByText('Right cell');
  expect(
    await cell.evaluate((node) => {
      const box = node.closest('p')?.getBoundingClientRect();
      const buttons = [
        ...document.querySelectorAll('button[data-rc-block-actions]'),
      ].map((button) => button.getBoundingClientRect());
      return buttons.some(
        (button) =>
          !!box &&
          button.left < box.right &&
          button.right > box.left &&
          button.top < box.bottom &&
          button.bottom > box.top,
      );
    }),
  ).toBe(false);
});

test('the Tab key reaches every button of a block', async ({ page }) => {
  await openSlide(page);
  const groups = await richText(page)
    .locator('button[data-rc-block-actions]')
    .all();
  expect(groups).toHaveLength(4);
  for (const last of groups) {
    const count = await last.evaluate((node) => {
      let group = node.parentElement;
      while (
        group &&
        !group.hasAttribute('data-rc-block-header') &&
        getComputedStyle(group).position !== 'absolute'
      ) {
        group = group.parentElement;
      }
      group?.setAttribute('data-checked-group', '');
      return Array.from(group?.querySelectorAll('button') ?? []).filter(
        (control) => getComputedStyle(control).visibility !== 'hidden',
      ).length;
    });
    const header = await last.evaluate(
      (node) => !!node.closest('[data-rc-block-header]'),
    );
    expect(count).toBeGreaterThanOrEqual(header ? 1 : 3);
    await last.focus();
    const reached = new Set<string>();
    for (let step = 0; step < count; step++) {
      reached.add(
        await page.evaluate(() => {
          const button = document.activeElement;
          const group = button?.closest('[data-checked-group]');
          return group
            ? String(
                [...group.querySelectorAll('button')].indexOf(
                  button as HTMLButtonElement,
                ),
              )
            : 'outside';
        }),
      );
      await page.keyboard.press('Shift+Tab');
    }
    expect(reached.size).toBe(count);
    expect(reached).not.toContain('outside');
    await last.evaluate((node) =>
      node
        .closest('[data-checked-group]')
        ?.removeAttribute('data-checked-group'),
    );
  }
});

test('alignment in the grid header edits only the focused column', async ({
  page,
}) => {
  await openSlide(page, cells(['One', 'Two']), 'Two');
  const text = richText(page);
  await text.getByText('Two', { exact: true }).click();
  await text.getByRole('button', { name: 'Align Right' }).click();
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await expect(source.locator('.cm-line')).toHaveText(
    cells(['One', 'Two'])
      .replace(':::grid\nTwo', ':::grid{textAlign="right"}\nTwo')
      .split('\n'),
  );
});

test('a grid button works while the last of four cells has the cursor', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 1000 });
  await openSlide(page, cells(['One', 'Two', 'Three', 'Four']), 'Four');
  const text = richText(page);
  await text.getByText('Four').click();
  await expect(text.getByRole('button', { name: 'Align Right' })).toBeVisible();
  await chooseBlockWidth(page, text, 'Cancel');
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(page.locator('.cm-content').first()).toContainText('Four');
  await expect(page.locator('.cm-content').first()).not.toContainText(
    'textAlign',
  );
});

const inside = (outer: string, section: string, content: string) =>
  `::::::${outer}\n:::::${section}{title="Outer"}\n${content}\n:::::\n::::::`;
const fourCells = cells(['One', 'Two', 'Three', 'Four']);
const nested: [name: string, markdown: string, cursorIn: string][] = [
  ['a row of four cells', fourCells, 'Four'],
  ['a grid in a grid', cells([cells(['One', 'Two'])], ':::::'), 'Two'],
  [
    'a grid in a narrow cell',
    cells([cells(['One', 'Two']), 'Three', 'Four'], ':::::'),
    'Two',
  ],
  ['a grid in a tab', inside('tabs', 'tabContent', fourCells), 'Four'],
  ['a grid in a step', inside('steps', 'stepContent', fourCells), 'Four'],
  [
    'a grid in an accordion',
    inside('accordion', 'accordionContent', fourCells),
    'Four',
  ],
  [
    'a table in a tab',
    inside('tabs', 'tabContent', '| Bay |\n| --- |\n| North |'),
    'North',
  ],
  [
    'callouts side by side',
    cells([callout, callout], ':::::'),
    'Check the tide.',
  ],
  [
    'callouts in a row of four cells',
    cells([callout, callout, callout, callout], ':::::'),
    'Check the tide.',
  ],
];

for (const [name, markdown, cursorIn] of nested) {
  test(`no button covers another in ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 1000 });
    await openSlide(page, markdown, cursorIn);
    const text = richText(page);
    await text.getByText(cursorIn).first().click();
    await expect(
      text.getByRole('button', { name: 'Align Right' }).first(),
    ).toBeVisible();
    await expect
      .poll(() =>
        text.locator('.MuiIconButton-root:visible').evaluateAll((buttons) =>
          buttons
            .filter((button) => {
              const box = button.getBoundingClientRect();
              const top = document
                .elementFromPoint(
                  box.left + box.width / 2,
                  box.top + box.height / 2,
                )
                ?.closest('button');
              return !!top && top !== button;
            })
            .map((button) => button.getAttribute('aria-label')),
        ),
      )
      .toEqual([]);
  });
}

test('a grid and tabs in a statement keep their width', async ({ page }) => {
  const tabs = '::::tabs\n:::tabContent{title="Bay"}\nWest\n:::\n::::';
  await openSlide(
    page,
    [fourCells, tabs]
      .map(
        (block) =>
          `::::::statements{preset="2"}\n:::::statement\n${block}\n:::::\n::::::`,
      )
      .join('\n\n'),
    'Four',
  );
  for (const block of [
    richText(page).getByRole('grid'),
    richText(page).getByTestId('directive-tabs'),
  ]) {
    const width = await block.evaluate(
      (node) => node.getBoundingClientRect().width,
    );
    expect(width).toBeGreaterThan(80);
  }
});

const longTitle = 'A rather long title that needs all the room of its row';
const titledBlocks = [
  `:::tip{title="${longTitle}" collapse="open"}\nCallout text\n:::`,
  `::::accordion\n:::accordionContent{title="${longTitle}"}\nFold text\n:::\n::::`,
  `::::tabs\n:::tabContent{title="${longTitle}"}\nTab text\n:::\n\n:::tabContent{title="Pier"}\nPier text\n:::\n::::`,
  `::::steps\n:::stepContent{title="${longTitle}"}\nStep text\n:::\n\n:::stepContent{title="Pier"}\nPier text\n:::\n::::`,
  cells(['Cell text', 'Other cell']),
];
const sideBySide = (count: number) =>
  titledBlocks
    .map((block) => cells(Array<string>(count).fill(block), ':::::'))
    .join('\n\n');
const together = titledBlocks.join('\n\n');
const placements: [name: string, markdown: string][] = [
  ['on the slide', together],
  ['in two columns', sideBySide(2)],
  ['in three columns', sideBySide(3)],
  ['in a tab', inside('tabs', 'tabContent', together)],
  ['in a step', inside('steps', 'stepContent', together)],
  ['in an accordion', inside('accordion', 'accordionContent', together)],
  [
    'in a callout',
    `::::::tip{title="${longTitle}" collapse="open"}\n${together}\n::::::`,
  ],
];

/**
 * The controls and titles that something else covers, at the middle or just
 * inside one of the four edges.
 */
const covered = (text: Locator) =>
  text
    .locator(
      [
        'button',
        '[role="tab"]',
        '.MuiAccordionSummary-expandIconWrapper',
        '[aria-label="Admonition Title"] [data-lexical-text]',
        '.MuiAccordionSummary-content > .MuiTypography-root',
      ].join(),
    )
    .evaluateAll((controls) =>
      controls
        .filter((control) =>
          control.checkVisibility({ visibilityProperty: true }),
        )
        .flatMap((control) => {
          control.scrollIntoView({ block: 'center' });
          const box = control.getBoundingClientRect();
          const middle = [box.left + box.width / 2, box.top + box.height / 2];
          const points = {
            middle,
            left: [box.left + 2, middle[1]],
            right: [box.right - 2, middle[1]],
            top: [middle[0], box.top + 2],
            bottom: [middle[0], box.bottom - 2],
          };
          return Object.entries(points).flatMap(([place, [x, y]]) => {
            const hit = document.elementFromPoint(x, y);
            if (hit && (control.contains(hit) || hit.contains(control))) {
              return [];
            }
            const name = (node?: Element | null) =>
              node?.getAttribute('aria-label') ||
              node?.textContent ||
              node?.className.toString();
            return `${name(control)}, ${place}, under ${name(hit?.closest('button') ?? hit)}`;
          });
        }),
    );

for (const [name, markdown] of placements) {
  test(`every control of a block with a long title is free ${name}`, async ({
    page,
  }) => {
    await openSlide(
      page,
      markdown,
      name === 'in an accordion' ? 'Outer' : longTitle,
    );
    const text = richText(page);
    const folded = text.locator(
      '.MuiAccordionSummary-root[aria-expanded="false"]',
    );
    // The outer sections come first, and only an open one shows its blocks.
    while ((await folded.count()) > 0) {
      await folded.first().press('Enter');
    }
    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      // The alignment buttons of a section show while it has the cursor.
      for (const words of ['Callout', 'Fold', 'Tab', 'Step', 'Cell']) {
        await text.getByText(`${words} text`).last().click();
        await expect
          .poll(() => covered(text), { message: `${words} text at ${width}` })
          .toEqual([]);
      }
    }
  });
}

test('The callout grip offers insertion and deletion from the keyboard', async ({
  page,
}) => {
  await openSlide(page, callout, 'Check the tide.');
  const settings = richText(page).getByRole('button', {
    name: 'Callout settings',
  });
  await settings.hover();
  const more = page.getByRole('button', { name: / block actions$/ });
  await expect(more).toBeVisible();
  await more.press('Enter');
  const insert = page.getByRole('menuitem', { name: 'Insert paragraph after' });
  await expect(
    page.getByRole('menuitem', { name: 'Block properties' }),
  ).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await expect(insert).toBeFocused();
  await expect(
    page.getByRole('menuitem', { name: 'Delete block' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await more.press('Enter');
  await insert.press('Enter');
  await expect(insert).toBeHidden();
  await expect(richText(page)).toBeFocused();
  await page.keyboard.type('In the next paragraph');
  await expect(richText(page)).toContainText('In the next paragraph');
  await settings.hover();
  await more.click();
  await page.getByRole('menuitem', { name: 'Delete block' }).click();
  await expect(richText(page)).not.toContainText('Check the tide.');
  await expect(richText(page)).toContainText('In the next paragraph');
});

for (const [name, markdown] of [
  ['columns', cells(['One', 'Two'])],
  ['tabs', '::::tabs\n:::tabContent{title="Bay"}\nTwo\n:::\n::::'],
  [
    'accordion',
    '::::accordion\n:::accordionContent{title="Bay"}\nTwo\n:::\n::::',
  ],
  ['steps', '::::steps\n:::stepContent{title="Bay"}\nTwo\n:::\n::::'],
]) {
  test('each alignment is one Undo step in ' + name, async ({ page }) => {
    await openCourse(page, ['First slide', markdown]);
    await goToSlide(page, 2, 2);
    const text = richText(page);
    const align = (direction: string) =>
      text.getByRole('button', { name: 'Align ' + direction });
    const cell = text.getByText('Two', { exact: true });
    await cell.click();
    await align('Center').click();
    await align('Right').click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => slideText(page)).toContain('textAlign="center"');
    await expect(cell).toHaveCSS('text-align', 'center');
    for (const shortcut of ['', 'ControlOrMeta+y', 'ControlOrMeta+Shift+z']) {
      if (shortcut) await page.keyboard.press(shortcut);
      else
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(cell).toHaveCSS('text-align', 'right');
      await expect.poll(() => slideText(page)).toContain('textAlign="right"');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(cell).toHaveCSS('text-align', 'center');
    }
    await save(page);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => slideText(page)).toBe(markdown);
    await cell.click();
    await expect(align('Left')).toHaveAttribute('aria-pressed', 'true');
  });
}

async function focusTab(page: Page) {
  await openCourse(page, [
    'First',
    '::::tabs\n:::tabContent{title="Bay"}\nTwo\n:::\n::::\n\nLast',
  ]);
  await goToSlide(page, 2, 2);
  await richText(page).getByText('Two', { exact: true }).click();
}

test('Heading works after an alignment', async ({ page }) => {
  await focusTab(page);
  await richText(page).getByRole('button', { name: 'Align Center' }).click();
  await page.getByRole('combobox', { name: 'Block type' }).click();
  await page.getByRole('option', { name: 'Heading 2', exact: true }).click();
  await expect(
    richText(page).getByRole('heading', { name: 'Two' }),
  ).toBeVisible();
});

test('alignment leaves the cursor and preceding typing in the tab', async ({
  page,
}) => {
  await focusTab(page);
  const text = richText(page);
  await page.keyboard.press('End');
  await page.keyboard.type(' more');
  await text.getByRole('button', { name: 'Align Center' }).click();
  await page.keyboard.type('!');
  await expect(text).toContainText('Two more!');
  await page.keyboard.press('ControlOrMeta+z');
  const line = text.getByText('Two more', { exact: true });
  await expect(line).toHaveCSS('text-align', 'center');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(
    text.getByRole('button', { name: 'Align Left' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toBeVisible();
});
