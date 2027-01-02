import {
  previewButton,
  lessonPreview,
  backToEditor,
  courseButton,
  openCourseList,
  saveCourse,
  commitSavedFiles,
  expandFileFolder,
  chooseInsert,
  courseInFolder,
  startNewCourse,
  openAdvancedCourseFields,
  chooseInProjectMenu,
  createProject as submitProject,
  newProjectButton,
  openRecent,
  showTool,
  toolButton,
  toRecentProjects,
} from '../screens';
import { readFile as readDownload } from 'node:fs/promises';
import { expect, Page, test } from './support/test';
import { load } from 'js-yaml';
import {
  askOtherTab,
  createFirstCourse,
  holdSave,
  openProject,
  saveFiles,
  waitingPanel,
} from './support/project';

/** Makes the project with this course, which is then open. */
async function createProject(page: Page, course: string) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  await submitProject(page, { name: 'workshop', course });
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
}

const draft = 'Unfinished';

async function createCourse(page: Page, name: string) {
  await startNewCourse(page);
  await page.getByTestId('field-courseName').fill(name);
  await openAdvancedCourseFields(page);
  await page
    .getByTestId('field-courseId')
    .fill(`https://example.com/${name.toLowerCase()}`);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
  await expect(courseButton(page)).toHaveText(name);
}

async function openFile(page: Page, withSecondCourse = false) {
  await createProject(page, withSecondCourse ? 'Coast' : 'Maps');
  if (withSecondCourse) {
    await createCourse(page, 'Maps');
    await page.getByRole('textbox', { name: 'editable markdown' }).click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' Atlas');
    await saveCourse(page);
    await commitSavedFiles(page, 'Save the maps course');
  }
  await showTool(page, 'files');
  const tree = page.getByRole('tree');
  await expandFileFolder(tree.getByText('maps', { exact: true }));
  await expandFileFolder(tree.getByText('introduction', { exact: true }));
  const slide = tree.getByText('slide-1.md', { exact: true });
  await slide.click();
  return { slide, tree };
}

/** Opens a file that no course names, which Project Files may move. */
async function openNotes(page: Page) {
  await createProject(page, 'Maps');
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const project = await root.getDirectoryHandle('workshop');
    const course = await project.getDirectoryHandle('maps');
    const folder = await course.getDirectoryHandle('extra', { create: true });
    const file = await folder.getFileHandle('notes.md', { create: true });
    const writer = await file.createWritable();
    await writer.write('# Slide notes');
    await writer.close();
  });
  await page.reload();
  await openRecent(page, 'workshop');
  await showTool(page, 'files');
  const tree = page.getByRole('tree');
  await expandFileFolder(tree.getByText('maps', { exact: true }));
  await expandFileFolder(tree.getByText('extra', { exact: true }));
  const slide = tree.getByText('notes.md', { exact: true });
  await slide.click();
  return { slide, tree };
}

async function editFile(
  page: Page,
  withSecondCourse = false,
  open = () => openFile(page, withSecondCourse),
) {
  const { slide, tree } = await open();
  const line = page.locator('.monaco-editor .view-lines .view-line').first();
  await expect(line).toContainText('Slide');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await line.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(draft);
  await expect(line).toHaveText(draft);
  await expect(save).toBeEnabled();
  return { save, slide, line, tree };
}

const slideOnDisk = (page: Page) => readFile(page, slidePath);

async function saveAndRefresh(page: Page, deny: boolean) {
  const { save, slide, line } = await editFile(page);
  if (deny) {
    await page.evaluate(() => {
      const proto = FileSystemDirectoryHandle.prototype;
      const keys = proto.keys;
      proto.keys = function () {
        const { dataset } = document.documentElement;
        // The courses are listed too, so every listing fails until it is allowed.
        if (this.name === 'workshop' && !dataset.allowed) {
          dataset.denied = 'true';
          throw new DOMException('Cannot list project', 'NotAllowedError');
        }
        return keys.call(this);
      };
    });
  }
  await save.click();
  if (deny)
    await expect(page.locator('html')).toHaveAttribute('data-denied', 'true');
  await expect(save).toBeDisabled();
  // The dialog of the save closes after the tree was read again.
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await slideOnDisk(page)).toBe(draft);
  await expect(line).toHaveText(draft);
  return slide;
}

