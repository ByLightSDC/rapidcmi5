import { expect, Page, test } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { openTutorial } from '../screens';
import {
  launchProject,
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
  await page.getByRole('button', { name: 'publish course' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Zip Name' }).fill('course.zip');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download', exact: true }).click(),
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
  await launchProject(page);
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
  await launchProject(page);
  await submitCourse(page, 'First', 'first');
  await expect(editor(page)).toBeVisible();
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
  expect(before.schema[0]).toMatch(/^https:\/\/sandbox\/[\da-f-]{36}$/);

  await typeAndSave(page, 'new text');

  expect(await exportIds(page)).toEqual(before);
});

test('a course without an id is exported after its first save', async ({
  page,
}) => {
  await launchProject(page);
  await writeFiles(page, {
    'field/RC5.yaml': oldCourse.replace(/courseId: .*\n/, ''),
    'field/map/start.md': '# Start',
  });
  await openProject(page);
  await expect(editor(page)).toContainText('Start');
  const before = await readProjectFile(page, 'field/RC5.yaml');

  await page.getByRole('button', { name: 'publish course' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Zip Name' }).fill('course.zip');
  await dialog.getByRole('button', { name: 'Download', exact: true }).click();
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
