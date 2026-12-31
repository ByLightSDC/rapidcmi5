import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import JSZip from 'jszip';
import {
  backToEditor,
  chooseMoreTool,
  lessonPreview,
  openSettingsSection,
  previewButton,
  exportCourseFromHeader,
} from '../screens';
import { richText, slidePath, writeFiles } from './support/slides';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
  saveFiles,
} from './support/project';
import { block, openBlock } from './support/quiz';
import { expect, Page, test } from './support/test';

const fileName = (page: Page) =>
  page.getByRole('textbox', { name: 'File name' });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });

async function openAppearance(page: Page) {
  await page.getByRole('button', { name: /Player appearance/ }).click();
  await expect(
    settings(page).getByRole('group', { name: 'Content Width' }),
  ).toBeVisible();
}

function choice(page: Page, group: string, name: string) {
  return settings(page)
    .getByRole('group', { name: group })
    .getByRole('button', { name, exact: true });
}

test('Export and Settings keep the Markdown editor open with its text', async ({
  page,
}) => {
  await createFirstCourse(page);
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await expect(source).toBeVisible();
  await exportCourseFromHeader(page);
  await fileName(page).fill('Tides');
  await openAppearance(page);
  await settings(page).getByRole('button', { name: 'Course details' }).click();
  await expect(
    settings(page).getByRole('button', { name: 'Rename course' }),
  ).toHaveCount(0);
  await settings(page).getByRole('button', { name: 'Back to export' }).click();
  await expect(fileName(page)).toHaveValue('Tides');
  await page.getByRole('button', { name: 'Cancel' }).click();
  const markdown = 'A **quiet** shore';
  await source.fill(markdown);
  const dialog = await openSettingsSection(page, 'Player appearance');
  await choice(page, 'Content Width', 'S').click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(source).toHaveText(markdown);
  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, slidePath(1))).toContain(markdown);
  expect(await readProjectFile(page, 'first/RC5.yaml')).toContain(
    'contentWidth: small',
  );
});

test('a course without slides still has player appearance', async ({
  page,
}) => {
  await createFirstCourse(page);
  await writeFiles(page, {
    'first/RC5.yaml':
      'courseTitle: First\ncourseId: https://example.com/first\nblocks: []\n',
  });
  await openProject(page);
  await expect(page.getByText(/There is no slide to edit/)).toBeVisible();
  await openSettingsSection(page, 'Player appearance');
  await expect(choice(page, 'Content Width', 'S')).toBeEnabled();
});

test('Export saves appearance before building and retries a failed write with the same name', async ({
  page,
  context,
}) => {
  const player = new JSZip();
  player.file('index.html', '<html></html>');
  player.file('cfg.json', '{}');
  player.file('favicon.ico', 'icon');
  const body = await player.generateAsync({ type: 'nodebuffer' });
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body, contentType: 'application/zip' }),
  );
  await createFirstCourse(page);
  await richText(page).press('Control+End');
  await page.keyboard.type('Clouds above the shore');
  await exportCourseFromHeader(page);
  await fileName(page).fill('Tides');
  expect(await readProjectFile(page, slidePath(1))).toContain(
    'Clouds above the shore',
  );
  await openAppearance(page);
  await choice(page, 'Content Width', 'S').click();
  await choice(page, 'Block Padding', 'M').click();
  await choice(page, 'Text Alignment', 'Right').click();
  await choice(page, 'Activity Alignment', 'Left').click();
  await settings(page).getByRole('button', { name: 'Back to export' }).click();
  await expect(fileName(page)).toHaveValue('Tides');
  const before = await readProjectFile(page, 'first/RC5.yaml');
  await page.evaluate(() => {
    const create = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (options) {
      if (this.name !== 'RC5.yaml') return create.call(this, options);
      FileSystemFileHandle.prototype.createWritable = create;
      throw new Error('The disk is full.');
    };
  });
  const submit = page.getByRole('button', { name: 'Save and export' });
  await submit.click();
  await expect(
    page.getByRole('dialog').getByText(/disk is full/),
  ).toBeVisible();
  await expect(fileName(page)).toHaveValue('Tides');
  expect(await readProjectFile(page, 'first/RC5.yaml')).toEqual(before);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    submit.click(),
  ]);
  expect(download.suggestedFilename()).toBe('Tides.zip');
  const archive = await JSZip.loadAsync(await readFile(await download.path()));
  const saved = await readProjectFile(page, 'first/RC5.yaml');
  const exported = await archive
    .file('compiled_course/blocks/first/RC5.yaml')
    ?.async('text');
  expect(exported).toBe(saved);
  expect(load(exported ?? '')).toMatchObject({
    courseTheme: {
      contentWidth: 'small',
      blockPadding: 'medium',
      defaultAlignment: 'right',
      defaultActivityAlignment: 'left',
    },
  });
  expect(
    await archive.file('compiled_course/blocks/' + slidePath(1))?.async('text'),
  ).toContain('Clouds above the shore');
});

