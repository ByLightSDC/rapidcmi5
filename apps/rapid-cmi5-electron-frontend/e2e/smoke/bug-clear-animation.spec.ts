import { chooseMoreTool } from '../screens';
import { expect } from '@playwright/test';
import {
  address,
  animated,
  animations,
  append,
  button,
  clearAnimation,
  clearTwice,
  editor,
  entry,
  expectKept,
  expectOpen,
  openAnimation,
  openSlide,
  press,
  read,
  readable,
  readableWords,
  saved,
  slide,
  slidePath,
  table,
  tableRow,
  test,
  trip,
  undoUntil,
  unreadable,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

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
  /** The words of a block that the author clicks and leaves before the clearing. */
  visited?: string;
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
  {
    way: 'a copy in a table inside another block uses it too',
    others: [pier, bridge],
    copy: `:::tip\n${table.replace('Name', ':anim[Copy]{#anim_a}')}\n:::`,
    kept: [harbour, pier, bridge],
  },
  {
    way: 'a copy in a table inside a block that was clicked uses it too',
    others: [pier, bridge],
    copy: `:::tip\nLake\n\n${table.replace('Name', ':anim[Copy]{#anim_a}')}\n:::`,
    visited: 'Lake',
    kept: [harbour, pier, bridge],
  },
];

for (const testCase of clearCases) {
  const { way, others, text, copy, visited, kept, blocked } = testCase;
  const result = kept ? 'keeps the others' : 'changes nothing';
  test(`clearing an animation ${result} when ${way}`, async ({ page }) => {
    const rest = [...otherBlocks, ...(copy ? [copy] : []), 'Outro'];
    const slideText = trip(
      [harbour, ...others],
      ['Intro', text ? inline('Harbour') : animated('a', 'Harbour'), ...rest],
    );
    await openSlide(page, slideText);
    const count = await animations(page).count();
    if (visited) {
      await editor(page).getByText(visited, { exact: true }).click();
      await editor(page).getByText('Outro', { exact: true }).click();
    }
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
    await expectOpen(library);
    await press(
      library
        .getByLabel(/\(unwrap content\)/)
        .getByRole('button')
        .first(),
    );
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

test('clearing a second animation at once after the first clears both', async ({
  page,
}) => {
  const { fields } = read(slide(['c'], []));
  await openSlide(
    page,
    slide(
      ['a', 'b', 'c'],
      [
        animated('a', 'Harbour'),
        animated('b', 'Pier'),
        animated('c', 'Bridge'),
        'Outro',
      ],
    ),
  );
  await expect(animations(page)).toHaveCount(3);
  await editor(page)
    .getByTitle(/Order: 1/)
    .click();
  const buttons = page
    .locator('#animation-library')
    .getByLabel('Clear Animation (unwrap content)')
    .locator('button');
  await expect(buttons).toHaveCount(3);
  await expect(buttons.first()).toBeVisible();
  // Both are clicked before the editor has read the settings without the first.
  await buttons.evaluateAll((found) => {
    for (const element of found.slice(0, 2)) {
      if (element instanceof HTMLElement) element.click();
    }
  });
  await expect(animations(page)).toHaveCount(1);
  expect(await saved(page)).toEqual({
    fields,
    body: `Harbour\n\nPier\n\n${animated('c', 'Bridge')}\n\nOutro`,
  });
});

test('an animation is cleared and moved with the cursor in its text', async ({
  page,
}) => {
  const [pier, bridge] = [animated('b', 'Pier'), animated('c', 'Bridge')];
  await openSlide(
    page,
    slide(['a', 'b', 'c'], [animated('a', 'Harbour'), pier, bridge, 'Outro']),
  );
  const inText = page.getByText('Selected elements already animated');
  const row = await openAnimation(page, 1);
  await append(page, 'Harbour', ' walk');
  await expect(inText).toBeVisible();
  await press(
    row.getByLabel('Clear Animation (unwrap content)').getByRole('button'),
  );
  await expect(animations(page)).toHaveCount(2);
  expect(await saved(page)).toEqual({
    fields: read(slide(['b', 'c'], [])).fields,
    body: `Harbour walk\n\n${pier}\n\n${bridge}\n\nOutro`,
  });

  await openAnimation(page, 1);
  await append(page, 'Pier', ' east');
  await expect(inText).toBeVisible();
  await press(button(page, 'Move Down'));
  await expect(editor(page).getByTitle(/anim_b \(Order: 2\)/)).toBeVisible();
});

test('the closed animation library shows no notice', async ({ page }) => {
  await openSlide(page, slide([], ['Outro']));
  const library = page.locator('#animation-library');
  await expect(library).toBeAttached();
  await expect(library).toBeHidden();
  // The message about the opened project is an alert too, and it goes by itself.
  await expect(page.getByRole('alert')).toHaveCount(0);

  await chooseMoreTool(page, 'Animation Library');
  await expect(library.getByRole('alert')).toBeVisible();
});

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
