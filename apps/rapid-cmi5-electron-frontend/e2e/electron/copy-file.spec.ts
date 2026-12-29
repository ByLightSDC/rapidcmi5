import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import {
  test as base,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  clickModalButton,
  createRepo,
  electronTestArgs,
  electronTestEnv,
  openSaveModal,
  selectRecentRepo,
  uncheckAutoCommit,
} from '../e2e-utils.';
import { showTool } from '../screens';

const project = 'e2e-copy';

const test = base.extend<{ app: ElectronApplication }>({
  app: async ({ playwright }, runTest, info) => {
    const app = await playwright._electron.launch({
      args: [
        `--user-data-dir=${info.outputPath('profile')}`,
        ...electronTestArgs(),
      ],
      env: electronTestEnv(),
    });
    await runTest(app);
    await app.close();
  },
});

/** Chooses an item in the menu of a file or folder in the tree. */
async function choose(window: Page, name: string, item: string) {
  await window
    .getByRole('tree')
    .getByText(name, { exact: true })
    .click({ button: 'right' });
  await window.getByRole('menuitem', { name: item }).click();
}

/** Makes a project with the files that prepare adds, and shows them in the tree. */
async function openFiles(
  app: ElectronApplication,
  prepare: (folder: string) => void,
) {
  const window = await firstEditor(app);
  await window.waitForLoadState();
  await createRepo(window, project, 'main', 'test', 'test@example.com');

  const profile = test.info().outputPath('profile');
  const folder = join(profile, 'RapidCMI5Test', 'localFileSystem', project);
  prepare(folder);

  // The tree shows the files that are there when the project opens.
  await window.reload();
  await selectRecentRepo(window, project);
  await showTool(window, 'files');
  return { window, folder };
}

test('the tree copies a file, and names a link that it does not copy', async ({
  app,
}) => {
  test.skip(process.platform === 'win32', 'A link needs special rights there.');
  // Every byte value, so that a copy made as text would differ.
  const content = Buffer.from(Array.from({ length: 256 }, (_, byte) => byte));
  const { window, folder } = await openFiles(app, (folder) => {
    const outside = test.info().outputPath('outside.txt');
    mkdirSync(join(folder, 'target'));
    writeFileSync(join(folder, 'target', 'kept.txt'), 'kept');
    writeFileSync(join(folder, 'notes.bin'), content);
    writeFileSync(outside, 'outside');
    symlinkSync(outside, join(folder, 'linked.txt'));
  });

  await choose(window, 'notes.bin', 'Copy');
  await choose(window, 'target', 'Paste');
  const copy = join(folder, 'target', 'notes.bin');
  await expect.poll(() => existsSync(copy)).toBe(true);
  await expect.poll(() => readFileSync(copy)).toEqual(content);

  await choose(window, 'linked.txt', 'Copy');
  await choose(window, 'target', 'Paste');
  await expect(
    window.getByText(
      '"linked.txt" is a link to another place, so it cannot be copied. Nothing was changed.',
    ),
  ).toBeVisible();
  expect(readdirSync(join(folder, 'target')).sort()).toEqual([
    'kept.txt',
    'notes.bin',
  ]);
});

test('the copy of a read only file can be edited and saved', async ({
  app,
}) => {
  test.skip(process.platform === 'win32', 'Windows has no such permissions.');
  const { window, folder } = await openFiles(app, (folder) => {
    mkdirSync(join(folder, 'target'));
    mkdirSync(join(folder, 'other'));
    writeFileSync(join(folder, 'template.md'), 'template');
    chmodSync(join(folder, 'template.md'), 0o444);
  });
  const source = join(folder, 'template.md');
  const copy = join(folder, 'target', 'template.md');

  await choose(window, 'template.md', 'Copy');
  await choose(window, 'target', 'Paste');
  await expect.poll(() => existsSync(copy)).toBe(true);

  // The tree lists folders before files, so the first of the two is the copy.
  const tree = window.getByRole('tree');
  await tree.getByText('target', { exact: true }).click();
  await tree.getByText('template.md', { exact: true }).first().click();
  const line = window.locator('.monaco-editor .view-lines .view-line').first();
  await expect(line).toHaveText('template');
  await line.click();
  await window.keyboard.press('ControlOrMeta+a');
  await window.keyboard.type('draft');
  await window.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => readFileSync(copy, 'utf8')).toBe('draft');

  // Another paste reads the tree and the open file from the disk again.
  await choose(window, 'other', 'Paste');
  await expect
    .poll(() => existsSync(join(folder, 'other', 'template.md')))
    .toBe(true);
  await expect(line).toHaveText('draft');
  expect(readFileSync(copy, 'utf8')).toBe('draft');
  expect(readFileSync(source, 'utf8')).toBe('template');
  expect(statSync(source).mode & 0o777).toBe(0o444);
});

