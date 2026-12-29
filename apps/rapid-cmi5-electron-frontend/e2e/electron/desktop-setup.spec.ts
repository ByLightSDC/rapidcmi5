import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import {
  ElectronApplication,
  expect,
  Page,
  test as base,
} from '@playwright/test';
import { electronTestArgs, electronTestEnv } from '../e2e-utils.';
import { newProjectButton, openSettingsItem } from '../screens';

// What Settings sets up on this computer: the certificates that the app trusts
// and the configuration of the player. The certificates and their servers are
// made for the run, and the profile of the app is its own.

const test = base.extend<{ app: ElectronApplication; page: Page }>({
  app: async ({ playwright }, use) => {
    const app = await playwright._electron.launch({
      args: [
        `--user-data-dir=${test.info().outputPath('profile')}`,
        ...electronTestArgs(),
      ],
      env: electronTestEnv(),
    });
    await use(app);
    await app.close();
  },
  page: async ({ app }, use) => {
    const page = await firstEditor(app);
    await expect(newProjectButton(page)).toBeVisible({
      timeout: 60_000,
    });
    await use(page);
  },
});

/** Makes an authority and starts a server with a certificate of it. */
async function startServer(name: string) {
  const file = (ending: string) => test.info().outputPath(name + ending);
  const make = (subject: string, target: string, ...more: string[]) => {
    execFileSync(
      'openssl',
      [
        ...['req', '-x509', '-newkey', 'ec', '-nodes', '-days', '30'],
        ...['-pkeyopt', 'ec_paramgen_curve:prime256v1', '-subj', subject],
        ...['-keyout', file(`${target}.private`)],
        ...['-out', file(`${target}.crt`), ...more],
      ],
      { stdio: 'pipe' },
    );
    return {
      cert: fs.readFileSync(file(`${target}.crt`)),
      key: fs.readFileSync(file(`${target}.private`)),
    };
  };
  const authority = make(`/CN=${name} authority`, '');
  const server = https.createServer(
    make(
      '/CN=localhost',
      '-server',
      ...['-CA', file('.crt'), '-CAkey', file('.private')],
      ...['-addext', 'subjectAltName=DNS:localhost'],
      ...['-addext', 'basicConstraints=critical,CA:FALSE'],
    ),
    // Each request needs a new connection, as the first one after a change does.
    (_request, response) =>
      response.setHeader('connection', 'close').end('reached'),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    ...authority,
    file: file('.crt'),
    address: `https://localhost:${(server.address() as AddressInfo).port}/`,
    close: () => server.close(),
  };
}

test('a certificate is shown, added and removed, and counts at once', async ({
  app,
  page,
}) => {
  const one = await startServer('one');
  const two = await startServer('two');
  /** Whether the app reaches each server, in the way Git asks its server. */
  const reached = () =>
    app.evaluate(
      (_electron, addresses) =>
        Promise.all(
          addresses.map((address) =>
            fetch(address).then(
              () => true,
              () => false,
            ),
          ),
        ),
      [one.address, two.address],
    );
  const stored = () =>
    fs.readdirSync(
      path.join(test.info().outputPath('profile'), 'custom-certs'),
    );

  await openSettingsItem(page, 'TLS Certificates');
  const dialog = page.getByRole('dialog');
  const file = dialog.locator('input[type="file"]');
  const check = dialog.getByRole('region', { name: 'Trust this certificate?' });

  for (const { name, text, reason } of [
    { name: 'notes.txt', text: one.cert, reason: 'Choose a .pem, .crt or' },
    { name: 'notes.pem', text: 'Only notes', reason: 'holds no certificate' },
    {
      name: 'both.pem',
      text: Buffer.concat([one.cert, one.key]),
      reason: 'also holds a private key',
    },
  ]) {
    await file.setInputFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(text),
    });
    await expect(dialog.getByRole('alert')).toContainText(reason);
    await expect(check).toBeHidden();
  }

  await file.setInputFiles(one.file);
  await expect(check).toContainText('CN=one authority');
  await expect(check).toContainText(/([\dA-F]{2}:){31}[\dA-F]{2}/);
  await expect(dialog.getByRole('alert')).toBeHidden();
  await check.getByRole('button', { name: 'Cancel' }).click();
  await expect(check).toBeHidden();
  expect(stored()).toEqual([]);
  expect(await reached()).toEqual([false, false]);

  const rows = dialog.getByRole('listitem');
  for (const { file: chosen } of [one, two]) {
    await file.setInputFiles(chosen);
    await check.getByRole('button', { name: 'Add certificate' }).click();
    await expect(check).toBeHidden();
    // Only a real browser refuses the focus to a button that is still disabled.
    await expect(
      dialog.getByRole('button', { name: 'Upload Certificate' }),
    ).toBeFocused();
  }
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('CN=one authority');
  expect(await reached()).toEqual([true, true]);

  await dialog.getByRole('button', { name: 'Delete one.crt' }).click();
  await expect(rows).toHaveCount(1);
  expect(await reached()).toEqual([false, true]);
  await dialog.getByRole('button', { name: 'Delete two.crt' }).click();
  await expect(rows).toHaveCount(0);
  expect(await reached()).toEqual([false, false]);
  expect(stored()).toEqual([]);
  one.close();
  two.close();
});