async function useAppOnly(page: Page, baseURL: string | undefined) {
  if (!baseURL) throw new Error('The app URL is missing.');
  const origin = new URL(baseURL).origin;
  await page
    .context()
    .route('**/*', (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
}

test('the selected file stays in the tree after a save without a connection', async ({
  page,
  baseURL,
}) => {
  await useAppOnly(page, baseURL);
  const slide = await saveAndRefresh(page, false);
  await expect(slide).toBeVisible();
});

test('the selected file stays in the tree when listing fails', async ({
  page,
}) => {
  const slide = await saveAndRefresh(page, true);
  const visible = await slide.isVisible();
  // The author loses sight of the open file when its folder cannot be listed.
  test.fail(true, 'A failed refresh removes the file tree.');
  expect(visible).toBe(true);
});

test('a failed listing explains why the tree could not refresh', async ({
  page,
}) => {
  await saveAndRefresh(page, true);
  const error = page.getByText(
    /could not (list|read|refresh)|failed to (load|refresh|read)|cannot list/i,
  );
  const visible = await error.isVisible();
  // The author gets no explanation for the empty project tree.
  test.fail(true, 'The failed listing is silent.');
  expect(visible).toBe(true);
});

test('an author can retry a failed listing', async ({ page }) => {
  const slide = await saveAndRefresh(page, true);
  const retry = page.getByRole('button', { name: /retry|try again/i });
  const offered = await retry.isVisible();
  if (offered) {
    // A new file distinguishes a fresh listing from the previous tree.
    await page.evaluate(async () => {
      document.documentElement.dataset.allowed = 'true';
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle('workshop');
      await folder.getFileHandle('added.txt', { create: true });
    });
    await retry.click();
    await expect(page.getByRole('tree').getByText('added.txt')).toBeVisible();
    await expect(slide).toBeVisible();
  }
  // The author has no way to retry the missing listing.
  test.fail(true, 'Files offers no retry after a failed refresh.');
  expect(offered).toBe(true);
});

async function reopenFile(page: Page, edit: 'saved' | 'refused' | 'unsaved') {
  const { save, line } = await editFile(page);
  if (edit === 'refused') {
    const original = await slideOnDisk(page);
    await refuseWrite(page);
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toContainText(
      /write|folder|permission|access|denied/i,
    );
    await expect(page.locator('html')).toHaveAttribute('data-refused', 'true');
    await dialog.getByText('Cancel').click();
    expect(await slideOnDisk(page)).toBe(original);
    await expect(line).toHaveText(draft);
    await expect(save).toBeEnabled();
  } else if (edit === 'saved') {
    await save.click();
    await expect(save).toBeDisabled();
    expect(await slideOnDisk(page)).toBe(draft);
  }
  await showTool(page, 'git');
  const git = page.getByTestId('git-editor');
  const cancel = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' });
  await expect(git.or(cancel)).toBeVisible();
  if (edit !== 'saved' && (await cancel.isVisible())) {
    await cancel.click();
    await expect(cancel).toBeHidden();
  } else {
    await expect(git).toBeVisible();
    await showTool(page, 'files');
  }
  await expect(line).toHaveText(/Unfinished|Slide/);
  const displayed = (await line.innerText()).replace(/\u00a0/g, ' ');
  return {
    displayed,
    pending: await save.isEnabled(),
    saved: await slideOnDisk(page),
  };
}

test('after a successful write Files shows the saved text on return', async ({
  page,
}) => {
  const { displayed, pending, saved } = await reopenFile(page, 'saved');
  expect(pending).toBe(false);
  expect(displayed).toBe(saved);
});

test('a refused edit does not appear saved on return to Files', async ({
  page,
}) => {
  const { displayed, pending, saved } = await reopenFile(page, 'refused');
  expect(pending).toBe(true);
  expect(displayed).toBe(draft);
  expect(saved).not.toBe(draft);
  await showTool(page, 'git');
  await question(page).getByText('Discard').click();
  await expect(page.getByTestId('git-editor')).toBeVisible();
  await showTool(page, 'files');
  await expect(page.locator('.view-lines')).toHaveText('# Slide');
  await expect(button(page, 'Save')).toBeDisabled();
});

test('an author can keep an unsaved edit when switching views', async ({
  page,
}) => {
  const { displayed } = await reopenFile(page, 'unsaved');
  expect(displayed).toBe(draft);
});

async function changeFile(page: Page, saved: boolean) {
  const { save, slide, line, tree } = await editFile(page);
  if (saved) {
    await save.click();
    await expect(save).toBeDisabled();
  }
  await tree.getByText('RC5.yaml').click();
  const cancel = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' });
  await expect(
    cancel.or(line.filter({ hasText: /course|blocks/i })),
  ).toBeVisible();
  if (await cancel.isVisible()) await cancel.click();
  else await slide.click();
  await expect(line).toHaveText(/Slide|Unfinished/);
  return line.innerText();
}

test.describe('changing files', () => {
  // The text editor can still be placing its pinned lines for the long file when
  // the shorter one replaces its text. It then raises this error, which changes
  // nothing that an author sees.
  test.use({ expectedPageErrors: ['Illegal value for lineNumber'] });

  test('a saved edit survives changing files', async ({ page }) => {
    expect(await changeFile(page, true)).toBe(draft);
  });
});

test('an author can keep an unsaved edit when changing files', async ({
  page,
}) => {
  const text = await changeFile(page, false);
  expect(text).toBe(draft);
});

test('Files offers editable plain text if the editor cannot load', async ({
  page,
}) => {
  await page.route('**/vs/loader.js', (route) => route.abort());
  await openFile(page);
  await expect(
    page.getByRole('alert').filter({ hasText: 'plain text' }),
  ).toBeVisible();
  const text = page.getByRole('textbox', { name: 'Plain text' });
  await expect(text).toHaveValue(/Slide/);
  await text.fill(draft);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => slideOnDisk(page)).toBe(draft);
});

test('leaving plain text with an unsaved edit asks to save it first', async ({
  page,
}) => {
  await page.route('**/vs/loader.js', (route) => route.abort());
  await openFile(page);
  const text = page.getByRole('textbox', { name: 'Plain text' });
  await expect(text).toHaveValue(/Slide/);
  await expect(button(page, 'Save')).toBeDisabled();
  await text.fill(draft);
  await expect(button(page, 'Save')).toBeEnabled();
  await leave(page, 'Source Control');
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(question(page)).toBeHidden();
  await expect(text).toHaveValue(draft);
  expect(await slideOnDisk(page)).toBe('# Slide');
  await leave(page, 'Source Control');
  await question(page)
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(page.getByTestId('git-editor')).toBeVisible();
  expect(await slideOnDisk(page)).toBe(draft);
});

test('the licences of the text editor are served beside its files', async ({
  request,
}) => {
  for (const [file, text] of [
    ['LICENSE', 'Microsoft Corporation'],
    ['ThirdPartyNotices.txt', 'THIRD-PARTY SOFTWARE NOTICES'],
  ])
    expect(await (await request.get(`/assets/vs/${file}`)).text()).toContain(
      text,
    );
});

test('Files loads the editor on a later opening after failed loads', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The loader and the main script each fail once, then the server answers.
  await page.route('**/vs/loader.js', (route) => route.abort(), { times: 1 });
  await page.route('**/vs/editor/editor.main.js', (route) => route.abort(), {
    times: 1,
  });
  const notice = page.getByRole('alert').filter({ hasText: 'plain text' });
  const git = page.getByTestId('git-editor');
  const reopen = async () => {
    await showTool(page, 'git');
    await expect(git).toBeVisible();
    await showTool(page, 'files');
  };
  await openFile(page);
  await expect(notice).toBeVisible();
  const mainFailed = page.waitForEvent('requestfailed', {
    predicate: (request) => request.url().endsWith('/vs/editor/editor.main.js'),
    timeout: 15_000,
  });
  await reopen();
  await mainFailed;
  await expect(notice).toBeVisible();
  await reopen();
  await expect(
    page.locator('.monaco-editor .view-lines .view-line').first(),
  ).toContainText('Slide');
  await expect(notice).toBeHidden();
  expect(errors).toEqual([]);
});

