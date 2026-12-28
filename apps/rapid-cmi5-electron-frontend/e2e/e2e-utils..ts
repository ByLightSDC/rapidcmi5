import { ElectronApplication, expect, Locator, Page } from '@playwright/test';
import { join } from 'path-browserify';
export const PUBLIC_TEST_REPO =
  'https://github.com/aaiirr123/rapid-cmi5-test-course.git';

// Electron receives only the environment given to its launch, so the X11
// display and its authority file are passed on when set. Without them the
// window cannot open on a virtual screen such as xvfb-run in CI. The session
// bus and the desktop name are passed on too, because safe storage finds the
// keyring through them.
export function electronTestEnv(): Record<string, string> {
  const env: Record<string, string> = { ELECTRON_IS_TEST: 'true' };
  for (const name of [
    'DISPLAY',
    'XAUTHORITY',
    'DBUS_SESSION_BUS_ADDRESS',
    'XDG_CURRENT_DESKTOP',
  ]) {
    const value = process.env[name];
    if (value) {
      env[name] = value;
    }
  }
  return env;
}

// Electron handles this dialog itself. Playwright would otherwise try to
// answer it again after the native question has closed.
export function observeUnload(app: ElectronApplication) {
  app.context().on('dialog', (dialog) => {
    expect(dialog.type()).toBe('beforeunload');
  });
}

// A case can end with edits still in its disposable project. Answer the
// native question only during teardown so that Quit can finish unattended.
export async function closeTestApp(app: ElectronApplication) {
  observeUnload(app);
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  await app.close();
}

// Playwright loads a script into every Electron app it launches that adds the
// Chromium switch keeping passwords in plain text, so safe storage would never
// try the keyring. A second script, loaded after it, removes that switch again.
// Local runs on Linux therefore use the real Secret Service, so on a machine
// without an unlocked keyring the clone case fails, as the shipped app would.
export function electronTestArgs(): string[] {
  return [
    '-r',
    './apps/rapid-cmi5-electron-frontend/e2e/electron/restore-password-store.js',
    './dist/apps/rapid-cmi5-electron/main.js',
  ];
}

// ============================================================================
// Helper Functions - Navigation
// ============================================================================

export async function navigateToCodeEditor(window: Page): Promise<void> {
  await window.getByTestId('code-editor-button').click();
}

export async function navigateToGitEditor(window: Page): Promise<void> {
  await window.getByTestId('git-editor-button').click();
}

// ============================================================================
// Helper Functions - Course Tree
// ============================================================================

export async function selectFirstTreeNodeInDesigner(
  window: Page,
): Promise<void> {
  const firstLesson = window
    .locator('[role="treeitem"][aria-level="1"]')
    .first();

  await expect(firstLesson).toBeVisible();

  // Expand lesson if collapsed
  const expanded = await firstLesson.getAttribute('aria-expanded');
  if (expanded !== 'true') {
    const header = firstLesson
      .locator('.tree-node__branch, .tree-node')
      .first();
    await header.click();
    await expect(firstLesson).toHaveAttribute('aria-expanded', 'true');
  }

  // Select first slide
  const firstSlide = firstLesson
    .locator('ul[role="group"]')
    .getByRole('treeitem')
    .first();

  await expect(firstSlide).toBeVisible();
  await firstSlide.click();
  await window.waitForTimeout(500);
}

// ============================================================================
// Helper Functions - Modal Actions
// ============================================================================

export async function openSaveModal(window: Page): Promise<void> {
  // The button has no test id, so it is found by its tooltip name.
  const saveFilesButton = window.getByRole('button', {
    name: 'Save Files',
    exact: true,
  });
  await expect(saveFilesButton).toBeEnabled({ timeout: 5000 });
  await saveFilesButton.click();

  const modal = window.getByRole('dialog');
  await expect(modal).toBeVisible();
}

export async function uncheckAutoCommit(window: Page): Promise<void> {
  const autoCommit = window.getByRole('checkbox', {
    name: 'Commit Changes',
  });
  await expect(autoCommit).toBeVisible();
  await autoCommit.uncheck();
  await window.waitForTimeout(100);
  await expect(autoCommit).not.toBeChecked();
}

