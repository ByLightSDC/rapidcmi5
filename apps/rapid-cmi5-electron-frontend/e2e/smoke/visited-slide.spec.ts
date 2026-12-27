import { expect, Page, test } from '@playwright/test';
import {
  pasteImage,
  pauseCreation,
  readProjectFile,
  saveFiles,
} from './support/project';
import {
  openCourse as openSlides,
  openSlide as goToSlide,
  richText as editor,
  slidePath,
} from './support/slides';

const visited = slidePath(2);

const quiz = JSON.stringify({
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
});
const indentedQuiz = [':::quiz', '```json', quiz, '```', ':::']
  .map((line) => `    ${line}`)
  .join('\n');

const animated = `---
# Trip itinerary
title: "Trip"   # shown in the menu

animations:
  - id: anim_1
    order: 1
    targetNodeKey: ""
    directiveId: anim_a
    entranceEffect: fadeIn
    trigger: onSlideOpen
    duration: 1
    delay: 0
    enabled: true
---

Intro

:::anim{#anim_a}
Morning visit
:::

Outro
`;

// The editor would write each of these in another way than its file does.
const slides = {
  'an indented quiz in a tip': `Intro\n\n::::tip\nInside\n\n${indentedQuiz}\n::::\n\nOutro`,
  'a list with dashes and a last line break':
    'Intro\n\n- one\n- two\n\nOutro\n',
  'footnotes out of order':
    'Intro\n\nLake[^b] and shore[^a]\n\nOutro\n\n[^a]: Sand\n\n[^b]: Water\n',
  'a footnote without its text': 'Intro\n\nLake[^b]\n\nOutro\n',
  'an animation and comments in its settings': animated,
};

const list = slides['a list with dashes and a last line break'];
const tip = 'Intro\n\n- one\n- two\n\n:::tip\nInside\n:::\n\nOutro\n';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const line = (page: Page, text: string) =>
  editor(page).getByText(text, { exact: true });

/** Opens a course whose first slide says Start and whose second has the text. */
const openCourse = (page: Page, text: string) =>
  openSlides(page, ['Start', text]);

async function openSlide(page: Page, number: number, text: string) {
  await goToSlide(page, number, 2);
  await expect(line(page, text)).toBeVisible();
}

async function typeAfter(page: Page, text: string, added = ' again') {
  await line(page, text).click();
  await page.keyboard.press('End');
  await page.keyboard.type(added);
  await expect(line(page, text + added)).toBeVisible();
}

/** Presses a key again and again, because one undo can take back less. */
async function pressUntil(page: Page, shortcut: string, text: string) {
  // A locator would take a line with a space at its end for the same text.
  const lines = () => editor(page).locator('p').allTextContents();
  await expect(async () => {
    if ((await lines()).includes(text)) return;
    await page.keyboard.press(shortcut);
    expect(await lines()).toContain(text);
  }).toPass({ timeout: 15_000, intervals: [50] });
}

async function save(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await expect(await saveFiles(page)).toBeHidden({ timeout: 30_000 });
  await expect(button(page, 'Save Files')).toBeDisabled();
}

/** Edits the first slide, so that there is something to save, and saves it. */
async function editFirstAndSave(page: Page) {
  await openSlide(page, 1, 'Start');
  await typeAfter(page, 'Start');
  await save(page);
}

for (const [name, text] of Object.entries(slides)) {
  test(`a slide with ${name} is unchanged after a visit`, async ({ page }) => {
    await openCourse(page, text);
    await openSlide(page, 2, 'Intro');
    // The mark for an edit follows after a second, so it is awaited here.
    await page.waitForTimeout(1_500);
    await expect(button(page, 'Save Files')).toBeDisabled();
    // A click in the text is not an edit either.
    await line(page, 'Intro').click();
    await page.keyboard.press('End');
    await openSlide(page, 1, 'Start');
    await page.waitForTimeout(1_500);
    await expect(button(page, 'Save Files')).toBeDisabled();

    await typeAfter(page, 'Start');
    await button(page, 'Save Files').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox').check();
    await expect(
      dialog.getByRole('textbox', { name: 'Commit Message' }),
    ).toHaveValue(`File: ${slidePath(1)}, Operation: Edit`);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    expect(await readProjectFile(page, slidePath(1))).toBe('Start again');
    expect(await readProjectFile(page, visited)).toBe(text);
  });

  test(`a slide with ${name} is unchanged when it is open during a save`, async ({
    page,
  }) => {
    await openCourse(page, text);
    await openSlide(page, 1, 'Start');
    await typeAfter(page, 'Start');
    await openSlide(page, 2, 'Intro');
    await save(page);
    expect(await readProjectFile(page, slidePath(1))).toBe('Start again');
    expect(await readProjectFile(page, visited)).toBe(text);
  });
}