test('plain text keeps an edit when the stalled editor arrives late', async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/vs/editor/editor.main.js', async (route) => {
    await held;
    await route.continue();
  });
  await openFile(page);
  const text = page.getByRole('textbox', { name: 'Plain text' });
  // Plain text appears after the editor has had 15 seconds to load.
  await expect(text).toHaveValue(/Slide/, { timeout: 30_000 });
  await text.fill(draft);
  release();
  // The editor sets this global when its main script has run.
  await page.waitForFunction(() => 'monaco' in window);
  // Two frames give the page time to draw a late editor.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(text).toHaveValue(draft, { timeout: 1_000 });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => slideOnDisk(page)).toBe(draft);
});

test.describe('the text editor of a code runner', () => {
  // The list of suggestions of the text editor can report this while an author types.
  test.use({ expectedPageErrors: ['ListError [SuggestWidget]'] });

  test('Code Runner edits Python without a connection', async ({
    page,
    baseURL,
  }) => {
    await useAppOnly(page, baseURL);
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/vs/')) requests.push(request.url());
    });
    await createProject(page, 'Maps');
    expect(requests).toEqual([]);
    const slide = page.getByRole('textbox', { name: 'editable markdown' });
    await slide.click();
    await slide.press('ControlOrMeta+End');
    const library = page.locator('#block-library');
    if (!(await library.isVisible())) await chooseInsert(page, 'Block Library');
    await library.getByTestId('insert-activity-codeRunner').click();
    await page.getByRole('button', { name: 'Close Block Library' }).click();
    const editor = page.locator('.monaco-editor').filter({
      has: page.getByRole('textbox', { name: 'Starter code' }),
    });
    const line = editor.locator('.view-line').first();
    await expect(line).toBeVisible();
    await expect(line).toHaveText('');
    await line.click();
    await page.keyboard.type('return 42');
    await expect(line).toHaveText('return 42');
    await expect
      .poll(() =>
        line
          .locator('span')
          .evaluateAll(
            (tokens) =>
              new Set(tokens.map((token) => getComputedStyle(token).color))
                .size,
          ),
      )
      .toBeGreaterThan(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(line).toHaveText('return');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(line).toHaveText('');
  });
});

