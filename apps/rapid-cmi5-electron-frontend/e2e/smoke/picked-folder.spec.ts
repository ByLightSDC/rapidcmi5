import { expect, Page, test } from '@playwright/test';
import { settleOpening } from '@rapid-cmi5/storage-contract';
import { join } from 'node:path';
import {
  chooseProject,
  courseDirectory,
  createFirstCourse,
  readProjectFile,
  saveFiles,
} from './support/project';
import {
  projectMessage,
  recentProject,
  showTool,
  toRecentProjects,
} from '../screens';

// The private file system of the browser stands in for a folder on the disk of
// the author. Its handles are real, and the faults are put on their prototypes.
const slide = 'first/introduction/slide-1.md';
const diskIsFull = `"${slide}": the disk is full.`;
const isRefused = `"${slide}": the browser refused access to it.`;

const troubleNotice = (page: Page) => page.getByTestId('folder-trouble-notice');

async function typeText(page: Page, text: string) {
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill(`${text}\n`);
  await page
    .getByRole('button', { name: 'Edit Rich Text', exact: true })
    .click();
}

const closeDialog = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

/** Refuses a call on every slide until the returned function is called. */
async function refuse(
  page: Page,
  call: 'createWritable' | 'write' | 'close',
  error: string,
) {
  const undo = await page.evaluateHandle(
    ({ call, error }) => {
      const fail = async () => {
        throw new DOMException('Refused by the test.', error);
      };
      const files = FileSystemFileHandle.prototype;
      const create = files.createWritable;
      files.createWritable = async function (options) {
        if (!this.name.endsWith('.md')) return create.call(this, options);
        if (call === 'createWritable') return fail();
        const writer = await create.call(this, options);
        // A write that is refused can have stored a part.
        if (call === 'write') await writer.write('PART');
        writer[call] = fail;
        return writer;
      };
      return () => {
        files.createWritable = create;
      };
    },
    { call, error },
  );
  return () => undo.evaluate((run) => run());
}

/** Refuses to store the browser records whose keys start with one of these. */
const refuseRecords = (page: Page, prefixes: string[]) =>
  page.evaluate((prefixes) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (prefixes.some((prefix) => String(key).startsWith(prefix)))
        throw new DOMException('No space', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  }, prefixes);

test('a save that the disk refuses keeps the file and the text', async ({
  page,
}) => {
  await createFirstCourse(page);
  const before = await readProjectFile(page, slide);
  await typeText(page, 'Text to keep');

  for (const call of ['createWritable', 'write', 'close'] as const) {
    await test.step(`${call} is refused`, async () => {
      const allow = await refuse(page, call, 'QuotaExceededError');
      const dialog = await saveFiles(page);
      await expect(dialog.getByText(diskIsFull, { exact: true })).toBeVisible();
      expect(await readProjectFile(page, slide)).toBe(before);
      await allow();
      await closeDialog(page);
    });
  }

  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, slide)).toContain('Text to keep');
});

test('the author grants a lost permission and saves the same text', async ({
  page,
}) => {
  await createFirstCourse(page);
  await typeText(page, 'Text to keep');
  const allow = await refuse(page, 'createWritable', 'NotAllowedError');

  await test.step('a refusal while the permission stands is no reason to ask', async () => {
    const dialog = await saveFiles(page);
    await expect(dialog.getByText(isRefused, { exact: true })).toBeVisible();
    await expect(troubleNotice(page)).toBeHidden();
    await closeDialog(page);
  });

  await page.evaluate(() => {
    let state: PermissionState = 'prompt';
    Object.assign(FileSystemHandle.prototype, {
      queryPermission: async () => state,
      requestPermission: async () => {
        // The browser shows its question only right after a click.
        if (navigator.userActivation.isActive) state = 'granted';
        return state;
      },
    });
  });
  await saveFiles(page);
  await closeDialog(page);
  await expect(troubleNotice(page)).toContainText('needs permission to');
  await allow();
  await troubleNotice(page)
    .getByRole('button', { name: 'Grant access' })
    .click();
  await expect(troubleNotice(page)).toBeHidden();

  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, slide)).toContain('Text to keep');
});

