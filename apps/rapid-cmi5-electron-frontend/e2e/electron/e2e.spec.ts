// e2e/electron-app.spec.ts

import {
  test,
  expect,
  _electron as electron,
  Page,
  ElectronApplication,
} from '@playwright/test';
import {
  navigateToGitEditor,
  typeInConfirmationField,
  clickModalButton,
  waitForModalToClose,
  waitForInitializationModal,
  selectFirstTreeNodeInDesigner,
  openSaveModal,
  uncheckAutoCommit,
  navigateToCodeEditor,
  createCourse,
  createLesson,
  cloneRepo,
  verifyRepoName,
  createRepo,
  selectRecentRepo,
  PUBLIC_TEST_REPO,
  electronTestArgs,
  electronTestEnv,
  courseDirectorySelector,
  CLONE_TIMEOUT_MS,
} from '../e2e-utils.';

// ============================================================================
// Test Fixtures and Setup
// ============================================================================

let electronApp: ElectronApplication;
let electronWindow: Page | undefined;
let appErrors: string[] = [];

test.describe.configure({ mode: 'serial' });

// ============================================================================
// Helper Functions - App Lifecycle
// ============================================================================

async function getElectronWindow(): Promise<Page> {
  electronApp = await electron.launch({
    args: electronTestArgs(),
    env: electronTestEnv(),
  });

  await electronApp.evaluate(async ({ session }) => {
    await session.defaultSession.clearStorageData();
  });

  const window = await electronApp.firstWindow();
  // The trace of an Electron launch records neither the page nor its console,
  // so uncaught errors, rejections and console errors of the app are kept for
  // the result. Every form is kept, because a thrown value that is not an
  // Error arrives with an empty message and stack.
  electronWindow = window;
  appErrors = [];
  window.on('pageerror', (error) => {
    appErrors.push(
      [
        `pageerror name: ${error.name}`,
        `message: ${error.message}`,
        `string: ${String(error)}`,
        `stack: ${error.stack ?? ''}`,
      ].join('\n'),
    );
  });
  window.on('console', (message) => {
    if (message.type() === 'error') {
      const { url, lineNumber } = message.location();
      appErrors.push(
        `console error at ${url}:${lineNumber}\n${message.text()}`,
      );
    }
  });
  await window.waitForLoadState('domcontentloaded');

  // Safe storage decides whether the app can keep Git credentials, so what it
  // chose, and the switch and variables the app itself sees, are kept with the result.
  const safeStorageState = await electronApp.evaluate(
    ({ app, safeStorage }) => ({
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
      backend: safeStorage.getSelectedStorageBackend(),
      passwordStore: app.commandLine.hasSwitch('password-store')
        ? app.commandLine.getSwitchValue('password-store')
        : '(not set)',
      sessionBus: process.env['DBUS_SESSION_BUS_ADDRESS'] ?? '(not set)',
      desktop: process.env['XDG_CURRENT_DESKTOP'] ?? '(not set)',
    }),
  );
  await test.info().attach('safe storage', {
    body: [
      `isEncryptionAvailable: ${safeStorageState.encryptionAvailable}`,
      `getSelectedStorageBackend: ${safeStorageState.backend}`,
      `password-store switch: ${safeStorageState.passwordStore}`,
      `DBUS_SESSION_BUS_ADDRESS: ${safeStorageState.sessionBus}`,
      `XDG_CURRENT_DESKTOP: ${safeStorageState.desktop}`,
    ].join('\n'),
    contentType: 'text/plain',
  });

  // Verify app loaded successfully
  const title = await window.title();
  expect(title).toBeTruthy();
  await expect(window.locator('body')).toBeVisible();

  return window;
}

// The slide menu's button has no test id, because its wrapper does not pass
// one on, so it is found by its tooltip name. The lesson tree's own button is
// named "add slide" in lower case, which the exact match leaves out.
function addSlideButton(window: Page) {
  return window.getByRole('button', { name: 'Add Slide', exact: true });
}

/**
 * The dev server reports an uncaught error of the app in an overlay frame.
 * Its text is read, never dismissed, so that the result names the error.
 */
async function readDevServerOverlay(window: Page): Promise<string | null> {
  const overlayId = '#webpack-dev-server-client-overlay';
  if ((await window.locator(overlayId).count()) === 0) {
    return null;
  }
  try {
    return await window
      .frameLocator(overlayId)
      .locator('body')
      .innerText({ timeout: 5_000 });
  } catch (error) {
    return `The overlay is present but its text could not be read: ${String(error)}`;
  }
}

