import { readFile } from 'node:fs/promises';
import {
  test,
  expect,
  _electron as electron,
  ElectronApplication,
  Page,
} from '@playwright/test';
import {
  clickModalButton,
  createRepo,
  electronTestArgs,
  electronTestEnv,
  openSaveModal,
  selectFirstTreeNodeInDesigner,
  uncheckAutoCommit,
  waitForModalToClose,
} from '../e2e-utils.';
import { openSettingsItem, openSettingsSection } from '../screens';

// Settings shows Sign out only on the desktop, with single sign-on turned on and
// an author signed in. The main process answers those requests here with a
// made up session, so no account, sign-in page or stored setting is used.

const typed = 'Typed before signing out';

let electronApp: ElectronApplication | undefined;

/**
 * Signs a made up author in once. A later sign-in ends as if it was closed.
 * When the case renews it, the app asks for a new token a few seconds after it
 * got the last one, and waits until the case answers.
 */
async function stubSignIn(
  app: ElectronApplication,
  renews: boolean,
): Promise<void> {
  await app.evaluate(({ ipcMain }, renews) => {
    const encode = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString('base64');
    // The app renews a token one minute before it ends.
    const lifetime = renews ? 63 : 3600;
    const newToken = () =>
      [
        encode({ alg: 'none' }),
        encode({
          sub: 'test-author',
          name: 'Test Author',
          exp: Math.floor(Date.now() / 1000) + lifetime,
        }),
        '',
      ].join('.');
    let signedInBefore = false;
    let renewals = 0;

    for (const channel of [
      'getSSOConfig',
      'loginSSO',
      'renewSSO',
      'logoutSSO',
    ]) {
      ipcMain.removeHandler(`userSettingsApi:${channel}`);
    }
    ipcMain.handle('userSettingsApi:getSSOConfig', () => ({
      ssoEnabled: true,
    }));
    ipcMain.handle('userSettingsApi:loginSSO', () => {
      if (signedInBefore) return null;
      signedInBefore = true;
      return { access_token: newToken() };
    });
    ipcMain.handle('userSettingsApi:renewSSO', () => {
      renewals += 1;
      process.env['TEST_RENEWALS'] = String(renewals);
      return new Promise((resolve) => {
        ipcMain.once('test:renew', () => resolve({ access_token: newToken() }));
      });
    });
    ipcMain.handle('userSettingsApi:logoutSSO', () => undefined);
  }, renews);
}

/** Counts how often the app has asked for a new token. */
async function renewals(): Promise<number> {
  const count = await electronApp?.evaluate(() => process.env['TEST_RENEWALS']);
  return Number(count ?? 0);
}

/** Gives the app the new token that it is waiting for. */
async function answerRenewal(): Promise<void> {
  await electronApp?.evaluate(({ ipcMain }) => {
    ipcMain.emit('test:renew');
  });
}

function slideEditor(window: Page) {
  return window.getByRole('textbox', { name: 'editable markdown' });
}

/** Waits for the button that signs in or out in Integrations, then closes Settings. */
async function expectSignInButton(
  window: Page,
  name: 'Sign in' | 'Sign out',
): Promise<void> {
  const settings = await openSettingsSection(window, 'Integrations');
  await expect(
    settings.getByRole('button', { name, exact: true }),
  ).toBeVisible();
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(settings).toBeHidden();
}

/** Opens the app with an author signed in and an edit that is not saved. */
async function openWithUnsavedEdit({ renews = false } = {}): Promise<Page> {
  electronApp = await electron.launch({
    // The profile is thrown away, so the settings of this computer stay as they are.
    args: [
      `--user-data-dir=${test.info().outputPath('profile')}`,
      ...electronTestArgs(),
    ],
    env: electronTestEnv(),
  });
  const window = await electronApp.firstWindow();
  await stubSignIn(electronApp, renews);
  // The app asks for the session when it loads, so it loads again with the stub.
  await window.reload();
  // Settings offers Sign out once the author is signed in.
  await expectSignInButton(window, 'Sign out');

  await createRepo(window, 'e2e-sign-out', 'main', 'test', 'test@example.com');
  await selectFirstTreeNodeInDesigner(window);
  const saveButton = window.getByRole('button', {
    name: 'Save Files',
    exact: true,
  });
  // Save is off for the new course, so only the edit below can turn it on.
  await expect(saveButton).toBeDisabled();
  await slideEditor(window).click();
  await window.keyboard.press('Control+End');
  await window.keyboard.type(typed);
  await expect(slideEditor(window)).toContainText(typed);
  await expect(saveButton).toBeEnabled();
  return window;
}