test('closing the tab asks before dropping a file edit', async ({ page }) => {
  const { line, save } = await editFile(page);
  const close = async () => {
    const outcome = new Promise<string>((resolve) => {
      page.once('close', () => resolve('closed'));
      page.once('dialog', async (dialog) => {
        await dialog.dismiss();
        resolve(dialog.type());
      });
    });
    await page.close({ runBeforeUnload: true });
    return outcome;
  };
  expect(await close()).toBe('beforeunload');
  await expect(line).toHaveText(draft);
  await save.click();
  await expect(save).toBeDisabled();
  expect(await slideOnDisk(page)).toBe(draft);
  expect(await close()).toBe('closed');
});

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const question = (page: Page) =>
  page.getByRole('dialog').filter({ hasText: 'Save your changes?' });
const slidePath = 'maps/introduction/slide-1.md';
const notesPath = 'maps/extra/notes.md';

async function readFile(page: Page, path: string) {
  return page.evaluate(async (path) => {
    let folder = await navigator.storage.getDirectory();
    const parts = ('workshop/' + path).split('/');
    try {
      for (const name of parts.slice(0, -1))
        folder = await folder.getDirectoryHandle(name);
      const file = await folder.getFileHandle(parts[parts.length - 1]);
      // The file can be deleted between these two steps.
      return await (await file.getFile()).text();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError')
        return null;
      throw error;
    }
  }, path);
}

async function refuseWrite(page: Page, path = slidePath) {
  await page.evaluate((name) => {
    const proto = FileSystemFileHandle.prototype;
    const create = proto.createWritable;
    proto.createWritable = async function (options) {
      if (this.name === name) {
        proto.createWritable = create;
        document.documentElement.dataset.refused = 'true';
        throw new DOMException('Cannot write file', 'NotAllowedError');
      }
      return create.call(this, options);
    };
  }, path.split('/').pop());
}

const exits = [
  'Course outline',
  'Source Control',
  'Recent projects',
  'Close project',
  'Close',
  'another file',
  'create file',
  'create folder',
  'drop',
  'rename file',
  'rename folder',
  'delete file',
  'delete folder',
  'paste',
] as const;

async function leave(page: Page, exit: (typeof exits)[number]) {
  const tree = page.getByRole('tree');
  const item = (name: string) => tree.getByText(name, { exact: true });
  const menu = page.getByRole('menu');
  const folder = item('introduction');
  const slide = item('slide-1.md');
  if (exit === 'Course outline') return showTool(page, 'design');
  if (exit === 'Source Control') return showTool(page, 'git');
  if (exit === 'Close project') return chooseInProjectMenu(page, exit);
  if (exit === 'another file') return item('RC5.yaml').click();
  if (exit === 'drop') {
    return folder.evaluate((element) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['first'], 'one.txt'));
      dataTransfer.items.add(new File(['second'], 'two.txt'));
      element.dispatchEvent(
        new DragEvent('drop', { bubbles: true, dataTransfer }),
      );
      dataTransfer.items.clear();
    });
  }
  if (exit.startsWith('create')) {
    const file = exit === 'create file';
    await folder
      .locator('../..')
      .getByRole('button', { name: file ? 'Create File' : 'Create Folder' })
      .click();
    const input = page.getByPlaceholder(file ? 'File name' : 'Folder name');
    await input.fill(file ? 'new.txt' : 'new');
    return input.press('Enter');
  }
  if (exit === 'paste') {
    await slide.click({ button: 'right' });
    await menu.getByText('Copy').click();
    await item('maps').click({ button: 'right' });
    return menu.getByText('Paste').click();
  }
  if (exit.startsWith('rename') || exit.startsWith('delete')) {
    const file = exit.endsWith('file');
    await item(file ? 'notes.md' : 'extra').click({ button: 'right' });
    if (exit.startsWith('delete')) {
      await menu.getByTestId('DeleteIcon').click();
      return menu.getByTestId('CheckIcon').click();
    }
    await menu.getByTestId('EditIcon').click();
    const input = menu.getByRole('textbox');
    await input.fill(file ? 'moved.md' : 'moved');
    return input.press('Enter');
  }
  return button(page, exit).click();
}

