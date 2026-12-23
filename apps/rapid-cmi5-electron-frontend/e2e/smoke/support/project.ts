import { expect, Page } from '@playwright/test';

const project = 'local-project';

// The picker returns a real directory in this browser context, as in the local project smoke test.
export async function launchProject(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('create-repo-button').click();
  await page.getByTestId('field-repoDirName').fill(project);
  await page.getByTestId('field-repoBranch').fill('main');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(
    page.getByText('Please create or open a course to begin editing'),
  ).toBeVisible();
}

export async function openProject(page: Page) {
  await page.goto('/');
  await page
    .getByTestId('recent-projects-card')
    .getByRole('button', { name: new RegExp('^' + project) })
    .click();
}

export function courseDirectory(page: Page) {
  return page.getByRole('combobox', { name: 'Course Directory' });
}

export async function submitCourse(page: Page, name: string, id: string) {
  await page.getByRole('button', { name: 'create new course' }).click();
  await page.getByTestId('field-courseName').fill(name);
  await page.getByTestId('field-courseId').fill('https://example.com/' + id);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
}

export async function createFirstCourse(page: Page) {
  await launchProject(page);
  await submitCourse(page, 'First', 'first');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
}

export async function renameCourse(page: Page, name: string) {
  await page.getByRole('button', { name: 'course options' }).click();
  await page
    .getByRole('menu')
    .getByRole('button', { name: 'Rename Course' })
    .click();
  const field = page.getByRole('menuitem').getByRole('textbox');
  await field.fill(name);
  await field.press('Enter');
}

// A save that replaces the file during a read makes Chromium refuse that read.
// Only a poll may set duringSave, because it gets null and reads again.
export function readProjectFile(
  page: Page,
  path: string,
  { duringSave = false } = {},
) {
  return page.evaluate(
    async ({ project, path, duringSave }) => {
      const parts = path.split('/');
      const file = parts.pop();
      if (!file) throw new Error('Missing file name.');
      let folder = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(project);
      try {
        for (const name of parts)
          folder = await folder.getDirectoryHandle(name);
        return await (
          await (await folder.getFileHandle(file)).getFile()
        ).text();
      } catch (error) {
        if (error instanceof DOMException) {
          if (error.name === 'NotFoundError') return null;
          if (duringSave && error.name === 'NotReadableError') return null;
        }
        throw error;
      }
    },
    { project, path, duringSave },
  );
}

export async function pauseCreation(
  page: Page,
  target: string,
  kind: 'folder' | 'file',
) {
  const release = await page.evaluateHandle(
    ({ target, kind }) => {
      let resume: () => void;
      const waiting = new Promise<void>((resolve) => {
        resume = resolve;
      });
      const prototype = FileSystemDirectoryHandle.prototype;
      const getDirectory = prototype.getDirectoryHandle;
      const getFile = prototype.getFileHandle;
      const hold = async () => {
        prototype.getDirectoryHandle = getDirectory;
        prototype.getFileHandle = getFile;
        document.documentElement.dataset.waiting = target;
        await waiting;
      };
      if (kind === 'folder') {
        prototype.getDirectoryHandle = async function (name, options) {
          if (options?.create && name === target) await hold();
          return getDirectory.call(this, name, options);
        };
      } else {
        prototype.getFileHandle = async function (name, options) {
          if (options?.create && name === target) await hold();
          return getFile.call(this, name, options);
        };
      }
      return () => resume();
    },
    { target, kind },
  );
  return {
    wait: () =>
      expect(page.locator('html')).toHaveAttribute('data-waiting', target),
    resume: async () => {
      await release.evaluate((resume) => resume());
      await release.dispose();
    },
  };
}
