import { chooseMoreTool } from '../screens';
import { expect, Page } from '@playwright/test';
import { endNotice, readProjectFile, saveFiles } from './support/project';
import {
  hasTeamScenario,
  replaceAndLeave,
  replaceText,
  replaceTogether,
  settleFields,
  slideText,
  takeBack,
} from './support/replaceText';
import {
  breakTableWriter,
  openCourse,
  openSlide,
  richText,
  save,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';
import { openSettings } from './support/quiz';
import { test } from './support/test';

const quiz = [
  ':::quiz',
  '```json',
  JSON.stringify({
    title: 'Lake quiz',
    cmi5QuizId: 'lake',
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'completed-and-passed',
    questions: [
      {
        question: 'Which lake is in Italy?',
        type: 'freeResponse',
        cmi5QuestionId: 'q1',
        typeAttributes: { correctAnswer: 'Como', grading: 'exact' },
      },
    ],
  }),
  '```',
  ':::',
].join('\n');
// The editor writes the list and the table in another way.
const blocks = [
  'Intro',
  '- one\n- two',
  ':::tip{title="Tides"}\nLow water\n:::',
  quiz,
  '| Bay | Depth |\n| --- | --- |\n| North | 4 |',
  'Outro',
].join('\n\n');
const newBlocks = blocks
  .replace('Intro', 'New intro')
  .replace('Low water', 'High water')
  .replace('Lake quiz', 'River quiz')
  .replace('- two', '- two\n- three');

const picture =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="teal"/></svg>',
  );

const undoButton = (page: Page) => page.getByRole('button', { name: 'undo' });
const redoButton = (page: Page) => page.getByRole('button', { name: 'redo' });
const source = (page: Page) => page.locator('.cm-sourceView .cm-content');
const pressUndo = {
  button: (page: Page) => undoButton(page).click(),
  keys: (page: Page) => page.keyboard.press('Control+z'),
};

/** The text of the error that breakTableWriter causes. */
const unwritable = 'The table cannot be written';
const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page, text: string) {
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await expect.poll(() => slideText(page)).toBe(text);
}

async function openSource(page: Page) {
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(source(page)).toBeVisible();
}

/** Saves while the message of an earlier save, which is not repeated, can show. */
async function saveAgain(page: Page) {
  await expect(await saveFiles(page)).toBeHidden();
  await expect(saveButton(page)).toBeDisabled();
}

/** Replaces the text and checks that the answer is what the slide holds. */
async function replace(page: Page, text: string) {
  const result = await replaceText(page, text);
  expect(result.status).toBe('replaced');
  expect(await slideText(page)).toBe(result.text);
  return result.text ?? '';
}

for (const by of ['button', 'keys'] as const) {
  test(`one Undo by ${by} returns the stored text of a slide with blocks`, async ({
    page,
  }) => {
    await open(page, blocks);
    await expect(saveButton(page)).toBeDisabled();
    const replaced = await replace(page, newBlocks);
    expect(replaced).toContain('High water');
    expect(replaced).toContain('River quiz');
    await expect(saveButton(page)).toBeEnabled({ timeout: 500 });

    await pressUndo[by](page);

    await expect(richText(page)).toContainText('Low water');
    expect(await slideText(page)).toBe(blocks);
    // The steps that blocks add while they load are not left over.
    await expect(undoButton(page)).toBeDisabled();
    await redoButton(page).click();
    await expect(richText(page)).toContainText('High water');
    expect(await slideText(page)).toBe(replaced);
    await expect(redoButton(page)).toBeDisabled();
  });
}

// The cursor goes to the word Inside, which is in a field of its own in most
// blocks. Nothing may break when that field goes away with the cursor in it.
const fields: Record<string, string> = {
  'a paragraph': 'Inside',
  'a heading': '## Inside',
  'a list': '* one\n* Inside',
  'a quotation': '> Inside',
  'a callout': ':::tip{title="Tides"}\nInside\n:::',
  'a second list paragraph in a callout':
    ':::tip{title="Tides"}\n* Low water\n\n  Inside\n:::',
  'the title of a callout': ':::tip{title="Inside"}\nLow water\n:::',
  'a table': '| Bay | Depth |\n| --- | --- |\n| Inside | 4 |',
  'a tab': '::::tabs\n:::tabContent{title="Bay"}\nInside\n:::\n::::',
  'an accordion':
    '::::accordion\n:::accordionContent{title="Bay"}\nInside\n:::\n::::',
  'a step': '::::steps\n:::stepContent{title="Look"}\nInside\n:::\n::::',
  'a grid':
    '::::gridContainer\n:::grid\nInside\n:::\n\n:::grid\nCell 2\n:::\n::::',
  'a layout box':
    ':::layout{justifyContent="center" alignItems="center"}\nInside\n:::',
  'a quote':
    '::::quotes{preset="1"}\n:::quoteContent{author="Alex"}\nInside\n:::\n::::',
  'a statement': '::::statements{preset="1"}\n:::statement\nInside\n:::\n::::',
  'an animated block': ':::anim{#anim_a}\nInside\n:::',
  // This text waits for its image, so it loads after the other blocks.
  'a text on an image': `<img src="${picture}" id="bay" width="400" height="300" />\n\n:::imageText{imageId="bay" x="40" y="60"}\nInside\n:::`,
  'a text effect': 'See :fx[Inside]{type="glow"} here',
  'a footnote': 'Word[^1]\n\n[^1]: Inside',
  'a callout in a tab':
    ':::::tabs\n::::tabContent{title="Bay"}\nTop\n\n:::tip{title="Tides"}\nInside\n:::\n::::\n:::::',
  'a table in a callout':
    ':::tip{title="Tides"}\n| Bay |\n| --- |\n| Inside |\n:::',
};

/**
 * Presses Undo until the slide from before the new text is back. A field that
 * passed on its text leaves steps that change nothing, also without a new text.
 * The slide has to hold one of the given texts after each of them.
 */
