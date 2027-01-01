import { expect, test, type Page, type Route } from '../smoke/support/test';
import {
  openCourse,
  richText,
  slidePath,
  typeAfter,
  writeFiles,
} from '../smoke/support/slides';
import { readProjectFile } from '../smoke/support/project';
import { backToEditor, lessonPreview, previewButton } from '../screens';
import { activity } from '../../../cc-cmi5-player-e2e/src/support/activities';

const quiz = activity('quiz', {
  title: 'Lakes',
  passingScore: 75,
  questions: [
    {
      cmi5QuestionId: 'lake',
      type: 'trueFalse',
      question: 'Is Como a lake?',
      typeAttributes: { correctAnswer: 'true', grading: 'exact' },
    },
  ],
});

const message = (page: Page, text: string | RegExp) =>
  page.locator('.MuiSnackbar-root').filter({ hasText: text });

/** The usual place of a message is the right bottom corner of the window. */
async function expectAtBottomRight(page: Page, text: string | RegExp) {
  await expect(message(page, text)).toBeVisible();
  const box = await message(page, text).boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error('The message has no place');
  expect(size.width - box.x - box.width).toBeLessThan(40);
  expect(size.height - box.y - box.height).toBeLessThan(160);
  expect(box.y).toBeGreaterThan(size.height / 2);
}

test('Preview shows the grades and the lesson result and keeps nothing', async ({
  page,
}) => {
  await openCourse(page, ['Lakes', quiz]);
  const course = await readProjectFile(page, 'first/RC5.yaml');
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') sent.push(request.url());
  });
  await previewButton(page).click();
  const preview = lessonPreview(page);
  const main = preview.getByRole('main');
  await expect(
    preview.getByRole('button', { name: /Slide 1, (?:completed|passed)/i }),
  ).toBeVisible();
  await preview.getByRole('button', { name: 'Next Slide' }).click();
  const answer = async (text: string) => {
    await main.getByText(text, { exact: true }).click();
    await main.getByRole('button', { name: /submit/i }).click();
  };

  await answer('False');
  await expect(main.getByText('Your score: 0%')).toBeVisible();
  await expect(message(page, 'Not passed yet')).toBeHidden();
  await main.getByRole('button', { name: /try again/i }).click();
  await expect(message(page, 'Not passed yet')).toBeHidden();

  await answer('True');
  const result = page.getByRole('dialog', { name: 'Lesson passed' });
  await expect(result.getByTestId('unit-result-grade')).toHaveText('100%');
  await expect(message(page, 'Quiz passed')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(result).toBeHidden();
  await expect(preview).toBeVisible();

  await backToEditor(page).click();
  await previewButton(page).click();
  await answer('True');
  // A new visit starts empty, so the first slide has to be read again.
  await expect(main.getByText('Your score: 100%')).toBeVisible();
  await expect(message(page, 'Quiz passed')).toBeHidden();
  await expect(result).toBeHidden();
  await preview.getByRole('button', { name: 'Previous Slide' }).click();
  await expect(message(page, 'Quiz passed')).toBeHidden();
  await result.getByRole('button', { name: 'Continue to exit' }).click();
  await expect(result).toBeHidden();
  await expect(main).toContainText('2 of 2 slides complete');
  await expect(main.getByText('A walk')).toHaveCount(0);

  await backToEditor(page).click();
  expect(await readProjectFile(page, slidePath(2))).toBe(quiz);
  expect(await readProjectFile(page, 'first/RC5.yaml')).toBe(course);
  expect(sent).toEqual([]);
});

test('Links of a lesson act inside Preview and never open the editor', async ({
  page,
  context,
}) => {
  const text = [
    '[Notes](./notes.txt) and [Page](./page.html) and [Gone](./gone.pdf)',
    '[Down](#depth) and a note[^1]',
    'Lines\n\n'.repeat(40) + '## Depth',
    '[^1]: The lake is deep.',
  ].join('\n\n');
  await openCourse(page, ['Lakes', text]);
  await writeFiles(page, {
    'first/introduction/notes.txt': 'Garda is a lake – the largest.',
    'first/introduction/page.html': '<p>Garda</p>',
  });
  await page
    .getByTestId('course-tree')
    .getByText('Slide 2', { exact: true })
    .click();
  await expect(richText(page)).toContainText('Depth');
  const address = page.url();
  await previewButton(page).click();
  const main = lessonPreview(page).getByRole('main');
  const link = (name: string) => main.getByRole('link', { name, exact: true });

  const opening = context.waitForEvent('page');
  await link('Notes').click();
  const notes = await opening;
  await expect(notes.locator('body')).toHaveText(
    'Garda is a lake – the largest.',
  );
  expect(notes.url()).toMatch(/^blob:/);
  await notes.close();

  await link('Page').click();
  await expectAtBottomRight(page, 'This file opens only in the published');
  await link('Gone').click({ button: 'middle' });
  await expectAtBottomRight(page, 'The file of this link is not in the course');

  await link('Down').click();
  const heading = main.getByRole('heading', { name: 'Depth' });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(page.url()).toBe(address);
  expect(context.pages()).toHaveLength(1);
});

