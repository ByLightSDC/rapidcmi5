import {
  test as base,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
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

test('the tree copies a file, and names a link that it does not copy', async ({
  app,
}) => {
  test.skip(process.platform === 'win32', 'A link needs special rights there.');
  const window = await app.firstWindow();
  await window.waitForLoadState();
  await createRepo(window, project, 'main', 'test', 'test@example.com');

  const profile = test.info().outputPath('profile');
  const folder = join(profile, 'RapidCMI5Test', 'localFileSystem', project);
  const outside = test.info().outputPath('outside.txt');
  // Every byte value, so that a copy made as text would differ.
  const content = Buffer.from(Array.from({ length: 256 }, (_, byte) => byte));
  mkdirSync(join(folder, 'target'));
  writeFileSync(join(folder, 'target', 'kept.txt'), 'kept');
  writeFileSync(join(folder, 'notes.bin'), content);
  writeFileSync(outside, 'outside');
  symlinkSync(outside, join(folder, 'linked.txt'));

  // The Files view waits for the code editor, which must not need the network.
  await window.route('**/vs/**', (route) =>
    route.fulfill({
      path: join(
        'node_modules/monaco-editor/min/vs',
        new URL(route.request().url()).pathname.split('/vs/')[1],
      ),
    }),
  );
  // The tree shows the files that are there when the project opens.
  await window.reload();
  await selectRecentRepo(window, project);
  await showTool(window, 'files');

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
