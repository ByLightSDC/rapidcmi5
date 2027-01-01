import { writeFiles } from './support/slides';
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
  openProject,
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
  const rules = [...manifest.matchAll(/moveOn="([^"]*)"/g)].map(
    ([, rule]) => rule,
  );
  return { content, lessons, rules };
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

function lessonRuleDialog(page: Page) {
  const open = async () => {
    await page.getByRole('button', { name: 'lesson options' }).click();
    await page.getByRole('menuitem', { name: 'Move On Criteria' }).click();
  };
  const dialog = page.getByRole('dialog');
  const rule = dialog.getByRole('combobox', { name: 'Move On Criteria' });
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(await saveFiles(page)).toBeHidden();
  };
  return { dialog, rule, open, save };
}

test('Move On Criteria shows the rule of a new lesson and changes it only when asked', async ({
  page,
}) => {
  await createFirstCourse(page);
  const { dialog, rule, open, save } = lessonRuleDialog(page);
  await open();
  await expect(rule).toHaveText('Completed or passed');
  await dialog.getByRole('spinbutton').fill('5');
  await save();
  const file = await readProjectFile(page, 'first/RC5.yaml');
  expect(file).toContain('slideDwellSeconds: 5');
  expect(file).not.toContain('moveOnCriteria');
  expect((await exportCourse(page)).rules).toEqual(['CompletedOrPassed']);

  await open();
  await rule.click();
  await page.getByRole('option', { name: 'Completed and passed' }).click();
  await save();
  expect((await exportCourse(page)).rules).toEqual(['CompletedAndPassed']);
});

test('a legacy lesson rule survives a time change and can be reset to the default', async ({
  page,
}) => {
  await createFirstCourse(page);
  const path = 'first/RC5.yaml';
  const original = await readProjectFile(page, path);
  const { dialog, rule, open, save } = lessonRuleDialog(page);
  const load = async (fields: string) => {
    await writeFiles(page, {
      [path]: (original ?? '').replace(
        '        slides:',
        `        ${fields}\n        slides:`,
      ),
    });
    await openProject(page);
    await open();
  };
  await load('moveOn: CompletedAndPassed');
  await expect(rule).toHaveText('Completed and passed');
  await dialog.getByRole('spinbutton').fill('5');
  await save();
  const timed = await readProjectFile(page, path);
  expect(timed).toContain('slideDwellSeconds: 5');
  expect(timed).toContain('moveOn: CompletedAndPassed');
  expect(timed).not.toContain('moveOnCriteria');
  expect((await exportCourse(page)).rules).toEqual(['CompletedAndPassed']);
  await open();
  await rule.click();
  await page.getByRole('option', { name: 'Completed or passed' }).click();
  await save();
  expect(await readProjectFile(page, path)).not.toContain('moveOn');
  expect((await exportCourse(page)).rules).toEqual(['CompletedOrPassed']);

  await load('moveOn: CustomRule');
  await expect(rule).toHaveText('CustomRule');
  await dialog.getByRole('spinbutton').fill('6');
  await save();
  expect(await readProjectFile(page, path)).toContain('moveOn: CustomRule');
  expect((await exportCourse(page)).rules).toEqual(['CustomRule']);

  await load('moveOn: Completed\n        moveOnCriteria: passed');
  await expect(rule).toHaveText('Passed');
  await dialog.getByRole('spinbutton').fill('7');
  await save();
  const both = await readProjectFile(page, path);
  expect(both).toContain('moveOn: Completed');
  expect(both).toContain('moveOnCriteria: passed');
  expect((await exportCourse(page)).rules).toEqual(['Passed']);
  await open();
  await rule.click();
  await page.getByRole('option', { name: 'Passed', exact: true }).click();
  await save();
  expect(await readProjectFile(page, path)).not.toContain('moveOn:');
  expect((await exportCourse(page)).rules).toEqual(['Passed']);
});
