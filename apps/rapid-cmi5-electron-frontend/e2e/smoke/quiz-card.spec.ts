import { expect, Locator, Page, test } from '@playwright/test';
import { readProjectFile } from './support/project';
import { block, field, openBlock, openSettings, stored } from './support/quiz';
import { richText, save, saveButton, slidePath } from './support/slides';

const question = (text: string, type = 'freeResponse', attributes = {}) => ({
  question: text,
  type,
  typeAttributes: { correctAnswer: 'yes', grading: 'exact', ...attributes },
  cmi5QuestionId: `lakes_${text}`,
});
const options = [
  { text: 'x', correct: true },
  { text: 'y', correct: false },
  { text: 'z', correct: false },
];
const activity = (name: string, ...questions: object[]) =>
  block(name, {
    cmi5QuizId: 'lakes',
    title: 'Lakes',
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'passed',
    questions,
    rc5id: 'fixed',
  });
const quiz = (...questions: object[]) => activity('quiz', ...questions);
const ctf = (...questions: object[]) => activity('ctf', ...questions);

const card = (page: Page) => page.getByRole('group', { name: 'Questions' });
const button = (page: Page, name: string | RegExp) =>
  card(page).getByRole('button', { name, exact: true });
const position = (page: Page) => card(page).getByRole('status');
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z');
const redo = (page: Page) => page.keyboard.press('ControlOrMeta+Shift+z');

/** The questions in a short form, with a star behind each marked option. */
const brief = async (page: Page): Promise<string> =>
  (await stored(page)).questions
    .map(
      ({ question, type, typeAttributes }: ReturnType<typeof question>) =>
        question +
        (type === 'freeResponse' ? '' : `:${type}`) +
        ('options' in typeAttributes && Array.isArray(typeAttributes.options)
          ? `[${typeAttributes.options.map(({ text, correct }) => text + (correct ? '*' : '')).join()}]`
          : ''),
    )
    .join(' ');

