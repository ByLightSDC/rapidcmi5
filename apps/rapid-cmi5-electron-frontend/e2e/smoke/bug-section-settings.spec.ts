import { saveCourse, chooseMoreTool } from '../screens';
import {
  openBlockActions,
  chooseBlockSetting,
  chooseBlockWidth,
} from './support/properties';

import { expect, Page, test } from './support/test';
import { createFirstCourse, readProjectFile } from './support/project';

const blocks = [
  {
    name: 'tabs',
    section: 'tabContent',
    noun: 'tab',
    id: 'plan',
    className: 'wide',
  },
  {
    name: 'steps',
    section: 'stepContent',
    noun: 'step',
    id: 'route',
    className: 'tall',
  },
  {
    name: 'accordion',
    section: 'accordionContent',
    noun: 'section',
    id: 'faq',
    className: 'narrow',
  },
];

const style = 'margin: 4px';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function save(page: Page) {
  await saveCourse(page);
  await expect(page.getByRole('dialog')).toBeHidden();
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

function blockMarkdown(block: (typeof blocks)[number]) {
  return [
    `::::${block.name}{#${block.id} .${block.className} style="${style}"}`,
    `:::${block.section}{title="${block.name} title"}`,
    `${block.name} body`,
    ':::',
    '::::',
  ].join('\n');
}

const allBlocks = blocks.map(blockMarkdown).join('\n\n');
const topLevel = `Before\n\n${allBlocks}\n\nAfter`;
const inGrid = `Before\n\n::::::gridContainer\n:::::grid\n${allBlocks}\n:::::\n::::::\n\nAfter`;

function blockElement(page: Page, block: (typeof blocks)[number]) {
  // The accordion now renders the block actions inside its first section.
  if (block.name === 'accordion')
    return page.getByTestId('directive-accordion').locator('..');
  return page
    .locator('[data-lexical-decorator="true"]')
    .filter({
      has: page.getByRole('button', { name: `Rename ${block.noun}` }),
    })
    .filter({ has: page.locator('[data-rc-block-actions]') })
    .last();
}

// Returns the attribute list written on the opening line of a block.
function opening(saved: string, name: string) {
  const line = saved
    .split('\n')
    .find((text) => new RegExp(`^:{3,}${name}(\\{.*\\})?$`).test(text));
  if (line === undefined) throw new Error(`No ${name} block in the slide.`);
  return line.slice(line.indexOf(name) + name.length);
}

function attribute(attributes: string, name: string) {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];
}

