import {
  startNewCourse,
  openAdvancedCourseFields,
  exportCourseFromHeader,
} from '../screens';
import { expect, Page, test } from './support/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import {
  chooseProject,
  courseDirectory,
  createFirstCourse,
  readProjectFile,
  saveFiles,
} from './support/project';

// An LMS keeps the credit of a learner under the id of the lesson. This spec
// changes lessons with the controls of the editor and reads the ids of the
// package that the author uploads to the LMS.

/** A small package that stands in for the player download. */
async function playerPackage() {
  const zip = new JSZip();
  zip.file('index.html', '<html></html>');
  zip.file('cfg.json', '{"base":"./"}');
  zip.file('favicon.ico', 'icon');
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function renameLesson(page: Page, from: string, to: string) {
  const tree = page.getByTestId('course-tree');
  await expect(tree.getByText(from, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'lesson options' }).click();
  await page.getByText('Rename Lesson', { exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await field.fill(to);
  await field.press('Enter');
  await expect(tree.getByText(to, { exact: true })).toBeVisible();
}

async function addLesson(page: Page, name: string) {
  await page.getByTestId('create-lesson').click();
  await page.getByTestId('field-auName').fill(name);
  await page.getByTestId('submit-button').click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** Exports the open course, and gives the file with the lessons in it. */
async function exportCourse(page: Page) {
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'File name' }).fill('course.zip');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  const content = await readFile(await download.path());
  const archive = await JSZip.loadAsync(content);
  const read = async (name: string) =>
    (await archive.file(name)?.async('text')) ?? '';
  const manifest = await read('cmi5.xml');
  const [, courseId] = /<course id="([^"]*)"/.exec(manifest) ?? [];
  const lessons = [
    ...manifest.matchAll(
      /<au id="([^"]*)"[^]*?<langstring[^>]*>([^<]*)<\/langstring>/g,
    ),
  ].map(([, id, title]) => [title, id.replace(`${courseId}/`, '')]);
  const { aus } = JSON.parse(await read('UCC_Schema.json'));
  expect(
    aus.map(({ id }: { id: string }) => id.replace(`${courseId}/`, '')),
  ).toEqual(lessons.map(([, id]) => id));
  return { content, lessons };
}

test.beforeEach(async ({ context }) => {
  const body = await playerPackage();
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body, contentType: 'application/zip' }),
  );
});

test('a renamed lesson keeps its id, and a new lesson with the old name gets another one', async ({
  page,
}) => {
  await createFirstCourse(page);
  const before = await exportCourse(page);
  expect(before.lessons).toEqual([['Introduction', 'first/introduction']]);

  await renameLesson(page, 'Introduction', 'Start');
  // The save moves the folder of the lesson, and the new lesson needs that folder.
  await expect(await saveFiles(page)).toBeHidden();
  await addLesson(page, 'Introduction');
  await expect(await saveFiles(page)).toBeHidden();
  await page.reload();
  await chooseProject(page);
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');

  const after = await exportCourse(page);
  expect(after.lessons).toEqual([
    ['Start', 'first/introduction'],
    [
      'Introduction',
      expect.stringMatching(/^first\/introduction_[0-9a-f]{8}$/),
    ],
  ]);

  // A new course that is made from the package starts with ids of its own.
  await startNewCourse(page);
  const dialog = page.getByRole('dialog');
  await page.getByTestId('field-courseName').fill('copy');
  await openAdvancedCourseFields(page);
  await page.getByTestId('field-courseId').fill('https://example.com/copy');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'course.zip',
    mimeType: 'application/zip',
    buffer: after.content,
  });
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(courseDirectory(page)).toHaveAccessibleDescription('copy');

  expect(await readProjectFile(page, 'copy/RC5.yaml')).not.toContain('keptId');
  expect((await exportCourse(page)).lessons).toEqual([
    ['Start', 'copy/start'],
    ['Introduction', 'copy/introduction'],
  ]);
});
