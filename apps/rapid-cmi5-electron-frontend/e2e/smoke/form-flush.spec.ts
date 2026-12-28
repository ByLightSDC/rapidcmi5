import { expect, Page, test } from '@playwright/test';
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

/** The new block enables Save Files before the row is removed. */
async function removeRow(page: Page, name: 'quiz' | 'download') {
  await page.clock.install();
  await createFirstCourse(page, 'work');
  await markdown(page).click();
  const data = name === 'quiz' ? quiz : download;
  await source(page).fill(
    [
      'Intro',
      '',
      ':::' + name,
      '```json',
      JSON.stringify(data),
      '```',
      ':::',
    ].join('\n'),
  );
  await page.getByRole('button', { name: 'Edit Rich Text' }).click();
  if (name === 'quiz') await page.getByTestId('array-expand').first().click();
  const row = page.locator(
    name === 'quiz'
      ? '[name="questions[0].typeAttributes.options[1].text"]'
      : '[name="files[1].name"]',
  );
  const removed = name === 'quiz' ? 'Blue' : 'Answers';
  await expect(row).toHaveValue(removed);
  await expect(saveButton(page)).toBeEnabled();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await page.locator('button[name="delete button 1"]').click();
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
