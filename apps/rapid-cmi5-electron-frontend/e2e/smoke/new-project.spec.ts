import { expect, Page, test } from './support/test';
import { createProject, openRecent, recentProject, showTool } from '../screens';

// The browser's private file system stands in for the author's folder. Its real
// handles show what a project leaves on the disk when it cannot be finished.

const parent = 'author-folder';
const project = { name: 'harbor', course: 'Harbor Safety' };
const slide = 'slide-1.md';

const dialog = (page: Page) => page.getByTestId('new-project-dialog');
const slideEditor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });

/** Lists every file and folder in the author's folder, without Git's own. */
const onDisk = (page: Page) =>
  page.evaluate(async (parent) => {
    const paths: string[] = [];
    const list = async (folder: FileSystemDirectoryHandle, path: string) => {
      for await (const [name, handle] of folder.entries()) {
        paths.push(path + name);
        if (handle instanceof FileSystemDirectoryHandle && name[0] !== '.')
          await list(handle, `${path}${name}/`);
      }
    };
    const root = await navigator.storage.getDirectory();
    await list(await root.getDirectoryHandle(parent, { create: true }), '');
    return paths.sort();
  }, parent);

/** Lets the next write of the slide fail, or keeps it waiting for ever. */
const stopSlide = (page: Page, how: 'fail' | 'wait') =>
  page.evaluate(
    ({ slide, how }) => {
      const file = FileSystemFileHandle.prototype;
      const { createWritable } = file;
      file.createWritable = async function (options) {
        if (this.name !== slide) return createWritable.call(this, options);
        file.createWritable = createWritable;
        document.documentElement.dataset.slideStopped = 'true';
        if (how === 'wait') await new Promise(() => undefined);
        throw new DOMException('Full', 'QuotaExceededError');
      };
    },
    { slide, how },
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript((folder) => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(folder, {
          create: true,
        }),
    });
  }, parent);
  await page.goto('/');
});

test('a new project opens on its first slide with its files staged', async ({
  page,
}) => {
  await createProject(page, project);
  await expect(dialog(page)).toBeHidden({ timeout: 30_000 });
  await expect(slideEditor(page)).toBeVisible();
  await showTool(page, 'git');
  const git = page.getByTestId('git-editor');
  await expect(git).toBeVisible();
  // The header and one row for each file.
  const rows = git.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(3);
  for (const file of [slide, 'RC5.yaml'])
    await expect(
      rows.filter({ hasText: file }).getByRole('checkbox'),
    ).toBeChecked();
});

test('a slide that cannot be written leaves no folder, and the next try works', async ({
  page,
}) => {
  await stopSlide(page, 'fail');
  await createProject(page, project);
  await expect(dialog(page).getByRole('alert')).toContainText(
    `${slide}": the disk is full.`,
    { timeout: 30_000 },
  );
  expect(await onDisk(page)).toEqual([]);

  await dialog(page)
    .getByRole('button', { name: /^(Create|Try again)$/ })
    .click();
  await expect(dialog(page)).toBeHidden({ timeout: 30_000 });
  await expect(slideEditor(page)).toBeVisible();
  await page.reload();
  await openRecent(page, project.name);
  await expect(slideEditor(page)).toBeVisible();
});

test('a reload halfway keeps the folder, and its name is refused after it', async ({
  page,
}) => {
  await stopSlide(page, 'wait');
  await createProject(page, project);
  await expect(page.locator('html')).toHaveAttribute(
    'data-slide-stopped',
    'true',
  );
  await page.reload();
  const left = await onDisk(page);
  expect(left).toContain('harbor');

  await expect(recentProject(page, project.name)).toBeHidden();
  await createProject(page, project);
  const name = dialog(page).getByRole('textbox', { name: /^Project name/ });
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  expect(await onDisk(page)).toEqual(left);
});