test('Cancel leaves appearance for Save and Preview shows it before', async ({
  page,
}) => {
  await createFirstCourse(page);
  await exportCourseFromHeader(page);
  const before = await readProjectFile(page, 'first/RC5.yaml');
  await fileName(page).fill('Tides');
  await openAppearance(page);
  await choice(page, 'Text Alignment', 'Right').click();
  await page.keyboard.press('Escape');
  await expect(fileName(page)).toHaveValue('Tides');
  await page.getByRole('button', { name: /Lab connections/ }).click();
  await settings(page).getByRole('button', { name: 'Close settings' }).click();
  await expect(fileName(page)).toHaveValue('Tides');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await previewButton(page).click();
  // The only slide has nothing to do, so it completes the lesson at once.
  await page.getByRole('button', { name: 'Keep reviewing' }).click();
  await expect(
    lessonPreview(page).getByRole('main').getByRole('heading').first(),
  ).toHaveCSS('text-align', 'end');
  await backToEditor(page).click();
  expect(await readProjectFile(page, 'first/RC5.yaml')).toEqual(before);
  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, 'first/RC5.yaml')).toContain(
    'defaultAlignment: right',
  );
});

test('pending device settings leave the course and typed slide alone', async ({
  page,
}) => {
  await createFirstCourse(page);
  await richText(page).press('Control+End');
  await page.keyboard.type('Quiet waves');
  const dialog = await openSettingsSection(page, 'Developer tools');
  await dialog.getByRole('switch', { name: 'Developer tools' }).click();
  await dialog.getByRole('button', { name: 'Player appearance' }).click();
  await expect(choice(page, 'Content Width', 'S')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await openSettingsSection(page, 'Player appearance');
  await choice(page, 'Content Width', 'S').click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(richText(page)).toContainText('Quiet waves');
  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, slidePath(1))).toContain('Quiet waves');
  expect(await readProjectFile(page, 'first/RC5.yaml')).toContain(
    'contentWidth: small',
  );
});

test('Export closes when Settings opens a lab on its slide', async ({
  page,
}) => {
  await openBlock(page, block('scenario', { name: 'Lake', uuid: 'lake' }));
  await exportCourseFromHeader(page);
  await page.getByRole('button', { name: /Lab connections/ }).click();
  await settings(page).getByRole('button', { name: 'Edit on slide' }).click();
  await expect(page.getByText('Export course', { exact: true })).toBeHidden({
    timeout: 3000,
  });
  await expect(settings(page)).toBeHidden();
});

test('the author can keep an edited export name or drop it to enter the editor', async ({
  page,
}) => {
  await openBlock(page, block('scenario', { name: 'Lake', uuid: 'lake' }));
  await exportCourseFromHeader(page);
  await fileName(page).fill('Tides');
  await page.getByRole('button', { name: /Lab connections/ }).click();
  await settings(page).getByRole('button', { name: 'Edit on slide' }).click();
  await page
    .getByRole('button', { name: 'Keep editing' })
    .click({ timeout: 5000 });
  await expect(fileName(page)).toHaveValue('Tides');
  await page.getByRole('button', { name: /Lab connections/ }).click();
  await settings(page).getByRole('button', { name: 'Edit on slide' }).click();
  await page.getByRole('button', { name: 'Drop changes' }).click();
  await expect(page.getByText('Export course', { exact: true })).toBeHidden();
  await expect(settings(page)).toBeHidden();
});

test('renaming in Settings updates the Export title and suggested name', async ({
  page,
}) => {
  await createFirstCourse(page);
  await exportCourseFromHeader(page);
  await openAppearance(page);
  await choice(page, 'Content Width', 'S').click();
  await settings(page).getByText('Course details', { exact: true }).click();
  await settings(page).getByRole('button', { name: 'Rename course' }).click();
  await page.getByTestId('renamer').getByRole('textbox').fill('Tides');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(
    settings(page).getByText('Tides', { exact: true }),
  ).toBeVisible();
  await settings(page).getByRole('button', { name: 'Back to export' }).click();
  await expect(fileName(page)).toHaveValue('tides');
  expect(await readProjectFile(page, 'tides/RC5.yaml')).toContain(
    'contentWidth: small',
  );
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Export', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('dialog').getByText('Tides', { exact: true }),
  ).toHaveCount(1, { timeout: 3000 });
});

test('Export distinguishes section titles from check details', async ({
  page,
}) => {
  await createFirstCourse(page);
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  const size = (text: string) =>
    dialog
      .getByText(text, { exact: true })
      .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  const details = await size('Change what learners see.');
  for (const title of ['Student cmi5 package', 'Lessons in this file']) {
    expect(await size(title)).toBeGreaterThan(details);
  }
});

test('Export keeps its dialog width on wide screens and fits a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1821, height: 1311 });
  await createFirstCourse(page);
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect.poll(async () => (await dialog.boundingBox())?.width).toBe(850);
  const field = await fileName(page).boundingBox();
  const checks = dialog.getByRole('button', { name: /View checks/ });
  await expect(checks).toBeVisible();
  const row = await checks.boundingBox();
  if (!field || !row) throw new Error('The export controls must be visible.');
  expect(row.y - field.y - field.height).toBeLessThan(field.height);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(async () =>
      dialog.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.getBoundingClientRect().right <= window.innerWidth,
      ),
    )
    .toBe(true);
});
