import {
  firstEditor,
  rendererURL,
} from '../../../rapid-cmi5-electron/e2e/first-editor';
import { chmod, readFile } from 'node:fs/promises';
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
  closeTestApp,
  electronTestArgs,
  electronTestEnv,
  openSaveModal,
  selectFirstTreeNodeInDesigner,
  uncheckAutoCommit,
  waitForModalToClose,
} from '../e2e-utils.';
import {
  newProjectButton,
  newProjectField,
  openSettingsItem,
  openSettingsSection,
  showAdvanced,
  startNewProject,
} from '../screens';

// Settings shows Sign out only on the desktop, with single sign-on turned on and
// an author signed in. The main process answers those requests here with a
// made up session, so no account, sign-in page or stored setting is used.

const typed = 'Typed before signing out';

let electronApp: ElectronApplication | undefined;

/**
 * How a later sign-in ends. It is cancelled as if its window was closed, or it
 * works. With a renewal the app instead asks for a new token a few seconds after
 * it got the last one, and waits until the case answers.
 */
type LaterSignIn = 'cancelled' | 'works' | 'renewal';

/**
 * Signs a made up author in once. When a later sign-in works, the service also
 * takes until the case answers to end the session at a sign-out.
 */
async function stubSignIn(
  app: ElectronApplication,
  later: LaterSignIn,
): Promise<void> {
  await app.evaluate(({ BrowserWindow, ipcMain }, later) => {
    const encode = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString('base64');
    // The app renews a token one minute before it ends.
    const lifetime = later === 'renewal' ? 63 : 3600;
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
    let laterSignIns = 0;
    // The page that is there now can still sign in before the app loads again.
    BrowserWindow.getAllWindows()[0].webContents.once('did-navigate', () => {
      signedInBefore = false;
      laterSignIns = 0;
    });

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
      if (signedInBefore) {
        laterSignIns += 1;
        process.env['TEST_LATER_SIGN_INS'] = String(laterSignIns);
        if (later !== 'works') return null;
      }
      signedInBefore = true;
      return { access_token: newToken() };
    });
    ipcMain.handle('userSettingsApi:renewSSO', () => {
      laterSignIns += 1;
      process.env['TEST_LATER_SIGN_INS'] = String(laterSignIns);
      return new Promise((resolve) => {
        ipcMain.once('test:renew', () => resolve({ access_token: newToken() }));
      });
    });
    ipcMain.handle('userSettingsApi:logoutSSO', () => {
      if (later !== 'works') return undefined;
      return new Promise<void>((resolve) => {
        ipcMain.once('test:signed-out', () => resolve());
      });
    });
  }, later);
}

/** Counts how often the app has signed in again or asked for a new token. */
async function laterSignIns(): Promise<number> {
  const count = await electronApp?.evaluate(
    () => process.env['TEST_LATER_SIGN_INS'],
  );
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

/** Signs in or out in Integrations, then closes Settings. */
async function pressSignInButton(
  window: Page,
  name: 'Sign in' | 'Sign out',
): Promise<void> {
  const settings = await openSettingsSection(window, 'Integrations');
  await settings.getByRole('button', { name, exact: true }).click();
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(settings).toBeHidden();
}

/** Opens the app with an author signed in. */
async function openSignedIn(later: LaterSignIn = 'cancelled'): Promise<Page> {
  electronApp = await electron.launch({
    // The profile is thrown away, so the settings of this computer stay as they are.
    args: [
      `--user-data-dir=${test.info().outputPath('profile')}`,
      ...electronTestArgs(),
    ],
    env: electronTestEnv(),
  });
  const window = await firstEditor(electronApp);
  await stubSignIn(electronApp, later);
  // The app asks for the session when it loads, so it loads again with the stub.
  await window.reload();
  // Settings offers Sign out once the author is signed in.
  await expectSignInButton(window, 'Sign out');
  return window;
}

/** Opens the app with an author signed in and an edit that is not saved. */
async function openWithUnsavedEdit(later?: LaterSignIn): Promise<Page> {
  const window = await openSignedIn(later);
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
  if (electronApp) await closeTestApp(electronApp);
  electronApp = undefined;
});

test('cancelling Clear Data while signed in keeps an unsaved edit', async () => {
  const window = await openWithUnsavedEdit();
  const before = await slideEditor(window).allInnerTexts();

  await openSettingsItem(window, 'Clear Data');
  await cancelQuestion(window);

  expect(await slideEditor(window).allInnerTexts()).toEqual(before);
});

/** Reads a file of the project from the disk. */
function readProjectFile(path: string): Promise<string> {
  const files = 'profile/RapidCMI5Test/localFileSystem/e2e-sign-out';
  return readFile(test.info().outputPath(`${files}/${path}`), 'utf8');
}

/** Saves the open course and reads the slide from the disk. */
async function saveAndReadSlide(window: Page): Promise<string> {
  await openSaveModal(window);
  await uncheckAutoCommit(window);
  await clickModalButton(window, 'Save');
  await waitForModalToClose(window);
  return readProjectFile('introduction/introduction/slide-1.md');
}

