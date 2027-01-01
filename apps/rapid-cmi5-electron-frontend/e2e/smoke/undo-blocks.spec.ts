import { openBlockActions, reachGrip } from './support/properties';
import { chooseInsert, toRecentProjects } from '../screens';
import { expect, Page } from '@playwright/test';
import {
  button,
  editor,
  openSlide,
  saveFiles,
  test,
} from './support/clearAnimation';
import { slideText } from './support/replaceText';

const tip = (text: string, title = 'Lake') =>
  `:::tip{title="${title}"}\n${text}\n:::`;
const tabs = (text: string) =>
  `::::tabs\n:::tabContent{title="Bay"}\n${text}\n:::\n::::`;
const steps = (text: string) =>
  `::::steps\n:::stepContent{title="Look"}\n${text}\n:::\n::::`;
const quiz = `:::quiz\n\`\`\`json\n${JSON.stringify({
  cmi5QuizId: 'lakes',
  title: 'Lakes',
  passingScore: 80,
  moveOnCriteria: 'passed',
  completionRequired: 'passed',
  questions: [
    {
      question: 'Which lake?',
      type: 'freeResponse',
      typeAttributes: { correctAnswer: 'yes', grading: 'exact' },
      cmi5QuestionId: 'lakes_q1',
    },
  ],
})}\n\`\`\`\n:::`;
const slide = (...blocks: string[]) => [...blocks, 'Outro'].join('\n\n');

async function open(page: Page, text: string) {
  await openSlide(page, text);
  await expect.poll(() => slideText(page)).toBe(text);
}

