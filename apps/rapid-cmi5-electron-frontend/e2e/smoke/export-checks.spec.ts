import { exportCourseFromHeader } from '../screens';
import { block } from './support/quiz';
import { openCourse, slidePath, writeFiles } from './support/slides';
import { expect, Page, test } from './support/test';

test('Export names missing and unreadable slides and checks and counts CTF questions', async ({
  page,
}) => {
  await openCourse(page, ['First', 'Second', 'Third', 'Fourth']);
  const ctf = block('ctf', {
    questions: [
      {
        type: 'multipleChoice',
        question: 'Pick one',
        typeAttributes: {
          grading: 'exact',
          options: [{ text: 'A', correct: false }],
        },
      },
    ],
  });
  await writeFiles(page, {
    [slidePath(2)]: ':::quiz\n```json\n{broken\n```\n:::',
    [slidePath(3)]: ctf,
  });
  await removeSlide(page, 4);
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', { name: /3 course problems/ })
    .click({ timeout: 8000 });
  await expect(dialog.getByText(/All course checks passed/)).toHaveCount(0);
  await expect(dialog.getByText(/4 slides · 1 question/)).toBeVisible();
  await expect(
    dialog.getByText(/Slide 2.*Could not read the quiz/),
  ).toBeVisible();
  await expect(
    dialog.getByText(/Slide 3.*CTF question 1.*Mark at least one/),
  ).toBeVisible();
  await expect(dialog.getByText(/not found.*Slide 4/)).toBeVisible();
  await dialog
    .getByRole('button', { name: /slide "Slide 3", CTF question 1/ })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByTestId('course-tree').locator('[aria-current="page"]'),
  ).toContainText('Slide 3');
});

async function removeSlide(page: Page, number: number) {
  await page.evaluate(async (path) => {
    const names = path.split('/');
    const file = names.pop();
    if (!file) throw new Error('A slide file name is required.');
    let dir = await navigator.storage.getDirectory();
    for (const name of ['local-project', ...names])
      dir = await dir.getDirectoryHandle(name);
    await dir.removeEntry(file);
  }, slidePath(number));
}

test('Export names the missing file when the course only has one slide', async ({
  page,
}) => {
  await openCourse(page, ['First']);
  await removeSlide(page, 1);
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', { name: /1 course problem/ })
    .click({ timeout: 4000 });
  await expect(dialog.getByText(/not found.*Slide 1/)).toBeVisible();
  await expect(dialog.getByText(/You can still download/)).toHaveCount(0);
});