export async function clickModalButton(
  window: Page,
  buttonName: 'Save' | 'Cancel' | 'Delete',
): Promise<void> {
  // Dialog buttons have no test ids, so they are found by their names.
  const button = window
    .getByRole('dialog')
    .getByRole('button', { name: buttonName, exact: true });
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await button.click();
}

export async function waitForModalToClose(window: Page): Promise<void> {
  const modal = window.getByRole('dialog');
  await expect(modal).toBeHidden();
}

/**
 * Workaround for input validation issue where typing causes cursor to jump.
 * Simulates user pressing Backspace to trigger validation.
 */
export async function typeInConfirmationField(
  window: Page,
  text: string,
): Promise<void> {
  const confirmField = window.getByTestId('field-name-confirmation');
  await confirmField.fill(text);
  await confirmField.click();

  // Workaround: trigger validation by simulating backspace
  await confirmField.press('End');
  await confirmField.press('Backspace');
}

export async function waitForInitializationModal(window: Page): Promise<void> {
  const initModal = window.getByTestId('initializing-fs-modal');
  await expect(initModal).toBeVisible();
  await expect(initModal).toBeHidden({ timeout: 30000 });
}

export const createRepo = async (
  window: Page,
  repoName: string,
  branch: string,
  authorName: string,
  authorEmail: string,
  remoteUrl?: string,
  isWebApp = false,
) => {
  const createRepoButton = window.getByTestId('create-repo-button');
  await expect(createRepoButton).toBeAttached();
  await expect(createRepoButton).toBeVisible();
  await createRepoButton.click();

  // Fill out course form
  const modal = window.getByRole('dialog');
  await expect(modal).toBeVisible();

  // author + remote fields live in the collapsed "Git Credentials" section
  const authorNameField = window.getByTestId('field-authorName');
  if (!(await authorNameField.isVisible())) {
    await modal.getByTestId('view-expand').click();
  }
  await expect(authorNameField).toBeVisible();

  if (remoteUrl) {
    await window.getByTestId('field-repoRemoteUrl').fill(remoteUrl);
  }

  await window.getByTestId('field-repoDirName').fill(repoName);
  await window.getByTestId('field-repoBranch').fill(branch);
  await authorNameField.fill(authorName);
  await window.getByTestId('field-authorEmail').fill(authorEmail);

  // Submit form
  const submitButton = window.getByTestId('submit-button');
  await expect(submitButton).toBeEnabled();

  await submitButton.click();

  await waitForModalToClose(window);

  await createCourse(window, 'introduction', 'https://intro', '');
};

export const selectRecentRepo = async (window: Page, projectName: string) => {
  const recentProjectsCard = window.getByTestId('recent-projects-card');
  await expect(recentProjectsCard).toBeVisible();

  // Find the project by name using the ListItemText primary text
  const projectButton = window.getByRole('button', {
    name: new RegExp(projectName, 'i'),
  });

  // Ensure it's visible (may need to scroll)
  await projectButton.scrollIntoViewIfNeeded();
  await expect(projectButton).toBeVisible();

  // Click to open the project
  await projectButton.click();
  // Verify course was created
  // const courseSelector = window.getByTestId('courses-selector');
  // await expect(courseSelector).toHaveText(courseName);
};