const undoToSlideBefore = async (
  page: Page,
  { text, between, idle }: { text: string; between: string[]; idle: number },
) => {
  let presses = 0;
  while ((await richText(page).innerText()).includes('New intro')) {
    const held = await slideText(page);
    expect(between).toContain(held);
    await expect(richText(page)).not.toContainText(/typed|South two/);
    // The slide can hold the first typing again for some of the steps, and its
    // field then shows it too.
    const first = expect(richText(page));
    await (held?.includes('North one') ? first : first.not).toContainText(
      'North one',
    );
    expect(presses).toBeLessThanOrEqual(idle);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    presses += 1;
  }
  expect(await slideText(page)).toBe(text);
  // Undo goes no further back. A block that loads late can light its button.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect(await slideText(page)).toBe(text);
};

for (const [name, block] of Object.entries(fields)) {
  const text = `Intro\n\n${block}\n\nOutro`;
  const newText = text.replace('Intro', 'New intro');
  // Some blocks show their controls over the start of the text.
  const clickInside = async (page: Page) => {
    if (name === 'an accordion') {
      await expect(
        richText(page).getByRole('button', { name: 'Bay', exact: true }),
      ).toHaveAttribute('aria-expanded', 'true');
    }
    const inside = richText(page).getByText('Inside').last();
    const { width, height } = (await inside.boundingBox()) ?? {
      width: 1,
      height: 1,
    };
    await inside.click({ position: { x: width - 1, y: height / 2 } });
  };

  test(`Undo with the cursor in ${name} returns the stored text`, async ({
    page,
  }) => {
    await open(page, text);
    // The cursor is in the field while the slide is replaced as well.
    await clickInside(page);
    await replace(page, newText);
    await expect(richText(page)).toContainText('New intro');
    await clickInside(page);
    await page.keyboard.press('Control+z');

    await expect(richText(page)).not.toContainText('New intro');
    expect(await slideText(page)).toBe(text);
    // No field that went away keeps the slide from its next change.
    expect(await settleFields(page)).toEqual({ status: 'settled' });
    const replaced = await replace(page, newText);

    // Take back loads the slide again, so its blocks load once more.
    expect((await takeBack(page, text)).status).toBe('replaced');
    await expect(richText(page)).not.toContainText('New intro');
    await page.waitForTimeout(300);
    expect(await slideText(page)).toBe(text);
    await page.keyboard.press('Control+z');
    await expect(richText(page)).toContainText('New intro');
    expect(await slideText(page)).toBe(replaced);
    // The slide is back a moment before Redo is ready.
    await expect(redoButton(page)).toBeEnabled();
    await page.keyboard.press('Control+y');
    await expect(richText(page)).not.toContainText('New intro');
    expect(await slideText(page)).toBe(text);
  });

  test(`Undo takes back typing in ${name} before the new text`, async ({
    page,
  }) => {
    await open(page, text);
    for (const isRead of [false, true]) {
      const replaced = await replace(page, newText);
      await clickInside(page);
      await page.keyboard.press('End');
      await page.keyboard.insertText(' typed');
      await expect(richText(page)).toContainText('Inside typed');

      await page.keyboard.press('Control+z');
      await expect(richText(page)).not.toContainText('typed');
      await expect(richText(page)).toContainText('New intro');
      if (isRead) {
        expect(await settleFields(page)).toEqual({ status: 'settled' });
      }
      expect(await slideText(page)).toBe(replaced);
      await undoToSlideBefore(page, {
        text,
        between: [replaced],
        // A table in a callout adds its steps to those of the callout.
        idle: isRead ? (name === 'a table in a callout' ? 7 : 4) : 0,
      });
    }
  });
}

for (const name of ['a table', 'a table in a callout']) {
  test(`Undo takes back the alignment of a cell in ${name} before the new text`, async ({
    page,
  }) => {
    const text = `Intro\n\n${fields[name]}\n\nOutro`;
    await open(page, text);
    const replaced = await replace(page, text.replace('Intro', 'New intro'));
    await richText(page).getByText('Inside').last().click();
    await richText(page).getByLabel('Align Center').click();
    await expect.poll(() => slideText(page)).toContain('text-align: center');

    await page.keyboard.press('Control+z');
    await expect.poll(() => slideText(page)).toBe(replaced);
    await expect(richText(page)).toContainText('New intro');
    if (name === 'a table') return;
    // In a block the cursor stays in the cell, so the next text goes there.
    await page.keyboard.press('End');
    await page.keyboard.insertText(' typed');
    await expect(richText(page)).toContainText('Inside typed');
  });
}

for (const name of ['a table', 'a table in a callout']) {
  for (const by of ['button', 'keys'] as const) {
    test(`Undo by ${by} in ${name} shows each earlier text of the cell`, async ({
      page,
    }) => {
      const text = `Intro\n\n${fields[name]}\n\nOutro`;
      await open(page, text);
      await replace(page, text.replace('Intro', 'New intro'));
      const slide = richText(page);
      await slide.getByText('Inside').last().click();
      // The table takes each text while the cursor stays in the cell.
      for (const added of [' one', ' two']) {
        await page.keyboard.press('End');
        await page.keyboard.insertText(added);
        expect(await settleFields(page)).toEqual({ status: 'settled' });
      }
      await expect(slide).toContainText('Inside one two');

      const states: string[] = [];
      while (!states.at(-1)?.startsWith('old') && states.length < 24) {
        await pressUndo[by](page);
        await page.waitForTimeout(300);
        const shown = await slide.innerText();
        const [cell] = /Inside( one)?( two)?/.exec(shown) ?? [''];
        states.push(`${shown.includes('New intro') ? 'new' : 'old'}: ${cell}`);
      }
      // The cell takes its steps back first, and then the slide takes back the
      // same ones. The old slide only follows once no typing is left.
      expect(states.slice(0, 2)).toEqual(['new: Inside one', 'new: Inside']);
      expect(states.slice(-2)).toEqual(['new: Inside', 'old: Inside']);
      expect(await slideText(page)).toBe(text);
    });
  }
}