for (const exit of exits) {
  for (const choice of ['Discard', 'Save']) {
    test(`${exit} continues after choosing ${choice} for the open file`, async ({
      page,
    }) => {
      const moves = exit.startsWith('rename') || exit.startsWith('delete');
      const openPath = moves ? notesPath : slidePath;
      const { line, save } = await editFile(
        page,
        false,
        moves ? () => openNotes(page) : undefined,
      );
      const original = await readFile(page, openPath);
      const dialog = question(page);
      const choose = (name: string) =>
        dialog.getByRole('button', { name, exact: true }).click();
      await leave(page, exit);
      await expect(dialog).toBeVisible();
      if (choice === 'Save') {
        await choose('Cancel');
        await expect(line).toHaveText(draft);
        await expect(save).toBeEnabled();
        await refuseWrite(page, openPath);
        await leave(page, exit);
        await choose('Save');
        await expect(dialog.getByRole('alert')).toContainText(
          /write|denied|folder|access|permission/i,
        );
        expect(await readFile(page, openPath)).toBe(original);
        await expect(page.locator('.view-lines')).toHaveText(draft);
      }
      await choose(choice);
      await expect(dialog).toBeHidden();
      const text = choice === 'Save' ? draft : original;
      const path =
        exit === 'rename file'
          ? 'maps/extra/moved.md'
          : exit === 'rename folder'
            ? 'maps/moved/notes.md'
            : openPath;
      await expect
        .poll(() => readFile(page, path))
        .toBe(exit.startsWith('delete') ? null : text);
      if (
        exit === 'drop' ||
        exit === 'create file' ||
        exit === 'create folder'
      ) {
        await expect(
          page
            .getByRole('tree')
            .getByText(
              exit === 'drop'
                ? 'two.txt'
                : exit === 'create file'
                  ? 'new.txt'
                  : 'new',
              { exact: true },
            ),
        ).toBeVisible();
        if (exit === 'drop') {
          expect(await readFile(page, 'maps/introduction/one.txt')).toBe(
            'first',
          );
          expect(await readFile(page, 'maps/introduction/two.txt')).toBe(
            'second',
          );
        }
      }
      if (exit === 'paste')
        await expect.poll(() => readFile(page, 'maps/slide-1.md')).toBe(text);
      if (exit === 'Course outline')
        await expect(
          page.getByRole('textbox', { name: 'editable markdown' }),
        ).toContainText(choice === 'Save' ? draft : 'Slide');
      if (exit === 'Source Control')
        await expect(page.getByTestId('git-editor')).toBeVisible();
      if (exit === 'Recent projects' || exit === 'Close project')
        await expect(newProjectButton(page)).toBeVisible();
      if (exit === 'another file')
        await expect(line).toHaveText(/course|blocks/i);
      if (
        exit.startsWith('delete') ||
        exit.startsWith('rename') ||
        exit === 'Close'
      )
        await expect(button(page, 'Close')).toBeHidden();
    });
  }
}

test('a slide save preserves the text saved in Project Files', async ({
  page,
}) => {
  const { save } = await editFile(page);
  await save.click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(save).toBeDisabled();
  expect(await readFile(page, slidePath)).toBe(draft);
  await showTool(page, 'design');
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('InDesigner');
  await saveCourse(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await readFile(page, slidePath)).toContain(draft + 'InDesigner');
});

const closedNotice = (page: Page) =>
  page.getByText(
    'The course "maps" could not be read, so it is closed for now',
  );

async function saveInvalidCourse(page: Page, withSecondCourse = false) {
  const { tree } = await editFile(page, withSecondCourse);
  const path = 'maps/RC5.yaml';
  const original = await readFile(page, path);
  if (!original) throw new Error('Missing course file');
  const yaml = tree.getByText('RC5.yaml');
  await yaml.click();
  await question(page).getByText('Discard').click();
  const lines = page.locator('.view-lines');
  await expect(lines).toContainText(/course|blocks/);
  await lines.click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.insertText('[');
  await button(page, 'Save').click();
  await expect(closedNotice(page).first()).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(button(page, 'Save')).toBeDisabled();
  expect(await readFile(page, path)).toBe('[' + original);
  return { path, original, lines };
}

test('Delete file shows a long path in a narrow window before removing anything', async ({
  page,
}) => {
  const name = 'lesson'.repeat(25) + '.md';
  const path = 'maps/' + name;
  await createProject(page, 'Maps');
  await toRecentProjects(page);
  await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const project = await root.getDirectoryHandle('workshop');
    const folder = await project.getDirectoryHandle('maps');
    await folder.getFileHandle(name, { create: true });
  }, name);
  await openRecent(page, 'workshop');
  await showTool(page, 'git');
  await page.setViewportSize({ width: 390, height: 844 });
  const row = page.getByRole('row').filter({ hasText: path });
  await row.getByRole('button', { name: 'Delete file' }).click();
  const dialog = page.getByRole('dialog');
  const message = dialog.getByText(path, { exact: false });
  await expect(message).toBeVisible();
  expect(
    await message.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await readFile(page, path)).toBe('');
});

test('Version Control can revert a file that blocked Designer', async ({
  page,
}) => {
  const { path, original } = await saveInvalidCourse(page, true);
  await showTool(page, 'git');
  const row = page.getByRole('row').filter({ hasText: 'maps/RC5.yaml' });
  await expect(row).toContainText(/modified/i);
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const discard = row.getByRole('button', { name: 'Discard changes' });
  await expect(row.getByText(path, { exact: true })).toBeInViewport({
    ratio: 1,
  });
  await expect(discard).toBeInViewport({ ratio: 1 });
  await discard.click();
  await expect(page.getByRole('dialog')).toContainText(path);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes' })
    .click();
  await expect.poll(() => readFile(page, path)).toBe(original);
  if (size) await page.setViewportSize(size);
  await showTool(page, 'design');
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Atlas');
});