// Reads the ID, classes and style in either the short or the long form.
function authored(attributes: string) {
  const classes = [...attributes.matchAll(/[{\s]\.([\w-]+)/g)].map(
    (match) => match[1],
  );
  const longClass = attribute(attributes, 'class');
  if (longClass) classes.push(...longClass.split(/\s+/).filter(Boolean));
  return {
    id: /[{\s]#([\w-]+)/.exec(attributes)?.[1] ?? attribute(attributes, 'id'),
    classes,
    style: attribute(attributes, 'style'),
  };
}

const authoredSettings = blocks.map((block) => ({
  id: block.id,
  classes: [block.className],
  style,
}));

// Every section keeps its body, so a lost block or section fails the setup.
function expectBodies(saved: string) {
  for (const block of blocks) {
    expect(saved).toContain(`${block.name} body`);
  }
}

async function chooseWidth(page: Page, block: (typeof blocks)[number]) {
  const element = blockElement(page, block);
  await element.hover();
  await chooseBlockWidth(page, element, 'M');
  // The block shows the new width even when the slide never receives it.
  await expect(
    element.locator('[data-block-override="true"]').first(),
  ).toBeVisible();
}

async function chooseBackground(page: Page, block: (typeof blocks)[number]) {
  const element = blockElement(page, block);
  await element.hover();
  await chooseBlockSetting(page, element, 'Background Color');
  const swatch = page.getByRole('button', { name: 'Pick #0076BA' });
  await swatch.click();
  await expect(swatch).toBeHidden();
  await expect(element.locator('[data-bgcolor="true"]').first()).toBeVisible();
  await element
    .locator('[data-rc-block-actions][aria-label$=" settings"]')
    .click();
  await expect(
    page.getByRole('menuitem', { name: 'Background Color' }),
  ).toHaveAccessibleDescription(/#0076ba/i);
  await page.keyboard.press('Escape');
}

async function renameSections(page: Page) {
  for (const block of blocks) {
    const element = blockElement(page, block);
    await element.hover();
    await element.getByRole('button', { name: `Rename ${block.noun}` }).click();
    const title = page.getByRole('textbox', {
      name: `Name of the ${block.noun}`,
    });
    await expect(title).toHaveValue(`${block.name} title`);
    await title.fill(`${block.name} renamed`);
    await title.press('Enter');
    await expect(title).toBeHidden();
  }
}

// Typing outside the blocks gives Save something to write even when a nested
// change is not in the slide.
async function typeAfterAndSave(page: Page) {
  await editor(page).getByText('After', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' typed');
  await expect(editor(page)).toContainText('After typed');
  await page.clock.fastForward(1_500);
  await save(page);
  const saved = await readSlide(page);
  expect(saved).toContain('After typed');
  expectBodies(saved);
  return saved;
}

test('renaming sections keeps the authored ID, class and style', async ({
  page,
}) => {
  await openSlide(page, topLevel);
  await renameSections(page);
  const saved = await typeAfterAndSave(page);
  for (const block of blocks) {
    expect(saved).toContain(`title="${block.name} renamed"`);
  }
  const settings = blocks.map((block) => authored(opening(saved, block.name)));
  expect(settings).toEqual(authoredSettings);
});

for (const [place, text] of [
  ['at the top of a slide', topLevel],
  ['inside a grid', inGrid],
]) {
  test(`renaming sections ${place} keeps a width and background chosen before`, async ({
    page,
  }) => {
    await openSlide(page, text);
    for (const block of blocks) {
      await chooseWidth(page, block);
      await chooseBackground(page, block);
    }
    await renameSections(page);
    const saved = await typeAfterAndSave(page);
    for (const block of blocks) {
      expect(saved).toContain(`title="${block.name} renamed"`);
      const attributes = opening(saved, block.name);
      expect(attribute(attributes, 'contentWidth')).toBe('medium');
      expect(attribute(attributes, 'backgroundColor')).toBe('#0076ba');
    }
  });
}

test('top level blocks keep their width, background and authored settings', async ({
  page,
}) => {
  await openSlide(page, topLevel);
  for (const block of blocks) {
    await chooseWidth(page, block);
    await chooseBackground(page, block);
  }
  const saved = await typeAfterAndSave(page);
  const attributes = blocks.map((block) => opening(saved, block.name));
  expect(attributes.map((text) => attribute(text, 'contentWidth'))).toEqual([
    'medium',
    'medium',
    'medium',
  ]);
  expect(attributes.map((text) => attribute(text, 'backgroundColor'))).toEqual([
    '#0076ba',
    '#0076ba',
    '#0076ba',
  ]);
  expect(attributes.map(authored)).toEqual(authoredSettings);
});

test('width chosen for blocks inside a grid is saved', async ({ page }) => {
  await openSlide(page, inGrid);
  for (const block of blocks) await chooseWidth(page, block);
  const saved = await typeAfterAndSave(page);
  expect(saved).toContain('gridContainer');
  const widths = blocks.map((block) =>
    attribute(opening(saved, block.name), 'contentWidth'),
  );

  expect(widths).toEqual(['medium', 'medium', 'medium']);
});

test('background chosen for blocks inside a grid is saved', async ({
  page,
}) => {
  await openSlide(page, inGrid);
  for (const block of blocks) await chooseBackground(page, block);
  const saved = await typeAfterAndSave(page);
  expect(saved).toContain('gridContainer');
  const colors = blocks.map((block) =>
    attribute(opening(saved, block.name), 'backgroundColor'),
  );

  expect(colors).toEqual(['#0076ba', '#0076ba', '#0076ba']);
});

const layout = ':::layout\nInside one\n\nInside two\n:::';

async function clearLayout(page: Page, text: string) {
  await openSlide(page, text);
  await editor(page).getByText('Inside one', { exact: true }).click();
  await button(page, 'clear').click();
  await expect(page.locator('[class*="layoutbox-ce-root"]')).toHaveCount(0);
  await page.clock.fastForward(1_500);
  await save(page);
  const saved = await readSlide(page);
  expect(saved).not.toContain(':::layout');
  for (const piece of ['Inside one', 'Inside two', 'After']) {
    expect(saved.split(piece)).toHaveLength(2);
  }
  return saved
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

test('clearing a layout at the top of a slide keeps its paragraphs apart', async ({
  page,
}) => {
  const paragraphs = await clearLayout(page, `${layout}\n\nAfter`);
  expect(paragraphs).toEqual(['Inside one', 'Inside two', 'After']);
});

test('clearing a layout after a paragraph keeps its paragraphs apart', async ({
  page,
}) => {
  const paragraphs = await clearLayout(page, `Before\n\n${layout}\n\nAfter`);
  expect(paragraphs).toEqual(['Before', 'Inside one', 'Inside two', 'After']);
});

test('Properties applies the choice before resizing, closing or changing blocks', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await openSlide(page, topLevel);
  const properties = page.getByRole('complementary', { name: 'Properties' });
  const opener = button(page, 'Tabs settings');
  await expect(opener).toBeAttached();
  await chooseBlockSetting(
    page,
    blockElement(page, blocks[0]),
    'Block properties',
  );
  await expect(properties).toHaveCSS('width', '230px');
  await expect(opener).toBeInViewport({ ratio: 1 });
  await properties.getByRole('button', { name: 'S', exact: true }).click();
  await page.setViewportSize({ width: 1024, height: 800 });
  const tray = page.getByRole('dialog', { name: 'Properties' });
  await expect(tray).toHaveCSS('width', '334px');
  await expect(
    tray.getByRole('button', { name: 'S', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(tray).toBeHidden();
  await expect(opener).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 960 });
  await chooseBlockSetting(
    page,
    blockElement(page, blocks[1]),
    'Block properties',
  );
  await expect(
    properties.getByRole('button', { name: 'Lesson', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await chooseBlockSetting(
    page,
    blockElement(page, blocks[0]),
    'Block properties',
  );
  await expect(
    properties.getByRole('button', { name: 'S', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    properties.getByRole('button', { name: /^(Apply|Cancel)$/ }),
  ).toHaveCount(0);
  await properties.getByRole('button', { name: 'Slide properties' }).click();
  await expect(
    properties.getByRole('button', { name: 'Course appearance' }),
  ).toBeVisible();
  const saved = await typeAfterAndSave(page);
  expect(opening(saved, 'tabs')).toContain('contentWidth');
  expect(opening(saved, 'steps')).not.toContain('contentWidth');
});

test('Properties marks the current block and moves or deletes that block alone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await openSlide(page, topLevel);
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await chooseBlockSetting(
    page,
    blockElement(page, blocks[0]),
    'Block properties',
  );
  const selected = editor(page).locator('[data-rc-selected-block]');
  await expect(selected).toContainText('tabs body');
  await panel.getByRole('button', { name: 'Move down' }).click();
  await expect(editor(page)).toContainText(/steps body.*tabs body/s);
  await expect(selected).toHaveCount(1);
  await expect(selected).toContainText('tabs body');
  await panel.getByRole('button', { name: 'Delete block' }).click();
  await expect(editor(page)).not.toContainText('tabs body');
  await expect(editor(page)).toContainText('steps body');
  await expect(editor(page)).toContainText('accordion body');
  // A step has its own history. Focus stays on the slide so one Undo
  // restores the deleted block in the position it was moved to.
  await expect(editor(page)).toBeFocused();
  await expect(selected).toHaveCount(0);
  await expect(
    panel.getByRole('heading', { name: 'Slide properties' }),
  ).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor(page)).toContainText(
    /steps body.*tabs body.*accordion body/s,
  );

  await editor(page).getByText('steps body', { exact: true }).click();
  await expect(selected).toHaveCount(1);
  await expect(
    selected
      .getByRole('tabpanel')
      .getByRole('textbox', { name: 'steps title step content' }),
  ).toBeFocused();
  await expect(
    panel.getByRole('heading', { name: 'Guided steps' }),
  ).toBeVisible();
});

for (const [name, markdown, body, heading] of [
  ['tabs', blockMarkdown(blocks[0]), 'tabs body', 'Tabs'],
  [
    'gridContainer',
    '::::gridContainer\n:::grid\nColumn body\n:::\n::::',
    'Column body',
    'Columns',
  ],
  ['steps', blockMarkdown(blocks[1]), 'steps body', 'Guided steps'],
]) {
  test(`Undo in Properties keeps the typed text in ${name} and removes the width`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await openSlide(page, `Before\n\n${markdown}\n\nAfter`);
    await editor(page).getByText(body, { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await expect(editor(page)).toContainText(body + ' typed');
    await chooseBlockSetting(page, editor(page), 'Block properties');
    const pane = page.getByRole('complementary', { name: 'Properties' });
    await expect(pane.getByRole('heading', { name: heading })).toBeVisible();
    const medium = pane.getByRole('button', { name: 'M', exact: true });
    await medium.click();
    const override = editor(page).locator('[data-block-override="true"]');
    await expect(override.first()).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(override).toHaveCount(0);
    await expect(editor(page)).toContainText(body + ' typed');
    for (const redo of ['ControlOrMeta+y', 'ControlOrMeta+Shift+z']) {
      await medium.focus();
      await page.keyboard.press(redo);
      await expect(override.first()).toBeVisible();
      await medium.focus();
      await page.keyboard.press('ControlOrMeta+z');
      await expect(override).toHaveCount(0);
    }
    await page.clock.fastForward(1500);
    await save(page);
    const saved = await readSlide(page);
    expect(saved).toContain(body + ' typed');
    expect(opening(saved, name)).not.toContain('contentWidth');
  });
}

test('Slide properties lists headings and named blocks without paragraph excerpts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await openSlide(
    page,
    '## Heading here\n\nFollow a packet\n\n```mermaid\ngraph LR\nA-->B\n```\n\n' +
      blockMarkdown(blocks[0]) +
      '\n\nAfter',
  );
  await chooseBlockSetting(
    page,
    blockElement(page, blocks[0]),
    'Block properties',
  );
  const pane = page.getByRole('complementary', { name: 'Properties' });
  await pane.getByRole('button', { name: 'Slide properties' }).click();
  await expect(
    pane.getByRole('button', { name: 'Heading here' }),
  ).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Tabs' })).toBeVisible();
  await expect(pane).not.toContainText('Follow a packet');
  await pane.getByRole('button', { name: 'Diagram' }).click();
  await expect(pane.getByRole('heading', { name: 'Diagram' })).toBeVisible();
});

test('Properties shows a clicked paragraph and keeps it while it moves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await openSlide(page, 'First line\n\nSecond line\n\nAfter');
  await page.getByRole('button', { name: 'Properties', exact: true }).click();
  await editor(page).getByText('First line').click();
  const down = page
    .getByRole('complementary', { name: 'Properties' })
    .getByRole('button', { name: 'Move down' });
  await down.click();
  await expect(editor(page)).toContainText(/Second.*First.*After/s);
  await down.click();
  await expect(editor(page)).toContainText(/Second.*After.*First/s);
  await expect(editor(page).locator('[data-rc-selected-block]')).toHaveText(
    'First line',
  );
});

test('a pinned Course appearance stands beside the slide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await openSlide(page, `${'A long line of text. '.repeat(40)}\n\nAfter`);
  await chooseMoreTool(page, 'Course Appearance');
  const panel = page.locator('.MuiDrawer-paper', {
    has: page.getByRole('heading', { name: 'Course appearance' }),
  });
  const gap = async () => {
    const [slide, side] = [
      await editor(page).boundingBox(),
      await panel.boundingBox(),
    ];
    return slide && side ? side.x - (slide.x + slide.width) : -1;
  };
  await expect.poll(gap).toBeGreaterThanOrEqual(0);
  const pin = page.getByRole('button', { name: /pin course appearance/i });
  await pin.click();
  await expect.poll(gap).toBeLessThan(0);
  await expect(pin).toBeFocused();
});

test('Properties keeps a paragraph in a tab through two moves and Undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await openSlide(
    page,
    topLevel.replace('tabs body', 'First line\n\nSecond line\n\nThird line'),
  );
  const tab = editor(page)
    .getByRole('tabpanel')
    .filter({ hasText: 'First line' });
  await openBlockActions(page, tab.getByText('First line'));
  await page.getByRole('menuitem', { name: 'Block properties' }).click();
  const panel = page.getByRole('complementary', { name: 'Properties' });
  const paragraph = panel.getByRole('heading', { name: 'Paragraph' });
  const down = panel.getByRole('button', { name: 'Move down' });
  await expect(paragraph).toBeVisible();
  await down.click();
  await expect(tab).toContainText(/Second.*First.*Third/s);
  await expect(paragraph).toBeVisible();
  await down.click();
  await expect(tab).toContainText(/Second.*Third.*First/s);
  await expect(paragraph).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tab).toContainText(/Second.*First.*Third/s);
  await expect(paragraph).toBeVisible();
  await expect(tab.locator('[data-rc-selected-block]')).toHaveText(
    'First line',
  );
});