test('A link without a readable address keeps Preview and the typed text', async ({
  page,
  context,
}) => {
  const text =
    'Lakes\n\n[Unfinished](https://) and [Query](?x=1) and [Port](https://example.com:99999/)';
  await openCourse(page, ['Start', text]);
  await page
    .getByTestId('course-tree')
    .getByText('Slide 2', { exact: true })
    .click();
  await typeAfter(page, 'Lakes', ' in Italy');
  const address = page.url();
  await previewButton(page).click();
  const main = lessonPreview(page).getByRole('main');
  for (const name of ['Unfinished', 'Query', 'Port']) {
    await main.getByText(name, { exact: true }).click();
    // Another page would have come by now.
    await page.waitForTimeout(500);
    expect(page.url()).toBe(address);
    await expect(main).toContainText('Lakes in Italy');
  }
  expect(context.pages()).toHaveLength(1);
  await backToEditor(page).click();
  await expect(richText(page)).toContainText('Lakes in Italy');
});

test('the author keeps the text when Preview cannot be loaded', async ({
  page,
}) => {
  await openCourse(page, ['Lakes', 'Rivers']);
  await typeAfter(page, 'Lakes', ' in Italy');
  const held: Route[] = [];
  let isGone = false;
  await page.route('**/*.js', async (route) => {
    if (isGone) await route.abort();
    else held.push(route);
  });
  await previewButton(page).click();
  await expect(page.getByRole('status')).toContainText('Opening Preview');
  isGone = true;
  await Promise.all(held.map((route) => route.abort()));
  await expectAtBottomRight(
    page,
    'Preview could not be opened. Save your work and reload the app.',
  );
  await expect(previewButton(page)).toBeFocused();
  await expect(richText(page)).toHaveText('Lakes in Italy');
  await typeAfter(page, 'Lakes in Italy', ' and France');
});

test('Preview says when it cannot show the colors of the organization', async ({
  page,
}) => {
  await page.route('**/cc-cmi5-player.zip', (route) => route.abort());
  await openCourse(page, ['Lakes', 'Rivers']);
  await previewButton(page).click();
  await expectAtBottomRight(page, 'Preview shows the default colors.');
  await expect(lessonPreview(page).getByRole('main')).toContainText('Lakes');
});

test('Preview shows the labels and the text of a picture that is open in the editor', async ({
  page,
}) => {
  const picture =
    '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180"><rect width="360" height="180" fill="teal"/></svg>';
  const text = [
    '<img alt="Port" id="photo" src="./lake.svg" width="360" height="180" />',
    ':::imageLabel{title="Harbour" imageId="photo" x="20" y="50"}\nBoats\n:::',
    ':::imageText{imageId="photo" x="10" y="10"}\nLake view\n:::',
  ].join('\n\n');
  await openCourse(page, ['Lakes', text]);
  await writeFiles(page, { 'first/introduction/lake.svg': picture });
  await page
    .getByTestId('course-tree')
    .getByText('Slide 2', { exact: true })
    .click();
  const editor = richText(page);
  await expect(editor.getByText('Lake view')).toBeVisible();

  await previewButton(page).click();
  const main = lessonPreview(page).getByRole('main');
  await expect(main.getByText('Lake view')).toBeVisible();
  const label = main.getByRole('button', { name: 'Show label content' });
  await expect(label).toHaveCount(1);
  await label.click();
  const boats = main.getByText('Boats', { exact: true });
  await expect(boats).toBeVisible();
  // One press closes only the label, also from a control of the slide.
  await lessonPreview(page)
    .getByRole('button', { name: 'Previous Slide' })
    .focus();
  await page.keyboard.press('Escape');
  await expect(boats).toBeHidden();
  await expect(main).toBeVisible();

  await label.click();
  await expect(boats).toBeVisible();
  await backToEditor(page).click();
  await expect(editor.getByText('Lake view')).toBeVisible();
  await expect(editor.getByText('Boats', { exact: true })).toBeHidden();
});