export const createCourse = async (
  window: Page,
  courseName: string,
  courseId: string,
  courseDescription: string,
) => {
  const createCourseButton = window.getByTestId('create-course-button');

  await expect(createCourseButton).toBeVisible();
  await expect(createCourseButton).toBeEnabled();
  await createCourseButton.click({ force: true });

  // Fill out course form
  const modal = window.getByRole('dialog');
  await expect(modal).toBeVisible();

  await window.getByTestId('field-courseName').fill(courseName);
  await window.getByTestId('field-courseId').fill(courseId);
  await window.getByTestId('field-courseDescription').fill(courseDescription);

  // Submit form
  const submitButton = window.getByTestId('submit-button');
  await expect(submitButton).toBeEnabled();
  await submitButton.click();
  // The dialog stays open until the new course is written and staged, which
  // can take more than five seconds on a busy machine.
  await expect(modal).toBeHidden({ timeout: 30_000 });

  // The Course Directory lists the new course. Its selected value is not read
  // here, because it stays blank after a course is made in a new project. The
  // browser smoke suite marks that defect in bug-course-choice.spec.ts, and the
  // desktop app shows the same selector, so it is not marked again here.
  const courseDirectory = courseDirectorySelector(window);
  await courseDirectory.click();
  await expect(
    window.getByRole('option', { name: courseName, exact: true }),
  ).toBeVisible();
  await courseDirectory.press('Escape');
  await expect(window.getByRole('listbox')).toBeHidden();
};

function courseDirectorySelector(window: Page): Locator {
  return window.getByRole('combobox', { name: 'Course Directory' });
}

export const createLesson = async (window: Page, lessonName: string) => {
  await window
    .getByRole('button', { name: 'create new lesson', exact: true })
    .click();

  // Fill out course form
  const modal = window.getByRole('dialog');
  await expect(modal).toBeVisible();

  await window.getByTestId('field-auName').fill(lessonName);

  // Submit form
  const submitButton = window.getByTestId('submit-button');
  await expect(submitButton).toBeEnabled();
  await submitButton.click();
  await waitForModalToClose(window);

  const treeNode = window.locator('.tree-node', { hasText: lessonName });
  await expect(treeNode).toBeVisible();
};
export const verifyRepoName = async (window: Page, expectedName: string) => {
  // The open project is named in the page's only top level heading.
  await expect(
    window.getByRole('heading', { level: 1, name: expectedName, exact: true }),
  ).toBeVisible();
};

/**
 * The test repository is about 5 MB. Git clones it in under a second from a
 * well connected host, and this bound leaves room for a slow network.
 */
export const CLONE_TIMEOUT_MS = 45_000;

export const cloneRepo = async (
  window: Page,
  repoName: string,
  repoUrl: string,
  branch: string,
  username: string,
  password: string,
  authorName: string,
  email: string,
  shallowClone: boolean,
) => {
  const createRepoButton = window.getByTestId('clone-repo-button');
  await expect(createRepoButton).toBeAttached();
  await expect(createRepoButton).toBeVisible();
  await createRepoButton.click();

  // Fill out course form
  const modal = window.getByRole('dialog');
  await expect(modal).toBeVisible();

  const repoNameField = window.getByTestId('field-repoRemoteUrl');
  await repoNameField.click();

  await repoNameField.clear();
  await repoNameField.press('End');
  await repoNameField.press('Backspace');
  await repoNameField.fill(repoUrl);
  await window.getByTestId('field-repoDirName').fill(repoName);
  await window.getByTestId('field-repoBranch').fill(branch);

  // The credential and author fields live in the collapsed "Git Credentials" section.
  const usernameField = window.getByTestId('field-repoUsername');
  if (!(await usernameField.isVisible())) {
    await modal.getByTestId('view-expand').click();
  }
  await expect(usernameField).toBeVisible();
  await usernameField.fill(username);
  await window.getByTestId('field-repoPassword').fill(password);
  await window.getByTestId('field-authorName').fill(authorName);
  await window.getByTestId('field-authorEmail').fill(email);
  const shallowCloneCheckBox = window.getByRole('checkbox', {
    name: 'Shallow Clone',
  });

  if (shallowClone) await shallowCloneCheckBox.check();
  // Submit form
  const submitButton = window.getByTestId('submit-button');
  await expect(submitButton).toBeEnabled();
  await submitButton.click();

  // The dialog closes only after a successful clone and stays open with an
  // error otherwise. A clone goes over the network, so it gets more time than
  // the default five seconds of an assertion.
  await expect(modal).toBeHidden({ timeout: CLONE_TIMEOUT_MS });
};
