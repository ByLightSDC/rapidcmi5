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
  selectFirstTreeNodeInDesigner,
  waitForModalToClose,
} from '../e2e-utils.';

// The app shows Logout only on the desktop, with single sign-on turned on and
// an author signed in. The main process answers those requests here with a
// made up session, so no account, sign-in page or stored setting is used.

const typed = 'Typed before signing out';

let electronApp: ElectronApplication | undefined;

/** Signs a made up author in once. A later sign-in ends as if it was closed. */
async function stubSignIn(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const encode = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString('base64');
    const inAnHour = Math.floor(Date.now() / 1000) + 3600;
    const unsigned = [
      encode({ alg: 'none' }),
      encode({ name: 'Test Author', exp: inAnHour }),
      '',
    ].join('.');
    let signedInBefore = false;

    for (const channel of ['getSSOConfig', 'loginSSO', 'logoutSSO']) {
      ipcMain.removeHandler(`userSettingsApi:${channel}`);
    }
    ipcMain.handle('userSettingsApi:getSSOConfig', () => ({
      ssoEnabled: true,
    }));
    ipcMain.handle('userSettingsApi:loginSSO', () => {
      if (signedInBefore) {
        throw new Error('Login cancelled');
      }
      signedInBefore = true;
      return { access_token: unsigned };
    });
    ipcMain.handle('userSettingsApi:logoutSSO', () => undefined);
  });
}

function slideEditor(window: Page) {
  return window.getByRole('textbox', { name: 'editable markdown' });
}

function settingsMenu(window: Page) {
  return window.locator('#user-info-menu');
}

/** Opens the app with an author signed in and an edit that is not saved. */
async function openWithUnsavedEdit(): Promise<Page> {
  electronApp = await electron.launch({
    // The profile is thrown away, so the settings of this computer stay as they are.
    args: [
      `--user-data-dir=${test.info().outputPath('profile')}`,
      ...electronTestArgs(),
    ],
    env: electronTestEnv(),
  });
  const window = await electronApp.firstWindow();
  await stubSignIn(electronApp);
  // The app asks for the session when it loads, so it loads again with the stub.
  await window.reload();
  // The closed settings menu stays in the page and offers Logout once signed in.
  await expect(settingsMenu(window).getByText('Logout')).toBeAttached();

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

async function chooseSetting(window: Page, name: string): Promise<void> {
  await window.getByRole('button', { name: 'User Settings' }).click();
  await window.getByRole('menuitem', { name, exact: true }).click();
  await expect(settingsMenu(window)).toBeHidden();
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

  await chooseSetting(window, 'Clear Data');
  await cancelQuestion(window);

  expect(await slideEditor(window).allInnerTexts()).toEqual(before);
});

test('cancelling Logout keeps an unsaved edit', async () => {
  const window = await openWithUnsavedEdit();
  const before = await slideEditor(window).allInnerTexts();
  expect(before).toHaveLength(1);

  await chooseSetting(window, 'Logout');
  // Logout either asks about the edit or returns to the start page at once.
  const question = window.getByRole('dialog');
  const startPage = window.getByTestId('create-repo-button');
  await expect(question.or(startPage).first()).toBeVisible();
  if (await question.isVisible()) {
    await cancelQuestion(window);
  }
  const after = await slideEditor(window).allInnerTexts();

  // Logout closes the project without a question, so the author loses the edit.
  test.fail(true, 'Logout discards an unsaved edit without asking.');
  expect(after).toEqual(before);
});
