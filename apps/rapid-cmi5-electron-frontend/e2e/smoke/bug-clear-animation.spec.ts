import { expect, Locator, Page, test } from '@playwright/test';
import { load } from 'js-yaml';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';
const nextSlidePath = 'first/introduction/slide-2.md';

const entry = (order: number, name: string) =>
  [
    `  - id: entry_${name}`,
    `    order: ${order}`,
    '    targetNodeKey: ""',
    `    directiveId: anim_${name}`,
    '    entranceEffect: fadeIn',
    '    trigger: onSlideOpen',
    '    duration: 1',
    '    delay: 0',
    '    enabled: true',
  ].join('\n');

const animated = (name: string, content: string) =>
  `:::anim{#anim_${name}}\n${content}\n:::`;

const trip = (entries: string[], blocks: string[]) =>
  [
    '---',
    'title: Trip',
    'animations:',
    ...entries,
    '---',
    '',
    blocks.join('\n\n'),
  ].join('\n');

/** The animations play in the order they are listed, unless other numbers are given. */
const slide = (
  names: string[],
  blocks: string[],
  orders = names.map((_, index) => index + 1),
) =>
  trip(
    names.map((name, index) => entry(orders[index], name)),
    blocks,
  );

// The editor has nothing to show the directive in the middle with.
const unreadable = 'Before\n\n::nope\n\nAfter';
const readable = 'Morning **visit**\n\n* Bridge\n* Tower';
// This is how the editor saves a table.
const table =
  '<table class="rc5-table"><thead><tr><th>Name</th></tr></thead><tbody><tr>' +
  '<td><strong>Fort</strong> on the <a href="https://example.com/map">map</a></td>' +
  '</tr></tbody></table>';
const tableRow = 'Fort on the map';
const readableWords = ['visit', 'Bridge', 'Tower'];
// The address of the reference link is in a block above, so the link cannot be read alone.
const address = ':::tip\n[one]: https://example.com/map\n:::';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

function animations(page: Page) {
  return editor(page).locator('[data-anim-id]');
}

function layoutBoxes(page: Page) {
  return page.locator('[class*="layoutbox-ce-root"]');
}

// The slides are written to the project folder as another tool would, then opened.
async function openSlide(page: Page, text: string, nextText?: string) {
  await createFirstCourse(page);
  expect(await readProjectFile(page, slidePath)).not.toBeNull();
  const files = [{ path: slidePath, text }];
  if (nextText !== undefined) {
    const course = (await readProjectFile(page, 'first/RC5.yaml')) ?? '';
    const listed = (number: number) =>
      `          - slideTitle: Slide ${number}\n            filepath: first/introduction/slide-${number}.md\n`;
    const parts = course.split(listed(1));
    expect(parts).toHaveLength(2);
    files.push(
      { path: nextSlidePath, text: nextText },
      { path: 'first/RC5.yaml', text: parts.join(listed(1) + listed(2)) },
    );
  }
  await page.evaluate(async (files) => {
    for (const { path, text } of files) {
      const names = ['local-project', ...path.split('/')];
      const name = names.pop() ?? '';
      let folder = await navigator.storage.getDirectory();
      for (const part of names) {
        folder = await folder.getDirectoryHandle(part);
      }
      const file = await folder.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(text);
      await writer.close();
    }
  }, files);
  expect(await readProjectFile(page, slidePath)).toBe(text);
  await openProject(page);
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 30_000 });
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
}

