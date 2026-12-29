import { expect, Page, test } from './support/test';
import { toRecentProjects } from '../screens';
import {
  createFirstCourse,
  pasteImage,
  pauseCreation,
  readProjectFile,
  saveFiles,
} from './support/project';
import { replaceText } from './support/replaceText';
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
  'media with event attributes':
    'Intro\n\n<img src="./lake.png" alt="Lake" id="lake" onclick="go()" />\n\n' +
    '<video src="./lake.webm" controls="true" data-video-id="lake" onPlay="go()"></video>\n\nOutro\n',
};

const list = slides['a list with dashes and a last line break'];
const tip = 'Intro\n\n- one\n- two\n\n:::tip\nInside\n:::\n\nOutro\n';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const line = (page: Page, text: string) =>
  editor(page).getByText(text, { exact: true });

/** Opens a course whose first slide says Start, before slides with the texts. */
const openCourse = (page: Page, ...texts: string[]) =>
  openSlides(page, ['Start', ...texts]);

async function openSlide(page: Page, number: number, text: string, count = 2) {
  await goToSlide(page, number, count);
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

// The slides share one course, because each new course costs ten seconds.
const visits = Object.entries(slides).map(([name, text], index) => ({
  name,
  text,
  number: index + 2,
}));
const texts = visits.map(({ text }) => text);
const count = texts.length + 1;

test('slides are unchanged after a visit', async ({ page }) => {
  await openCourse(page, ...texts);
  for (const { name, number } of visits) {
    await test.step(name, async () => {
      await openSlide(page, number, 'Intro', count);
      // The mark for an edit follows after a second, so it is awaited here.
      await page.waitForTimeout(1_500);
      await expect(button(page, 'Save Files')).toBeDisabled();
      // A click in the text is not an edit either.
      await line(page, 'Intro').click();
      await page.keyboard.press('End');
    });
  }
  await openSlide(page, 1, 'Start', count);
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
  for (const { name, text, number } of visits) {
    expect
      .soft(await readProjectFile(page, slidePath(number)), name)
      .toBe(text);
  }
});

test('slides are unchanged when they are open during a save', async ({
  page,
}) => {
  await openCourse(page, ...texts);
  let first = 'Start';
  for (const { name, text, number } of visits) {
    await test.step(name, async () => {
      await openSlide(page, 1, first, count);
      await typeAfter(page, first, ' on');
      first += ' on';
      await openSlide(page, number, 'Intro', count);
      await save(page);
      expect(await readProjectFile(page, slidePath(1))).toBe(first);
      expect
        .soft(await readProjectFile(page, slidePath(number)), name)
        .toBe(text);
    });
  }
});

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

/** Closes the animation library, which covers the button that opens it. */
const closeAnimations = (page: Page) =>
  button(page, 'Close Animation Library').click();

/** Animates the first line of a slide that has no animation. */
async function addAnimation(page: Page) {
  await line(page, 'Intro').click({ clickCount: 3 });
  await button(page, 'Animation Library').click();
  await button(page, 'Add Animation').click();
  await expect(page.getByText('1. Animation', { exact: true })).toBeVisible();
  await closeAnimations(page);
}

interface Edit {
  name: string;
  edit: (page: Page) => Promise<void>;
  saved: string | RegExp;
  /** Text that the edit takes out of the file. */
  gone?: string;
  /** The edit is not made here with the slide open, but in a case of its own. */
  onlyLeft?: boolean;
}

const removedAnimation: Edit = {
  name: 'a removed animation',
  edit: async (page) => {
    await openAnimation(page);
    // The row still unfolds, so a click could land beside the button.
    await page
      .getByLabel('Clear Animation (unwrap content)')
      .getByRole('button')
      .press('Enter');
    await expect(page.getByText('1. Animation', { exact: true })).toBeHidden();
    await closeAnimations(page);
  },
  saved: 'Morning visit',
  gone: 'anim_a',
  onlyLeft: true,
};

const edits: { slide: string; text: string; list: Edit[] }[] = [
  {
    slide: 'a list',
    text: list,
    list: [
      {
        name: 'typing in the text',
        edit: (page) => typeAfter(page, 'Intro'),
        saved: 'Intro again\n\n',
      },
      {
        name: 'a pasted picture',
        edit: async (page) => {
          await pasteImage(page, 'lake.svg', 'blue');
          await expect(editor(page).locator('img')).toBeVisible();
        },
        // A second picture with the same name gets a number behind its name.
        saved: /lake(-\d+)?\.svg/,
      },
      {
        name: 'an edit in source mode',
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
        name: 'a new animation',
        edit: addAnimation,
        saved: /^---\nanimations:\n[^]*directiveId: (anim_\w+)\n[^]*\{#\1\}/,
      },
    ],
  },
  {
    slide: 'a block',
    text: tip,
    list: [
      {
        name: 'typing in the body of a block',
        edit: async (page) => {
          const body = page.getByRole('textbox', {
            name: 'Admonition Content',
          });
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
        edit: async (page) => {
          const block = page
            .locator('[data-lexical-decorator="true"]')
            .filter({ has: button(page, 'Block Appearance') })
            .last();
          await block.hover();
          await block.getByRole('button', { name: 'Block Appearance' }).click();
          const dialog = page.getByRole('dialog');
          await dialog.getByRole('button', { name: 'M', exact: true }).click();
          await dialog
            .getByRole('button', { name: 'Apply', exact: true })
            .click();
          await expect(dialog).toBeHidden();
        },
        saved: /:::tip\{[^}]+\}\nInside/,
      },
    ],
  },
  {
    slide: 'an animation',
    text: animated,
    list: [
      {
        name: 'an edit of the settings above the text',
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
        name: 'a changed animation',
        edit: async (page) => {
          await openAnimation(page);
          await page.getByLabel('Duration (s)').fill('3');
          await closeAnimations(page);
        },
        saved: 'duration: 3\n',
      },
      removedAnimation,
    ],
  },
];

/** Makes the edit on a slide whose file still has the text of the course. */
async function editSlide(
  page: Page,
  { edit }: Edit,
  number: number,
  text: string,
  count: number,
) {
  await openSlide(page, number, 'Intro', count);
  expect(await readProjectFile(page, slidePath(number))).toBe(text);
  await edit(page);
}

async function expectSaved(page: Page, { saved, gone }: Edit, number: number) {
  const file = await readProjectFile(page, slidePath(number));
  expect(file).toMatch(saved);
  if (gone) expect(file).not.toContain(gone);
  expect(file).toContain('Outro');
}

/** Saves the edit of a slide after leaving it for the first slide. */
async function editAndLeave(
  page: Page,
  change: Edit,
  number: number,
  text: string,
  count: number,
) {
  await editSlide(page, change, number, text, count);
  await openSlide(page, 1, 'Start', count);
  await save(page);
  await expectSaved(page, change, number);
}

/** Saves the edit of a slide while the slide stays open. */
async function editAndStay(
  page: Page,
  change: Edit,
  number: number,
  text: string,
  count: number,
) {
  await editSlide(page, change, number, text, count);
  await save(page);
  await expectSaved(page, change, number);
}

for (const { slide, text, list } of edits) {
  test(`each edit of a slide with ${slide} is saved`, async ({ page }) => {
    // Each edit has two slides: one is left before the save, one stays open.
    const count = 2 * list.length + 1;
    await openCourse(page, ...Array<string>(count - 1).fill(text));
    for (const [index, change] of list.entries()) {
      const left = 2 * index + 2;
      await test.step(`${change.name}, then leaving the slide`, () =>
        editAndLeave(page, change, left, text, count));
      if (change.onlyLeft) continue;
      await test.step(`${change.name}, with the slide open`, () =>
        editAndStay(page, change, left + 1, text, count));
    }
    expect(await readProjectFile(page, slidePath(1))).toBe('Start');
  });
}

test('the same animation removed on two slides in turn is saved on both', async ({
  page,
}) => {
  const count = 3;
  await openCourse(page, animated, animated);
  await test.step('on the first slide, then leaving it', () =>
    editAndLeave(page, removedAnimation, 2, animated, count));
  await test.step('on the second slide, with it open', () =>
    editAndStay(page, removedAnimation, 3, animated, count));
  await test.step('a later animation is the only one in the file', async () => {
    await addAnimation(page);
    await save(page);
    const file = await readProjectFile(page, slidePath(3));
    expect(file?.match(/directiveId: /g)).toHaveLength(1);
    expect(file).not.toContain('anim_a');
  });
  expect(await readProjectFile(page, slidePath(1))).toBe('Start');
});

test('an undone animation setting stays undone when another one changes', async ({
  page,
}) => {
  await openCourse(page, animated);
  await openSlide(page, 2, 'Intro');
  await openAnimation(page);
  const duration = page.getByLabel('Duration (s)');
  await duration.fill('3');
  await save(page);
  expect(await readProjectFile(page, visited)).toContain('duration: 3\n');
  await button(page, 'Undo').click();
  await expect.soft(duration).toHaveValue('1');
  await page.getByLabel('Delay (s)').fill('2');
  await save(page);
  const file = await readProjectFile(page, visited);
  expect(file).toContain('duration: 1\n');
  expect(file).toContain('delay: 2\n');

  await duration.fill('4');
  await button(page, 'Undo').click();
  await expect(duration).toHaveValue('1');
  await button(page, 'Redo').click();
  await expect(duration).toHaveValue('4');
  await save(page);
  expect(await readProjectFile(page, visited)).toContain('duration: 4\n');
});

test('an animation deleted in source mode after a changed setting stays deleted', async ({
  page,
}) => {
  await openCourse(page, animated);
  await openSlide(page, 2, 'Intro');
  await openAnimation(page);
  await page.getByLabel('Duration (s)').fill('3');
  await closeAnimations(page);
  await button(page, 'Edit Markdown').click();
  await page.locator('.cm-content').first().fill('Intro\n\nOutro\n');
  await button(page, 'Edit Rich Text').click();
  await expect(line(page, 'Intro')).toBeVisible();
  await save(page);
  expect(await readProjectFile(page, visited)).not.toContain('anim_a');

  await button(page, 'Animation Library').click();
  await expect.soft(page.getByText(/^No animations yet/)).toBeVisible();
  await closeAnimations(page);
  await addAnimation(page);
  await save(page);
  const file = await readProjectFile(page, visited);
  expect(file?.match(/directiveId: /g)).toHaveLength(1);
  expect(file).not.toContain('anim_a');
});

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

test('saving after deleting the character just typed commits and keeps the slide', async ({
  page,
}) => {
  await createFirstCourse(page);
  const original = await readProjectFile(page, slidePath(1));
  expect(original).toBeTruthy();
  await editor(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await expect(button(page, 'Save Files')).toBeEnabled();
  await page.keyboard.press('Backspace');

  const branch = '.rapid-git/refs/heads/main';
  const before = await readProjectFile(page, branch);
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const result = page.getByText(/^Files Saved/).or(dialog.getByRole('alert'));
  await expect(result).toBeVisible({ timeout: 30_000 });
  expect(await result.textContent()).toBe('Files Saved & Committed Locally');
  await expect(dialog).toBeHidden();
  const after = await readProjectFile(page, branch);
  expect(after).toBeTruthy();
  expect(after).not.toBe(before);
  expect(await readProjectFile(page, slidePath(1))).toBe(original);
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

test('a slide with a replaced text is unsaved until it is saved', async ({
  page,
}) => {
  // The editor can write a text in another way than it was given. So each case
  // names what the file has to hold, without the empty lines.
  const replacements = [
    {
      name: 'a plain slide',
      text: 'Port and shore',
      lines: ['Port and shore'],
    },
    {
      name: 'a slide with footnotes out of order',
      text: 'Port[^b] and shore[^a]\n\n[^a]: Sand\n\n[^b]: Water\n',
      lines: ['Port[^b] and shore[^a]', '[^b]: Water', '[^a]: Sand'],
    },
    {
      name: 'a slide with an animation',
      text: animated.replace('Morning visit', 'Port and shore'),
      lines: [
        '---',
        '# Trip itinerary',
        'title: "Trip" # shown in the menu',
        'animations:',
        '  - id: anim_1',
        '    order: 1',
        // The editor numbers its blocks anew each time.
        expect.stringMatching(/^ {4}targetNodeKey: "\d+"$/),
        '    directiveId: anim_a',
        '    entranceEffect: fadeIn',
        '    trigger: onSlideOpen',
        '    duration: 1',
        '    delay: 0',
        '    enabled: true',
        '---',
        'Intro',
        ':::anim{#anim_a}',
        'Port and shore',
        ':::',
        'Outro',
      ],
    },
  ];
  const count = replacements.length + 1;
  await openCourse(page, 'Intro', 'Intro', animated);

  for (const [index, { name, text, lines }] of replacements.entries()) {
    await test.step(name, async () => {
      const number = index + 2;
      await openSlide(page, number, 'Intro', count);
      const replaced = await replaceText(page, text);
      expect(replaced.status).toBe('replaced');
      const written = replaced.text ?? '';
      await expect(editor(page)).toContainText('shore');
      await expect.soft(button(page, 'Save Files')).toBeEnabled();

      await toRecentProjects(page);
      const dialog = page.getByRole('dialog');
      await expect(
        dialog.getByRole('heading', { name: 'Save Changes First?' }),
      ).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();
      await save(page);
      const file = await readProjectFile(page, slidePath(number));
      expect(file?.split('\n').filter(Boolean)).toEqual(lines);
      expect(file).toBe(written);

      expect(await replaceText(page, written)).toEqual({
        status: 'unchanged',
      });
      await page.waitForTimeout(1_500);
      await expect(button(page, 'Save Files')).toBeDisabled();
    });
  }
});
