import { expect, Page, test } from '@playwright/test';
import { showTool } from '../screens';
import { createFirstCourse, readProjectFile } from './support/project';
import { saveButton, slidePath } from './support/slides';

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

const markdown = (page: Page) =>
  page.getByRole('button', { name: 'Edit Markdown' });
const source = (page: Page) => page.locator('.cm-content');

const block = (name: 'quiz' | 'download') =>
  [
    ':::' + name,
    '```json',
    JSON.stringify(name === 'quiz' ? quiz : download),
    '```',
    ':::',
  ].join('\n');

/** The new block enables Save Files before the row is removed. */
async function removeRow(
  page: Page,
  name: 'quiz' | 'download',
  place = (content: string) => content,
) {
  await page.clock.install();
  await createFirstCourse(page, 'work');
  await markdown(page).click();
  await source(page).fill('Intro\n\n' + place(block(name)));
  await page.getByRole('button', { name: 'Edit Rich Text' }).click();
  const row = page.locator(
    name === 'quiz'
      ? '[name="questions[0].typeAttributes.options[1].text"]'
      : '[name="files[1].name"]',
  );
  const removed = name === 'quiz' ? 'Blue' : 'Answers';
  await expect(row).toHaveValue(removed);
  await expect(saveButton(page)).toBeEnabled();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await (
    name === 'quiz'
      ? page.getByRole('button', { name: 'Remove option 2' })
      : page.locator('button[name="delete button 1"]')
  ).click();
  if (name === 'quiz') await expect(row).toHaveValue('Green');
  else await expect(row).toHaveCount(0);
}

async function save(page: Page, keyboard = false) {
  if (keyboard) await saveButton(page).press('Enter');
  else await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.clock.resume();
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Files Saved' }),
  ).toBeVisible();
  await page.clock.runFor(2_000);
  return readProjectFile(page, slidePath(1));
}

test('Save Files by keyboard keeps a removed quiz option out of the file', async ({
  page,
}) => {
  await removeRow(page, 'quiz');
  const text = await save(page, true);
  expect(text).toContain('Green');
  expect(text).not.toContain('Blue');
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
  await markdown(page).click();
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
  await markdown(page).click();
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
for (const [name, place, steps] of [
  ['a tab', inTab, 3],
  ['a layout box', inLayoutBox, 3],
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
      expect(undone).toBe(steps);
      await markdown(page).click();
      await expect(source(page)).toContainText('Answers');
    });
  }
}

test('Save on the way to Project Files stays while a field has text its block refuses', async ({
  page,
}) => {
  await removeRow(
    page,
    'download',
    (content) =>
      `::::quotes\n:::quoteContent{author="Alex"}\nLake\n:::\n::::\n\n${content}`,
  );
  const author = page.getByLabel('Author Name');
  await author.click();
  await author.press('End');
  await author.press('Enter');
  await page.keyboard.type('Second line');
  await showTool(page, 'files');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Save Changes First?');
  await page.clock.resume();
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Files Saved' }),
  ).toContainText('A field on the slide has a change that is not saved.');
  await expect(author).toContainText('Second line');
  await expect(markdown(page)).toBeVisible();
  const text = await readProjectFile(page, slidePath(1));
  expect(text).not.toContain('Answers');
  expect(text).not.toContain('Second line');

  // The course is saved now, so the text of the field is all that can be lost.
  await expect(saveButton(page)).toBeDisabled();
  await showTool(page, 'files');
  await expect(dialog).toContainText(
    'A field on the slide has a change that is not saved.',
  );
  await dialog.getByRole('button', { name: 'Stay' }).click();
  await expect(dialog).toBeHidden();
  await expect(author).toContainText('Second line');
  await showTool(page, 'files');
  await dialog.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(markdown(page)).toBeHidden();
});
