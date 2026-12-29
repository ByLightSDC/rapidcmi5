import {
  test,
  expect,
} from '../../rapid-cmi5-electron-frontend/e2e/electron/fixtures';
import {
  clickModalButton,
  waitForModalToClose,
  createRepo,
} from '../../rapid-cmi5-electron-frontend/e2e/e2e-utils.';
import { projectWorkflows } from '../../rapid-cmi5-electron-frontend/e2e/project-workflows';

test.describe('Electron App', () => {
  projectWorkflows(test);
  test('Should delete a project only after confirming its name', async ({
    page,
  }) => {
    const name = 'e2e-delete-repo';
    await createRepo(page, name, 'main', 'E2E Test', 'e2e@example.com');
    await page.getByRole('button', { name: 'options-menu' }).click();
    await page.getByText('Delete Project', { exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('button', { name: 'Delete', exact: true }),
    ).toBeDisabled();
    await dialog.getByTestId('field-name-confirmation').fill(name);
    await clickModalButton(page, 'Delete');
    await waitForModalToClose(page);
    await expect(
      page.getByRole('heading', { name: 'Projects Dashboard' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: new RegExp(name) }),
    ).toHaveCount(0);
  });
});
