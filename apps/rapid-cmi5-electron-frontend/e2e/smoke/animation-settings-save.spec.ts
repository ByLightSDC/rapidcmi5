import { clickGrip, reachGrip } from './support/properties';
import { chooseMoreTool } from '../screens';
import { load } from 'js-yaml';
import { expect, Page } from './support/test';
import {
  animated,
  animations,
  append,
  button,
  editor,
  entry,
  nextSlidePath,
  openAnimation,
  openSlide,
  press,
  save,
  slidePath,
  test,
  trip,
  undoUntil,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

type Entry = Record<string, unknown>;
interface Case {
  name: string;
  edit: (page: Page) => Promise<void>;
  /** The slide before the edit, when it is not the usual one. */
  before?: string;
  /** The list that the slide has after the edit. */
  list?: (entries: Entry[]) => unknown[];
  /** A part of the text that the edit gives the slide. */
  text?: string | RegExp;
  /** The directive of an entry that still has the key that the author typed. */
  typedKey?: string;
}

const boat = `${entry(1, 'boat')}\n    note: from another tool`;
const tour = entry(2, 'lake').replace('fadeIn', 'zoomIn');
// The editor cannot read this entry, because its order is not a number.
const lake = tour.replace('order: 2', 'order: later');
const fort = `${entry(2, 'fort')}\n    exitEffect: spinOut`;
const blocks = [
  'Intro',
  animated('boat', 'Boat trip'),
  animated('lake', 'Lake tour'),
  animated('fort', 'Fort visit'),
  'Outro',
];
const start = trip([boat, lake, fort], blocks);
// An animation can only be cleared when the editor can read every entry.
const readable = trip(
  [boat, tour, fort.replace('order: 2', 'order: 3')],
  blocks,
);

const paragraph = (page: Page, text: string) =>
  editor(page).getByText(text, { exact: true });

function listOf(text: string | null) {
  const [, yaml = ''] = /^---\n([^]*?)\n---\n/.exec(text ?? '') ?? [];
  const fields = load(yaml);
  if (!fields || typeof fields !== 'object' || !('animations' in fields)) {
    return [];
  }
  return Array.isArray(fields.animations) ? fields.animations : [];
}

const withoutKeys = (list: Entry[]) =>
  list.map(({ targetNodeKey: _key, ...settings }) => settings);

// The player and the editor use only an entry with a number as order here.
const targets = (list: Entry[]) =>
  list.filter(({ order }) => typeof order === 'number');

/** Checks that each animation has a key of its own. */
function expectOwnKeys(list: Entry[]) {
  const keys = targets(list).map(({ targetNodeKey }) => targetNodeKey);
  for (const key of keys) expect(key).toEqual(expect.stringMatching(/./));
  expect(new Set(keys).size).toBe(keys.length);
}

/** Whether the editor itself holds a cursor and not a selected range. */
const hasCursor = (page: Page): Promise<boolean> =>
  editor(page).evaluate((element) =>
    Reflect.get(element, '__lexicalEditor')
      .getEditorState()
      ._selection.isCollapsed(),
  );

/** The directive of each animated block on the page, by the key of the block. */
const blocksByKey = (page: Page) =>
  editor(page).evaluate((element) => {
    const lexical = Reflect.get(element, '__lexicalEditor');
    const keys: string[] = [...lexical.getEditorState()._nodeMap.keys()];
    const blocks: Record<string, string | null> = {};
    for (const key of keys) {
      const block: HTMLElement | null = lexical.getElementByKey(key);
      const directive = block?.querySelector(
        ':scope > [data-anim-directive-id]',
      );
      if (!directive) continue;
      blocks[key] = directive.getAttribute('data-anim-directive-id');
    }
    return blocks;
  });

async function writeSource(page: Page, text: string) {
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
  await button(page, 'Back to editor').click();
}

/** Drags a block with the handle that the editor shows beside it. */
async function drag(page: Page, from: string, to: string) {
  await paragraph(page, from).hover();
  const handle = button(page, 'Animation block actions');
  await expect(handle).toBeVisible();
  await reachGrip(page, handle);
  await page.mouse.down();
  const box = await paragraph(page, to).boundingBox();
  if (!box) throw new Error(`${to} is not on the page.`);
  await page.mouse.move(box.x + 5, box.y + box.height - 1, { steps: 20 });
  await page.mouse.up();
}

const group = animated('boat', 'Boat trip\n\nStop here');
const grouped = trip([boat], ['Intro', group, 'Outro']);

async function groupAction(page: Page, action: string) {
  await paragraph(page, 'Stop here').hover();
  await clickGrip(page, button(page, 'Animation block actions'));
  await page
    .getByRole('menuitem', { name: action, exact: true })
    .click({ timeout: 3000 });
}

for (const [action, expected] of [
  ['Move up', [group, 'Intro', 'Outro']],
  ['Move down', ['Intro', 'Outro', group]],
  ['Insert paragraph after', ['Intro', group, 'Between', 'Outro']],
] as const) {
  test(
    action + ' from animation text keeps the whole group together',
    async ({ page }) => {
      await openSlide(page, grouped);
      await groupAction(page, action);
      if (action === 'Insert paragraph after') {
        await expect(editor(page)).toBeFocused();
        await page.keyboard.type('Between');
      }
      await save(page);
      const text = await readProjectFile(page, slidePath);
      expect(text).toContain(expected.join('\n\n'));
      expect(withoutKeys(listOf(text))).toEqual(withoutKeys(listOf(grouped)));
    },
  );
}

test('Delete from animation text and Undo include its timeline entry', async ({
  page,
}) => {
  await openSlide(page, grouped);
  await groupAction(page, 'Delete block');
  await expect(animations(page)).toHaveCount(0, { timeout: 2500 });
  await save(page);
  const removed = await readProjectFile(page, slidePath);
  expect(removed).not.toContain(':::anim');
  expect(removed).toContain('Intro\n\nOutro');
  expect(listOf(removed)).toEqual([]);
  await button(page, 'Undo').click();
  await expect(animations(page)).toHaveCount(1);
  await save(page);
  const restored = await readProjectFile(page, slidePath);
  expect(restored).toContain(group);
  expect(withoutKeys(listOf(restored))).toEqual(withoutKeys(listOf(grouped)));
});

for (const by of ['mouse', 'keyboard'])
  test(`typing goes on in the slide after Delete block by ${by}`, async ({
    page,
  }) => {
    await openSlide(page, grouped);
    if (by === 'mouse') await groupAction(page, 'Delete block');
    else {
      await paragraph(page, 'Stop here').hover();
      await clickGrip(page, button(page, 'Animation block actions'));
      await page
        .getByRole('menuitem', { name: 'Delete block', exact: true })
        .press('Enter');
    }
    await expect(animations(page)).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('Next');
    await save(page);
    const typed = await readProjectFile(page, slidePath);
    expect(typed).toContain('IntroNext\n\nOutro');
    await undoUntil(
      () => expect(animations(page)).toHaveCount(1, { timeout: 500 }),
      page,
    );
  });

for (const [name, upper, lower] of [
  ['notes', ':::note\nUpper\n:::', ':::note\nLower\n:::'],
  ['tables', '| Upper |\n| --- |\n| A |', '| Lower |\n| --- |\n| B |'],
])
  test(`typing goes on after deleting an animation between two ${name}`, async ({
    page,
  }) => {
    await openSlide(page, trip([boat], [upper, group, lower, 'Outro']));
    await groupAction(page, 'Delete block');
    await expect(animations(page)).toHaveCount(0);
    await page.keyboard.type('Next');
    await save(page);
    const typed = (await readProjectFile(page, slidePath)) ?? '';
    expect(typed.indexOf('Next')).toBeGreaterThan(typed.indexOf('Upper'));
    expect(typed.indexOf('Next')).toBeLessThan(typed.indexOf('Lower'));
    await undoUntil(
      () => expect(animations(page)).toHaveCount(1, { timeout: 500 }),
      page,
    );
  });

test('the animation badge names the block Animation', async ({ page }) => {
  await openSlide(page, trip([boat], ['Intro', blocks[1], 'Outro']));
  await editor(page)
    .getByTitle(/^Animation:/)
    .hover();
  await expect(button(page, 'Animation block actions')).toBeVisible({
    timeout: 2000,
  });
});

const addAnimation = async (page: Page) => {
  await paragraph(page, 'Outro').click({ clickCount: 3 });
  await chooseMoreTool(page, 'Animation Library');
  await button(page, 'Add Animation').click();
  await expect(animations(page)).toHaveCount(4);
};

const removeFort = async (page: Page) => {
  await paragraph(page, 'Outro').click();
  // The editor follows the caret of the page a moment later.
  await expect
    .poll(async () => {
      await page.keyboard.press('Home');
      return editor(page).evaluate((element) => {
        const state = Reflect.get(element, '__lexicalEditor').getEditorState();
        return state.read(() => {
          const caret = state._selection?.anchor;
          return caret && [caret.getNode().getTextContent(), caret.offset];
        });
      });
    })
    .toEqual(['Outro', 0]);
  await page.keyboard.press('Backspace');
  await expect(animations(page)).toHaveCount(2);
};

const cases: Case[] = [
  { name: 'typing in the text', edit: (page) => append(page, 'Intro', '!') },
  {
    name: 'an animation added in the library',
    edit: addAnimation,
    list: (entries) => [
      ...entries,
      expect.objectContaining({ order: 3, enabled: true }),
    ],
    text: /\{#(anim_\w+)\}\nOutro/,
  },
  {
    name: 'a duration changed in the library',
    edit: async (page) => {
      const row = await openAnimation(page, 1);
      await row.getByLabel('Duration (s)').fill('3');
    },
    list: ([first, ...rest]) => [{ ...first, duration: 3 }, ...rest],
  },
  {
    name: 'an animation cleared in the library',
    before: readable,
    edit: async (page) => {
      const row = await openAnimation(page, 3);
      await press(row.getByLabel('Clear animation').getByRole('button'));
      await expect(animations(page)).toHaveCount(2);
    },
    list: (entries) => entries.slice(0, 2),
    text: '\n\nFort visit\n\n',
  },
  { name: 'a removed block', edit: removeFort, text: 'tour\n:::\n\nOutro' },
  {
    name: 'a moved block',
    edit: (page) => drag(page, 'Boat trip', 'Outro'),
    text: /Outro\n\n:::anim\{#anim_boat\}\nBoat trip/,
  },
  {
    name: 'a pasted copy of the slide',
    edit: async (page) => {
      await paragraph(page, 'Outro').click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('ControlOrMeta+c');
      await page.keyboard.press('ArrowRight');
      // The editor takes in the moved cursor a moment after the browser. A paste
      // before that replaces the whole slide.
      await expect.poll(() => hasCursor(page)).toBe(true);
      await page.keyboard.press('ControlOrMeta+v');
      await expect(animations(page)).toHaveCount(6);
    },
  },
  {
    name: 'a removed block that Undo brings back',
    edit: async (page) => {
      await append(page, 'Intro', '!');
      await removeFort(page);
      await undoUntil(() => expect(animations(page)).toHaveCount(3), page);
      await append(page, 'Outro', '!');
    },
  },
  {
    name: 'a cleared animation that Undo brings back',
    before: readable,
    edit: async (page) => {
      const row = await openAnimation(page, 1);
      await press(row.getByLabel('Clear animation').getByRole('button'));
      await expect(animations(page)).toHaveCount(2);
      await undoUntil(() => expect(animations(page)).toHaveCount(3), page);
      await append(page, 'Outro', '!');
    },
  },
  {
    name: 'an entry and its block copied in source mode',
    edit: (page) =>
      writeSource(
        page,
        trip(
          [boat, lake, fort, boat.replaceAll('boat', 'copy')],
          [...blocks, animated('copy', 'Copy')],
          // No block of this slide has the key that the author typed.
        ).replaceAll('targetNodeKey: ""', 'targetNodeKey: "999"'),
      ),
    list: ([first, ...rest]) => [
      first,
      ...rest,
      { ...first, id: 'entry_copy', directiveId: 'anim_copy' },
    ],
    typedKey: 'anim_copy',
  },
];

for (const {
  name,
  edit,
  before = start,
  list = (entries: Entry[]) => entries,
  text = '',
  typedKey,
} of cases) {
  test(`${name} keeps the other animation settings on Save`, async ({
    page,
  }) => {
    await openSlide(page, before);
    await expect(animations(page)).toHaveCount(3);
    // The editor never uses a key twice, but a block gets a new one with a reload.
    const blocks = await blocksByKey(page);
    await edit(page);
    Object.assign(blocks, await blocksByKey(page));
    await save(page);
    const slide = await readProjectFile(page, slidePath);
    const entries: Entry[] = listOf(slide);
    expect(withoutKeys(entries)).toEqual(list(withoutKeys(listOf(before))));
    expect(slide).toMatch(text);
    expectOwnKeys(entries);
    expect(
      targets(entries).map(({ targetNodeKey }) => blocks[`${targetNodeKey}`]),
    ).toEqual(
      targets(entries).map(({ directiveId }) =>
        directiveId === typedKey ? undefined : directiveId,
      ),
    );
  });
}

test('another slide keeps the animation settings of an edited one', async ({
  page,
}) => {
  const tree = page.getByTestId('course-tree');
  // The entries have the same names on both slides, but other settings.
  const next = start
    .replace('Outro', 'Afternoon')
    .replaceAll('duration: 1', 'duration: 2')
    .replace('from another tool', 'from the next slide');
  await openSlide(page, start, next);
  await append(page, 'Intro', '!');
  await tree.getByText('Slide 2', { exact: true }).click();
  await append(page, 'Afternoon', '!');
  await tree.getByText('Slide 1', { exact: true }).click();
  await expect(paragraph(page, 'Outro')).toBeVisible();
  await save(page);
  for (const [path, before] of [
    [slidePath, start],
    [nextSlidePath, next],
  ]) {
    const entries: Entry[] = listOf(await readProjectFile(page, path));
    expect(withoutKeys(entries)).toEqual(withoutKeys(listOf(before)));
    expectOwnKeys(entries);
  }
});

test('Save keeps a list of animations that the editor cannot read', async ({
  page,
}) => {
  for (const list of [lake, '  first: fadeIn']) {
    const slide = trip([list], blocks);
    await openSlide(page, slide);
    await append(page, 'Outro', '!');
    await save(page);
    expect(await readProjectFile(page, slidePath)).toBe(
      slide.replace('Outro', 'Outro!'),
    );
  }
});

test('the library offers one prompt and describes the effect and trigger', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await paragraph(page, 'Outro').click({ clickCount: 3 });
  await chooseMoreTool(page, 'Animation Library');
  const panel = page.locator('#animation-library');
  await expect(panel.getByText(/Add Animation/i)).toHaveCount(1);
  await button(page, 'Add Animation').click();
  await expect(panel).toContainText('Fade in');
  await expect(panel).toContainText('When the slide opens');
  await expect(panel).not.toContainText(/Cannot move|fadeIn|onSlideOpen/);
});

test('an animation shows its label and explains invalid timing', async ({
  page,
}) => {
  await openSlide(
    page,
    trip(
      [entry(1, 'boat') + '\n    targetLabel: "Paragraph: Lake"'],
      ['# Trip', 'Intro', animated('boat', 'Lake'), 'Outro'],
    ),
  );
  const row = await openAnimation(page, 1);
  await expect(
    row.getByRole('button', { name: /Paragraph: Lake/ }),
  ).toHaveAttribute('aria-expanded', 'true');
  await row.getByRole('spinbutton', { name: /Duration/ }).fill('-3');
  await expect(row.getByText('Enter 0.1 to 10 seconds')).toBeVisible();
  await expect(editor(page).locator('h1 + p')).toHaveCSS(
    'border-bottom-style',
    'solid',
  );
});