async function typeAfter(page: Page, text: string, typed: string) {
  await editor(page).first().getByText(text, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(typed);
  await expect(editor(page).first()).toContainText(text + typed);
}

async function openPlus(page: Page, after: string) {
  await editor(page).first().getByText(after, { exact: true }).hover();
  await button(page, 'Insert after block').click();
  const search = page.getByRole('combobox', { name: 'Search blocks' });
  await expect(search).toBeFocused();
  return search;
}

async function insertAfter(page: Page, after: string, name: string) {
  const search = await openPlus(page, after);
  await search.fill(name);
  await page.getByRole('option', { name, exact: true }).click();
  await expect(search).toBeHidden();
}

/** Undo by the button and by the keys, as an author does without a click before. */
const ways: Record<
  string,
  (page: Page, command: 'Undo' | 'Redo') => Promise<void>
> = {
  'the button': (page, command) => button(page, command).click(),
  'the keys': (page, command) =>
    page.keyboard.press(command === 'Undo' ? 'Control+z' : 'Control+Shift+z'),
};

for (const [way, press] of Object.entries(ways)) {
  for (const [name, blocks, edits] of [
    [
      'two bursts in a callout',
      [tip('Deep')],
      [
        ['Deep', ' one'],
        ['Deep one', ' two'],
      ],
    ],
    [
      'two callouts',
      [tip('Deep'), tip('High', 'Hill')],
      [
        ['Deep', ' one'],
        ['High', ' two'],
      ],
    ],
  ] as [string, string[], [string, string][]][]) {
    test(`Redo by ${way} brings back every text: ${name}`, async ({ page }) => {
      const text = slide(...blocks);
      await open(page, text);
      for (const [after, typed] of edits) {
        await typeAfter(page, after, typed);
        // The history starts a new step after a pause of a second.
        await page.waitForTimeout(1100);
      }
      await editor(page).first().getByText('Outro', { exact: true }).click();
      const typed = await slideText(page);
      expect(typed).not.toBe(text);

      const seen = [typed];
      const pressUntil = async (command: 'Undo' | 'Redo', wanted?: string) => {
        while (seen.at(-1) !== wanted) {
          const before = seen.at(-1);
          await press(page, command);
          // Every press changes the slide.
          await expect.poll(() => slideText(page)).not.toBe(before);
          seen.push(await slideText(page));
        }
      };
      await pressUntil('Undo', text);
      await expect(button(page, 'Undo')).toBeDisabled();
      const states = [...seen];
      await pressUntil('Redo', typed);
      await expect(button(page, 'Redo')).toBeDisabled();
      // Redo goes the same way back, so no text appears that was never there.
      expect(seen.slice(states.length - 1)).toEqual(states.reverse());
    });
  }

  if (way === 'the button') continue;
  for (const [name, before, removed, after = []] of [
    ['a paragraph', ['Intro'], 'Callout'],
    ['a callout', [tip('High', 'Hill')], 'Callout'],
    ['tabs', [tabs('West')], 'Callout'],
    ['steps', [steps('West')], 'Callout'],
    [
      'an accordion',
      ['::::accordion\n:::accordionContent{title="Bay"}\nWest\n:::\n::::'],
      'Callout',
    ],
    [
      'columns',
      ['::::gridContainer\n:::grid\nWest\n:::\n\n:::grid\nEast\n:::\n::::'],
      'Callout',
    ],
    [
      'a quote',
      [
        '::::quotes{preset="1"}\n:::quoteContent{author="Ada"}\nWest\n:::\n::::',
      ],
      'Callout',
    ],
    [
      'a statement',
      ['::::statements{preset="1"}\n:::statement\nWest\n:::\n::::'],
      'Callout',
    ],
    [
      'a tab block before another one',
      [tabs('West')],
      'Callout',
      [tabs('East')],
    ],
    [
      'a callout before another one',
      [tip('High', 'Hill')],
      'Callout',
      [tip('Low', 'Bay')],
    ],
  ] as [string, string[], string, string[]?][]) {
    test(`Undo by ${way} brings back a block removed after ${name}`, async ({
      page,
    }) => {
      const text = slide(...before, tip('Deep', 'Middle'), ...after);
      await open(page, text);
      const block = editor(page)
        .first()
        .locator(':scope > [data-lexical-decorator]')
        .filter({ hasText: 'Deep' });
      await openBlockActions(
        page,
        block.getByRole('button', { name: `${removed} settings` }),
      );
      await page.getByRole('menuitem', { name: 'Delete block' }).click();
      await expect.poll(() => slideText(page)).toBe(slide(...before, ...after));

      await press(page, 'Undo');
      await expect.poll(() => slideText(page)).toBe(text);
    });
  }

  for (const [name, block, setting] of [
    ['steps', steps('Deep'), 'Guided steps settings'],
    ['a quiz', quiz, 'Quiz settings'],
  ]) {
    test(`Undo by ${way} brings back ${name} removed after tabs`, async ({
      page,
    }) => {
      const text = slide(tabs('West'), block);
      await open(page, text);
      await openBlockActions(page, button(page, setting));
      await page.getByRole('menuitem', { name: 'Delete block' }).click();
      await expect.poll(() => slideText(page)).toBe(slide(tabs('West')));

      await press(page, 'Undo');
      await expect.poll(() => slideText(page)).toBe(text);
    });
  }

  for (const [name, text, field] of [
    ['a callout', slide(tip('Deep'), 'Middle'), 'Deep'],
    ['a tab', slide(tabs('Deep'), 'Middle'), 'Deep'],
    ['the slide', slide('Intro', 'Middle'), 'Intro'],
  ])
    test(`the plus inserts beside its block with the cursor in ${name}, and Undo by ${way} takes it back`, async ({
      page,
    }) => {
      await open(page, text);
      await editor(page).first().getByText(field, { exact: true }).click();
      await insertAfter(page, 'Middle', 'Warning');
      const [before, end] = text.split('Outro');
      await expect
        .poll(() => slideText(page))
        .toMatch(/Middle\n+:::warning[\s\S]*:::\n+Outro$/);
      expect((await slideText(page))?.startsWith(before.trim())).toBe(true);
      expect(end).toBe('');

      await press(page, 'Undo');
      await expect.poll(() => slideText(page)).toBe(text);
      await expect(button(page, 'Undo')).toBeDisabled();
    });
}

for (const name of [
  'Warning',
  'Divider',
  'Table',
  'Tabs',
  'Accordion',
  'Quiz',
  'Code block',
])
  test(`${name} from the plus is one step`, async ({ page }) => {
    const text = slide('Intro', 'Middle');
    await open(page, text);
    await insertAfter(page, 'Middle', name);
    await expect.poll(() => slideText(page)).not.toBe(text);
    const inserted = await slideText(page);
    for (const press of Object.values(ways)) {
      // The cursor is in the new block, which goes with Undo.
      await page.waitForTimeout(300);
      await press(page, 'Undo');
      await expect.poll(() => slideText(page)).toBe(text);
      await expect(button(page, 'Undo')).toBeDisabled();
      await press(page, 'Redo');
      await expect.poll(() => slideText(page)).toBe(inserted);
      await expect(button(page, 'Redo')).toBeDisabled();
    }
  });

const inDialog = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true });

