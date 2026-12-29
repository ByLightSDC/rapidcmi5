import { expect, type test as base } from '@playwright/test';
import {
  navigateToGitEditor,
  clickModalButton,
  waitForModalToClose,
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
} from './e2e-utils.';

export function projectWorkflows(test: typeof base, cloneTest = test) {
  test('creates a project with an initial lesson', async ({ page }) => {
    await createRepo(page, 'e2e-test-repo', 'main', 'test', 'e2e@example.com');
    await verifyRepoName(page, 'e2e-test-repo');
    await expect(
      page.getByRole('treeitem', { name: /Introduction/ }),
    ).toBeVisible();
  });

  test('Should be able to select a recent repo', async ({ page }) => {
    await createRepo(page, 'e2e-test-repo', 'main', 'test', 'e2e@example.com');
    const created = page
      .getByRole('alert')
      .filter({ hasText: 'Course Created Successfully' });
    await expect(created).toBeVisible();
    await created.getByRole('button', { name: 'Close' }).click();
    await expect(created).toHaveCount(0);
    await page.getByTestId('repo-selection-button').click();

    await selectRecentRepo(page, 'e2e-test-repo');
    const toast = page
      .getByRole('alert')
      .filter({ hasText: 'Repository opened successfully.' });
    await expect(toast).toBeVisible();
    await toast.getByRole('button', { name: 'Close' }).click();
    await expect(toast).toHaveCount(0);
    await expect(
      page.getByRole('treeitem', { name: /Introduction/ }),
    ).toBeVisible();
  });
  test('Should add a slide and test cancel/save functionality', async ({
    page,
  }) => {
    await createRepo(page, 'e2e-test-repo', 'main', 'test', 'e2e@example.com');

    await createCourse(page, 'test-course', 'https://test-course', 'test');

    await selectFirstTreeNodeInDesigner(page);
    await page.getByRole('button', { name: 'Add Slide', exact: true }).click();

    const slides = page.locator('[role="treeitem"][aria-level="2"]');
    await expect(slides).toHaveCount(2);
    // Test cancel functionality
    await openSaveModal(page);
    await clickModalButton(page, 'Cancel');
    await waitForModalToClose(page);

    await expect(slides).toHaveCount(2);
    // Test save without auto-commit
    await openSaveModal(page);
    await uncheckAutoCommit(page);
    await clickModalButton(page, 'Save');
    await waitForModalToClose(page);
    await expect(
      page.getByRole('button', { name: 'Save Files', exact: true }),
    ).toBeDisabled();
  });

  test('Should handle navigation with unsaved changes', async ({ page }) => {
    await createRepo(page, 'e2e-test-repo', 'main', 'test', 'e2e@example.com');
    await selectFirstTreeNodeInDesigner(page);
    await page.getByRole('button', { name: 'Add Slide', exact: true }).click();

    // First attempt - cancel
    await navigateToCodeEditor(page);
    await expect(page.getByRole('dialog')).toBeVisible();
    await clickModalButton(page, 'Cancel');
    await waitForModalToClose(page);

    // Second attempt - save
    await navigateToCodeEditor(page);
    await expect(page.getByRole('dialog')).toBeVisible();
    await uncheckAutoCommit(page);
    await clickModalButton(page, 'Save');
    await waitForModalToClose(page);

    // Verify navigation succeeded
    const fileDrawer = page.getByTestId('file-drawer');
    await expect(fileDrawer).toBeVisible();
  });

  test('Should create a new course', async ({ page }) => {
    await createRepo(page, 'e2e-test-repo', 'main', 'test', 'e2e@example.com');
    await createCourse(page, 'test', 'https://test', 'new course');
  });

  test('Should create a new course and a new lesson', async ({ page }) => {
    await createRepo(page, 'e2e-test-repo', 'main', 'test', 'e2e@example.com');
    await createCourse(page, 'test', 'https://test', 'new course');
    await createLesson(page, 'newLesson');
  });

  cloneTest(
    'normalizes the folder name when cloning a repository',
    async ({ page }) => {
      await cloneRepo(
        page,
        'new Repo',
        PUBLIC_TEST_REPO,
        'main',
        'test',
        'test',
        'test user',
        'e2e@example.com',
        false,
      );
      await navigateToGitEditor(page);

      await verifyRepoName(page, 'new-repo');
    },
  );
}