test('the copy of a course gets an id of its own and keeps it in a rename', async ({
  app,
}) => {
  const course = [
    '# This comment stays.',
    'courseTitle: Field',
    'courseId: https://example.com/courses/field',
    'blocks: []',
    '',
  ].join('\n');
  const { window, folder } = await openFiles(app, (folder) => {
    mkdirSync(join(folder, 'field'));
    mkdirSync(join(folder, 'target'));
    writeFileSync(join(folder, 'field', 'RC5.yaml'), course);
    writeFileSync(join(folder, 'target', 'kept.txt'), 'kept');
  });

  await choose(window, 'field', 'Copy');
  await choose(window, 'target', 'Paste');
  const copy = join(folder, 'target', 'field', 'RC5.yaml');
  await expect.poll(() => existsSync(copy)).toBe(true);
  await expect
    .poll(() => readFileSync(copy, 'utf8'))
    .toMatch(
      /^courseId: https:\/\/example\.com\/courses\/field\/[\da-f-]{36}$/m,
    );
  const pasted = readFileSync(copy, 'utf8');
  expect(pasted.replace(/\/[\da-f-]{36}$/m, '')).toBe(course);
  expect(readFileSync(join(folder, 'field', 'RC5.yaml'), 'utf8')).toBe(course);

  // The tree lists the original before the open folder with the copy.
  const tree = window.getByRole('tree');
  await tree.getByText('target', { exact: true }).click();
  await tree
    .getByText('field', { exact: true })
    .last()
    .click({ button: 'right' });
  await window
    .getByRole('menuitem', { name: 'Rename "field"' })
    .getByRole('button')
    .click();
  const field = window.getByRole('menuitem').getByRole('textbox');
  await field.fill('journey');
  await field.press('Enter');
  const renamed = join(folder, 'target', 'journey', 'RC5.yaml');
  await expect.poll(() => existsSync(renamed)).toBe(true);
  expect(readFileSync(renamed, 'utf8')).toBe(pasted);
});

test('the copy of a course is listed at once and saved in its own folder', async ({
  app,
}) => {
  const course = (folder: string) =>
    [
      '# This comment stays.',
      'courseTitle: Field',
      'courseId: https://example.com/courses/field',
      "courseDescription: ''",
      'rc5Version: 0.0.1',
      'blocks:',
      '  - blockName: North',
      '    aus:',
      '      - auName: Map',
      `        dirPath: ${folder}/map`,
      '        slides:',
      '          - slideTitle: Start',
      `            filepath: ${folder}/map/start.md`,
      '',
    ].join('\n');
  const { window, folder } = await openFiles(app, (folder) => {
    mkdirSync(join(folder, 'field', 'map'), { recursive: true });
    mkdirSync(join(folder, 'target'));
    writeFileSync(join(folder, 'field', 'RC5.yaml'), course('field'));
    writeFileSync(join(folder, 'field', 'map', 'start.md'), 'Old text');
    writeFileSync(join(folder, 'target', 'kept.txt'), 'kept');
  });

  await choose(window, 'field', 'Copy');
  await choose(window, 'target', 'Paste');
  await showTool(window, 'design');
  const directory = window.getByRole('combobox', { name: 'Course Directory' });
  await directory.click();
  await window
    .getByRole('option', { name: 'target/field', exact: true })
    .click();
  await expect(directory).toHaveValue('target/field');
  const read = (path: string) => readFileSync(join(folder, path), 'utf8');
  const pasted = read('target/field/RC5.yaml');
  expect(pasted.replace(/\/[\da-f-]{36}$/m, '')).toBe(course('target/field'));

  const editor = window.getByRole('textbox', { name: 'editable markdown' });
  await expect(editor).toContainText('Old text');
  await editor.click();
  await window.keyboard.press('ControlOrMeta+End');
  await window.keyboard.type(' and new text');
  await openSaveModal(window);
  await uncheckAutoCommit(window);
  await clickModalButton(window, 'Save');

  await expect
    .poll(() => read('target/field/map/start.md'))
    .toContain('and new text');
  expect(read('field/map/start.md')).toBe('Old text');
  expect(read('field/RC5.yaml')).toBe(course('field'));
});

test('the course list stays when a folder cannot be read after a paste', async ({
  app,
}) => {
  test.skip(process.platform === 'win32', 'Windows has no such permissions.');
  const course = [
    'courseTitle: Field',
    'courseId: https://example.com/courses/field',
    "courseDescription: ''",
    'rc5Version: 0.0.1',
    'blocks: []',
    '',
  ].join('\n');
  const { window, folder } = await openFiles(app, (folder) => {
    for (const name of ['closed', 'field', 'target'])
      mkdirSync(join(folder, name));
    writeFileSync(join(folder, 'closed', 'RC5.yaml'), course);
    writeFileSync(join(folder, 'field', 'RC5.yaml'), course);
    writeFileSync(join(folder, 'target', 'kept.txt'), 'kept');
  });
  const closed = join(folder, 'closed');
  const directory = window.getByRole('combobox', { name: 'Course Directory' });
  const option = (name: string) =>
    window.getByRole('option', { name, exact: true });

  chmodSync(closed, 0o000);
  try {
    await choose(window, 'field', 'Copy');
    await choose(window, 'target', 'Paste');
    await expect(
      window.getByText(
        'Pasting "field" into "target" did not finish. Check the files in the project.',
      ),
    ).toBeVisible();
    expect(existsSync(join(folder, 'target', 'field', 'RC5.yaml'))).toBe(true);
    await showTool(window, 'design');
    await directory.click();
    await expect(option('closed')).toBeVisible();
    await expect(option('field')).toBeVisible();
  } finally {
    chmodSync(closed, 0o755);
  }
});