for (const name of [
  'Tabs',
  'Accordion',
  'Columns',
  'Layout Box',
  'Guided steps',
  'Statement',
  'Attributed quote',
]) {
  test(`Insert at the end of the slide takes one step for ${name}`, async ({
    page,
  }) => {
    await openSlide(page, '# Slide', undefined, 'Slide');
    await editor(page).first().locator(':scope > p').click();
    await chooseInsert(page, name);
    if (name === 'Attributed quote') {
      await inDialog(page, 'Horizontal').click();
      await page
        .getByRole('dialog')
        .locator('input[type="file"]')
        .setInputFiles({
          name: 'photo.svg',
          mimeType: 'image/svg+xml',
          buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
        });
    }
    if (name === 'Statement' || name === 'Attributed quote')
      await inDialog(page, 'Apply').click();
    await expect.poll(() => slideText(page)).toContain(':::');
    const inserted = await slideText(page);
    await button(page, 'Undo').click();
    await expect.poll(() => slideText(page)).toBe('# Slide');
    await expect(button(page, 'Undo')).toBeDisabled();
    await button(page, 'Redo').click();
    await expect.poll(() => slideText(page)).toBe(inserted);
    await expect(button(page, 'Redo')).toBeDisabled();
  });
}

/** The entries with a dialog, and how the author confirms it. */
const dialogs: [string, ((page: Page) => Promise<void>)?][] = [
  [
    'Statement',
    async (page) => {
      await inDialog(page, 'Left Aligned').click();
      await inDialog(page, 'Apply').click();
    },
  ],
  [
    'Attributed quote',
    async (page) => {
      await inDialog(page, 'Horizontal').click();
      await inDialog(page, 'Apply').click();
    },
  ],
  [
    'Image',
    async (page) => {
      const file = page.getByRole('dialog').locator('input[type="file"]');
      await file.first().setInputFiles({
        name: 'harbour.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      });
      await inDialog(page, 'Insert image').click();
    },
  ],
  [
    'YouTube',
    async (page) => {
      // The video itself is not needed, so no request leaves the machine.
      await page.route(/youtube\.com/, (route) =>
        route.fulfill({ contentType: 'text/html', body: 'video' }),
      );
      await page.getByRole('dialog').getByRole('textbox').fill('abcdefghijk');
      await inDialog(page, 'Insert').click();
    },
  ],
  ['Video'],
  ['Audio'],
];
for (const [name, choose] of dialogs) {
  test(`${name} from the plus leaves nothing after Cancel`, async ({
    page,
  }) => {
    const text = slide('Intro', 'Middle');
    await open(page, text);
    await insertAfter(page, 'Middle', name);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(await slideText(page)).toBe(text);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Save Files')).toBeDisabled();
  });

  if (choose)
    test(`${name} from the plus is one step after its dialog`, async ({
      page,
    }) => {
      const text = slide('Intro', 'Middle');
      await open(page, text);
      await insertAfter(page, 'Middle', name);
      await choose(page);
      await expect
        .poll(() => slideText(page))
        .toMatch(/Middle\n+(::|<img)[^\n][\s\S]*\n+Outro$/);
      await button(page, 'Undo').click();
      await expect.poll(() => slideText(page)).toBe(text);
      await expect(button(page, 'Undo')).toBeDisabled();
    });
}

for (const [way, press] of Object.entries(ways))
  test(`Redo by ${way} brings back the text of a block that Undo removed`, async ({
    page,
  }) => {
    const text = slide('Intro', 'Middle');
    await open(page, text);
    await insertAfter(page, 'Middle', 'Warning');
    await expect(page.locator('[contenteditable=true]:focus')).toBeVisible();
    await page.keyboard.type('Low bridge');
    await expect(editor(page).first()).toContainText('Low bridge');

    await expect(async () => {
      await press(page, 'Undo');
      await page.waitForTimeout(200);
      expect(await slideText(page)).toBe(text);
    }).toPass({ intervals: [0], timeout: 10_000 });
    await expect(button(page, 'Undo')).toBeDisabled();
    await press(page, 'Redo');
    await expect.poll(() => slideText(page)).toContain('title="Warning');
    await expect(async () => {
      if (await button(page, 'Redo').isEnabled()) await press(page, 'Redo');
      await page.waitForTimeout(200);
      await expect(editor(page).first()).toContainText('Low bridge', {
        timeout: 1,
      });
    }).toPass({ intervals: [0], timeout: 6000 });
    await expect(button(page, 'Redo')).toBeDisabled();
  });

test('Escape in the list of the plus gives the plus the focus', async ({
  page,
}) => {
  await open(page, slide('Intro', 'Middle'));
  await openPlus(page, 'Middle');
  // The buttons beside the block go away a moment after the mouse has left it.
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  const plus = button(page, 'Insert after block');
  await expect(plus).toBeFocused();
  await editor(page).first().getByText('Outro', { exact: true }).hover();
  await page.mouse.move(5, 5, { steps: 5 });
  await page.waitForTimeout(400);
  await expect(plus).toBeFocused();
});

// The dialogs and the course outline change the slide without the cursor, which
// can still be in a field of the block that goes away.
const withField = [
  ['a callout', tip('Deep'), 'Deep'],
  [
    'a callout in a tab',
    `:::::tabs\n::::tabContent{title="Bay"}\n${tip('Deep')}\n::::\n:::::`,
    'Deep',
  ],
  ['a table', '| Bay |\n| --- |\n| Deep |', 'Deep'],
  ['a table in a callout', tip('| Bay |\n| --- |\n| Deep |'), 'Deep'],
] as const;
for (const [name, block, text] of withField)
  test(`the slide can drop ${name} with the cursor in it`, async ({ page }) => {
    const before = slide(block);
    await open(page, before);
    await typeAfter(page, text, ' one');
    await editor(page)
      .first()
      .evaluate((element) => {
        const lexical = Reflect.get(element, '__lexicalEditor');
        lexical.update(() => {
          const root = lexical.getEditorState()._nodeMap.get('root');
          root.getFirstChild().remove();
        });
      });
    await expect(editor(page).first()).toHaveText('Outro');
    await typeAfter(page, 'Outro', '!');
    await expect.poll(() => slideText(page)).toBe('Outro!');
    await button(page, 'Undo').click();
    await expect.poll(() => slideText(page)).toBe('Outro');
    await button(page, 'Undo').click();
    await expect(editor(page).first()).toContainText(text);
  });

// Undo in a table of a callout has a step that shows nothing, also without a move.
for (const [name, block, text] of withField.slice(0, 3))
  test(`the slide can move ${name} with the cursor in it`, async ({ page }) => {
    const before = slide('Intro', block);
    await open(page, before);
    await typeAfter(page, text, ' one');
    await editor(page)
      .first()
      .evaluate((element) => {
        const lexical = Reflect.get(element, '__lexicalEditor');
        lexical.update(() => {
          const root = lexical.getEditorState()._nodeMap.get('root');
          root.getFirstChild().insertBefore(root.getChildAtIndex(1));
        });
      });
    const start = /^Intro/;
    await expect(editor(page).first()).not.toHaveText(start);
    await expect(editor(page).first()).toContainText(`${text} one`);
    const moved = await slideText(page);
    const pressAll = async (command: 'Undo' | 'Redo') => {
      while (await button(page, command).isEnabled()) {
        const shown = await editor(page).first().innerText();
        await button(page, command).click();
        await expect(editor(page).first()).not.toHaveText(shown, {
          useInnerText: true,
        });
      }
    };
    await pressAll('Undo');
    await expect(editor(page).first()).toHaveText(start);
    await expect.poll(() => slideText(page)).toBe(before);
    await pressAll('Redo');
    await expect.poll(() => slideText(page)).toBe(moved);
  });

const code = '```js\nlet lake;\n```';
const table = (text: string) => `| Bay |\n| --- |\n| ${text} |`;

async function removeBlock(page: Page, text: string, name: string) {
  const settings = editor(page)
    .first()
    .locator(':scope > [data-lexical-decorator]')
    .filter({ hasText: text })
    .getByRole('button', { name: `${name} settings` });
  await openBlockActions(page, settings);
  await page.getByRole('menuitem', { name: 'Delete block' }).click();
}

/** Drags a block with the handle that the editor shows beside it. */
async function drag(page: Page, from: string, to: string) {
  const text = (name: string) =>
    editor(page).first().getByText(name, { exact: true });
  await editor(page)
    .first()
    .locator(':scope > *')
    .filter({ has: page.getByText(from, { exact: true }) })
    .getByRole('button', { name: 'Callout settings' })
    .hover();
  const handle = page.getByRole('button', {
    name: /^Callout .* block actions$/,
  });
  await expect(handle).toBeVisible();
  await reachGrip(page, handle);
  await page.mouse.down();
  const box = await text(to).boundingBox();
  if (!box) throw new Error(`${to} is not on the page.`);
  await page.mouse.move(box.x + 5, box.y + box.height - 1, { steps: 8 });
  await page.mouse.up();
}

// The slide has no other field that could keep its part of the history.
for (const [way, press] of Object.entries(ways)) {
  for (const [name, before] of [
    ['a paragraph', 'Intro'],
    ['a code block', code],
    ['a table', table('West')],
  ])
    test(`one Undo by ${way} brings back the only callout, removed after ${name} with the cursor in it`, async ({
      page,
    }) => {
      const text = slide(before, tip('Deep'));
      await open(page, text);
      await editor(page).first().getByText('Deep', { exact: true }).click();
      await removeBlock(page, 'Deep', 'Callout');
      await expect(editor(page).first()).not.toContainText('Deep');
      await press(page, 'Undo');
      await expect(editor(page).first()).toContainText('Deep');
      await expect.poll(() => slideText(page)).toBe(text);
    });

  test(`Undo by ${way} takes back a drag of the only callout`, async ({
    page,
  }) => {
    const text = slide('Intro', tip('Deep'), 'Middle');
    await open(page, text);
    await editor(page).first().getByText('Deep', { exact: true }).click();
    await drag(page, 'Deep', 'Middle');
    await expect
      .poll(() => slideText(page))
      .toBe(slide('Intro', 'Middle', tip('Deep')));
    await press(page, 'Undo');
    await expect.poll(() => slideText(page)).toBe(text);
    await press(page, 'Redo');
    await expect
      .poll(() => slideText(page))
      .toBe(slide('Intro', 'Middle', tip('Deep')));
  });

  test(`Undo by ${way} brings back the only callout after it was cut`, async ({
    page,
  }) => {
    const text = slide('Intro', tip('Deep'), 'Middle');
    await open(page, text);
    await typeAfter(page, 'Deep', ' one');
    await editor(page).first().getByText('Intro', { exact: true }).click();
    await page.keyboard.press('Home');
    await page.keyboard.down('Shift');
    await editor(page).first().getByText('Middle', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.up('Shift');
    // The editor follows the selection of the page a moment later.
    await page.waitForTimeout(300);
    await page.keyboard.press('Control+x');
    await expect(editor(page).first()).toHaveText('Outro');
    await press(page, 'Undo');
    await expect(editor(page).first()).toContainText('Deep one');
    await expect
      .poll(() => slideText(page))
      .toBe(slide('Intro', tip('Deep one'), 'Middle'));
  });
}

for (const [name, block] of [
  ['Callout', tip('Deep')],
  ['Table', table('Deep')],
])
  for (const [next, after] of [
    ['a callout', tip('Low', 'Bay')],
    ['a code block', code],
    ['tabs', tabs('East')],
  ])
    test(`the cursor stays at the place of a ${name} removed between tabs and ${next}`, async ({
      page,
    }) => {
      const lines = Array.from({ length: 40 }, (_, line) => `Line ${line}`);
      const rest = [tabs('West'), after];
      await open(page, slide(...lines, rest[0], block, rest[1]));
      await editor(page).first().getByText('Deep', { exact: true }).click();
      await removeBlock(page, 'Deep', name);
      await expect(editor(page).first()).not.toContainText('Deep');
      await expect(editor(page).first()).toBeFocused();
      await expect(
        editor(page).first().getByText('West', { exact: true }),
      ).toBeInViewport();
      await page.keyboard.type('New');
      await expect
        .poll(() => slideText(page))
        .toBe(slide(...lines, rest[0], 'New', rest[1]));
    });

test('a menu keeps the focus after Redo has removed a table between two blocks', async ({
  page,
}) => {
  await open(page, slide(tabs('West'), table('Deep'), code));
  await editor(page).first().getByText('Deep', { exact: true }).click();
  await removeBlock(page, 'Deep', 'Table');
  await expect(editor(page).first()).not.toContainText('Deep');
  await button(page, 'Undo').click();
  await expect(editor(page).first()).toContainText('Deep');
  await button(page, 'Redo').click();
  await expect(editor(page).first()).not.toContainText('Deep');
  await editor(page)
    .first()
    .getByRole('button', { name: 'Tabs settings' })
    .click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menu').locator(':focus')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
});

for (const [name, block] of [
  ['a tab', tabs('West')],
  ['a table cell', table('West')],
])
  test(`Undo is off while ${name} without a change has the cursor`, async ({
    page,
  }) => {
    const text = slide(tip('Deep'), block);
    await open(page, text);
    await typeAfter(page, 'Deep', 'x');
    await editor(page).first().getByText('West', { exact: true }).click();
    await expect(editor(page).first()).toContainText('Deepx');
    await expect(button(page, 'Undo')).toBeDisabled();
    await editor(page).first().getByText('Outro', { exact: true }).click();
    await button(page, 'Undo').click();
    await expect.poll(() => slideText(page)).toBe(text);
    await editor(page).first().getByText('West', { exact: true }).click();
    await expect(button(page, 'Redo')).toBeDisabled();
  });

test('Redo of a tab is back when the tab has the cursor after a save', async ({
  page,
}) => {
  await open(page, slide(tip('Deep'), tabs('West')));
  await typeAfter(page, 'Deep', 'x');
  await typeAfter(page, 'West', 'y');
  await button(page, 'Undo').click();
  await saveFiles(page);
  await editor(page).first().getByText('West', { exact: true }).click();
  await button(page, 'Redo').click();
  await expect(editor(page).first()).toContainText('Westy');
  await editor(page).first().getByText('Outro', { exact: true }).click();
  await expect.poll(() => slideText(page)).toContain('Westy');
});

/** The focus is still in the slide or in a field of it. */
const expectTextFocused = (page: Page) =>
  expect
    .poll(() =>
      editor(page)
        .first()
        .evaluate((root) => root.contains(document.activeElement)),
    )
    .toBe(true);

/** Ways to do something else than edit, and where each leaves the focus. */
const interruptions = [
  {
    name: 'a save',
    leave: async (page: Page) => {
      await saveFiles(page);
    },
    expectFocus: expectTextFocused,
  },
  {
    name: 'a cancelled exit',
    leave: async (page: Page) => {
      await toRecentProjects(page);
      await inDialog(page, 'Cancel').click();
      await expect(page.getByRole('dialog')).toBeHidden();
    },
    // The question gives the focus back to the button that asked it.
    expectFocus: (page: Page) =>
      expect(button(page, 'Recent projects')).toBeFocused(),
  },
];
for (const { name, leave, expectFocus } of interruptions)
  test(`the keys for Undo and Redo work on the slide after ${name}`, async ({
    page,
  }) => {
    const text = slide(tip('Deep'), tip('Wide', 'Hill'));
    await open(page, text);
    await typeAfter(page, 'Deep', 'x');
    await typeAfter(page, 'Wide', 'x');
    await editor(page).first().getByText('Outro', { exact: true }).click();
    const typed = slide(tip('Deepx'), tip('Widex', 'Hill'));
    await expect.poll(() => slideText(page)).toBe(typed);
    await leave(page);
    await expectFocus(page);
    for (const wanted of [slide(tip('Deepx'), tip('Wide', 'Hill')), text]) {
      await page.keyboard.press('Control+z');
      await expect.poll(() => slideText(page)).toBe(wanted);
    }
    await page.keyboard.press('Control+z');
    // Undo rebuilt the edited field, so the focus is outside the text from here on.
    await leave(page);
    for (const wanted of [slide(tip('Deepx'), tip('Wide', 'Hill')), typed]) {
      await page.keyboard.press('Control+Shift+z');
      await expect.poll(() => slideText(page)).toBe(wanted);
    }
  });

test('the keys for Undo leave the slide alone while a dialog is open', async ({
  page,
}) => {
  await open(page, slide(tip('Deep')));
  await typeAfter(page, 'Deep', 'x');
  await editor(page).first().getByText('Outro', { exact: true }).click();
  await page.getByRole('button', { name: 'slide options' }).first().click();
  await page.getByRole('menuitem', { name: 'Rename Slide' }).click();
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await field.fill('Notes');
  await field.press('Control+z');
  await expect(field).not.toHaveValue('Notes');
  await field.press('Escape');
  await page.keyboard.press('Escape');
  await toRecentProjects(page);
  await inDialog(page, 'Cancel').focus();
  await page.keyboard.press('Control+z');
  await inDialog(page, 'Cancel').click();
  await expect(editor(page).first()).toContainText('Deepx');
  await expect.poll(() => slideText(page)).toBe(slide(tip('Deepx')));
});

test('the keys for Undo leave the slide alone while the editor is locked', async ({
  page,
}) => {
  await open(page, slide(tip('Deep')));
  await typeAfter(page, 'Deep', 'x');
  await editor(page).first().getByText('Outro', { exact: true }).click();
  const typed = slide(tip('Deepx'));
  await expect.poll(() => slideText(page)).toBe(typed);
  const lock = (locked: boolean) =>
    editor(page)
      .first()
      .evaluate((text, on) => {
        text.parentElement?.toggleAttribute('inert', on);
        if (on) text.blur();
      }, locked);
  await lock(true);
  await expect(page.locator('body')).toBeFocused();
  await page.keyboard.press('Control+z');
  await lock(false);
  await expect.poll(() => slideText(page)).toBe(typed);
  // The same press works again without the lock.
  await page.keyboard.press('Control+z');
  await expect.poll(() => slideText(page)).toBe(slide(tip('Deep')));
});

test('opening a tab with a table leaves no undo step', async ({ page }) => {
  await openSlide(
    page,
    'Intro\n\n' + tabs('| Lake |\n| --- |\n| Como |') + '\n\nOutro',
  );
  await expect(editor(page).getByText('Como')).toBeVisible();
  await expect(button(page, 'Undo')).toBeDisabled();
  await editor(page).getByText('Outro').click();
  await page.keyboard.press('Control+z');
  await expect(button(page, 'Save Files')).toBeDisabled();
});
