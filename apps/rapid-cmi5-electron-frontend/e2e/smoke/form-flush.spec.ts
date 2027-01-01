import { expect, Page, test } from './support/test';
import { chooseMoreTool, showTool } from '../screens';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';
import { field, stored } from './support/quiz';
import {
  moveToEnd,
  pasteSecondLine,
  saveButton,
  slidePath,
  writeFiles,
} from './support/slides';

const quiz = {
  cmi5QuizId: 'colours',
  title: 'Colours',
  passingScore: 80,
  moveOnCriteria: 'completed',
  questions: [
    {
      cmi5QuestionId: 'colours_q1',
      question: 'Which colour?',
      type: 'multipleChoice',
      typeAttributes: {
        grading: 'exact',
        shuffleAnswers: false,
        options: [
          { text: 'Red', correct: true },
          { text: 'Blue', correct: false },
          { text: 'Green', correct: false },
        ],
      },
    },
  ],
};
const download = {
  files: [
    { name: 'Worksheet', path: 'worksheet.pdf', type: 'application/pdf' },
    { name: 'Answers', path: 'answers.pdf', type: 'application/pdf' },
  ],
};

const slideTools = (page: Page) =>
  page.getByRole('toolbar', { name: 'Slide tools' });
const source = (page: Page) => page.locator('.cm-content');

const block = (name: 'quiz' | 'download') =>
  [
    ':::' + name,
    '```json',
    JSON.stringify(name === 'quiz' ? quiz : download),
    '```',
    ':::',
  ].join('\n');

/**
 * Opens a new block, which enables Save Files, and stops the clock, so that no
 * form writes by itself.
 */
async function openWithStoppedClock(
  page: Page,
  name: 'quiz' | 'download',
  place = (content: string) => content,
) {
  await page.clock.install();
  await createFirstCourse(page, 'work');
  await chooseMoreTool(page, 'Edit Markdown');
  await source(page).fill('Intro\n\n' + place(block(name)));
  await page.getByRole('button', { name: 'Back to editor' }).click();
  const row = page.locator(
    name === 'quiz'
      ? '[name="questions[0].typeAttributes.options[1].text"]'
      : '[name="files[1].name"]',
  );
  await expect(row).toHaveValue(name === 'quiz' ? 'Blue' : 'Answers');
  await expect(saveButton(page)).toBeEnabled();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  return row;
}

async function removeRow(
  page: Page,
  name: 'quiz' | 'download',
  place?: (content: string) => string,
) {
  const row = await openWithStoppedClock(page, name, place);
  await (
    name === 'quiz'
      ? page.getByRole('button', { name: 'Remove option 2' })
      : page.locator('button[name="delete button 1"]')
  ).click();
  if (name === 'quiz') await expect(row).toHaveValue('Green');
  else await expect(row).toHaveCount(0);
}

