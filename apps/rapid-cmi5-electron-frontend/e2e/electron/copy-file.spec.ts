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
  createRepo,
  electronTestArgs,
  electronTestEnv,
  selectRecentRepo,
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

/**
 * Loads the code editor from the installed package, because the Files view
 * waits for it and the page would otherwise fetch it from the network.
 */
async function loadCodeEditor(window: Page) {
  await window.route('**/vs/**', (route) =>
    route.fulfill({
      path: join(
        'node_modules/monaco-editor/min/vs',
        new URL(route.request().url()).pathname.split('/vs/')[1],
      ),
    }),
  );
  await window.addScriptTag({ url: '/vs/loader.js' });
  await window.addScriptTag({
    content: `
    require.config({ paths: { vs: '/vs' } });
    require(['vs/editor/editor.main'], () => {
      document.documentElement.dataset.codeEditor = 'ready';
    });
  `,
  });
  await expect(window.locator('html')).toHaveAttribute(
    'data-code-editor',
    'ready',
  );
}

/** Makes a project with the files that prepare adds, and shows them in the tree. */
async function openFiles(
  app: ElectronApplication,
  prepare: (folder: string) => void,
) {
  const window = await app.firstWindow();
  await window.waitForLoadState();
  await createRepo(window, project, 'main', 'test', 'test@example.com');

  const profile = test.info().outputPath('profile');
  const folder = join(profile, 'RapidCMI5Test', 'localFileSystem', project);
  prepare(folder);

  // The tree shows the files that are there when the project opens.
  await window.reload();
  await loadCodeEditor(window);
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
