import { expect, Locator, Page, test } from '@playwright/test';
import { load } from 'js-yaml';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';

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

const slide = (names: string[], blocks: string[]) =>
  [
    '---',
    'title: Trip',
    'animations:',
    ...names.map((name, index) => entry(index + 1, name)),
    '---',
    '',
    blocks.join('\n\n'),
  ].join('\n');

// The editor has nothing to show the directive in the middle with.
const unreadable = 'Before\n\n::nope\n\nAfter';
const readable = 'Morning **visit**\n\n* Bridge\n* Tower';
// This is how the editor saves a table.
const table =
  '<table class="rc5-table"><thead><tr><th>Name</th></tr></thead><tbody><tr>' +
  '<td><strong>Fort</strong> on the <a href="https://example.com/map">map</a></td>' +
  '</tr></tbody></table>';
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

// The slide is written to the project folder as another tool would, then opened.
async function openSlide(page: Page, text: string) {
  await createFirstCourse(page);
  expect(await readProjectFile(page, slidePath)).not.toBeNull();
  await page.evaluate(async (text) => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['local-project', 'first', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    const file = await folder.getFileHandle('slide-1.md');
    const writer = await file.createWritable();
    await writer.write(text);
    await writer.close();
  }, text);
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

/** Clears a block twice, with one Undo in between that brings it back. */
async function clearTwice(clear: () => Promise<void>, blocks: Locator) {
  const count = await blocks.count();
  await clear();
  await expect(blocks).toHaveCount(count - 1);
  await button(blocks.page(), 'Undo').click();
  await expect(blocks).toHaveCount(count);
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

async function save(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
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

  await clearTwice(() => clearAnimation(page, 2), animations(page));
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
  await clearTwice(() => clearAnimation(page, 1), animations(page));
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
  await clearTwice(() => clearAnimation(page, 1), animations(page));
  expect(await saved(page)).toEqual({
    fields: { title: 'Trip' },
    body: 'Intro\n\nHarbour walk\n\nOutro',
  });
});

const inline = (content: string) => `Go to :anim[${content}]{#anim_a} now`;

test('clearing animated text keeps the text in its sentence', async ({
  page,
}) => {
  const slideText = slide(['a'], [inline('the **old** bridge'), 'Outro']);
  await openSlide(page, slideText);
  await clearTwice(
    () => clearAnimation(page, 1, 'Remove Animation (unwrap content)'),
    animations(page),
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

  await chooseEffect(page, 'Circle');
  expect((await saved(page)).body).toBe(body.replace('"box"', '"circle"'));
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

  await clearTwice(() => chooseEffect(page, 'None'), effects);
  expect((await saved(page)).body).toBe(body('Go to the **map** now'));
});

const layout = (content: string) => `:::layout\n${content}\n:::`;

test('clearing a layout box keeps its content', async ({ page }) => {
  const content = `${readable}\n\n${table}`;
  const slideText = ['Intro', layout(content), 'Outro'].join('\n\n');
  await openSlide(page, slideText);
  await append(page, 'Bridge', ' walk');
  await clearTwice(async () => {
    await layoutBoxes(page).getByText('Tower').click();
    await button(page, 'clear').click();
  }, layoutBoxes(page));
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

test('clearing the only block of a slide leaves its content', async ({
  page,
}) => {
  await openSlide(page, slide(['a'], [animated('a', 'Outro')]));
  await clearTwice(() => clearAnimation(page, 1), animations(page));
  await page.keyboard.type('Last');
  const { fields, body } = await saved(page);
  expect(fields).toEqual({ title: 'Trip' });
  expect(body).toBe('Outro\n\nLast');
});