async function append(page: Page, paragraph: string, suffix: string) {
  await editor(page).getByText(paragraph, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(suffix);
  await expect(
    editor(page).getByText(paragraph + suffix, { exact: true }),
  ).toBeVisible();
}

async function clearAnimation(
  page: Page,
  order: number,
  label = 'Clear Animation (unwrap content)',
) {
  await editor(page)
    .getByTitle(new RegExp(`\\(Order: ${order}\\)`))
    .click();
  await page
    .locator('#animation-library [data-animation-id]')
    .nth(order - 1)
    .getByLabel(label)
    .getByRole('button')
    .click({ timeout: 15_000 });
}

async function expectKept(page: Page) {
  await expect(
    page.getByText('The content of this block cannot be read here'),
  ).toBeVisible();
}

/** Checks that the words, and the row of the table when there is one, are in a block. */
async function expectContent(blocks: Locator, words: string[], row?: string) {
  for (const word of words) {
    await expect(blocks.getByText(word, { exact: true })).toBeVisible();
  }
  if (row) {
    await expect(
      blocks.locator('tbody tr').filter({ hasText: row }),
    ).toBeVisible();
  }
}

/** Clears a block twice, with one Undo in between that brings it back with its content. */
async function clearTwice(
  clear: () => Promise<void>,
  blocks: Locator,
  words: string[],
  row?: string,
) {
  const count = await blocks.count();
  await expectContent(blocks, words, row);
  await clear();
  await expect(blocks).toHaveCount(count - 1);
  await button(blocks.page(), 'Undo').click();
  await expect(blocks).toHaveCount(count);
  await expectContent(blocks, words, row);
  await clear();
  await expect(blocks).toHaveCount(count - 1);
}

/** Presses Undo until the check passes. A save can add steps that change nothing. */
async function undoUntil(check: () => Promise<void>, page: Page) {
  await expect(async () => {
    await button(page, 'Undo').click();
    await check();
  }).toPass({ timeout: 15_000 });
}

async function saveFiles(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function save(page: Page) {
  await saveFiles(page);
  await expect(button(page, 'Save Files')).toBeDisabled();
}

/** The fields and the body of a slide, without the keys the editor gives its nodes. */
function read(text: string | null) {
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text ?? '');
  if (!parts) return { fields: undefined, body: text };
  const fields = JSON.stringify(load(parts[1]), (key, value: unknown) =>
    key === 'targetNodeKey' ? undefined : value,
  );
  return { fields: JSON.parse(fields) as unknown, body: parts[2].trim() };
}

async function saved(page: Page) {
  await save(page);
  return read(await readProjectFile(page, slidePath));
}

test('a block that cannot be read stays when an animation is cleared', async ({
  page,
}) => {
  const rest = ['Intro', animated('a', unreadable), 'Middle'];
  const slideText = slide(
    ['a', 'b', 'c'],
    [...rest, animated('b', readable), animated('c', 'Harbour'), 'Outro'],
  );
  const logged: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') logged.push(message.text());
  });
  await openSlide(page, slideText);
  await append(page, 'Intro', 's');
  await clearAnimation(page, 1);
  await expectKept(page);
  expect(logged.join('\n')).toContain('The content of a block cannot be read.');
  expect(await saved(page)).toEqual(read(slideText.replace('Intro', 'Intros')));

  await undoUntil(
    () =>
      expect(editor(page).getByText('Intro', { exact: true })).toBeVisible({
        timeout: 200,
      }),
    page,
  );
  expect(await saved(page)).toEqual(read(slideText));

  await clearTwice(
    () => clearAnimation(page, 2),
    animations(page),
    readableWords,
  );
  expect(await saved(page)).toEqual(
    read(
      slide(['a', 'c'], [...rest, readable, animated('c', 'Harbour'), 'Outro']),
    ),
  );

  await undoUntil(
    () => expect(animations(page)).toHaveCount(3, { timeout: 200 }),
    page,
  );
  expect(await saved(page)).toEqual(read(slideText));
});

test('clearing an animation keeps its content and the other fields', async ({
  page,
}) => {
  const content = `${readable}\n\n${table}`;
  const slideText = slide(['a'], ['Intro', animated('a', content), 'Outro']);
  await openSlide(page, slideText);
  await clearTwice(
    () => clearAnimation(page, 1),
    animations(page),
    readableWords,
    tableRow,
  );
  expect(await saved(page)).toEqual({
    fields: { title: 'Trip' },
    body: ['Intro', content, 'Outro'].join('\n\n'),
  });

  await undoUntil(
    () => expect(animations(page)).toHaveCount(1, { timeout: 200 }),
    page,
  );
  expect(await saved(page)).toEqual(read(slideText));
});

test('clearing an animation keeps the words typed in it just before', async ({
  page,
}) => {
  await openSlide(
    page,
    slide(['a'], ['Intro', animated('a', 'Harbour'), 'Outro']),
  );
  await append(page, 'Harbour', ' walk');
  await clearTwice(() => clearAnimation(page, 1), animations(page), [
    'Harbour walk',
  ]);
  expect(await saved(page)).toEqual({
    fields: { title: 'Trip' },
    body: 'Intro\n\nHarbour walk\n\nOutro',
  });
});