test('a look at the body of a block and at the source is no edit', async ({
  page,
}) => {
  const text = 'Intro\n\n:::tip\nInside\n\n- one\n- two\n:::\n\nOutro\n';
  await openCourse(page, text);
  await openSlide(page, 2, 'Intro');
  await page
    .getByRole('textbox', { name: 'Admonition Content' })
    .getByText('Inside', { exact: true })
    .click();
  await page.keyboard.press('End');
  await line(page, 'Intro').click();
  await button(page, 'Edit Markdown').click();
  await expect(page.locator('.cm-content').first()).toContainText(':::tip');
  await button(page, 'Edit Rich Text').click();
  await expect(line(page, 'Intro')).toBeVisible();
  await openSlide(page, 1, 'Start');
  await page.waitForTimeout(1_500);
  await expect(button(page, 'Save Files')).toBeDisabled();
  await editFirstAndSave(page);
  expect(await readProjectFile(page, visited)).toBe(text);
});

/** Opens the animation library with the row of the only animation open. */
async function openAnimation(page: Page) {
  await button(page, 'Animation Library').click();
  await page.getByText('1. Animation', { exact: true }).click();
  await expect(page.getByLabel('Duration (s)')).toBeVisible();
}

const edits: {
  name: string;
  text: string;
  edit: (page: Page) => Promise<void>;
  saved: string | RegExp;
  /** Text that the edit takes out of the file. */
  gone?: string;
}[] = [
  {
    name: 'typing in the text',
    text: list,
    edit: (page) => typeAfter(page, 'Intro'),
    saved: 'Intro again\n\n',
  },
  {
    name: 'typing in the body of a block',
    text: tip,
    edit: async (page) => {
      const body = page.getByRole('textbox', { name: 'Admonition Content' });
      await body.getByText('Inside', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' again');
      await expect(body).toHaveText('Inside again');
      // The block hands its text on when the author leaves its body.
      await line(page, 'Intro').click();
    },
    saved: 'Inside again',
  },
  {
    name: 'a choice in the form of a block',
    text: tip,
    edit: async (page) => {
      const block = page
        .locator('[data-lexical-decorator="true"]')
        .filter({ has: button(page, 'Block Appearance') })
        .last();
      await block.hover();
      await block.getByRole('button', { name: 'Block Appearance' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'M', exact: true }).click();
      await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
      await expect(dialog).toBeHidden();
    },
    saved: /:::tip\{[^}]+\}\nInside/,
  },
  {
    name: 'a pasted picture',
    text: list,
    edit: async (page) => {
      await pasteImage(page, 'lake.svg', 'blue');
      await expect(editor(page).locator('img')).toBeVisible();
    },
    saved: 'lake.svg',
  },
  {
    name: 'an edit in source mode',
    text: list,
    edit: async (page) => {
      await button(page, 'Edit Markdown').click();
      await page
        .locator('.cm-content')
        .first()
        .fill('Intro\n\n- one\n- three\n\nOutro\n');
      await button(page, 'Edit Rich Text').click();
      await expect(editor(page)).toContainText('three');
    },
    saved: 'three',
    gone: 'two',
  },
  {
    name: 'an edit of the settings above the text',
    text: animated,
    edit: async (page) => {
      await button(page, 'Edit Markdown').click();
      await page
        .locator('.cm-content')
        .first()
        .fill(animated.replace('"Trip"', '"Voyage"'));
      await button(page, 'Edit Rich Text').click();
      await expect(line(page, 'Morning visit')).toBeVisible();
    },
    saved: 'Voyage',
    gone: '"Trip"',
  },
  {
    name: 'a new animation',
    text: list,
    edit: async (page) => {
      await line(page, 'Intro').click({ clickCount: 3 });
      await button(page, 'Animation Library').click();
      await button(page, 'Add Animation').click();
      await expect(
        page.getByText('1. Animation', { exact: true }),
      ).toBeVisible();
    },
    saved: /^---\nanimations:\n[^]*directiveId: (anim_\w+)\n[^]*\{#\1\}/,
  },
  {
    name: 'a changed animation',
    text: animated,
    edit: async (page) => {
      await openAnimation(page);
      await page.getByLabel('Duration (s)').fill('3');
    },
    saved: 'duration: 3\n',
  },
  {
    name: 'a removed animation',
    text: animated,
    edit: async (page) => {
      await openAnimation(page);
      // The row still unfolds, so a click could land beside the button.
      await page
        .getByLabel('Clear Animation (unwrap content)')
        .getByRole('button')
        .press('Enter');
      await expect(
        page.getByText('1. Animation', { exact: true }),
      ).toBeHidden();
    },
    saved: 'Morning visit',
    gone: 'anim_a',
  },
];

