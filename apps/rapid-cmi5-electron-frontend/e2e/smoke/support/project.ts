import { expect, Page } from '@playwright/test';
import {
  startNewCourse,
  openCourseOptions,
  createProject,
  openRecent,
} from '../../screens';

const project = 'local-project';

// The picker returns a real directory in this browser context, as in the local project smoke test.
/** Makes the project with its first course and lesson, which are then open. */
export async function createFirstCourse(page: Page, branch = 'main') {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  await createProject(page, {
    name: project,
    course: 'First',
    courseId: 'https://example.com/first',
    branch,
  });
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
}

/** Leaves a project without a course, for a case that brings its own files. */
export async function launchEmptyProject(page: Page) {
  await createFirstCourse(page);
  await page.evaluate(async (project) => {
    const folder = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle(project);
    await folder.removeEntry('first', { recursive: true });
    // Git must not list the removed files as deleted ones.
    const git = await folder.getDirectoryHandle('.rapid-git');
    await git.removeEntry('index');
  }, project);
}

export async function openProject(page: Page) {
  await page.goto('/');
  await chooseProject(page);
}

/** Opens the project from the recent ones on the page that is showing. */
export async function chooseProject(page: Page) {
  await openRecent(page, project);
}

/** The message of a tab that waits because another one writes the storage. */
export function waitingPanel(page: Page) {
  return page.getByTestId('storage-held-panel');
}

/** The message of a tab that no longer writes the project it had open. */
export function endNotice(page: Page) {
  return page.getByTestId('storage-lost-notice');
}

export async function askOtherTab(page: Page) {
  await waitingPanel(page)
    .getByRole('button', { name: 'Ask the other tab to hand over' })
    .click();
}

export async function saveFiles(page: Page) {
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  return confirmSaveFiles(page);
}

export async function confirmSaveFiles(page: Page) {
  const dialog = page.getByRole('dialog');
  const commit = dialog.getByRole('checkbox');
  // The message field is absent after a save without a commit.
  await expect(dialog.getByRole('textbox').or(commit).first()).toBeFocused();
  await commit.uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  return dialog;
}

export function courseDirectory(page: Page) {
  return page.getByRole('combobox', { name: 'Course Directory' });
}

export async function submitCourse(page: Page, name: string, id: string) {
  await startNewCourse(page);
  await page.getByTestId('field-courseName').fill(name);
  await openCourseOptions(page);
  await page.getByTestId('field-courseId').fill('https://example.com/' + id);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
}

export async function renameCourse(page: Page, name: string) {
  await page.getByRole('button', { name: 'course options' }).click();
  await page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Rename Course' })
    .click();
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await field.fill(name);
  await field.press('Enter');
}

/** Pastes a square of a color in the open slide, and gives the file content. */
export async function pasteImage(page: Page, name: string, color: string) {
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await page.bringToFront();
  await editor.click();
  const content =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="' +
    color +
    '"/></svg>';
  await editor.evaluate(
    (element, { name, content }) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(
        new File([content], name, { type: 'image/svg+xml' }),
      );
      element.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, clipboardData }),
      );
    },
    { name, content },
  );
  return content;
}

/** The folder of the images in the first course. */
export const imageFolder = 'first/introduction/Assets/Images/';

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

/**
 * Holds the first call that creates a file or a folder, that removes one, or
 * that looks whether something has the name already, until the test lets it go
 * on.
 */
export async function pauseCreation(
  page: Page,
  target: string,
  kind: 'folder' | 'file' | 'lookup' | 'removal',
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
      const remove = prototype.removeEntry;
      const hold = async () => {
        prototype.getDirectoryHandle = getDirectory;
        prototype.getFileHandle = getFile;
        prototype.removeEntry = remove;
        document.documentElement.dataset.waiting = target;
        await waiting;
      };
      if (kind === 'removal') {
        prototype.removeEntry = async function (name, options) {
          if (name === target) await hold();
          return remove.call(this, name, options);
        };
      } else if (kind !== 'file') {
        prototype.getDirectoryHandle = async function (name, options) {
          const isCreation = options?.create === true;
          if (isCreation === (kind === 'folder') && name === target) {
            await hold();
          }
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

/** Holds the Save shortcut and checks that neither press reaches the browser. */
export async function holdSave(page: Page) {
  const keys = await page.evaluateHandle(() => {
    const events: KeyboardEvent[] = [];
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 's') events.push(event);
      },
      true,
    );
    return events;
  });
  await page.keyboard.down('Control');
  await page.keyboard.down('s');
  await page.keyboard.down('s');
  await page.keyboard.up('s');
  await page.keyboard.up('Control');
  expect(
    await keys.evaluate((events) =>
      events.map((event) => event.defaultPrevented),
    ),
  ).toEqual([true, true]);
}
