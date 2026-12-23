import { expect, Page, test } from '@playwright/test';
import {
  chooseProject,
  courseDirectory,
  createFirstCourse,
  readProjectFile,
  saveFiles,
} from './support/project';

// The private file system of the browser stands in for a folder on the disk of
// the author. Its handles are real, and the faults are put on their prototypes.
const slide = 'first/introduction/slide-1.md';
const diskIsFull = `"${slide}": the disk is full.`;
const isRefused = `"${slide}": the browser refused access to it.`;

const troubleNotice = (page: Page) => page.getByTestId('folder-trouble-notice');
const problemPanel = (page: Page) => page.getByTestId('folder-problem-panel');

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
        if (entry.kind === 'directory') {
          await copy(
            entry,
            await to.getDirectoryHandle(entry.name, { create: true }),
          );
          continue;
        }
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
  await expect(problemPanel(page)).toContainText('does not answer');

  const choose = () =>
    problemPanel(page).getByRole('button', { name: 'Choose folder' }).click();
  const question = page.getByRole('dialog', { name: 'Is this the project?' });
  await choose();
  await expect(question).toContainText('moved-project');
  await expect(question).toContainText('first');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(problemPanel(page)).toBeVisible();
  expect(await readMoved('.rapid-git')).toBe(false);

  await choose();
  await question.getByRole('button', { name: 'Use this folder' }).click();
  await page.getByRole('button', { name: 'Copy and Open' }).click();
  await expect(courseDirectory(page)).toHaveValue('first');
  expect(await readMoved('.rapid-git')).toBe(true);
});