async function save(page: Page, press = () => saveButton(page).click()) {
  await press();
  await page.clock.resume();
  await expect(
    page.getByRole('alert').filter({ hasText: /^Saved$/ }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.clock.runFor(2_000);
  return readProjectFile(page, slidePath(1));
}

test('Save Files by keyboard keeps a removed quiz option out of the file', async ({
  page,
}) => {
  await removeRow(page, 'quiz');
  const text = await save(page, () => saveButton(page).press('Enter'));
  expect(text).toContain('Green');
  expect(text).not.toContain('Blue');
  await expect(saveButton(page)).toBeDisabled();
});

test('Save Files right after typing in a question saves the text', async ({
  page,
}) => {
  await openWithStoppedClock(page, 'quiz');
  const question = field(page, 'questions[0].question');
  await question.press('End');
  await page.keyboard.type(' Say why.');
  await expect(question).toHaveValue('Which colour? Say why.');
  // The form has not written the text to the slide by itself.
  expect((await stored(page)).questions[0].question).toBe('Which colour?');

  // Assistive technology can press a button without moving the focus, so the
  // form does not notice that the author leaves it.
  const text = await save(page, () => saveButton(page).dispatchEvent('click'));
  expect(text).toContain('"question": "Which colour? Say why."');
  await expect(saveButton(page)).toBeDisabled();
});

test('Save Files keeps a removed download out of the file', async ({
  page,
}) => {
  await removeRow(page, 'download');
  const text = await save(page);
  expect(text).toContain('Worksheet');
  expect(text).not.toContain('Answers');
  await expect(saveButton(page)).toBeDisabled();
});

test('typing in Markdown after removing a download keeps both edits', async ({
  page,
}) => {
  await removeRow(page, 'download');
  await chooseMoreTool(page, 'Edit Markdown');
  await source(page).press('Control+Home');
  await page.keyboard.type('New note. ');
  await expect(source(page)).toContainText('New note.');
  await page.clock.runFor(2_000);
  await expect(source(page)).toContainText('New note.');
  const text = await save(page);
  expect(text).toContain('New note.');
  expect(text).toContain('Worksheet');
  expect(text).not.toContain('Answers');
});

test('one Undo after Save Files restores the removed option in Markdown', async ({
  page,
}) => {
  await removeRow(page, 'quiz');
  const text = await save(page);
  expect(text).not.toContain('Blue');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(source(page)).toContainText('Blue');
});

/** Reads what the slide editor holds, which leaves its Undo steps alone. */
const slideState = (page: Page) =>
  page
    .locator('.mdxeditor-root-contenteditable [contenteditable=true]')
    .first()
    .evaluate((element) =>
      JSON.stringify(Reflect.get(element, '__lexicalEditor').getEditorState()),
    );

const inTab = (content: string) =>
  `:::::tabs\n::::tabContent{title="Visit"}\n${content}\n::::\n:::::`;
const inLayoutBox = (content: string) => `::::layout\n${content}\n::::`;

// These are the Undo steps after the form has saved by itself. A save right
// after the removal must not add to them.
for (const [name, place] of [
  ['a tab', inTab],
  ['a layout box', inLayoutBox],
] as const) {
  for (const isWaiting of [true, false]) {
    const when = isWaiting ? 'right after' : 'well after';
    test(`Save Files ${when} removing a download in ${name} keeps the Undo steps`, async ({
      page,
    }) => {
      await removeRow(page, 'download', place);
      if (!isWaiting) await page.clock.runFor(2_000);
      const text = await save(page);
      expect(text).toContain('Worksheet');
      expect(text).not.toContain('Answers');

      let undone = 0;
      while (undone < 8 && !(await slideState(page)).includes('Answers')) {
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        undone += 1;
      }
      expect(undone).toBe(1);
      await expect(page.locator('[name="files[1].name"]')).toHaveValue(
        'Answers',
      );
      await chooseMoreTool(page, 'Edit Markdown');
      await expect(source(page)).toContainText('Answers');
    });
  }
}

const unsavedField = 'The field "Author Name" has a change that is not saved.';
const authorName = (page: Page) => page.getByLabel('Author Name');
const quoteBefore = (content: string) =>
  `::::quotes\n:::quoteContent{author="Alex"}\nLake\n:::\n::::\n\n${content}`;

async function typeSecondLine(page: Page) {
  await authorName(page).click();
  await moveToEnd(authorName(page));
  await pasteSecondLine(authorName(page), 'Second line');
}

/** Leaving the slide asks once about the field, and the slide stays open. */
async function expectQuestion(
  page: Page,
  title = 'Some changes are not saved yet',
  leave = () => showTool(page, 'files'),
) {
  await leave();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toContainText(title);
  await expect(dialog).toContainText(unsavedField);
  return dialog;
}

test('Save on the way to Project Files stays while a field has text its block refuses', async ({
  page,
}) => {
  await removeRow(page, 'download', quoteBefore);
  await typeSecondLine(page);
  await showTool(page, 'files');
  const dialog = page.getByRole('dialog');
  await page.clock.resume();
  await expect(dialog).toContainText('Your files are saved.');
  await expect(dialog).toContainText(unsavedField);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(authorName(page)).toContainText('Second line');
  await expect(slideTools(page)).toBeVisible();
  const text = await readProjectFile(page, slidePath(1));
  expect(text).not.toContain('Answers');
  expect(text).not.toContain('Second line');

  // The course is saved now, so the text of the field is all that can be lost.
  // Save cannot take it, so the line below the outline says that it is left.
  await expect(saveButton(page)).toBeDisabled();
  const line = page.getByTestId('save-line');
  await expect(line).toHaveText('One field is not saved');
  await expect(line.getByRole('button')).toHaveCount(0);
  await expectQuestion(page);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(authorName(page)).toContainText('Second line');
  await expect(slideTools(page)).toBeVisible();
});

for (const end of ['corrected', 'discarded'] as const) {
  test(`Project Files asks after a save about text a field refuses, until it is ${end}`, async ({
    page,
  }) => {
    await removeRow(page, 'download', quoteBefore);
    await page.locator('[name="files[0].name"]').fill('Workbook');
    await typeSecondLine(page);
    await saveButton(page).click();
    await page.clock.resume();
    const notice = page.getByRole('dialog');
    await expect(notice).toContainText('Your files are saved.');
    await expect(notice).toContainText(unsavedField);
    await notice.getByRole('button', { name: 'Close', exact: true }).click();
    const text = await readProjectFile(page, slidePath(1));
    expect(text).toContain('Workbook');
    expect(text).not.toContain('Answers');
    expect(text).not.toContain('Second line');
    let dialog = await expectQuestion(page);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(authorName(page)).toContainText('Second line');
    if (end === 'corrected') {
      await authorName(page).getByText('Second line').click();
      await moveToEnd(authorName(page));
      for (let left = 'Second line'.length; left > 0; left -= 1) {
        await page.keyboard.press('Backspace');
      }
      await expect(authorName(page)).toHaveText('Alex');
      await page.keyboard.press('Backspace');
      await page.keyboard.type(' Jones');
      await expect(authorName(page)).toHaveText('Alex Jones');
      await page.locator('[name="files[0].name"]').click();
      await page.clock.runFor(2_000);
      expect(await save(page)).toContain('author="Alex Jones"');
      await expect(notice).toBeHidden();
    } else {
      // A step that keeps the course open offers to drop only the text.
      dialog = await expectQuestion(page, 'Changes Not Saved', () =>
        chooseMoreTool(page, 'Edit Markdown'),
      );
      await dialog.getByRole('button', { name: 'Discard this text' }).click();
      await expect(authorName(page)).toHaveText('Alex');
    }
    await showTool(page, 'files');
    await expect(slideTools(page)).toBeHidden();
    await expect(page.getByRole('dialog')).toBeHidden();
  });
}

test('Project Files asks about text a field refuses when nothing else was changed', async ({
  page,
}) => {
  await createFirstCourse(page, 'work');
  await writeFiles(page, { [slidePath(1)]: quoteBefore('End') });
  await openProject(page);
  await expect(authorName(page)).toHaveText('Alex');
  await typeSecondLine(page);
  await expect(saveButton(page)).toBeDisabled();
  const dialog = await expectQuestion(page);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(authorName(page)).toContainText('Second line');
  await expect(slideTools(page)).toBeVisible();
});