/** The name of the field or control with the focus, or else its label. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    const [labelId = ''] =
      element?.getAttribute('aria-labelledby')?.split(' ') ?? [];
    const label = document.getElementById(labelId)?.firstChild?.textContent;
    const name = element?.getAttribute('name') ?? label;
    return name ?? element?.getAttribute('aria-label');
  });

test('the whole card with the keyboard', async ({ page }) => {
  await openBlock(page, quiz(question('A'), question('B')));
  const slideText = await richText(page).locator('> p').allTextContents();
  // The slide keeps this cursor while the focus is in the form.
  await richText(page).getByText('Intro', { exact: true }).click();
  await page.getByRole('button', { name: 'Quiz settings' }).focus();
  // The next stop is behind the closed settings.
  await page.keyboard.press('Tab');
  expect(await focused(page)).toBe('question-number');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(field(page, 'title')).toBeVisible();

  const names = [];
  for (let index = 0; index < 15; index++) {
    await page.keyboard.press('Tab');
    names.push(await focused(page));
  }
  expect(names).toEqual([
    'cmi5QuizId',
    'passingScore',
    'Move On Criteria',
    'title',
    'Toggle LRS details',
    'question-number',
    'next-question',
    'move-later',
    'remove-question',
    'add-question',
    'more-question-actions',
    'Question Type',
    'Response Type',
    'questions[0].question',
    'questions[0].typeAttributes.correctAnswer',
  ]);
  await page.keyboard.press('Shift+Tab');
  expect(await focused(page)).toBe('questions[0].question');

  // Enter in the text makes a new line, and on a button it presses it.
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1');
  await button(page, 'Add question').focus();
  await page.keyboard.press('Enter');
  await expect(position(page)).toHaveText('Question 3 of 3');
  expect(await focused(page)).toBe('questions[2].question');
  await page.keyboard.type('C');

  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  expect(await focused(page)).toBe('Question Type');
  await page.keyboard.press('Space');
  await page.keyboard.press('m');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Add option')).toBeVisible();
  await expect.poll(() => focused(page)).toBe('Question Type');
  await button(page, 'Add option').focus();
  await page.keyboard.press('Space');
  await page.keyboard.type('x');
  await button(page, 'Add option').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('y');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  const mark = (number: number) =>
    card(page).getByRole('checkbox', { name: `Option ${number} is correct` });
  await expect(mark(2)).toBeChecked();
  // An arrow key does not choose another answer.
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press(key);
  }
  await expect(mark(1)).not.toBeChecked();
  await expect(mark(2)).toBeChecked();
  await expect(mark(2)).toBeFocused();
  await expect.poll(() => brief(page)).toBe('A\n1 B C:multipleChoice[x,y*]');

  await button(page, 'Move question 3 earlier').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(position(page)).toHaveText('Question 1 of 3');
  // Earlier is off at the start, so its focus goes to the other button.
  expect(await focused(page)).toBe('move-later');
  await button(page, 'Question 1 of 3').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeHidden();
  expect(await focused(page)).toBe('questions[2].question');
  await button(page, 'Remove question 3').focus();
  await page.keyboard.press('Space');
  await expect(position(page)).toHaveText('Question 2 of 2');
  expect(await focused(page)).toBe('questions[1].question');
  await expect.poll(() => brief(page)).toBe('C:multipleChoice[x,y*] A\n1');

  expect(await richText(page).locator('> p').allTextContents()).toEqual(
    slideText,
  );
});

test('a CTF with the keyboard, back and forth with Undo', async ({ page }) => {
  await openBlock(page, ctf(question('A'), question('B')));
  const slideText = await richText(page).locator('> p').allTextContents();
  await richText(page).getByText('Intro', { exact: true }).click();
  await button(page, 'Add question').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => brief(page)).toBe('A B ');
  await button(page, 'Move question 3 earlier').focus();
  await page.keyboard.press('Space');
  await expect.poll(() => brief(page)).toBe('A  B');
  await button(page, 'Remove question 2').focus();
  await page.keyboard.press('Enter');
  const states = ['A B', 'A B ', 'A  B', 'A B'];
  await expect.poll(() => brief(page)).toBe('A B');

  for (const state of states.slice(0, -1).reverse()) {
    await undo(page);
    await expect.poll(() => brief(page)).toBe(state);
  }
  for (const state of states.slice(1)) {
    await redo(page);
    await expect.poll(() => brief(page)).toBe(state);
  }
  expect(await richText(page).locator('> p').allTextContents()).toEqual(
    slideText,
  );
});

test('keys on the controls of the card do not change the slide', async ({
  page,
}) => {
  await openBlock(page, quiz(question('A')));
  const slideText = await richText(page).locator('> p').allTextContents();
  // Nothing in the form is edited before the first key.
  await richText(page).getByText('Intro', { exact: true }).click();

  await button(page, 'Add question').focus();
  await page.keyboard.press('Enter');
  await expect(position(page)).toHaveText('Question 2 of 2');

  await richText(page).getByText('Intro', { exact: true }).click();
  await card(page).getByRole('combobox', { name: 'Question Type' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();

  await richText(page).getByText('Intro', { exact: true }).click();
  await button(page, 'Remove question 2').focus();
  await page.keyboard.press('ControlOrMeta+Backspace');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');

  expect(await richText(page).locator('> p').allTextContents()).toEqual(
    slideText,
  );
  await expect(position(page)).toHaveText('Question 2 of 2');
});

test('Escape closes the question about removing everything', async ({
  page,
}) => {
  await openBlock(page, quiz(question('A')));
  await button(page, 'More question actions').click();
  await page.getByRole('menuitem', { name: 'Remove all questions' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await focused(page)).toBe('more-question-actions');
  expect(await brief(page)).toBe('A');
});

test('an arrow key does not change a true or false answer', async ({
  page,
}) => {
  await openBlock(page, quiz(question('A', 'trueFalse')));
  await expect(card(page).getByText('Choose the correct answer')).toBeVisible();
  const circle = (name: string) => card(page).getByRole('radio', { name });
  await circle('True').focus();
  await page.keyboard.press('ArrowDown');
  await expect(circle('False')).not.toBeChecked();
  await page.keyboard.press('Tab');
  await expect(circle('False')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(circle('False')).toBeChecked();
  await expect
    .poll(async () => (await stored(page)).questions[0].typeAttributes)
    .toEqual({ correctAnswer: 'False', grading: 'exact' });
});

const choice = question('A', 'multipleChoice', { options });
const start = 'A:multipleChoice[x*,y,z] B C';
const markOption = (page: Page, number: number) =>
  card(page)
    .getByRole('checkbox', { name: `Option ${number} is` })
    .click();
const steps: [string, (page: Page) => Promise<void>, string[]][] = [
  [
    'an added question',
    (page) => button(page, 'Add question').click(),
    [`${start} `],
  ],
  [
    'a removed question',
    (page) => button(page, 'Remove question 1').click(),
    ['B C'],
  ],
  [
    'a moved question',
    (page) => button(page, 'Move question 1 later').click(),
    ['B A:multipleChoice[x*,y,z] C'],
  ],
  [
    'all questions removed',
    async (page) => {
      await button(page, 'More question actions').click();
      await page.getByRole('menuitem', { name: 'Remove all' }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
    },
    [''],
  ],
  [
    'an added option',
    (page) => button(page, 'Add option').click(),
    ['A:multipleChoice[x*,y,z,] B C'],
  ],
  [
    'two quick marks',
    async (page) => {
      await markOption(page, 2);
      await markOption(page, 3);
    },
    ['A:multipleChoice[x,y*,z] B C', 'A:multipleChoice[x,y,z*] B C'],
  ],
  [
    'a text and a mark right after it',
    async (page) => {
      await field(page, 'questions[0].question').press('End');
      await page.keyboard.type('bc');
      await markOption(page, 2);
    },
    ['Abc:multipleChoice[x*,y,z] B C', 'Abc:multipleChoice[x,y*,z] B C'],
  ],
  [
    'a new type',
    async (page) => {
      await card(page).getByRole('combobox', { name: 'Question Type' }).click();
      await page.getByRole('option', { name: 'Select All' }).click();
    },
    ['A:selectAll[x*,y,z] B C'],
  ],
];
for (const [name, act, states] of steps) {
  test(`one press of Undo takes back one change: ${name}`, async ({ page }) => {
    await openBlock(page, quiz(choice, question('B'), question('C')));
    await act(page);
    await expect.poll(() => brief(page)).toBe(states.at(-1));
    const shown = await position(page).textContent();

    for (const state of [start, ...states.slice(0, -1)].reverse()) {
      await undo(page);
      await expect.poll(() => brief(page)).toBe(state);
    }
    await expect(position(page)).toHaveText(/ of 3$/);
    for (const state of states) {
      await redo(page);
      await expect.poll(() => brief(page)).toBe(state);
    }
    await expect(position(page)).toHaveText(shown ?? '');
  });
}

test('looking at the quiz in every view leaves nothing to save', async ({
  page,
}) => {
  // The form numbers the ids on each save, so these already have their number.
  const others = [
    { ...question('B', 'trueFalse'), cmi5QuestionId: 'lakes_q2' },
    { ...question('', 'matching'), cmi5QuestionId: 'lakes_q3' },
  ];
  await openBlock(page, quiz(choice, ...others));
  await button(page, 'Next question').click();
  await button(page, 'Next question').click();
  const view = (name: string) =>
    page.getByRole('button', { name, exact: true }).click();
  await view('Preview');
  await expect(page.getByTestId('activity-quiz')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await view('Edit Rich Text');
  await expect(position(page)).toHaveText('Question 1 of 3');
  await view('Edit Markdown');
  await expect(page.locator('.cm-content').first()).toBeVisible();
  await view('Edit Rich Text');
  await expect(position(page)).toHaveText('Question 1 of 3');
  // The form would save by itself in this time.
  await page.waitForTimeout(1_000);
  await expect(saveButton(page)).toBeDisabled();

  await markOption(page, 2);
  await save(page);
  const marked = options.map((option, index) => ({
    ...option,
    correct: index === 1,
  }));
  const saved = await readProjectFile(page, slidePath(1));
  const [first, ...rest] = JSON.parse(
    /```json\n([\s\S]*?)\n```/.exec(saved ?? '')?.[1] ?? '',
  ).questions;
  expect(first.typeAttributes.options).toEqual(marked);
  // The questions that were only opened are as they were.
  expect(rest).toEqual(others);
});

/** The names of the controls that stand out of the element they are in. */
const outside = (container: Locator) =>
  container.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    const controls = element.querySelectorAll('button, input, textarea');
    return Array.from(controls)
      .map((control) => ({
        name: control.getAttribute('name'),
        box: control.getBoundingClientRect(),
      }))
      .filter(
        ({ box }) =>
          box.width > 1 && (box.left < edge.left || box.right > edge.right),
      )
      .map((control) => control.name);
  });

test('the card fits a screen of 390 pixels', async ({ page }) => {
  await openBlock(
    page,
    quiz(choice, question('B'), question('C', 'matching', { matching: [{}] })),
  );
  await page
    .getByRole('button', { name: 'Course outline', exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page);
  const id = await page
    .getByRole('button', { name: 'Quiz settings' })
    .getAttribute('aria-controls');
  expect(await outside(page.locator(`[id="${id}"]`))).toEqual([]);
  // The text of an option stands below its circle and has room for words.
  await expect
    .poll(async () => {
      const text = field(page, 'questions[0].typeAttributes.options[0].text');
      return (await text.boundingBox())?.width;
    })
    .toBeGreaterThanOrEqual(100);
  for (const name of ['Add option', 'Add pair']) {
    await expect(button(page, name)).toBeVisible();
    expect(await outside(card(page))).toEqual([]);
    const edge = await card(page).boundingBox();
    expect((edge?.x ?? 0) + (edge?.width ?? 0)).toBeLessThanOrEqual(390);
    await button(page, /^Question \d of 3$/).click();
    await page.getByRole('menuitem', { name: '3. C' }).click();
  }
});
