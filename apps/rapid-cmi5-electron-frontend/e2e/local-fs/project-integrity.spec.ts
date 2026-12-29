import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import * as git from 'isomorphic-git';
import { parse } from 'yaml';
import {
  clickModalButton,
  createCourse,
  createRepo,
  openSaveModal,
  selectFirstTreeNodeInDesigner,
  selectRecentRepo,
  uncheckAutoCommit,
  verifyRepoName,
  waitForModalToClose,
} from '../e2e-utils.';
import { expect, test } from './fixtures';

test('rejects a non-project folder and can open a valid project afterward', async ({
  localFolder,
}) => {
  const { page, folder } = localFolder;
  await localFolder.selectFolder(folder);
  await fs.writeFile(join(folder, 'notes.txt'), 'Keep this file');
  await page.getByTestId('open-repo-button').click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Please choose a valid Rapid CMI5 project');
  await alert.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('recent-projects-card')).toContainText(
    'No recent projects yet',
  );
  expect(await fs.readdir(folder)).toEqual(['notes.txt']);

  await createRepo(page, 'retry', 'main', 'E2E', 'e2e@example.com');
  await page.getByTestId('repo-selection-button').click();
  await localFolder.selectFolder(join(folder, 'retry'));
  await page.getByTestId('open-repo-button').click();
  await verifyRepoName(page, 'retry');
  await expect(
    page.getByRole('treeitem', { name: /Introduction/ }),
  ).toBeVisible();
  expect(await fs.readFile(join(folder, 'notes.txt'), 'utf8')).toBe(
    'Keep this file',
  );
});

test('legacy project migration respects cancel and preserves history and staging on retry', async ({
  localFolder,
}) => {
  const { page } = localFolder;
  const dir = join(localFolder.folder, 'legacy');
  const desktop = { fs: { promises: fs }, dir };
  const browser = { ...desktop, gitdir: join(dir, '.rapid-git') };
  const filepath = 'lesson.md';
  await fs.mkdir(dir);
  await git.init({ ...desktop, defaultBranch: 'main' });
  await fs.writeFile(join(dir, filepath), 'First version');
  await git.add({ ...desktop, filepath });
  const oid = await git.commit({
    ...desktop,
    author: { name: 'E2E', email: 'e2e@example.com' },
    message: 'Initial lesson',
  });
  await fs.writeFile(join(dir, filepath), 'Staged revision');
  await git.add({ ...desktop, filepath });
  const index = await fs.readFile(join(dir, '.git', 'index'));

  await localFolder.selectFolder(dir);
  const open = page.getByTestId('open-repo-button');
  await open.click();
  await clickModalButton(page, 'Cancel');
  await waitForModalToClose(page);
  await expect(open).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await fs.readdir(dir)).not.toContain('.rapid-git');

  await open.click();
  await page.getByRole('button', { name: 'Copy and Open' }).click();
  await verifyRepoName(page, 'legacy');
  expect(await git.resolveRef({ ...browser, ref: 'HEAD' })).toBe(oid);
  expect(await git.status({ ...browser, filepath })).toBe('modified');
  expect(await fs.readFile(join(dir, '.git', 'index'))).toEqual(index);
  expect(await fs.readFile(join(dir, filepath), 'utf8')).toBe(
    'Staged revision',
  );
  expect(await fs.readdir(browser.gitdir)).not.toContain(
    'migration-in-progress',
  );

  const reopened = await localFolder.restart();
  await selectRecentRepo(reopened, 'legacy');
  await verifyRepoName(reopened, 'legacy');
  await expect(reopened.getByRole('dialog')).toHaveCount(0);
});

test('canceling then saving a course switch keeps edits in the original course', async ({
  localFolder,
}) => {
  const { page, folder } = localFolder;
  await localFolder.selectFolder(folder);
  const repo = 'two-courses';
  await createRepo(page, repo, 'main', 'E2E', 'e2e@example.com');
  const introPath = join(folder, repo, 'introduction', 'RC5.yaml');
  const intro = await fs.readFile(introPath, 'utf8');
  await createCourse(page, 'advanced', 'https://example.com/advanced', '');
  await selectFirstTreeNodeInDesigner(page);
  await page.getByRole('button', { name: 'Add Slide', exact: true }).click();
  const slides = page.getByRole('treeitem', { level: 2 });
  await expect(slides).toHaveCount(2);

  const course = page.getByRole('combobox', { name: 'Course Directory' });
  const chooseIntro = async () => {
    await course.click();
    await page
      .getByRole('option', { name: 'introduction', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
  };
  await chooseIntro();
  await clickModalButton(page, 'Cancel');
  await waitForModalToClose(page);
  await expect(course).toHaveValue('advanced');
  await expect(slides).toHaveCount(2);

  await chooseIntro();
  await uncheckAutoCommit(page);
  await clickModalButton(page, 'Save');
  await waitForModalToClose(page);
  await expect(course).toHaveValue('introduction');
  await selectFirstTreeNodeInDesigner(page);
  await expect(slides).toHaveCount(1);
  expect(await fs.readFile(introPath, 'utf8')).toBe(intro);

  await course.click();
  await page.getByRole('option', { name: 'advanced', exact: true }).click();
  await expect(course).toHaveValue('advanced');
  await selectFirstTreeNodeInDesigner(page);
  await expect(slides).toHaveCount(2);
});

test('deleting a saved slide removes only its file and manifest entry after save', async ({
  localFolder,
}) => {
  const { page, folder } = localFolder;
  await localFolder.selectFolder(folder);
  const repo = 'local-deletion';
  await createRepo(page, repo, 'main', 'E2E', 'e2e@example.com');
  const root = join(folder, repo);
  const manifest = join(root, 'introduction', 'RC5.yaml');
  const slidePaths = async (): Promise<string[]> => {
    const data = parse(await fs.readFile(manifest, 'utf8'));
    return data.blocks[0].aus[0].slides.map(
      ({ filepath }: { filepath: string }) => filepath,
    );
  };
  const save = async () => {
    await openSaveModal(page);
    await uncheckAutoCommit(page);
    await clickModalButton(page, 'Save');
    await waitForModalToClose(page);
  };

  await selectFirstTreeNodeInDesigner(page);
  await page.getByRole('button', { name: 'Add Slide', exact: true }).click();
  const slides = page.getByRole('treeitem', { level: 2 });
  await expect(slides).toHaveCount(2);
  await save();
  const paths = await slidePaths();
  expect(paths).toHaveLength(2);
  const first = await fs.readFile(join(root, paths[0]), 'utf8');
  const second = join(root, paths[1]);
  const before = await fs.readFile(second, 'utf8');

  await slides.nth(1).click();
  await page.getByRole('button', { name: 'Delete Slide', exact: true }).click();
  await expect(slides).toHaveCount(1);
  await openSaveModal(page);
  await clickModalButton(page, 'Cancel');
  await waitForModalToClose(page);
  expect(await slidePaths()).toEqual(paths);
  expect(await fs.readFile(second, 'utf8')).toBe(before);

  await save();
  expect(await slidePaths()).toEqual([paths[0]]);
  await expect(fs.stat(second)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await fs.readFile(join(root, paths[0]), 'utf8')).toBe(first);
});
