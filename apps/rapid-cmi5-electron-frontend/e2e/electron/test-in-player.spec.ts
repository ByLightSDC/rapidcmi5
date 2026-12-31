import { chooseMoreTool } from '../screens';
import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import {
  test as base,
  expect,
  type ElectronApplication,
} from '@playwright/test';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  createRepo,
  electronTestArgs,
  electronTestEnv,
  selectFirstTreeNodeInDesigner,
} from '../e2e-utils.';
import { openSettingsItem } from '../screens';

const project = 'e2e-player';
const course = 'introduction';
const player = 'apps/cc-cmi5-player';
const serverScript =
  'packages/rapid-cmi5/src/lib/design-tools/course-builder/modals/courses/cmi5PlayerTests/test/playerServer.cjs';

interface Fixtures {
  /** Starts the app of this case, always on the same profile. */
  start: () => Promise<ElectronApplication>;
  /** The page of a real player server, which keeps its lesson in the results. */
  playerPage: string;
}

const test = base.extend<Fixtures>({
  start: async ({ playwright }, use, info) => {
    // A copy of the app stands for an installation that can only be read. It
    // stays inside the repository, where the app finds its packages.
    const args = electronTestArgs();
    const main = args.pop() ?? '';
    const copy = info.outputPath('app');
    cpSync(dirname(main), copy, { recursive: true });
    const installed = join(copy, 'assets', 'cc-cmi5-player-dist');
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(installed, 'cfg.json'), '{"locations":[]}');
    chmodSync(join(installed, 'cfg.json'), 0o444);
    chmodSync(installed, 0o555);

    await use(() =>
      playwright._electron.launch({
        args: [
          `--user-data-dir=${info.outputPath('profile')}`,
          ...args,
          join(copy, 'main.js'),
        ],
        env: electronTestEnv(),
      }),
    );
    // The results can only be removed when the folder can be written to.
    chmodSync(installed, 0o755);
  },
  playerPage: async ({}, use, info) => {
    const checkout = info.outputPath('checkout');
    for (const part of [
      `${player}/webpack.config.js`,
      `${player}/devServer`,
      'packages/common/package.json',
    ])
      cpSync(part, join(checkout, part), { recursive: true });
    const server = fork(resolve(serverScript), {
      cwd: checkout,
      env: {
        ...process.env,
        NODE_PATH: resolve('node_modules'),
        NX_SKIP_NATIVE_FILE_CACHE: 'true',
      },
    });
    const [port] = await once(server, 'message');
    if (typeof port !== 'number') throw new Error(String(port));
    await use(`http://127.0.0.1:${port}/course/blocks/name/au/index.html`);
    const stopped = once(server, 'exit');
    if (server.kill('SIGKILL')) await stopped;
  },
});

test('Test in Player loads the lesson with its course and opens the player once', async ({
  start,
  playerPage,
}) => {
  const app = await start();
  const opened = await app.evaluateHandle(({ shell }) => {
    const addresses: string[] = [];
    shell.openExternal = async (address) => {
      addresses.push(address);
    };
    return addresses;
  });
  const page = await firstEditor(app);
  await page.waitForLoadState();
  await createRepo(page, project, 'main', 'test', 'test@example.com');
  const folder = test
    .info()
    .outputPath('profile', 'RapidCMI5Test', 'localFileSystem', project, course);
  mkdirSync(join(folder, 'Assets'), { recursive: true });
  writeFileSync(join(folder, 'Assets', 'logo.png'), 'logo');

  await selectFirstTreeNodeInDesigner(page);
  await chooseMoreTool(page, 'Test in Player');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Advanced' }).click();
  await dialog.getByLabel('Player address').fill(playerPage);
  await dialog.getByRole('button', { name: 'Launch', exact: true }).click();
  await expect(dialog).toBeHidden();

  expect(await opened.jsonValue()).toEqual([playerPage]);
  const shown = test.info().outputPath('checkout', player, 'src/test');
  const read = (name: string) => readFileSync(join(shown, name), 'utf8');
  expect(read('RC5.yaml')).toBe(readFileSync(join(folder, 'RC5.yaml'), 'utf8'));
  expect(read('Assets/logo.png')).toBe('logo');
  expect(JSON.parse(read('au/config.json')).slides.length).toBeGreaterThan(0);
  await app.close();
});

test('the player configuration of a read-only installation is there after a restart', async ({
  start,
}) => {
  const text = '{\n  "locations": [],\n  "colour": "blue"\n}\n';
  const openConfig = async () => {
    const app = await start();
    const page = await firstEditor(app);
    await page.waitForLoadState();
    await openSettingsItem(page, 'Edit cfg.json');
    return { app, page, field: page.getByRole('textbox', { name: /JSON/ }) };
  };

  const first = await openConfig();
  await expect(first.field).not.toHaveValue(/colour/);
  await first.field.fill(text);
  await first.page.getByRole('button', { name: 'Save' }).click();
  await expect(first.page.getByText('JSON saved')).toBeVisible();
  await first.app.close();

  const second = await openConfig();
  await expect(second.field).toHaveValue(text);
  await second.app.close();
  const installed = 'app/assets/cc-cmi5-player-dist/cfg.json';
  expect(readFileSync(test.info().outputPath(installed), 'utf8')).toBe(
    '{"locations":[]}',
  );
});