for (const { name, text, edit, saved, gone } of edits) {
  test(`${name} is saved after the slide is left`, async ({ page }) => {
    await openCourse(page, text);
    await openSlide(page, 2, 'Intro');
    await edit(page);
    await openSlide(page, 1, 'Start');
    await save(page);
    const file = await readProjectFile(page, visited);
    expect(file).toMatch(saved);
    if (gone) expect(file).not.toContain(gone);
    expect(file).toContain('Outro');
    expect(await readProjectFile(page, slidePath(1))).toBe('Start');
  });

  test(`${name} is saved while the slide is open`, async ({ page }) => {
    await openCourse(page, text);
    await openSlide(page, 2, 'Intro');
    await edit(page);
    await save(page);
    const file = await readProjectFile(page, visited);
    expect(file).toMatch(saved);
    if (gone) expect(file).not.toContain(gone);
  });
}

test('a picture that arrives after another slide is opened is saved there', async ({
  page,
}) => {
  await openCourse(page, list);
  await openSlide(page, 1, 'Start');
  const upload = await pauseCreation(page, 'lake.svg', 'file');
  await pasteImage(page, 'lake.svg', 'blue');
  await upload.wait();
  await openSlide(page, 2, 'Intro');
  await upload.resume();
  await expect(editor(page).locator('img')).toBeVisible();
  await openSlide(page, 1, 'Start');
  await save(page);
  expect(await readProjectFile(page, visited)).toContain('lake.svg');
});

test('an edit that is undone leaves the file as it was, and redo brings it back', async ({
  page,
}) => {
  await openCourse(page, list);
  await openSlide(page, 2, 'Intro');
  await typeAfter(page, 'Intro');
  await pressUntil(page, 'ControlOrMeta+z', 'Intro');
  await save(page);
  expect(await readProjectFile(page, visited)).toBe(list);

  await line(page, 'Intro').click();
  await pressUntil(page, 'ControlOrMeta+Shift+z', 'Intro again');
  await openSlide(page, 1, 'Start');
  await save(page);
  expect(await readProjectFile(page, visited)).toContain('Intro again');
});

test('each edit is saved when saves, visits and edits follow each other', async ({
  page,
}) => {
  await openCourse(page, list);
  await openSlide(page, 2, 'Intro');
  await typeAfter(page, 'Intro', ' one');
  await save(page);
  const first = await readProjectFile(page, visited);
  expect(first).toContain('Intro one\n');

  await test.step('a visit after the save changes nothing', async () => {
    await editFirstAndSave(page);
    await openSlide(page, 2, 'Intro one');
    await openSlide(page, 1, 'Start again');
    expect(await readProjectFile(page, visited)).toBe(first);
  });

  await test.step('the next edit is saved', async () => {
    await openSlide(page, 2, 'Intro one');
    await typeAfter(page, 'Intro one', ' two');
    await save(page);
    expect(await readProjectFile(page, visited)).toContain('Intro one two\n');
  });

  await test.step('typing that goes on after a save is saved', async () => {
    await typeAfter(page, 'Intro one two', ' three');
    await openSlide(page, 1, 'Start again');
    await save(page);
    expect(await readProjectFile(page, visited)).toContain(
      'Intro one two three\n',
    );
  });

  await test.step('taking an edit back after its save is saved', async () => {
    await openSlide(page, 2, 'Intro one two three');
    await typeAfter(page, 'Intro one two three', ' four');
    await save(page);
    await line(page, 'Intro one two three four').click();
    await page.keyboard.press('End');
    await pressUntil(page, 'Backspace', 'Intro one two three');
    await save(page);
    expect(await readProjectFile(page, visited)).toContain(
      'Intro one two three\n',
    );
  });
});