test('the course picker opens another course when the current one cannot be read', async ({
  page,
}) => {
  await saveInvalidCourse(page, true);
  await showTool(page, 'design');
  await expect(closedNotice(page).first()).toBeVisible();
  await expect(visualEditor(page)).toBeHidden();
  const picker = courseButton(page);
  await expect(picker).toBeVisible();
  await openCourseList(page);
  await courseInFolder(page, 'coast').click();
  await expect(picker).toHaveAccessibleDescription('coast');
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Slide');
});

test('an unreadable course explains how to resume editing after a file save', async ({
  page,
}) => {
  const { path, original, lines } = await saveInvalidCourse(page);
  await showTool(page, 'design');
  await expect(closedNotice(page).first()).toContainText(
    /check its files in project files/i,
  );
  await expect(button(page, 'Save Files')).toBeHidden();
  await showTool(page, 'files');
  await expect(lines).toContainText('[');
  await lines.click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('Delete');
  await button(page, 'Save').click();
  await expect(button(page, 'Save')).toBeDisabled();
  expect(await readFile(page, path)).toBe(original);
  await showTool(page, 'design');
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Slide');
});

test('a second click during a slow save cannot leave early or write twice', async ({
  page,
}) => {
  await editFile(page);
  await page.evaluate(() => {
    const proto = FileSystemFileHandle.prototype;
    const create = proto.createWritable;
    let count = 0;
    proto.createWritable = async function (options) {
      if (this.name === 'slide-1.md') {
        document.documentElement.dataset.writes = String(++count);
        await new Promise((resolve) =>
          window.addEventListener('allow-write', resolve, { once: true }),
        );
      }
      return create.call(this, options);
    };
  });
  await toolButton(page, 'design').dblclick();
  const prompt = question(page);
  await expect(prompt).toHaveCount(1);
  await prompt.getByRole('button', { name: 'Save', exact: true }).dblclick();
  await expect(page.locator('html')).toHaveAttribute('data-writes', '1');
  await expect(prompt.getByText('Cancel')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('allow-write')));
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toHaveText(draft);
  expect(await readFile(page, slidePath)).toBe(draft);
  await expect(page.locator('html')).toHaveAttribute('data-writes', '1');
});

test('a file draft stays in its tab when another tab asks for the project', async ({
  page,
}) => {
  const { line } = await editFile(page);
  const other = await page.context().newPage();
  await other.goto('/');
  await openRecent(other, 'workshop');
  await askOtherTab(other);
  await expect(waitingPanel(other).getByRole('alert')).toContainText(
    'The other tab has unsaved changes',
  );
  await page.bringToFront();
  await showTool(page, 'git');
  await expect(question(page)).toBeVisible();
  await question(page).getByText('Cancel').click();
  await expect(line).toHaveText(draft);
});

for (const action of ['reopening the same file', 'deleting the project']) {
  test(`the author can keep an edit before ${action}`, async ({ page }) => {
    const { slide, line, save } = await editFile(page);
    if (action === 'reopening the same file') await slide.click();
    else {
      await chooseInProjectMenu(page, 'Delete project…');
    }
    await expect(question(page)).toBeVisible();
    await question(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(line).toHaveText(draft);
    await expect(save).toBeEnabled();
    expect(await readFile(page, slidePath)).toBe('# Slide');
  });
}

type Emptied = 'slides' | 'blocks';
type CourseFile = { blocks: { aus: { slides: unknown[] }[] }[] };

const courseFile = 'maps/RC5.yaml';
const visualEditor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });
const noSlide = (page: Page) =>
  page.getByRole('alert').filter({ hasText: 'There is no slide to edit' });

function emptyCourse(yaml: string | null, level: Emptied) {
  if (!yaml) throw new Error('Missing course file');
  const course = load(yaml) as CourseFile;
  if (level === 'slides') course.blocks[0].aus[0].slides = [];
  else course.blocks = [];
  // JSON is valid YAML, and one line can be typed without auto indent.
  return JSON.stringify(course);
}

async function reopenProject(page: Page) {
  await page.reload();
  await openRecent(page, 'workshop');
}

/** Writes RC5.yaml as a tool outside the editor does. */
async function writeCourseFile(page: Page, text: string) {
  await page.evaluate(async (value) => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['workshop', 'maps'])
      folder = await folder.getDirectoryHandle(name);
    const file = await folder.getFileHandle('RC5.yaml');
    const writer = await file.createWritable();
    await writer.write(value);
    await writer.close();
  }, text);
}

