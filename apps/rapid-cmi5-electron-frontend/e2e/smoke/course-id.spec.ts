import {
  openCourseList,
  courseInFolder,
  exportCourseFromHeader,
  openTutorial,
  showTool,
} from '../screens';
import { expect, Page, test } from './support/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import {
  courseDirectory,
  createFirstCourse,
  launchEmptyProject,
  openProject,
  readProjectFile,
  saveFiles,
  submitCourse,
} from './support/project';

const oldId = 'https://example.com/courses/field';
const oldCourse = `courseTitle: Field
courseId: ${oldId}
courseDescription: ''
rc5Version: 0.0.1
blocks:
  - blockName: North
    aus:
      - auName: Map
        dirPath: field/map
        slides:
          - slideTitle: Start
            filepath: field/map/start.md
`;

const editor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });

/** Puts files in the project folder, as an old release has left them. */
async function writeFiles(page: Page, files: Record<string, string>) {
  await page.evaluate(async (entries) => {
    for (const [path, text] of entries) {
      const folders = ['local-project', ...path.split('/')];
      const name = folders.pop();
      if (!name) throw new Error('Missing file name.');
      let folder = await navigator.storage.getDirectory();
      for (const part of folders) {
        folder = await folder.getDirectoryHandle(part, { create: true });
      }
      const file = await folder.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(text);
      await writer.close();
    }
  }, Object.entries(files));
}

/** Exports the open course and returns every id in its two id files. */
async function exportIds(page: Page) {
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'File name' }).fill('course.zip');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  await expect(dialog).toBeHidden();
  const archive = await JSZip.loadAsync(await readFile(await download.path()));
  const read = async (name: string) =>
    (await archive.file(name)?.async('string')) ?? '';
  const schema = JSON.parse(await read('UCC_Schema.json'));
  return {
    manifest: [
      ...(await read('cmi5.xml')).matchAll(
        /<(?:course|block|au) id="([^"]*)"/g,
      ),
    ].map(([, id]) => id),
    schema: [schema.id, ...schema.aus.map(({ id }: { id: string }) => id)],
  };
}

async function typeAndSave(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(text);
  await expect(await saveFiles(page)).toBeHidden({ timeout: 30_000 });
}

test.beforeEach(async ({ context }) => {
  const player = new JSZip();
  player.file('index.html', '<html></html>');
  player.file('cfg.json', '{}');
  player.file('favicon.ico', 'icon');
  const body = await player.generateAsync({ type: 'nodebuffer' });
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body, contentType: 'application/zip' }),
  );
});

test('an old course without a UUID has the same ids after a save', async ({
  page,
}) => {
  await launchEmptyProject(page);
  await writeFiles(page, {
    'field/RC5.yaml': oldCourse,
    'field/map/start.md': '# Start\n\nOld text',
  });
  await openProject(page);
  await expect(editor(page)).toContainText('Old text');
  const before = await exportIds(page);
  expect(before).toEqual({
    manifest: [oldId, `${oldId}/north`, `${oldId}/north/map`],
    schema: [oldId, `${oldId}/north/map`],
  });

  await typeAndSave(page, ' and new text');

  expect(await readProjectFile(page, 'field/map/start.md')).toContain(
    'and new text',
  );
  expect(await exportIds(page)).toEqual(before);
});

test('a created course keeps the id with a UUID that it started with', async ({
  page,
}) => {
  await createFirstCourse(page);
  const before = await exportIds(page);
  expect(before.schema[0]).toMatch(
    /^https:\/\/example\.com\/first\/[\da-f-]{36}$/,
  );

  await typeAndSave(page, 'new text');

  expect(await exportIds(page)).toEqual(before);
});

test('the tutorial keeps the id with a UUID that it started with', async ({
  page,
}) => {
  await page.goto('/');
  await openTutorial(page);
  await expect(editor(page)).toBeVisible({ timeout: 30_000 });
  const before = await exportIds(page);
  expect(before.schema[0]).toMatch(
    /^https:\/\/example\.com\/getting-started\/[\da-f-]{36}$/,
  );

  await typeAndSave(page, 'new text');

  expect(await exportIds(page)).toEqual(before);
});

test('a course without an id is exported after its first save', async ({
  page,
}) => {
  await launchEmptyProject(page);
  await writeFiles(page, {
    'field/RC5.yaml': oldCourse.replace(/courseId: .*\n/, ''),
    'field/map/start.md': '# Start',
  });
  await openProject(page);
  await expect(editor(page)).toContainText('Start');
  const before = await readProjectFile(page, 'field/RC5.yaml');

  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'File name' }).fill('course.zip');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(
    dialog.getByText(
      'Save the course first. It has no id yet, and the first save gives it one.',
    ),
  ).toBeVisible();
  expect(await readProjectFile(page, 'field/RC5.yaml')).toBe(before);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  await expect(await saveFiles(page)).toBeHidden({ timeout: 30_000 });

  const { manifest, schema } = await exportIds(page);
  expect(schema[0]).toMatch(/^\/[\da-f-]{36}$/);
  expect(manifest).toEqual([
    schema[0],
    `${schema[0]}/north`,
    `${schema[0]}/north/map`,
  ]);
});