test('the other animations play in the same order when one is cleared', async ({
  page,
}) => {
  const names = ['a', 'b', 'c', 'd'];
  const blocks = (b: string) => [
    'Intro',
    animated('a', 'Harbour'),
    b,
    animated('c', 'Bridge'),
    animated('d', 'Tower'),
    'Outro',
  ];
  const slideText = slide(names, blocks(animated('b', 'Pier')), [4, 2, 1, 3]);
  await openSlide(page, slideText);
  await clearAnimation(page, 2);
  await expect(animations(page)).toHaveCount(3);
  expect(await saved(page)).toEqual(
    read(slide(['a', 'c', 'd'], blocks('Pier'), [3, 1, 2])),
  );

  await undoUntil(
    () => expect(animations(page)).toHaveCount(4, { timeout: 200 }),
    page,
  );
  expect(await saved(page)).toEqual(read(slideText));
});

const inline = (content: string, name = 'a') =>
  `Go to :anim[${content}]{#anim_${name}} now`;

// The animation of Harbour is cleared in each case. The others are named by what is
// special about them, and "kept" holds the settings that stay. Without it the slide
// stays as it is, and "blocked" says that the button is off instead of a message.
const harbour = entry(1, 'a');
const pier = entry(2, 'b');
const bridge = entry(3, 'c');
const sameBlock = pier.replace('anim_b', 'anim_a');
const otherBlocks = [animated('b', 'Pier'), animated('c', 'Bridge')];
const clearCases: {
  way: string;
  others: string[];
  text?: boolean;
  copy?: string;
  kept?: string[];
  blocked?: boolean;
}[] = [
  {
    way: 'one for the same block has no order',
    others: [sameBlock.replace('    order: 2\n', ''), bridge],
  },
  {
    way: 'one for the same text has a word as its order',
    others: [sameBlock.replace('order: 2', 'order: later'), bridge],
    text: true,
  },
  {
    way: 'one for the same block has no duration',
    others: [sameBlock.replace('    duration: 1\n', ''), bridge],
  },
  {
    way: 'one for the same block can be read',
    others: [sameBlock, bridge],
    blocked: true,
  },
  {
    way: 'one for another block has no order',
    others: [pier.replace('    order: 2\n', ''), bridge],
  },
  {
    way: 'one for another block has a word as its order',
    others: [pier.replace('order: 2', 'order: later'), bridge],
    text: true,
  },
  {
    way: 'one for another block has no duration',
    others: [pier.replace('    duration: 1\n', ''), bridge],
  },
  {
    way: 'one names no block',
    others: [pier.replace('    directiveId: anim_b\n', ''), bridge],
  },
  { way: 'an item of the list is empty', others: ['  -', bridge] },
  {
    way: 'one names a block that is gone',
    others: [pier.replace('anim_b', 'anim_gone'), bridge],
    kept: [entry(1, 'b').replace('anim_b', 'anim_gone'), entry(2, 'c')],
  },
  {
    way: 'their orders are negative',
    others: [entry(-2, 'b'), entry(-3, 'c')],
    kept: [entry(2, 'b'), entry(1, 'c')],
  },
  {
    way: 'their orders are the same',
    others: [entry(1, 'b'), entry(1, 'c')],
    kept: [entry(1, 'b'), entry(2, 'c')],
  },
  {
    way: 'one is listed twice',
    others: [pier, pier, bridge],
    kept: [entry(1, 'b'), entry(2, 'b'), entry(3, 'c')],
  },
  {
    way: 'one is repeated by a YAML alias',
    others: [
      pier.replace('- id', '- &pier\n    id'),
      entry(2, 'c'),
      '  - *pier',
    ],
    kept: [entry(1, 'b'), entry(2, 'c'), entry(3, 'b')],
  },
  {
    way: 'a copy of the block uses it too',
    others: [pier, bridge],
    copy: animated('a', 'Copy'),
    kept: [harbour, pier, bridge],
  },
  {
    way: 'a copy inside another block uses it too',
    others: [pier, bridge],
    copy: `::::tip\n${animated('a', 'Copy')}\n::::`,
    kept: [harbour, pier, bridge],
  },
];