test('a project whose folder does not answer opens from the folder that the author confirms', async ({
  page,
}) => {
  await createFirstCourse(page);
  // The author moved the project while the browser was closed.
  const readMoved = (path: string) =>
    page.evaluate(async (path) => {
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle('moved-project');
      return folder.getDirectoryHandle(path).then(
        () => true,
        () => false,
      );
    }, path);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const copy = async (
      from: FileSystemDirectoryHandle,
      to: FileSystemDirectoryHandle,
    ) => {
      for await (const entry of from.values()) {
        if (entry instanceof FileSystemDirectoryHandle) {
          await copy(
            entry,
            await to.getDirectoryHandle(entry.name, { create: true }),
          );
          continue;
        }
        if (!(entry instanceof FileSystemFileHandle))
          throw new Error('Expected a file in the project.');
        const file = await to.getFileHandle(entry.name, { create: true });
        const writer = await file.createWritable();
        await writer.write(await entry.getFile());
        await writer.close();
      }
    };
    const project = await root.getDirectoryHandle('local-project');
    const moved = await root.getDirectoryHandle('moved-project', {
      create: true,
    });
    await copy(project, moved);
    // A folder that has only desktop Git data is changed when it is opened.
    await moved.removeEntry('.rapid-git', { recursive: true });
    const git = await moved.getDirectoryHandle('.git', { create: true });
    await copy(await project.getDirectoryHandle('.rapid-git'), git);
  });
  await page.addInitScript(() => {
    const query = FileSystemHandle.prototype.queryPermission;
    FileSystemHandle.prototype.queryPermission = function (options) {
      return this.name === 'local-project'
        ? new Promise(() => undefined)
        : query.call(this, options);
    };
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(
          'moved-project',
        ),
    });
  });
  await page.goto('/');
  await chooseProject(page);
  const problem = projectMessage(page, 'This project did not answer in time.');
  await expect(problem).toBeVisible();
  // The storage contract reads a failed opening from the same row.
  expect(await settleOpening(page, expect)).toBe(
    'the editor showed the error "This project did not answer in time."',
  );

  const choose = () =>
    page
      .getByRole('button', { name: 'Project options for local-project' })
      .click()
      .then(() =>
        page.getByRole('menuitem', { name: 'Locate folder…' }).click(),
      );
  const question = page.getByRole('dialog', {
    name: 'Is this the right project?',
  });
  await choose();
  await expect(question).toContainText('moved-project');
  await expect(question).toContainText('first');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(problem).toBeVisible();
  expect(await readMoved('.rapid-git')).toBe(false);

  await choose();
  await question.getByRole('button', { name: 'Use this folder' }).click();
  await page.getByRole('button', { name: 'Copy and Open' }).click();
  await expect(courseDirectory(page)).toHaveValue('first');
  expect(await readMoved('.rapid-git')).toBe(true);
});

test('a project still saves when Recent cannot be updated', async ({
  page,
}) => {
  await createFirstCourse(page);
  await page.reload();
  await refuseRecords(page, ['courses/']);
  await chooseProject(page);
  await expect(courseDirectory(page)).toHaveValue('first');
  await expect(
    page.getByText('The project is open, but Recent could not be updated.'),
  ).toBeVisible();
  await typeText(page, 'Saved after opening');
  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, slide)).toContain('Saved after opening');
});

test('a project with an unfinished rename opens when the browser stores no records', async ({
  page,
}) => {
  await createFirstCourse(page);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('local-project');
    const file = await folder.getFileHandle('notes.md', { create: true });
    const writer = await file.createWritable();
    await writer.write('Keep this text');
    await writer.close();
  });
  await page.reload();
  await chooseProject(page);
  await expect(courseDirectory(page)).toHaveValue('first');
  await page.evaluate(() => {
    const remove = FileSystemDirectoryHandle.prototype.removeEntry;
    FileSystemDirectoryHandle.prototype.removeEntry = function (name, options) {
      if (name !== 'notes.md') return remove.call(this, name, options);
      document.documentElement.dataset.waiting = name;
      return new Promise(() => undefined);
    };
  });
  // The Files view waits for the code editor, which must not need the network.
  await page.route('**/vs/**', (route) =>
    route.fulfill({
      path: join(
        'node_modules/monaco-editor/min/vs',
        new URL(route.request().url()).pathname.split('/vs/')[1],
      ),
    }),
  );
  await showTool(page, 'files');
  await page
    .getByRole('tree')
    .getByText('notes.md', { exact: true })
    .click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Rename "notes.md"' })
    .getByRole('button')
    .click();
  const field = page.getByRole('menuitem').getByRole('textbox');
  await field.fill('Notes.md');
  await field.press('Enter');
  await expect(page.locator('html')).toHaveAttribute(
    'data-waiting',
    'notes.md',
  );

  // The tab closes before the old file is removed.
  await page.reload();
  await refuseRecords(page, ['temporary-names/', 'courses/']);
  await chooseProject(page);
  const warning = page.getByRole('dialog', { name: 'Unfinished rename' });
  await expect(warning).toContainText(
    'Both notes.md and .notes.md.renaming are kept.',
  );
  await warning.getByRole('button', { name: 'Ok' }).click();
  await expect(courseDirectory(page)).toHaveValue('first');
  const checkFiles = async () => {
    for (const name of ['notes.md', '.notes.md.renaming'])
      expect(await readProjectFile(page, name)).toBe('Keep this text');
  };
  await checkFiles();

  await page.reload();
  await chooseProject(page);
  await expect(courseDirectory(page)).toHaveValue('first');
  await checkFiles();
});