/** Empties the course by saving RC5.yaml in Project Files. */
async function emptyInProjectFiles(page: Page, level: Emptied) {
  await editFile(page);
  const text = emptyCourse(await readFile(page, courseFile), level);
  await page.getByRole('tree').getByText('RC5.yaml').click();
  await question(page).getByText('Discard').click();
  await expect(page.locator('.view-lines')).toContainText('blocks');
  await page.locator('.view-lines').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
  // The source editor closes an opening bracket by itself, after the cursor.
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Delete');
  await button(page, 'Save').click();
  await expect(button(page, 'Save')).toBeDisabled();
  await showTool(page, 'design');
}

/** Empties the course outside the editor, and then opens the project again. */
async function emptyBeforeReopening(page: Page, level: Emptied) {
  await createProject(page, 'Maps');
  const text = emptyCourse(await readFile(page, courseFile), level);
  await writeCourseFile(page, text);
  await reopenProject(page);
}

for (const level of ['slides', 'blocks'] as const) {
  for (const [route, emptyBy] of [
    ['a save in Project Files', emptyInProjectFiles],
    ['reopening the project', emptyBeforeReopening],
  ] as const) {
    test(`a course with ${level}: [] after ${route} has no text editor`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await emptyBy(page, level);
      await expect(button(page, 'Export')).toBeEnabled();
      await expect(noSlide(page)).toBeVisible();
      await expect(visualEditor(page)).toBeHidden();
      await expect(courseButton(page)).toHaveAccessibleDescription('maps');
      expect(await slideOnDisk(page)).toBe('# Slide');
      expect(errors).toEqual([]);
    });
  }
}