for (const isBold of [false, true]) {
  test(`Undo by keys of ${isBold ? 'bold text' : 'text'} in a table never leaves text that a save would miss`, async ({
    page,
  }) => {
    const text = `Intro\n\n${fields['a table']}\n\nOutro`;
    await open(page, text);
    await replace(page, text.replace('Intro', 'New intro'));
    const slide = richText(page);
    await slide.getByText('Inside').click();
    await page.keyboard.press('End');
    if (isBold) {
      // The editor hears of the new cursor a moment later, and would then
      // forget a format that was chosen before.
      await page.waitForTimeout(300);
      await page.keyboard.press('Control+b');
    }
    for (const added of [' one', ' two']) {
      await page.keyboard.press('End');
      await page.keyboard.insertText(added);
      expect(await settleFields(page)).toEqual({ status: 'settled' });
    }
    expect(await slideText(page)).toContain(
      isBold ? 'Inside <strong>one two</strong>' : 'Inside one two',
    );

    const cellOf = (shown: string) =>
      /Inside( one)?( two)?/.exec(shown.replace(/<\/?strong>/g, ''))?.[0];
    const isInCell = () =>
      page.evaluate(() => Boolean(document.activeElement?.closest('td')));
    // The first presses change only the cell. Once the cursor has left it, the
    // cell passes nothing on, so the slide has to hold what the cell shows.
    let presses = 0;
    do {
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
      presses += 1;
    } while ((await isInCell()) && presses < 12);
    expect(await isInCell()).toBe(false);
    const shown = cellOf(await slide.innerText());
    expect(cellOf(await slideText(page))).toBe(shown);

    await saveAgain(page);
    expect(cellOf(await readProjectFile(page, slidePath(2)))).toBe(shown);
  });
}

test('one Undo is enough when a block loads late', async ({ page }) => {
  const text = `Intro\n\n${fields['a text on an image']}\n\nOutro`;
  await open(page, text);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 12 });
  await replace(page, text.replace('Intro', 'New intro'));
  await richText(page).getByText('Inside').click();
  await page.keyboard.press('Control+z');
  await expect(richText(page)).not.toContainText('New intro');
  expect(await slideText(page)).toBe(text);
});

test('Undo takes back typing in a code block before the new text', async ({
  page,
}) => {
  const text = 'Intro\n\n```js\nInside\n```\n\nOutro';
  await open(page, text);
  const replaced = await replace(page, text.replace('Intro', 'New intro'));
  await richText(page).getByText('Inside').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' typed');
  await expect.poll(() => slideText(page)).toContain('Inside typed');

  await page.keyboard.press('Control+z');
  await expect.poll(() => slideText(page)).not.toContain('typed');
  expect(await slideText(page)).toBe(replaced);

  // Here one click is not enough. The code has a history of its own, and its
  // Undo is one more step of the slide. The code also puts its text back after a
  // click. Without a new text the button needs three clicks as well.
  let clicks = 0;
  while ((await slideText(page)) !== text && clicks < 6) {
    expect(await slideText(page)).toContain('New intro');
    await undoButton(page).click();
    await page.waitForTimeout(500);
    clicks += 1;
  }
  expect(await slideText(page)).toBe(text);
});

/**
 * Puts a text behind another one as one Undo step. Single keys can become more
 * steps on a slow machine.
 */
const insertAfter = async (page: Page, text: string, typed: string) => {
  await richText(page).getByText(text, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(typed);
  await expect(richText(page)).toContainText(text + typed);
};

const grid = (text: string) =>
  `::::gridContainer\n:::grid\n${text}\n:::\n\n:::grid\nCell\n:::\n::::`;
const statement = (text: string) =>
  `::::statements{preset="1"}\n:::statement\n${text}\n:::\n::::`;
for (const [name, first, second] of [
  ['two grids', grid, grid],
  ['two statements', statement, statement],
  ['a statement and a grid', statement, grid],
] as const) {
  test(`typing in ${name} goes one step at a time before the new text`, async ({
    page,
  }) => {
    const text = `Intro\n\n${first('North')}\n\n${second('South')}\n\nOutro`;
    await open(page, text);
    const replaced = await replace(page, text.replace('Intro', 'New intro'));
    const slide = richText(page);
    await insertAfter(page, 'North', ' one');
    await insertAfter(page, 'South', ' two');

    await page.keyboard.press('Control+z');
    await expect(slide).not.toContainText('South two');
    await expect(slide).toContainText('North one');
    await expect(slide).toContainText('New intro');
    await page.keyboard.press('Control+z');
    await expect(slide).not.toContainText('North one');
    // Nothing more may follow this step.
    await page.waitForTimeout(300);
    await expect(slide).toContainText('New intro');

    // Fields can need more than one Redo, also without a new text.
    const isTyped = async () => / (one|two)/.test(await slide.innerText());
    for (let press = 0; press < 2; press += 1) {
      await page.keyboard.press('Control+y');
      await page.waitForTimeout(300);
    }
    expect(await isTyped()).toBe(true);
    while (await isTyped()) {
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
    }
    await expect(slide).toContainText('New intro');
    expect(await settleFields(page)).toEqual({ status: 'settled' });
    expect(await slideText(page)).toBe(replaced);
    // The slide can take the first typing back later than its field does, also
    // without a new text.
    await undoToSlideBefore(page, {
      text,
      between: [replaced, replaced.replace('North', 'North one')],
      idle: 12,
    });
  });
}

test('Redo stays available after Undo took back typing', async ({ page }) => {
  await open(page, 'Intro\n\nOutro');
  await replace(page, 'New intro\n\nOutro');
  await richText(page).getByText('Outro').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' typed');
  await expect(richText(page)).toContainText('Outro typed');
  await page.keyboard.press('Control+z');
  await expect(richText(page)).not.toContainText('typed');
  // The button follows the last change of the history.
  await page.waitForTimeout(300);
  await expect(redoButton(page)).toBeEnabled();
  await redoButton(page).click();
  await expect(richText(page)).toContainText('Outro typed');
});

test('Undo takes back a refused value of a form before the new text', async ({
  page,
}) => {
  await open(page, blocks);
  const replaced = await replace(page, newBlocks);
  await openSettings(richText(page));
  const score = richText(page).getByTestId('field-passingScore');
  await score.click();
  await score.fill('101');
  expect((await settleFields(page)).status).toBe('refused');
  await undoButton(page).click();
  await expect(score).toHaveValue('80');
  await expect(richText(page)).toContainText('New intro');
  expect(await slideText(page)).toBe(replaced);
  await undoButton(page).click();
  await expect(richText(page)).not.toContainText('New intro');
  expect(await slideText(page)).toBe(blocks);
  await expect(undoButton(page)).toBeDisabled();
});