for (const { way, others, text, copy, kept, blocked } of clearCases) {
  const result = kept ? 'keeps the others' : 'changes nothing';
  test(`clearing an animation ${result} when ${way}`, async ({ page }) => {
    const rest = [...otherBlocks, ...(copy ? [copy] : []), 'Outro'];
    const slideText = trip(
      [harbour, ...others],
      ['Intro', text ? inline('Harbour') : animated('a', 'Harbour'), ...rest],
    );
    await openSlide(page, slideText);
    const count = await animations(page).count();
    await editor(page)
      .getByTitle(/Animation: anim_a/)
      .first()
      .click();
    const library = page.locator('#animation-library');
    if (blocked) {
      // The library folds the rows of both, so the button is there but hidden.
      const remove = library.getByLabel('Remove Animation').locator('button');
      await expect(remove.first()).toBeDisabled();
      return;
    }
    await library
      .getByLabel(/\(unwrap content\)/)
      .getByRole('button')
      .first()
      .click({ timeout: 15_000 });
    // A change would be reported to the slide a moment later.
    await page.waitForTimeout(1000);
    if (kept) {
      await expect(animations(page)).toHaveCount(count - 1);
      expect(await saved(page)).toEqual(
        read(trip(kept, ['Intro', 'Harbour', ...rest])),
      );
      return;
    }
    await expect(animations(page)).toHaveCount(count);
    await expect(
      page.getByText('Another animation on this slide has a setting'),
    ).toBeVisible();
    await expect(button(page, 'Save Files')).toBeDisabled();
    expect(await readProjectFile(page, slidePath)).toBe(slideText);
  });
}

test('clearing animated text keeps the text in its sentence', async ({
  page,
}) => {
  const slideText = slide(['a'], [inline('the **old** bridge'), 'Outro']);
  await openSlide(page, slideText);
  await clearTwice(
    () => clearAnimation(page, 1, 'Remove Animation (unwrap content)'),
    animations(page),
    ['old'],
  );
  expect(await saved(page)).toEqual({
    fields: { title: 'Trip' },
    body: 'Go to the **old** bridge now\n\nOutro',
  });

  await undoUntil(
    () => expect(animations(page)).toHaveCount(1, { timeout: 200 }),
    page,
  );
  expect(await saved(page)).toEqual(read(slideText));
});

test('animated text that cannot be read stays when its animation is cleared', async ({
  page,
}) => {
  const slideText = slide(['a'], [address, inline('the [map][one]'), 'Outro']);
  await openSlide(page, slideText);
  await append(page, 'Outro', ' last');
  await clearAnimation(page, 1, 'Remove Animation (unwrap content)');
  await expectKept(page);
  expect(await saved(page)).toEqual(
    read(slideText.replace('Outro', 'Outro last')),
  );
});

const effect = (content: string, type: string) =>
  `Go to :fx[${content}]{type="${type}" color="#ff0000"} now`;

async function chooseEffect(page: Page, name: string) {
  // The effect raises an error for text it cannot show, and the development
  // server covers the page with it.
  await page.addStyleTag({
    content: '#webpack-dev-server-client-overlay { display: none }',
  });
  await editor(page).getByLabel('Text effect content').click();
  await button(page, 'Text Fx').click();
  await button(page, name).click();
  await button(page, 'Apply').click();
}

test('a text effect that cannot be read keeps its text', async ({ page }) => {
  const text = 'the [map][one]';
  const body = [address, effect(text, 'box'), 'Outro last'].join('\n\n');
  await openSlide(page, body.replace(' last', ''));
  await append(page, 'Outro', ' last');
  await chooseEffect(page, 'None');
  await expect(
    page.getByText('open the source view with Edit Markdown').first(),
  ).toBeVisible();
  expect((await saved(page)).body).toBe(body);
});

test('a text effect keeps its text when it is changed or removed', async ({
  page,
}) => {
  const body = (text: string) => ['Intro', text, 'Outro'].join('\n\n');
  const box = effect('the **map**', 'box');
  await openSlide(page, body(box));
  await chooseEffect(page, 'Circle');
  expect((await saved(page)).body).toBe(body(effect('the **map**', 'circle')));

  const effects = editor(page).getByLabel('Text effect content');
  await undoUntil(async () => {
    await expect(effects).toHaveCount(1);
    await expect(button(page, 'Save Files')).toBeEnabled({ timeout: 200 });
  }, page);
  expect((await saved(page)).body).toBe(body(box));

  await clearTwice(() => chooseEffect(page, 'None'), effects, ['map']);
  expect((await saved(page)).body).toBe(body('Go to the **map** now'));
});

const layout = (content: string) => `:::layout\n${content}\n:::`;