/** Copies a folder into another one in the file tree. */
async function pasteFolder(page: Page, name: string, folder: string) {
  await showTool(page, 'files');
  const item = (text: string) =>
    page.getByRole('tree').getByText(text, { exact: true });
  await item(name).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await item(folder).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Paste' }).click();
  await item(folder).click();
  await expect(item(name)).toHaveCount(2);
}

async function openCourse(page: Page, folder: string) {
  await showTool(page, 'design');
  await openCourseList(page);
  await courseInFolder(page, folder).click();
  await expect(courseDirectory(page)).toHaveAccessibleDescription(folder);
}

test('a pasted course is listed at once, and is saved with an id of its own', async ({
  page,
}) => {
  await launchEmptyProject(page);
  await writeFiles(page, {
    'field/RC5.yaml': oldCourse,
    'field/map/start.md': '# Start\n\nOld text',
    'copies/notes.txt': 'notes',
  });
  await openProject(page);
  await expect(editor(page)).toContainText('Old text');
  const original = await exportIds(page);

  await pasteFolder(page, 'field', 'copies');
  await openCourse(page, 'copies/field');

  const pasted = await exportIds(page);
  const [id] = pasted.schema;
  expect(id).toMatch(/^https:\/\/example\.com\/courses\/field\/[\da-f-]{36}$/);
  expect(pasted).toEqual({
    manifest: [id, `${id}/north`, `${id}/north/map`],
    schema: [id, `${id}/north/map`],
  });
  expect(await readProjectFile(page, 'copies/field/RC5.yaml')).toBe(
    oldCourse.replace(oldId, id).replaceAll(': field/', ': copies/field/'),
  );

  await typeAndSave(page, ' and new text');

  expect(await readProjectFile(page, 'copies/field/map/start.md')).toContain(
    'and new text',
  );
  expect(await readProjectFile(page, 'field/map/start.md')).toBe(
    '# Start\n\nOld text',
  );
  expect(await exportIds(page)).toEqual(pasted);
  expect(await readProjectFile(page, 'field/RC5.yaml')).toBe(oldCourse);
  await openCourse(page, 'field');
  await expect(editor(page)).not.toContainText('and new text');
  expect(await exportIds(page)).toEqual(original);
});

test('a course pasted in browser storage is listed at once, and is saved with an id of its own', async ({
  page,
}) => {
  await page.goto('/');
  await openTutorial(page);
  await expect(editor(page)).toBeVisible({ timeout: 30_000 });
  await submitCourse(page, 'Second', 'second');
  await expect(courseDirectory(page)).toHaveAccessibleDescription('second');
  const original = await exportIds(page);

  await pasteFolder(page, 'second', 'sandbox');
  await openCourse(page, 'sandbox/second');

  const pasted = await exportIds(page);
  expect(pasted.schema[0]).toMatch(
    /^https:\/\/example\.com\/second\/[\da-f-]{36}$/,
  );
  expect(pasted.schema[0]).not.toBe(original.schema[0]);

  await typeAndSave(page, 'new text');

  expect(await exportIds(page)).toEqual(pasted);
  await openCourse(page, 'second');
  await expect(editor(page)).not.toContainText('new text');
  expect(await exportIds(page)).toEqual(original);

  await page.goto('/');
  await openTutorial(page);
  await openCourse(page, 'sandbox/second');
  await expect(editor(page)).toContainText('new text');
});

test('the author is told that a pasted course file could not be read', async ({
  page,
}) => {
  await launchEmptyProject(page);
  await writeFiles(page, {
    'broken/RC5.yaml': 'blocks: [',
    'copies/notes.txt': 'notes',
  });
  await openProject(page);
  await pasteFolder(page, 'broken', 'copies');

  await expect(
    page.getByText('course id in "copies/broken/RC5.yaml". This course keeps'),
  ).toBeVisible();
  await expect(
    page.getByText(
      'The slides in "copies/broken/RC5.yaml" still name the folder of the original',
    ),
  ).toBeVisible();
  expect(await readProjectFile(page, 'copies/broken/RC5.yaml')).toBe(
    'blocks: [',
  );
});

test('each course in a pasted folder is listed and saved on its own', async ({
  page,
}) => {
  const course = (folder: string) =>
    oldCourse.replaceAll(': field/', `: ${folder}/`);
  await launchEmptyProject(page);
  await writeFiles(page, {
    'all/one/RC5.yaml': course('all/one'),
    'all/one/map/start.md': 'Text one',
    'all/one/inner/RC5.yaml': course('all/one/inner'),
    'all/one/inner/map/start.md': 'Text inner',
    'copies/notes.txt': 'notes',
  });
  await openProject(page);

  await pasteFolder(page, 'all', 'copies');
  await openCourse(page, 'copies/all/one/inner');
  await expect(editor(page)).toContainText('Text inner');
  await typeAndSave(page, ' and new text');

  expect(
    await readProjectFile(page, 'copies/all/one/inner/map/start.md'),
  ).toContain('and new text');
  for (const [file, text] of [
    ['copies/all/one', 'Text one'],
    ['all/one', 'Text one'],
    ['all/one/inner', 'Text inner'],
  ])
    expect(await readProjectFile(page, `${file}/map/start.md`)).toBe(text);
  await openCourse(page, 'copies/all/one');
  await expect(editor(page)).toContainText('Text one');
});