test('each of two new texts at once answers with its own text', async ({
  page,
}) => {
  await open(page, blocks);
  const results = await replaceTogether(page, ['Bay', 'Lake']);
  expect(results).toEqual([
    { status: 'replaced', text: 'Bay' },
    { status: 'replaced', text: 'Lake' },
  ]);
  await expect(richText(page)).toHaveText('Lake');
  await pressUndo.keys(page);
  await expect.poll(() => slideText(page)).toBe('Bay');
  await expect(undoButton(page)).toBeDisabled();
});

test('a new text answers with its own text when another slide opens', async ({
  page,
}) => {
  await open(page, blocks);
  expect(await replaceAndLeave(page, 'Bay', 0)).toEqual({
    status: 'replaced',
    text: 'Bay',
  });
  await expect(richText(page)).toHaveText('First text');
  expect(await slideText(page)).toBe('First text');
  await expect(undoButton(page)).toBeDisabled();
  await openSlide(page, 2);
  await expect.poll(() => slideText(page)).toBe('Bay');
});

test('fast repeated Undo after typing in a block ends at the stored text', async ({
  page,
}) => {
  await open(page, blocks);
  await replace(page, newBlocks);
  await typeAfter(page, 'High water', ' typed');
  for (let press = 0; press < 12; press++) {
    await page.keyboard.press('Control+z');
  }
  await expect(richText(page)).toContainText('Low water');
  expect(await slideText(page)).toBe(blocks);
});

test('typing in a block just before the new text comes back with Undo', async ({
  page,
}) => {
  await open(page, blocks);
  await typeAfter(page, 'Low water', ' typed');
  expect(await settleFields(page)).toEqual({ status: 'settled' });
  const typed = await slideText(page);
  expect(typed).toContain('Low water typed');
  await replace(page, newBlocks);

  await undoButton(page).click();
  await expect(richText(page)).toContainText('Low water typed');
  expect(await slideText(page)).toBe(typed);
  await expect(undoButton(page)).toBeDisabled();
});

const fieldBlocks: Record<string, (text: string) => string> = {
  'a tip': (text) => `:::tip{title="Tides"}\n${text}\n:::`,
  'a table': (text) => `| Bay | Depth |\n| --- | --- |\n| ${text} | 4 |`,
  'a grid': (text) => grid(text),
};
// Longer than the history takes for one step of typing.
const newStep = 1500;

for (const [name, block] of Object.entries(fieldBlocks)) {
  const text = `Intro\n\n${block('North')}\n\nOutro`;

  /** Checks what the author sees, what the app reads and what a save writes. */
  const expectSlide = async (page: Page, shown: string, read?: string) => {
    await expect(richText(page)).toContainText(shown);
    await expect.poll(() => slideText(page)).toBe(read);
    if ((await readProjectFile(page, slidePath(2))) !== read) {
      await expect(saveButton(page)).toBeEnabled();
      await saveAgain(page);
    }
    await expect(richText(page)).toContainText(shown);
    expect(await slideText(page)).toBe(read);
    expect(await readProjectFile(page, slidePath(2))).toBe(read);
  };

  test(`the slide before a new text comes back whole with typing in ${name}`, async ({
    page,
  }) => {
    await open(page, text);
    await typeAfter(page, 'North', ' one');
    await page.waitForTimeout(newStep);
    await page.keyboard.type(' two');
    expect(await settleFields(page)).toEqual({ status: 'settled' });
    const typed = await slideText(page);
    expect(typed).toContain('North one two');
    const replaced = await replace(page, 'New text');

    for (const by of ['button', 'keys'] as const) {
      // Saving puts the focus on its button.
      await richText(page).focus();
      await pressUndo[by](page);
      await expectSlide(page, 'North one two', typed);
      await expect(undoButton(page)).toBeDisabled();
      await redoButton(page).click();
      await expectSlide(page, 'New text', replaced);
      await expect(redoButton(page)).toBeDisabled();
    }
    // Undo does not go further back, also not from the field. This comes last,
    // because a visit to a field ends Redo, also without a new text.
    await pressUndo.button(page);
    await expectSlide(page, 'North one two', typed);
    await richText(page).getByText('North one two').click();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    await expectSlide(page, 'North one two', typed);
  });

  test(`typing in ${name} after a new text goes before it`, async ({
    page,
  }) => {
    await open(page, text);
    const replaced = await replace(page, text.replace('Intro', 'New intro'));
    await insertAfter(page, 'North', ' one');
    await page.waitForTimeout(newStep);
    await page.keyboard.insertText(' two');
    const field = richText(page).getByText(/^North/);
    for (const shown of ['North one', 'North']) {
      await page.keyboard.press('Control+z');
      await expect(field).toHaveText(shown);
      await page.waitForTimeout(300);
      await expect(field).toHaveText(shown);
      await expect(richText(page)).toContainText('New intro');
    }
    await expectSlide(page, 'New intro', replaced);
    await field.click();
    await undoToSlideBefore(page, { text, between: [replaced], idle: 6 });
    await expectSlide(page, 'North', text);
  });

  test(`a new text beside ${name} is saved as it was given`, async ({
    page,
  }) => {
    const stored = `Keep :nope[AUTHOR] here.\r\n\r\n${block('North').replaceAll('\n', '\r\n')}\r\n`;
    await openCourse(page, ['First text', stored, 'Last']);
    await openSlide(page, 2);
    await openSource(page);
    await expect(source(page)).toContainText('North');
    const shown = (await source(page).locator('.cm-line').allInnerTexts())
      .map((line) => line.replace(/\n$/, ''))
      .join('\n');
    expect(shown).not.toContain('AUTHOR');
    for (const isSaved of [false, true]) {
      await replace(page, 'Other');
      if (isSaved) await saveAgain(page);
      expect(await replaceText(page, shown)).toEqual({
        status: 'replaced',
        text: shown,
      });
      await saveAgain(page);
      expect(await readProjectFile(page, slidePath(2))).toBe(shown);
    }
  });

  test.describe(`with a table that cannot be written beside ${name}`, () => {
    test.use({ expectedPageErrors: [unwritable] });

    test(`Undo takes back each edit that cannot be saved beside ${name}`, async ({
      page,
    }) => {
      await open(page, text);
      const replaced = await replace(
        page,
        `New intro\n\n${block('South')}\n\n| Bay |\n| --- |\n| Low |\n\nOutro`,
      );
      await breakTableWriter(page, 'Outro!');
      await typeAfter(page, 'Outro', '!a');
      await page.waitForTimeout(newStep);
      await page.keyboard.type('b');
      expect((await settleFields(page)).status).toBe('refused');
      const outro = richText(page).getByText(/^Outro/);
      for (const shown of ['Outro!a', 'Outro!', 'Outro']) {
        await undoButton(page).click();
        await expect(outro).toHaveText(shown);
        // No more than one step goes with one click.
        await page.waitForTimeout(300);
        await expect(outro).toHaveText(shown);
        expect(await slideText(page)).toBe(replaced);
      }
      errors.length = 0;
      await expectSlide(page, 'New intro', replaced);
      await undoButton(page).click();
      await expectSlide(page, 'North', text);
      await redoButton(page).click();
      await expectSlide(page, 'New intro', replaced);
    });
  });
}