for (const { name, text, clear } of [
  {
    name: 'a text effect',
    text: ['Intro', effect('the **map**', 'box'), 'Outro'].join('\n\n'),
    clear: (page: Page) => chooseEffect(page, 'None'),
  },
  {
    name: 'an animation',
    text: slide(
      ['a'],
      ['Intro', animated('a', 'Go to the **map** now'), 'Outro'],
    ),
    clear: (page: Page) => clearAnimation(page, 1),
  },
  {
    name: 'a layout box',
    text: ['Intro', layout('Go to the **map** now'), 'Outro'].join('\n\n'),
    clear: async (page: Page) => {
      await layoutBoxes(page).getByText('map').click();
      await button(page, 'clear').click();
    },
  },
]) {
  test(`removing ${name} is saved when the next slide is opened at once`, async ({
    page,
  }) => {
    const nextText = '# Next\n\nHarbour';
    await openSlide(page, text, nextText);
    const next = page
      .getByTestId('course-tree')
      .getByText('Slide 2', { exact: true });
    await expect(next).toBeVisible();
    await clear(page);
    await next.click();
    await expect(page.getByText('2 / 2', { exact: true })).toBeVisible();
    await expect(editor(page)).toHaveText('NextHarbour');
    // A removal that finished late would change the slide that is open now.
    await page.waitForTimeout(1000);
    await saveFiles(page);
    expect(read(await readProjectFile(page, slidePath)).body).toBe(
      'Intro\n\nGo to the **map** now\n\nOutro',
    );
    expect(await readProjectFile(page, nextSlidePath)).toBe(nextText);
  });
}

test('clearing a layout box keeps its content', async ({ page }) => {
  const content = `${readable}\n\n${table}`;
  const slideText = ['Intro', layout(content), 'Outro'].join('\n\n');
  await openSlide(page, slideText);
  await append(page, 'Bridge', ' walk');
  await clearTwice(
    async () => {
      await layoutBoxes(page).getByText('Tower').click();
      await button(page, 'clear').click();
    },
    layoutBoxes(page),
    ['visit', 'Bridge walk', 'Tower'],
    tableRow,
  );
  expect((await saved(page)).body).toBe(
    ['Intro', content, 'Outro'].join('\n\n').replace('Bridge', 'Bridge walk'),
  );

  await undoUntil(
    () => expect(layoutBoxes(page)).toHaveCount(1, { timeout: 200 }),
    page,
  );
  expect((await saved(page)).body).toBe(
    slideText.replace('Bridge', 'Bridge walk'),
  );
});

for (const [name, rest] of [
  ['', ''],
  [' with a table', `\n\n${table}`],
]) {
  test(`Undo returns an animation${name} and the words typed in it to a layout box`, async ({
    page,
  }) => {
    const box = (content: string) => `::::layout\nLake\n\n${content}\n::::`;
    const slideText = (text: string) =>
      slide(['a'], ['Intro', box(animated('a', text + rest)), 'Outro']);
    // The fields inside the box appear again, which adds a step to the history.
    const undoClear = () =>
      undoUntil(
        () => expect(animations(page)).toHaveCount(1, { timeout: 200 }),
        page,
      );
    await openSlide(page, slideText('Harbour'));
    await append(page, 'Harbour', ' walk');
    await clearAnimation(page, 1);
    await expect(animations(page)).toHaveCount(0);
    await undoClear();
    await expectContent(
      animations(page),
      ['Harbour walk'],
      rest ? tableRow : undefined,
    );
    await clearAnimation(page, 1);
    await expect(animations(page)).toHaveCount(0);
    expect(await saved(page)).toEqual({
      fields: { title: 'Trip' },
      body: ['Intro', box(`Harbour walk${rest}`), 'Outro']
        .join('\n\n')
        .replace(/::::/g, ':::'),
    });

    await undoClear();
    expect(await saved(page)).toEqual(read(slideText('Harbour walk')));
  });
}

test('changing the columns of a grid keeps what cannot be read', async ({
  page,
}) => {
  const cell = (content: string) => `:::grid\n${content}\n:::`;
  const body = (...cells: string[]) =>
    [address, `::::gridContainer\n${cells.join('\n\n')}\n::::`, 'Outro'].join(
      '\n\n',
    );
  const cells = [cell(unreadable), cell('See [map][one]')];
  await openSlide(page, body(...cells));
  await page.getByRole('grid', { name: 'Grid layout container' }).hover();
  await button(page, 'Edit Grid Layout').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Three Columns', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await saved(page)).body).toBe(
    body(...cells, cell('Grid Content Goes Here')),
  );

  const gridCells = editor(page).getByText('Grid Content Goes Here');
  await expect(gridCells).toHaveCount(1);
  await undoUntil(
    () => expect(gridCells).toHaveCount(0, { timeout: 200 }),
    page,
  );
  expect((await saved(page)).body).toBe(body(...cells));
});