/** Opens the form of a new project and gives the author that it proposes. */
async function proposedAuthor(window: Page): Promise<string> {
  await startNewProject(window);
  await showAdvanced(window);
  const author = await newProjectField(window, 'author').inputValue();
  await cancelQuestion(window);
  return author;
}

test('a new project does not propose the author who signed out', async () => {
  const window = await openSignedIn();
  expect(await proposedAuthor(window)).toBe('test author');

  await pressSignInButton(window, 'Sign out');
  await expectSignInButton(window, 'Sign in');

  expect(await proposedAuthor(window)).toBe('');
});

test('Sign out signs nobody in again until Sign in is chosen', async () => {
  const window = await openSignedIn('works');

  await pressSignInButton(window, 'Sign out');
  await expectSignInButton(window, 'Sign in');
  expect(await proposedAuthor(window)).toBe('');
  await electronApp?.evaluate(({ ipcMain }) => {
    ipcMain.emit('test:signed-out');
  });
  expect(await proposedAuthor(window)).toBe('');
  expect(await laterSignIns()).toBe(0);

  await pressSignInButton(window, 'Sign in');
  await expectSignInButton(window, 'Sign out');
  expect(await proposedAuthor(window)).toBe('test author');
});

/**
 * Makes up the sign-in service for the real main process. It signs a person in
 * without a question, and ends no session until the case lets it.
 */
async function stubService(app: ElectronApplication): Promise<void> {
  await app.evaluate(async ({ app, ipcMain, safeStorage, session }) => {
    await app.whenReady();
    const service = 'https://sign-in.example.com';
    const issuer = `${service}/realms/example`;
    const encode = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString('base64url');
    const answers: Record<string, () => object | Promise<object>> = {
      '/.well-known/openid-configuration': () => ({
        issuer,
        authorization_endpoint: `${issuer}/auth`,
        token_endpoint: `${issuer}/token`,
        revocation_endpoint: `${issuer}/revoke`,
      }),
      '/token': () => ({
        access_token: [
          encode({ alg: 'none' }),
          encode({
            name: 'Test Author',
            exp: Math.floor(Date.now() / 1000) + 3600,
          }),
          '',
        ].join('.'),
        refresh_token: 'made-up',
        token_type: 'bearer',
        expires_in: 3600,
      }),
      '/revoke': () =>
        new Promise((resolve) => {
          process.env['TEST_REVOCATION'] = 'waits';
          ipcMain.once('test:signed-out', () => resolve({}));
        }),
    };
    globalThis.fetch = async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const answer = answers[url.replace(issuer, '')];
      if (!answer) throw new Error(`Unexpected request to ${url}`);
      return Response.json(await answer());
    };
    // The sign-in page leads straight back, as for a person it still knows.
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: [`${service}/*`] },
      ({ url }, answer) => {
        const asked = new URL(url).searchParams;
        const count = Number(process.env['TEST_SIGN_IN_PAGES'] ?? 0);
        process.env['TEST_SIGN_IN_PAGES'] = String(count + 1);
        answer({
          redirectURL: `${asked.get('redirect_uri')}?code=made-up&state=${asked.get('state')}`,
        });
      },
    );
    // The app keeps a sign-in only where a password store protects it. The made
    // up one is kept without, so the case also runs on a computer that has none.
    if (process.platform === 'linux') {
      safeStorage.setUsePlainTextEncryption(true);
      safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
    }
  });
}

const readMain = (name: string) =>
  electronApp?.evaluate((_electron, name) => process.env[name], name);

/** Closes the editor window and opens it again while the app keeps running. */
async function reopenWindow(window: Page): Promise<Page> {
  if (!electronApp) throw new Error('The app is not running.');
  // Only macOS keeps the app open without a window, so another one stays here.
  await electronApp.evaluate(({ BrowserWindow }) => {
    new BrowserWindow({ show: false });
  });
  await window.close();
  const opened = electronApp.waitForEvent('window');
  await electronApp.evaluate(({ app }) => {
    app.emit('activate');
  });
  const editor = await opened;
  await editor.waitForURL(rendererURL, { waitUntil: 'domcontentloaded' });
  return editor;
}

/** Starts the app with the made up service and the profile of this case. */
async function startWithService(): Promise<Page> {
  electronApp = await electron.launch({
    args: [
      `--user-data-dir=${test.info().outputPath('profile')}`,
      ...electronTestArgs(),
    ],
    // Without a desktop name the app never asks for a keyring, so the plain text
    // that the made up service allows also works on a computer that has none.
    env: { ...electronTestEnv(), XDG_CURRENT_DESKTOP: '' },
  });
  await stubService(electronApp);
  return firstEditor(electronApp);
}

/** Turns single sign-on on, which signs the made up author in once. */
async function signInWithService(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.userSettingsApi.setSSOConfig({
      ssoEnabled: true,
      keycloakUrl: 'https://sign-in.example.com/',
      keycloakRealm: 'example',
      keycloakClientId: 'example',
      keycloakScope: 'openid',
      redirectUrl: 'https://app.example.com/callback',
      rangeRestApiUrl: 'https://range.example.com',
      quizBankApiUrl: '',
    }),
  );
  await page.reload();
  await expectSignInButton(page, 'Sign out');
  expect(await readMain('TEST_SIGN_IN_PAGES')).toBe('1');
}