for (const [name, block] of Object.entries({
  'rich text': (text: string) => text,
  'a tip': fieldBlocks['a tip'],
  'a tip in a tab': (text: string) =>
    `:::::tabs\n::::tabContent{title="Bay"}\nTop\n\n${fieldBlocks['a tip'](text)}\n::::\n:::::`,
  'a grid': fieldBlocks['a grid'],
})) {
  test(`Redo returns typing in ${name} after Undo went past the new text`, async ({
    page,
  }) => {
    const text = `Intro\n\n${block('North')}\n\nOutro`;
    await open(page, text);
    const replaced = await replace(page, text.replace('Intro', 'New intro'));
    const field = richText(page).getByText(/^North/);
    await field.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' one');
    await page.waitForTimeout(newStep);
    await page.keyboard.insertText(' two');
    await expect(field).toHaveText('North one two');

    const press = async (keys: string, intro: string, shown: string) => {
      await page.keyboard.press(keys);
      await expect(field).toHaveText(shown);
      await expect(
        richText(page).getByText(intro, { exact: true }),
      ).toBeVisible();
      // The blocks load, and nothing more may follow this step.
      await page.waitForTimeout(300);
      await expect(field).toHaveText(shown);
    };
    // Each way brings back what the other one left, also the second time.
    for (let round = 0; round < 2; round += 1) {
      await press('Control+z', 'New intro', 'North one');
      await press('Control+z', 'New intro', 'North');
      await press('Control+z', 'Intro', 'North');
      expect(await slideText(page)).toBe(text);
      await press('Control+z', 'Intro', 'North');
      await press('Control+y', 'New intro', 'North');
      expect(await slideText(page)).toBe(replaced);
      await press('Control+y', 'New intro', 'North one');
      await press('Control+y', 'New intro', 'North one two');
      await press('Control+y', 'New intro', 'North one two');
    }
    expect(await settleFields(page)).toEqual({ status: 'settled' });
    const typed = replaced.replace('North', 'North one two');
    expect(await slideText(page)).toBe(typed);
    await saveAgain(page);
    expect(await readProjectFile(page, slidePath(2))).toBe(typed);
  });
}

for (const [way, delay] of ['Undo', 'Take back'].flatMap((way) =>
  [30, 60, 250].map((delay) => [way, delay] as const),
)) {
  test(`a change ${delay} ms after ${way} is saved with the slide`, async ({
    page,
  }) => {
    const text = 'Intro __Port__\r\n\r\nOutro\r\n';
    await openCourse(page, ['First text', text, 'Last']);
    await openSlide(page, 2);
    await replace(page, 'New text');
    await richText(page).click();
    // A finished upload changes the slide like this, without the author.
    await richText(page).evaluate((element, delay) => {
      const editor = Reflect.get(element, '__lexicalEditor');
      const change = () =>
        editor.update(() => {
          const nodes = [...editor.getEditorState()._nodeMap.values()];
          const outro = nodes.find((node) => node.__text === 'Outro');
          outro.setTextContent('Outro uploaded');
        });
      const observer = new MutationObserver(() => {
        if (!element.textContent?.includes('Outro')) return;
        observer.disconnect();
        setTimeout(change, delay);
      });
      observer.observe(element, { childList: true, subtree: true });
    }, delay);
    if (way === 'Undo') await page.keyboard.press('Control+z');
    else await takeBack(page, text);

    await expect(richText(page)).toContainText('Outro uploaded');
    await page.waitForTimeout(300);
    const changed = await slideText(page);
    expect(changed).toContain('Outro uploaded');
    await expect(saveButton(page)).toBeEnabled();
    await saveAgain(page);
    expect(await readProjectFile(page, slidePath(2))).toBe(changed);
  });
}

test('Take back after Undo and Redo leaves no step from before it', async ({
  page,
}) => {
  const text = `Intro __Port__\r\n\r\n${fields['a callout']}\r\n`;
  const newText = text.replace('Intro', 'New intro');
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  const replaced = await replace(page, newText);
  const field = richText(page).getByText(/^Inside/);
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' typed');
  await page.keyboard.press('Control+z');
  await expect(field).toHaveText('Inside');
  await page.keyboard.press('Control+z');
  await expect(richText(page)).not.toContainText('New intro');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+y');
  await expect(richText(page)).toContainText('New intro');
  await page.waitForTimeout(300);
  expect(await slideText(page)).toBe(replaced);

  expect((await takeBack(page, text)).status).toBe('replaced');
  expect(await slideText(page)).toBe(text);
  await page.keyboard.press('Control+z');
  await expect(richText(page)).toContainText('New intro');
  await page.waitForTimeout(300);
  // Redo gives the slide that Take back gave, and not the typing.
  for (let press = 0; press < 2; press += 1) {
    await page.keyboard.press('Control+y');
    await expect(richText(page)).not.toContainText('New intro');
    await page.waitForTimeout(300);
    await expect(field).toHaveText('Inside');
    expect(await slideText(page)).toBe(text);
  }
  await saveAgain(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(text);
});

test('Undo returns to the slide before the last of two new texts', async ({
  page,
}) => {
  await open(page, blocks);
  const first = await replace(page, newBlocks);
  await replace(page, 'Second text');
  await pressUndo.keys(page);
  await expect(richText(page)).toContainText('High water');
  expect(await slideText(page)).toBe(first);
  await expect(undoButton(page)).toBeDisabled();
  await pressUndo.keys(page);
  await page.waitForTimeout(300);
  expect(await slideText(page)).toBe(first);
  await redoButton(page).click();
  await expect(richText(page)).toHaveText('Second text');
});