test('cfg.json names a mistake, and keeps the text that was not written', async ({
  app,
  page,
}) => {
  const config = (address: string) =>
    JSON.stringify(
      {
        locations: [
          { name: 'default', url: '*', config: { DEVOPS_API_URL: address } },
        ],
        // The file that comes with the app is longer than the window too.
        more: Array.from({ length: 200 }, (_, index) => index),
      },
      null,
      2,
    );
  // The file belongs to the build that every run shares, so it is not touched.
  const file = await app.evaluateHandle(({ ipcMain }, content) => {
    const held = { content, isBusy: true };
    ipcMain.removeHandler('fs:readPlayerConfig');
    ipcMain.handle('fs:readPlayerConfig', () => JSON.parse(held.content));
    ipcMain.removeHandler('fs:writePlayerConfig');
    ipcMain.handle('fs:writePlayerConfig', (_event, _call, text: string) => {
      if (held.isBusy) throw new Error('The file is busy');
      held.content = text;
    });
    return held;
  }, config('https://one.example.com'));

  await openSettingsItem(page, 'Edit cfg.json');
  const dialog = page.getByRole('dialog', { includeHidden: true }).first();
  const text = page.getByRole('textbox', { name: /JSON/, includeHidden: true });
  const save = dialog.getByRole('button', { name: 'Save' });

  await text.fill('{\n  "locations": [],\n  "colour":\n}');
  await expect(dialog).toContainText('Invalid JSON. See line 4.');
  await expect(save).toBeDisabled();
  await text.fill(config('http://two.example.com'));
  await expect(
    dialog.getByText('Must start with https:// See line 7.'),
  ).toBeInViewport();
  await expect(save).toBeDisabled();

  const next = config('https://two.example.com');
  const saveNext = async () => {
    await save.click();
    const question = page.getByRole('dialog', { name: 'Use these addresses?' });
    await expect(question).toContainText('New: https://two.example.com');
    await expect(question).toContainText('Before: https://one.example.com');
    await question.getByRole('button', { name: 'Use addresses' }).click();
    await expect(question).toBeHidden();
  };
  await text.fill(next);
  await saveNext();
  await expect(dialog.getByRole('alert')).toContainText(
    'Not saved. Your text is still here. The file is busy',
  );
  await expect(page.getByText('JSON saved')).toBeHidden();
  await expect(text).toHaveValue(next);

  await file.evaluate((held) => {
    held.isBusy = false;
  });
  await saveNext();
  await expect(page.getByText('JSON saved')).toBeVisible();
  expect((await file.jsonValue()).content).toBe(next);
});