/** Quits the app and starts it again with the settings that it has kept. */
async function restartApp(): Promise<Page> {
  await electronApp?.close();
  electronApp = undefined;
  const window = await startWithService();
  // A new start loads the whole app before it shows the start screen.
  await expect(newProjectButton(window)).toBeVisible({
    timeout: 30_000,
  });
  return window;
}

test('a sign-out lasts when the window is closed and opened again', async () => {
  // The case loads the whole app three times.
  test.slow();
  const first = await startWithService();
  await signInWithService(first);
  if (!electronApp) throw new Error('The app is not running.');

  await pressSignInButton(first, 'Sign out');
  await expect.poll(() => readMain('TEST_REVOCATION')).toBe('waits');
  const second = await reopenWindow(first);
  // A new window loads the whole app before it shows the start screen.
  await expect(newProjectButton(second)).toBeVisible({
    timeout: 30_000,
  });
  expect(await proposedAuthor(second)).toBe('');
  expect(await readMain('TEST_SIGN_IN_PAGES')).toBe('1');
  await expectSignInButton(second, 'Sign in');
  await electronApp.evaluate(({ ipcMain }) => {
    ipcMain.emit('test:signed-out');
  });
  expect(await proposedAuthor(second)).toBe('');
  expect(await readMain('TEST_SIGN_IN_PAGES')).toBe('1');

  await pressSignInButton(second, 'Sign in');
  await expectSignInButton(second, 'Sign out');
  expect(await proposedAuthor(second)).toBe('test author');
});

test('a sign-out lasts when the app is quit and started again', async () => {
  // The case loads the whole app four times.
  test.slow();
  const first = await startWithService();
  await signInWithService(first);
  await pressSignInButton(first, 'Sign out');
  await expect.poll(() => readMain('TEST_REVOCATION')).toBe('waits');

  const second = await restartApp();
  expect(await proposedAuthor(second)).toBe('');
  await expectSignInButton(second, 'Sign in');
  expect(await readMain('TEST_SIGN_IN_PAGES')).toBeUndefined();

  await pressSignInButton(second, 'Sign in');
  await expectSignInButton(second, 'Sign out');
  expect(await readMain('TEST_SIGN_IN_PAGES')).toBe('1');

  // The app is only closed now, so it renews the sign-in by itself.
  const third = await restartApp();
  await expectSignInButton(third, 'Sign out');
  expect(await proposedAuthor(third)).toBe('test author');
  expect(await readMain('TEST_SIGN_IN_PAGES')).toBeUndefined();
});

test('Sign out says when the next start may sign in again', async () => {
  test.skip(
    process.platform === 'win32',
    'Windows does not refuse new files in a folder that is read only.',
  );
  const window = await startWithService();
  await signInWithService(window);
  await electronApp?.evaluate(({ dialog }) => {
    dialog.showMessageBox = async (...args: unknown[]) => {
      process.env['TEST_WARNING'] = JSON.stringify(args.at(-1));
      return { response: 0, checkboxChecked: false };
    };
  });

  // The settings are a file in the profile, which takes no new file for now.
  const profile = test.info().outputPath('profile');
  await chmod(profile, 0o555);
  try {
    await pressSignInButton(window, 'Sign out');
    await expect.poll(() => readMain('TEST_REVOCATION')).toBe('waits');
  } finally {
    await chmod(profile, 0o755);
  }

  expect(await readMain('TEST_WARNING')).toContain(
    'It may sign you in again the next time it starts.',
  );
  await expectSignInButton(window, 'Sign in');
  expect(await proposedAuthor(window)).toBe('');

  // The settings still hold the last sign-in, which the service would renew.
  await pressSignInButton(window, 'Sign in');
  await expectSignInButton(window, 'Sign out');
  expect(await readMain('TEST_SIGN_IN_PAGES')).toBe('2');
});

test('signing out keeps an unsaved edit, which can then be saved', async () => {
  const window = await openWithUnsavedEdit();
  const before = await slideEditor(window).allInnerTexts();
  expect(before).toHaveLength(1);

  await pressSignInButton(window, 'Sign out');
  await expectSignInButton(window, 'Sign in');

  expect(await slideEditor(window).allInnerTexts()).toEqual(before);
  expect(await saveAndReadSlide(window)).toContain(typed);
  // The author that was typed for this project stays in its own settings.
  expect(await readProjectFile('.git/config')).toContain(
    'email = test@example.com',
  );
});

test('a renewed sign-in keeps an unsaved edit', async () => {
  const window = await openWithUnsavedEdit('renewal');
  const before = await slideEditor(window).allInnerTexts();
  expect(before).toHaveLength(1);

  // The app asks for the next token only after it has taken over this one.
  await expect.poll(laterSignIns).toBe(1);
  await answerRenewal();
  await expect.poll(laterSignIns).toBe(2);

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