// These dialogs hold what the author enters until one of their own buttons.
const dialogs: Record<
  string,
  { block: string; open: string; enter: (page: Page) => Promise<void> }
> = {
  'a diagram': {
    block: '```mermaid\ngraph TD\nA-->B\n```',
    open: 'Edit diagram',
    enter: async (page) => {
      await page.getByLabel('Mermaid source').click();
      await page.keyboard.press('Control+End');
      await page.keyboard.insertText('\nB-->AUTHOR');
    },
  },
  'the columns of a layout': {
    block: '::::gridContainer\n:::grid\nLow water\n:::\n::::',
    open: 'Columns settings',
    enter: async (page) => {
      await page.getByRole('menuitem', { name: 'Edit columns' }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Two Columns' })
        .click();
    },
  },
};
for (const [name, { block, open: openName, enter }] of Object.entries(
  dialogs,
)) {
  test(`the open dialog of ${name} is closed before the text is read or replaced`, async ({
    page,
  }) => {
    const text = `Intro\n\n${block}\n\nOutro`;
    await open(page, text);
    const openDialog = async () => {
      await richText(page).getByText('Intro').click();
      await richText(page).locator('[data-lexical-decorator]').first().hover();
      await richText(page)
        .getByRole('button', { name: openName })
        .first()
        .click();
      await enter(page);
    };
    const dialog = page.getByRole('dialog');
    await openDialog();
    for (const result of [
      await settleFields(page),
      await replaceText(page, 'New text'),
    ]) {
      expect(result.status).toBe('refused');
      expect(result.reason).toContain('dialog');
    }
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(await settleFields(page)).toEqual({ status: 'settled' });
    expect(await slideText(page)).toBe(text);

    await openDialog();
    await dialog.getByRole('button', { name: /^(save|apply)/i }).click();
    await expect(dialog).toBeHidden();
    expect(await settleFields(page)).toEqual({ status: 'settled' });
    const changed = await slideText(page);
    expect(changed).not.toBe(text);
    await replace(page, 'New text');
    await pressUndo.keys(page);
    await expect.poll(() => slideText(page)).toBe(changed);
  });
}

test('a choice in the open properties of a nested callout is read and comes back after Undo', async ({
  page,
}) => {
  const text =
    'Intro\n\n:::::gridContainer\n::::grid\n:::tip{title="Tides"}\nLow water\n:::\n::::\n:::::\n\nOutro';
  await open(page, text);
  await richText(page)
    .getByRole('button', { name: 'Callout settings', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Block properties' }).click();
  const properties = page.getByRole('complementary', { name: 'Properties' });
  await properties.getByRole('button', { name: 'M', exact: true }).click();
  expect(await settleFields(page)).toEqual({ status: 'settled' });
  const changed = await slideText(page);
  expect(changed).toMatch(/:::tip\{[^}]*contentWidth=/);
  await replace(page, 'New text');
  await pressUndo.keys(page);
  await expect.poll(() => slideText(page)).toBe(changed);
});

test('the open name of a tab is closed before the text is read or replaced', async ({
  page,
}) => {
  const text =
    'Intro\n\n::::tabs\n:::tabContent{title="Bay"}\nInside\n:::\n::::';
  await open(page, text);
  const name = page.getByRole('textbox', { name: 'Name of the tab' });
  const enterName = async () => {
    await page.getByRole('button', { name: 'Rename tab', exact: true }).click();
    await name.fill('AUTHOR');
  };
  await enterName();
  for (const result of [
    await settleFields(page),
    await replaceText(page, 'New text'),
  ]) {
    expect(result.status).toBe('refused');
    expect(result.reason).toContain('dialog');
  }
  await expect(name).toHaveValue('AUTHOR');
  await page.keyboard.press('Escape');
  await expect(name).toHaveCount(0);
  expect(await settleFields(page)).toEqual({ status: 'settled' });
  expect(await slideText(page)).toBe(text);

  await enterName();
  await page.keyboard.press('Enter');
  await expect(name).toHaveCount(0);
  expect(await settleFields(page)).toEqual({ status: 'settled' });
  const changed = await slideText(page);
  expect(changed).toContain('AUTHOR');
  await replace(page, 'New text');
  await pressUndo.keys(page);
  await expect.poll(() => slideText(page)).toBe(changed);
});

test('Undo in the source view returns to the text before a new one, not further', async ({
  page,
}) => {
  const text = blocks.replaceAll('\n', '\r\n');
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await openSource(page);
  expect(await slideText(page)).toBe(text);
  const press = async (keys: string, read: string) => {
    await source(page).focus();
    await page.keyboard.press(keys);
    await expect.poll(() => slideText(page)).toBe(read);
  };
  expect(await replaceText(page, newBlocks)).toEqual({
    status: 'replaced',
    text: newBlocks,
  });
  await expect(saveButton(page)).toBeEnabled({ timeout: 500 });
  await press('Control+z', text);
  await press('Control+y', newBlocks);

  await press('Control+End', newBlocks);
  await page.keyboard.insertText(' typed');
  const typed = `${newBlocks} typed`;
  await expect.poll(() => slideText(page)).toBe(typed);
  await replace(page, 'Second text');
  await press('Control+z', typed);
  await press('Control+z', typed);
  await press('Control+y', 'Second text');
});

test('Undo in rich text takes back a new text of the source view', async ({
  page,
}) => {
  const text = 'Intro\n\nLow water\n\nOutro';
  const newText = text.replace('Low', 'High');
  await open(page, text);
  await openSource(page);
  await replace(page, newText);
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await richText(page).getByText('Outro', { exact: true }).click();
  await page.keyboard.press('Control+z');
  await expect.poll(() => slideText(page)).toBe(text);
  await expect(redoButton(page)).toBeEnabled();
  await page.keyboard.press('Control+y');
  await expect.poll(() => slideText(page)).toBe(newText);
});

test('Undo in rich text returns the stored bytes after typing in the source view', async ({
  page,
}) => {
  const text = 'Intro __Port__\r\n\r\n- one\r\n- two\r\n';
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await openSource(page);
  await source(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('typed');
  await expect.poll(() => slideText(page)).toContain('typed');
  // A second new text in the same visit leaves the slide behind it as well.
  await replace(page, 'New text');
  await replace(page, 'Second text');
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(richText(page)).toHaveText('Second text');
  await richText(page).click();
  await page.keyboard.press('Control+z');
  await expect(richText(page)).toContainText('Port');
  await expect.poll(() => slideText(page)).toBe(text);
  await expect(redoButton(page)).toBeEnabled();
  await page.keyboard.press('Control+y');
  await expect(richText(page)).toHaveText('Second text');
  await saveAgain(page);
  expect(await readProjectFile(page, slidePath(2))).toBe('Second text');
  await richText(page).click();
  await page.keyboard.press('Control+z');
  await expect(saveButton(page)).toBeEnabled();
  await saveAgain(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(text);
});

test('Take back in the source view keeps the typing before it and the stored bytes behind it', async ({
  page,
}) => {
  const text = 'Intro __Port__\r\n\r\n- one\r\n- two\r\n';
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await openSource(page);
  await source(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' __typed__');
  await expect.poll(() => slideText(page)).toContain('__typed__');
  const typed = (await slideText(page)) ?? '';
  await replace(page, 'New text');
  expect((await takeBack(page, typed)).status).toBe('replaced');
  expect(await slideText(page)).toBe(typed);
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(richText(page)).toContainText('typed');
  await page.waitForTimeout(300);
  expect(await slideText(page)).toBe(typed);
  await richText(page).click();
  await page.keyboard.press('Control+z');
  await expect(richText(page)).not.toContainText('typed');
  await expect.poll(() => slideText(page)).toBe(text);
  await saveAgain(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(text);
});

test('Undo in the source view keeps a new text of rich text', async ({
  page,
}) => {
  await open(page, blocks);
  await replace(page, newBlocks);
  await openSource(page);
  await source(page).focus();
  const shown = await slideText(page);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  expect(await slideText(page)).toBe(shown);
});

test('Undo after a save returns the stored bytes, which the next save writes', async ({
  page,
}) => {
  const text = `${blocks.replaceAll('\n', '\r\n')}\r\n`;
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  const replaced = await replace(page, newBlocks);
  await save(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(replaced);
  await richText(page).getByText('Outro', { exact: true }).click();
  await page.keyboard.press('Control+z');
  await expect(richText(page)).toContainText('Low water');
  await expect(saveButton(page)).toBeEnabled();
  await saveAgain(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(text);
});

test('Undo in the source view returns the stored bytes of a slide that cannot be read', async ({
  page,
}) => {
  const unreadable = 'Before\r\n\r\n::nope\r\n\r\nAfter\r\n';
  await openCourse(page, ['First text', unreadable, 'Last']);
  await openSlide(page, 2);
  await expect.poll(() => slideText(page)).toBe(unreadable);
  await openSource(page);
  expect(await slideText(page)).toBe(unreadable);
  await replace(page, 'Clean');
  await save(page);
  expect(await readProjectFile(page, slidePath(2))).toBe('Clean');
  await source(page).focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => slideText(page)).toBe(unreadable);
  await saveAgain(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(unreadable);
});

for (const [name, newText] of [
  ['a refused text', '::nope'],
  ['a new text', 'New text'],
]) {
  test(`source text typed after ${name} is saved as it was typed`, async ({
    page,
  }) => {
    const stored = 'Intro\r\n\r\n- one\r\n- two\r\n';
    const typed = 'Intro\n\n* one\n* two';
    await openCourse(page, ['First text', stored, 'Last']);
    await openSlide(page, 2);
    await expect.poll(() => slideText(page)).toBe(stored);
    await replaceText(page, newText);
    await openSource(page);
    for (const text of ['Other', typed]) {
      await source(page).fill(text);
      await saveAgain(page);
      expect(await readProjectFile(page, slidePath(2))).toBe(text);
    }
    await page.getByRole('button', { name: 'Back to editor' }).click();
    await expect(richText(page)).toContainText('two');
    expect(await slideText(page)).toBe(typed);
  });
}

const animation = (...lines: string[]) =>
  [
    '---',
    ...lines,
    '---',
    '',
    ':::anim{#anim_a}',
    'Low water',
    ':::',
    '',
    'Outro',
  ].join('\n');
for (const [name, text] of [
  [
    'the key of another session',
    animation(
      'animations:',
      '  - id: entry_a',
      '    order: 1',
      '    targetNodeKey: "42"',
      '    directiveId: anim_a',
      '    entranceEffect: fadeIn',
      '    trigger: onSlideOpen',
      '    duration: 1',
      '    delay: 0',
      '    enabled: true',
    ),
  ],
  [
    'front matter written by hand',
    animation(
      '# Fades in',
      'animations:',
      '  - {id: entry_a, order: 1, targetNodeKey: "", directiveId: anim_a, entranceEffect: fadeIn, trigger: onSlideOpen, duration: 1, delay: 0, enabled: true}',
    ),
  ],
]) {
  test(`one Undo after a save returns an animated slide with ${name}`, async ({
    page,
  }) => {
    await openCourse(page, ['First text', text, 'Last']);
    await openSlide(page, 2);
    await expect.poll(() => slideText(page)).toBe(text);
    await replace(page, text.replace('Low', 'High'));
    await save(page);
    await richText(page).getByText('Outro', { exact: true }).click();
    await page.keyboard.press('Control+z');
    await expect(richText(page)).toContainText('Low water');
    await expect.poll(() => slideText(page)).toBe(text);
    await saveAgain(page);
    expect(await readProjectFile(page, slidePath(2))).toBe(text);
  });
}

test('Undo on the next slide leaves both slides as they are', async ({
  page,
}) => {
  await open(page, blocks);
  const replaced = await replace(page, newBlocks);
  await openSlide(page, 3);
  await expect(richText(page)).toHaveText('Last');
  await richText(page).click();
  await page.keyboard.press('Control+z');
  expect(await slideText(page)).toBe('Last');
  await openSlide(page, 2);
  await expect(richText(page)).toContainText('High water');
  expect(await slideText(page)).toBe(replaced);
  await openSlide(page, 1);
  await save(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(replaced);
  expect(await readProjectFile(page, slidePath(3))).toBe('Last');
});

test('the team exercise of the lesson follows a new text and its Undo', async ({
  page,
}) => {
  const team =
    'Intro\n\n:::consoles\n```json\n{"uuid":"1","name":"Harbor"}\n```\n:::';
  await open(page, 'Intro');
  await replace(page, team);
  await expect.poll(() => hasTeamScenario(page)).toBe(true);
  await pressUndo.keys(page);
  await expect.poll(() => hasTeamScenario(page)).toBe(false);
});

test('the animations of the slide follow a new text and its Undo', async ({
  page,
}) => {
  const animated = (names: string[]) =>
    [
      '---',
      'animations:',
      ...names.flatMap((name, index) => [
        `  - id: entry_${name}`,
        `    order: ${index + 1}`,
        '    targetNodeKey: ""',
        `    directiveId: anim_${name}`,
        '    entranceEffect: fadeIn',
        '    trigger: onSlideOpen',
        '    duration: 1',
        '    delay: 0',
        '    enabled: true',
      ]),
      '---',
      '',
      ...names.map((name) => `:::anim{#anim_${name}}\n${name}\n:::\n`),
    ].join('\n');
  const rows = page.getByText(/^\d\. Animation$/);
  await openCourse(page, ['First text', animated(['a']), 'Last']);
  await openSlide(page, 2);
  const text = await slideText(page);
  await replaceText(page, animated(['a', 'b']));
  expect(await slideText(page)).toContain('directiveId: anim_b');
  await chooseMoreTool(page, 'Animation Library');
  await expect(rows).toHaveCount(2);
  await undoButton(page).click();
  await expect(rows).toHaveCount(1);
  expect(await slideText(page)).toBe(text);
});

test('an unreadable text is refused, and an empty one is accepted', async ({
  page,
}) => {
  // Blocks would enable Undo while they load.
  const list = 'Intro\n\n- one\n- two\n\nOutro';
  await open(page, list);
  for (const [text, reason] of [
    ['---\ntitle: [\n---\n\nText', 'Invalid YAML'],
    ['Before\n\n::nope\n\nAfter', 'nope'],
    ['New\n\n:::tip{title="Hey"}\n\n::nope\n\n:::\n\nEnd', 'nope'],
    [
      ':::::tabs\n::::tabContent{title="Bay"}\n:::tip{title="Hey"}\n::nope\n:::\n::::\n:::::',
      'nope',
    ],
    [grid('::nope'), 'nope'],
    ['| Bay |\n| --- |\n| Inside <nope>it</nope> |', 'nope'],
    ['Word[^1]\n\n[^1]: ::nope', 'nope'],
  ]) {
    const result = await replaceText(page, text);
    expect(result.status).toBe('refused');
    expect(result.reason).toContain(reason);
  }
  expect(await replaceText(page, `${list}\n`)).toEqual({
    status: 'unchanged',
  });
  expect(await slideText(page)).toBe(list);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(undoButton(page)).toBeDisabled();
  await expect(saveButton(page)).toBeDisabled();

  await replace(page, '');
  await expect(richText(page)).toHaveText('');
  await pressUndo.keys(page);
  await expect(richText(page)).toContainText('Outro');
  expect(await slideText(page)).toBe(list);
});

test('a slide that rich text cannot show comes back with Undo', async ({
  page,
}) => {
  const text = 'Before\n\n::nope\n\nAfter';
  const notice = page
    .getByRole('alert')
    .filter({ hasText: 'cannot be edited in rich text' });
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await expect(notice).toBeVisible();
  await replace(page, 'New text');
  await expect(notice).toBeHidden();
  await expect(richText(page)).toHaveText('New text');
  await pressUndo.button(page);
  await expect(notice).toBeVisible();
  expect(await slideText(page)).toBe(text);
});

test.describe('with a table that cannot be written', () => {
  test.use({ expectedPageErrors: [unwritable] });

  test('changes that cannot be saved are not replaced', async ({ page }) => {
    await open(page, blocks);
    await breakTableWriter(page, 'Outro!');
    await typeAfter(page, 'Outro', '!');
    errors.length = 0;
    const expectRefusal = async () => {
      for (const result of [
        await settleFields(page),
        await replaceText(page, 'New text'),
      ]) {
        expect(result.status).toBe('refused');
        expect(result.reason).toContain('cannot be saved');
      }
    };
    await expectRefusal();
    await expect(richText(page)).toContainText('Outro!');

    // The source view shows the last text that could be saved.
    await openSource(page);
    await expectRefusal();
    await expect(source(page)).toContainText('Outro');
    // Text that the author changes there takes the place of the refused edit.
    await source(page).fill('Typed');
    expect(await settleFields(page)).toEqual({ status: 'settled' });
    await replace(page, 'New text');
  });
});

test('a tab that lost the project refuses a new text', async ({ page }) => {
  await open(page, blocks);
  const replaced = await replace(page, newBlocks);
  // The tab keeps its unsaved slide open when another one takes the project.
  await page.evaluate(() =>
    navigator.locks.request(
      'rapidcmi5:picked-folders',
      { steal: true },
      () => undefined,
    ),
  );
  await expect(endNotice(page)).toBeVisible();
  const result = await replaceText(page, 'New text');
  expect(result.status).toBe('refused');
  expect(result.reason).toContain('can no longer save');
  expect(await slideText(page)).toBe(replaced);
});

test('a new text stays unsaved after a failed save', async ({ page }) => {
  await open(page, blocks);
  await replace(page, newBlocks);
  await page.evaluate(() => {
    FileSystemFileHandle.prototype.createWritable = () =>
      Promise.reject(new DOMException('Full', 'QuotaExceededError'));
  });
  const dialog = await saveFiles(page);
  await expect(dialog.getByText('the disk is full')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(richText(page)).toContainText('High water');
  await expect(saveButton(page)).toBeEnabled();
  expect(await readProjectFile(page, slidePath(2))).toBe(blocks);
});

test('keeps a comment through a proposed edit and Undo', async ({ page }) => {
  const original = 'Low\n\n<!-- Keep this. -->\n\nWater';
  await open(page, original);
  await expect(richText(page).getByRole('note')).toHaveCount(1);
  const proposed = original.replace('Low', 'High');
  expect(await replace(page, proposed)).toBe(proposed);
  await undoButton(page).click();
  await expect.poll(() => slideText(page)).toBe(original);
  await redoButton(page).click();
  await expect.poll(() => slideText(page)).toBe(proposed);
});