test('a project with an unfinished rename leaves the list after the reload that repairs it', async ({
  page,
}) => {
  await createFirstCourse(page);
  // The record of a rename that ended before its last step.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('local-project');
    const open = indexedDB.open('keyval-store');
    await new Promise((resolve) => (open.onsuccess = resolve));
    const store = open.result
      .transaction('keyval', 'readwrite')
      .objectStore('keyval');
    const keys = store.getAllKeys();
    await new Promise<void>((resolve) => {
      keys.onsuccess = () => {
        const course = keys.result
          .map(String)
          .find((key) => key.startsWith('courses/'));
        store.put(
          [
            {
              version: 1,
              operation: 'rename-1',
              folder,
              digest: '',
              copy: '.notes.md.renaming',
              originals: ['notes.md', 'Notes.md'],
            },
          ],
          `temporary-names/${course?.slice('courses/'.length)}`,
        );
        store.transaction.oncomplete = () => resolve();
      };
    });
    open.result.close();
  });
  const remove = async () => {
    await page
      .getByRole('button', { name: 'Project options for local-project' })
      .click();
    await page.getByRole('menuitem', { name: 'Remove from list' }).click();
  };
  const advice = projectMessage(
    page,
    /Save your work, reload this page and open the project to repair it\./,
  );
  await toRecentProjects(page);
  await remove();
  await expect(advice).toBeVisible();

  await page.reload();
  await chooseProject(page);
  await expect(courseDirectory(page)).toHaveValue('first');
  await toRecentProjects(page);
  await remove();
  await expect(recentProject(page, 'local-project')).toBeHidden();
});

test('discard restores the lesson and saving its deletion keeps unlisted slides', async ({
  page,
}) => {
  await createFirstCourse(page);
  await page.getByTestId('create-lesson').click();
  await page.getByTestId('field-auName').fill('Second');
  await page.getByTestId('submit-button').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(await saveFiles(page)).toBeHidden();
  await page.evaluate(async () => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['local-project', 'first', 'second'])
      folder = await folder.getDirectoryHandle(name);
    const file = await folder.getFileHandle('README.md', { create: true });
    const writer = await file.createWritable();
    await writer.write('Keep this text');
    await writer.close();
  });

  const remove = async () => {
    await page.getByRole('button', { name: 'lesson options' }).nth(1).click();
    await page.getByText('Delete Lesson', { exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await expect(
      page.getByTestId('course-tree').getByText('Second'),
    ).toBeHidden();
  };
  await remove();
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard' })
    .click();
  await expect(
    page.getByTestId('course-tree').getByText('Second'),
  ).toBeVisible();
  expect(await readProjectFile(page, 'first/second/slide-1.md')).not.toBeNull();

  await remove();
  // The notice waits for earlier ones and then goes by itself, maybe before a
  // slow save ends, so the test looks for it from the start of the save.
  const notice = expect(
    page.getByText(
      "The lesson is deleted. Its folder has slides that the course doesn't list, so they were kept: README.md.",
    ),
  ).toBeVisible({ timeout: 30_000 });
  await expect(await saveFiles(page)).toBeHidden();
  await notice;
  expect(await readProjectFile(page, 'first/second/slide-1.md')).toBeNull();
  expect(await readProjectFile(page, 'first/second/README.md')).toBe(
    'Keep this text',
  );
  expect(await readProjectFile(page, 'first/RC5.yaml')).not.toContain('Second');
});