test('Preview opens an empty lesson without creating a slide', async ({
  page,
}) => {
  await emptyBeforeReopening(page, 'slides');
  await expect(noSlide(page)).toBeVisible();
  const before = await readFile(page, courseFile);
  await previewButton(page).click();
  await expect(lessonPreview(page).getByRole('main')).toHaveText(
    'This lesson has no slides.',
  );
  await expect(backToEditor(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(previewButton(page)).toBeFocused();
  await expect(noSlide(page)).toBeVisible();
  expect(await readFile(page, courseFile)).toBe(before);
  expect(await slideOnDisk(page)).toBe('# Slide');
});

test('Add Slide gives a lesson without slides a new file to type in', async ({
  page,
}) => {
  await emptyInProjectFiles(page, 'slides');
  await expect(noSlide(page)).toBeVisible();
  await button(page, 'add slide').click();
  await expect(noSlide(page)).toBeHidden();
  await visualEditor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' Harbour');
  await saveCourse(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  const course = load((await readFile(page, courseFile)) ?? '') as {
    blocks: { aus: { slides: { filepath: string }[] }[] }[];
  };
  const added = course.blocks[0].aus[0].slides.map(({ filepath }) => filepath);
  expect(added).toHaveLength(1);
  expect(added[0]).not.toBe(slidePath);
  expect(await readFile(page, added[0])).toContain('Harbour');
  expect(await slideOnDisk(page)).toBe('# Slide');
});

test('the lesson and course pickers leave a lesson without slides', async ({
  page,
}) => {
  await createProject(page, 'Coast');
  await createCourse(page, 'Maps');
  await page.getByTestId('create-lesson').click();
  await page.getByTestId('field-auName').fill('Second');
  await page.getByTestId('submit-button').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(await saveFiles(page)).toBeHidden();
  const course = load(
    (await readFile(page, courseFile)) ?? '',
  ) as CourseFile & {
    blocks: { aus: { auName: string }[] }[];
  };
  course.blocks[0].aus[0].slides = [];
  await writeCourseFile(page, JSON.stringify(course));
  await reopenProject(page);
  const picker = courseButton(page);
  const pick = async (name: string) => {
    await openCourseList(page);
    await courseInFolder(page, name).click();
    await expect(picker).toHaveAccessibleDescription(name);
  };
  await expect(picker).toBeVisible();
  if ((await picker.innerText()) !== 'Maps') await pick('maps');
  await expect(noSlide(page)).toBeVisible();
  await pick('coast');
  await expect(noSlide(page)).toBeHidden();
  await expect(visualEditor(page)).toContainText('Slide');
  await pick('maps');
  await expect(noSlide(page)).toBeVisible();
  const second = page.getByRole('treeitem', { name: /^Second/ });
  await expect(second).toHaveAttribute('aria-expanded', 'true');
  await second.getByText('Slide 1', { exact: true }).click();
  await expect(noSlide(page)).toBeHidden();
  await expect(visualEditor(page)).toContainText('Slide');
});

test('Project Files opens the current lesson and protects Markdown on Back to slide', async ({
  page,
}) => {
  await createProject(page, 'Maps');
  await showTool(page, 'files');
  await expect(
    page.getByRole('article', { name: 'Current slide' }),
  ).toBeVisible();
  const tree = page.getByRole('tree', { name: 'directory tree' });
  await tree.getByText('slide-1.md', { exact: true }).click();
  const source = page.locator('.monaco-editor .view-lines .view-line').first();
  await expect(source).toContainText('Slide');
  await source.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(draft);
  await expect(page.getByText('Line 1, Column 11')).toBeVisible();
  const back = page.getByRole('button', { name: 'Back to slide' });
  await back.click();
  const dialog = page.getByRole('dialog', { name: 'Save your changes?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(source).toHaveText(draft);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Markdown' }).click();
  expect((await download).suggestedFilename()).toBe('slide-1.md');
  expect(await readDownload(await (await download).path(), 'utf8')).toBe(draft);
  await back.click();
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
});

test('Project Files downloads the stored bytes and protects binary files from editing', async ({
  page,
}) => {
  await createFirstCourse(page);
  const files = {
    'sound.mp3': [0x49, 0x44, 0x33, 0xff, 0xfb, 0x90, 0x64],
    'movie.mp4': [0, 0, 0, 24, 102, 116, 121, 112],
    'paper.pdf': [37, 80, 68, 70, 45, 49, 46, 55],
    'archive.zip': [80, 75, 3, 4, 20, 0, 0, 0],
    'photo.webp': [82, 73, 70, 70, 255, 0, 0, 0, 87, 69, 66, 80],
    'unknown.bin': [255, 254, 253],
    'notes.txt': [0xef, 0xbb, 0xbf, 65, 66, 67],
  };
  await page.evaluate(async (files) => {
    const root = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle('local-project');
    for (const [name, bytes] of Object.entries(files)) {
      const file = await root.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(new Uint8Array(bytes));
      await writer.close();
    }
  }, files);
  await openProject(page);
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
  await showTool(page, 'files');
  const tree = page.getByRole('tree', { name: 'directory tree' });
  for (const [name, bytes] of Object.entries(files)) {
    await tree.getByText(name, { exact: true }).click();
    await expect(
      page.getByTitle(name, { exact: true }).filter({ hasText: name }),
    ).toBeVisible();
    const download = page.waitForEvent('download');
    await page
      .getByRole('button', { name: 'Download file', exact: true })
      .click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(name);
    expect([...(await readDownload(await file.path()))]).toEqual(bytes);
    const editable = name === 'notes.txt';
    await expect(page.locator('.monaco-editor')).toHaveCount(editable ? 1 : 0);
    await expect(
      page.getByRole('button', { name: 'Save', exact: true }),
    ).toHaveCount(editable ? 1 : 0);
  }
});

test('Delete project lines the confirmation up with the title and warning', async ({
  page,
}) => {
  await createProject(page, 'First');
  await chooseInProjectMenu(page, 'Delete project…');
  const dialog = page.getByRole('dialog');
  const title = await dialog.getByRole('heading').boundingBox();
  const field = await dialog.getByTestId('name-confirmation').boundingBox();
  const warning = await dialog.getByRole('alert').boundingBox();
  if (!title || !field || !warning)
    throw new Error('The project confirmation must be visible.');
  expect(field.x).toBeCloseTo(title.x);
  expect(warning.x).toBeCloseTo(title.x);
  const prompt = dialog.getByText('Enter the project name to confirm.', {
    exact: true,
  });
  expect(await prompt.textContent()).toBe('Enter the project name to confirm.');
  const gap = await prompt.evaluate((instruction) => {
    const name = instruction.previousElementSibling;
    if (!name)
      throw new Error('The project name must precede the instruction.');
    return (
      instruction.getBoundingClientRect().top -
      name.getBoundingClientRect().bottom
    );
  });
  expect(gap).toBeGreaterThan(0);
});

test('Ctrl+S saves the open project file and reports a clean file', async ({
  page,
}) => {
  const { save, line } = await editFile(page);
  await leave(page, 'Source Control');
  await expect(question(page)).toBeVisible();
  await holdSave(page);
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(question(page)).toBeHidden();
  expect(await slideOnDisk(page)).toBe('# Slide');
  await line.click();
  await page.keyboard.press('ControlOrMeta+f');
  const find = page.locator('.monaco-editor .find-widget');
  await expect(find).toHaveAttribute('aria-hidden', 'false');
  await page.keyboard.press('Escape');
  await expect(find).toHaveAttribute('aria-hidden', 'true');
  await holdSave(page);
  await expect(save).toBeDisabled();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await slideOnDisk(page)).toBe(draft);
  await holdSave(page);
  await expect(page.getByText('No changes to save')).toBeVisible();
});

test('a closed course can be deleted by its folder while another remains', async ({
  page,
}) => {
  await saveInvalidCourse(page, true);
  await showTool(page, 'design');
  await expect(closedNotice(page).first()).toBeVisible();
  await courseButton(page).click();
  await expect(page.getByRole('menuitem', { name: 'Retry' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete course…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('maps');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(courseButton(page)).toHaveAccessibleDescription('coast');
  expect(await readFile(page, courseFile)).toBeNull();
});