async function closeElectronWindow(): Promise<void> {
  if (electronWindow && !electronWindow.isClosed()) {
    const overlayText = await readDevServerOverlay(electronWindow);
    if (overlayText !== null) {
      await test.info().attach('dev server error overlay', {
        body: overlayText,
        contentType: 'text/plain',
      });
    }
  }
  if (appErrors.length > 0) {
    await test.info().attach('uncaught errors in the app', {
      body: appErrors.join('\n\n'),
      contentType: 'text/plain',
    });
  }
  if (electronApp) {
    await electronApp.close();
  }
}

// ============================================================================
// Tests
// ============================================================================

test.describe('Electron App', () => {
  test('Should create repo', async () => {
    const window = await getElectronWindow();

    try {
      await createRepo(
        window,
        'e2e-test-repo',
        'main',
        'test',
        'test@gmai.com',
      );
    } finally {
      await closeElectronWindow();
    }
  });

  test('Should name the first course of a new repo in the Course Directory', async () => {
    const window = await getElectronWindow();

    try {
      await createRepo(
        window,
        'e2e-test-repo',
        'main',
        'test',
        'test@gmai.com',
      );
      const courseName = await courseDirectorySelector(window).inputValue();
      // The author sees a blank Course Directory while editing the first course of a new repo.
      test.fail(true, 'The first course is missing from the Course Directory.');
      expect(courseName).toBe('introduction');
    } finally {
      await closeElectronWindow();
    }
  });

  test('Should be able to select a recent repo', async () => {
    const window = await getElectronWindow();

    try {
      await createRepo(
        window,
        'e2e-test-repo',
        'main',
        'test',
        'test@gmai.com',
      );
      await window.getByTestId('repo-selection-button').click();

      await selectRecentRepo(window, 'e2e-test-repo');
    } finally {
      await closeElectronWindow();
    }
  });
  test('Should add a slide and test cancel/save functionality', async () => {
    const window = await getElectronWindow();

    try {
      await createRepo(
        window,
        'e2e-test-repo',
        'main',
        'test',
        'test@gmai.com',
      );

      await createCourse(window, 'test-course', 'https://test-course', 'test');

      await selectFirstTreeNodeInDesigner(window);
      await addSlideButton(window).click();

      // Test cancel functionality
      await openSaveModal(window);
      await clickModalButton(window, 'Cancel');
      await waitForModalToClose(window);

      // Test save without auto-commit
      await openSaveModal(window);
      await uncheckAutoCommit(window);
      await clickModalButton(window, 'Save');
      await waitForModalToClose(window);
    } finally {
      await closeElectronWindow();
    }
  });

  test('Should handle navigation with unsaved changes', async () => {
    const window = await getElectronWindow();

    try {
      await createRepo(
        window,
        'e2e-test-repo',
        'main',
        'test',
        'test@gmai.com',
      );
      await selectFirstTreeNodeInDesigner(window);
      await addSlideButton(window).click();

      // First attempt - cancel
      await navigateToCodeEditor(window);
      await expect(window.getByRole('dialog')).toBeVisible();
      await clickModalButton(window, 'Cancel');
      await waitForModalToClose(window);

      // Second attempt - save
      await navigateToCodeEditor(window);
      await expect(window.getByRole('dialog')).toBeVisible();
      await uncheckAutoCommit(window);
      await clickModalButton(window, 'Save');
      await waitForModalToClose(window);

      // Verify navigation succeeded
      const fileDrawer = window.getByTestId('file-drawer');
      await expect(fileDrawer).toBeVisible();
    } finally {
      await closeElectronWindow();
    }
  });

  test('Should create a new course', async () => {
    const window = await getElectronWindow();

    try {
      await createRepo(
        window,
        'e2e-test-repo',
        'main',
        'test',
        'test@gmai.com',
      );
      await createCourse(window, 'test', 'https://test', 'new course');
    } finally {
      await closeElectronWindow();
    }
  });

  test('Should create a new course and a new lesson', async () => {
    const window = await getElectronWindow();

    try {
      await createRepo(
        window,
        'e2e-test-repo',
        'main',
        'test',
        'test@gmai.com',
      );
      await createCourse(window, 'test', 'https://test', 'new course');
      await createLesson(window, 'newLesson');
    } finally {
      await closeElectronWindow();
    }
  });

  test('Should be able to clone a new repo with a non filesystem compliant name', async () => {
    // The clone alone may take up to CLONE_TIMEOUT_MS, so the case has room for it and its setup.
    test.setTimeout(CLONE_TIMEOUT_MS + 30_000);
    const window = await getElectronWindow();

    try {
      await cloneRepo(
        window,
        'new Repo',
        PUBLIC_TEST_REPO,
        'main',
        'test',
        'test',
        'test user',
        'test@gmail.com',
        false,
      );
      await navigateToGitEditor(window);

      await verifyRepoName(window, 'new-repo');
    } finally {
      await closeElectronWindow();
    }
  });
});