const indent = (text: string, prefix: string) =>
  text.replace(/\n(?=.)/g, `\n${prefix}`);
const twoParagraphs = 'Harbour\n\nPier';

for (const { place, blocks, end = [], endAfter = end } of [
  {
    place: 'a list, a quote and a tip',
    blocks: [
      {
        before: `* Lake\n  ${indent(animated('a', twoParagraphs), '  ')}\n* Hill`,
        after: '* Lake\n\n  Harbour\n\n  Pier\n* Hill',
      },
      {
        before: `> Lake\n>\n> ${animated('b', twoParagraphs).replace(/\n/g, '\n> ').replace(/ $/gm, '')}`,
        after: '> Lake\n>\n> Harbour\n>\n> Pier',
      },
      {
        before: '::::tip\nLake\n\n:::anim{#anim_c}\nHarbour\n:::\n::::',
        after: ':::tip\nLake\n\nHarbour\n:::',
      },
    ],
  },
  {
    place: 'a block with a footnote',
    blocks: [{ before: animated('a', 'Harbour[^1]'), after: 'Harbour[^1]' }],
    end: ['[^1]: Pier'],
    // Every save of a slide with a footnote in its own text adds this space.
    endAfter: ['', '', '[^1]: Pier'],
  },
]) {
  test(`clearing an animation in ${place} keeps its content there`, async ({
    page,
  }) => {
    const names = ['a', 'b', 'c'].slice(0, blocks.length);
    const before = blocks.map((block) => block.before);
    const slideText = slide(names, ['Intro', ...before, 'Outro', ...end]);
    await openSlide(page, slideText);
    // The animations that are left take the numbers of the cleared ones.
    for (let left = blocks.length; left > 0; left--) {
      await clearAnimation(page, 1);
      await expect(animations(page)).toHaveCount(left - 1);
    }
    expect(await saved(page)).toEqual({
      fields: { title: 'Trip' },
      body: [
        'Intro',
        ...blocks.map((block) => block.after),
        'Outro',
        ...endAfter,
      ].join('\n\n'),
    });

    await undoUntil(
      () =>
        expect(animations(page)).toHaveCount(blocks.length, { timeout: 200 }),
      page,
    );
    expect(await saved(page)).toEqual(read(slideText));
  });
}

test('Undo returns an animation and its footnote after a save', async ({
  page,
}) => {
  const definitions = ['[^1]: West', '[^2]: East'];
  const [lake, bay] = [animated('a', 'Lake[^1]'), animated('b', 'Bay[^2]')];
  const slideText = slide(
    ['a', 'b'],
    ['Intro', lake, bay, 'Outro', ...definitions],
    [2, 1],
  );
  await openSlide(page, slideText);
  for (const { order, kept, blocks } of [
    { order: 2, kept: 'b', blocks: ['Lake[^1]', bay] },
    { order: 1, kept: 'a', blocks: [lake, 'Bay[^2]'] },
  ]) {
    await clearAnimation(page, order);
    await expect(animations(page)).toHaveCount(1);
    // The save loads the slide into the editor again. The definition that then
    // moves to the end is a new change, so Save Files does not become disabled.
    const outro = await editor(page)
      .getByText('Outro', { exact: true })
      .elementHandle();
    await saveFiles(page);
    await outro?.waitForElementState('hidden');
    const { fields, body } = read(await readProjectFile(page, slidePath));
    expect(fields).toEqual(read(slide([kept], [])).fields);
    // The save can put the definitions in another order.
    const lines = (body ?? '').split('\n').filter(Boolean);
    const isDefinition = (line: string) => line.startsWith('[^');
    expect(lines.filter((line) => !isDefinition(line))).toEqual(
      ['Intro', ...blocks, 'Outro'].join('\n').split('\n'),
    );
    expect(lines.filter(isDefinition).sort()).toEqual(definitions);

    await undoUntil(
      () => expect(animations(page)).toHaveCount(2, { timeout: 200 }),
      page,
    );
    expect(await saved(page)).toEqual(read(slideText));
  }
});

test('clearing the only block of a slide leaves its content', async ({
  page,
}) => {
  await openSlide(page, slide(['a'], [animated('a', 'Outro')]));
  await clearTwice(() => clearAnimation(page, 1), animations(page), ['Outro']);
  await page.keyboard.type('Last');
  const { fields, body } = await saved(page);
  expect(fields).toEqual({ title: 'Trip' });
  expect(body).toBe('Outro\n\nLast');
});