async function cancelQuestion(window: Page): Promise<void> {
  await clickModalButton(window, 'Cancel');
  await waitForModalToClose(window);
}

test.afterEach(async () => {
  await electronApp?.close();
  electronApp = undefined;
});

test('cancelling Clear Data while signed in keeps an unsaved edit', async () => {
  const window = await openWithUnsavedEdit();
  const before = await slideEditor(window).allInnerTexts();

  await openSettingsItem(window, 'Clear Data');
  await cancelQuestion(window);

  expect(await slideEditor(window).allInnerTexts()).toEqual(before);
});

/** Saves the open course and reads the slide from the disk. */
async function saveAndReadSlide(window: Page): Promise<string> {
  await openSaveModal(window);
  await uncheckAutoCommit(window);
  await clickModalButton(window, 'Save');
  await waitForModalToClose(window);
  const lesson = 'e2e-sign-out/introduction/introduction';
  return readFile(
    test
      .info()
      .outputPath(`profile/RapidCMI5Test/localFileSystem/${lesson}/slide-1.md`),
    'utf8',
  );
}

test('signing out keeps an unsaved edit, which can then be saved', async () => {
  const window = await openWithUnsavedEdit();
  const before = await slideEditor(window).allInnerTexts();
  expect(before).toHaveLength(1);

  const settings = await openSettingsSection(window, 'Integrations');
  await settings.getByRole('button', { name: 'Sign out' }).click();
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(settings).toBeHidden();
  await expectSignInButton(window, 'Sign in');

  expect(await slideEditor(window).allInnerTexts()).toEqual(before);
  expect(await saveAndReadSlide(window)).toContain(typed);
});

test('a renewed sign-in keeps an unsaved edit', async () => {
  const window = await openWithUnsavedEdit({ renews: true });
  const before = await slideEditor(window).allInnerTexts();
  expect(before).toHaveLength(1);

  // The app asks for the next token only after it has taken over this one.
  await expect.poll(renewals).toBe(1);
  await answerRenewal();
  await expect.poll(renewals).toBe(2);

  await expectSignInButton(window, 'Sign out');
  expect(await slideEditor(window).allInnerTexts()).toEqual(before);
});

test('other service addresses keep an unsaved edit', async () => {
  const window = await openWithUnsavedEdit();
  const before = await slideEditor(window).allInnerTexts();
  expect(before).toHaveLength(1);

  const form = await openSettingsSection(window, 'Integrations');
  await form.locator('input[type="file"]').setInputFiles({
    name: 'addresses.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        ssoEnabled: true,
        keycloakUrl: 'https://sign-in.example.com/',
        keycloakRealm: 'example',
        keycloakClientId: 'example',
        redirectUrl: 'https://app.example.com/callback',
        rangeRestApiUrl: 'https://range.example.com',
        quizBankApiUrl: 'https://questions.example.com',
      }),
    ),
  });
  await expect(form.locator('[name="rangeRestApiUrl"]')).toHaveValue(
    'https://range.example.com',
  );
  await form.getByRole('button', { name: 'Apply settings' }).click();
  const review = window.getByRole('dialog', { name: 'Use these addresses?' });
  await expect(review).toContainText('https://range.example.com');
  await review.getByRole('button', { name: 'Use addresses' }).click();
  await expect(window.getByRole('dialog')).toHaveCount(0);

  expect(await slideEditor(window).allInnerTexts()).toEqual(before);
});
