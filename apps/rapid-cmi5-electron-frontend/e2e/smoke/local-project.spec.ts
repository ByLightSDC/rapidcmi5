import { test, expect, Page } from './support/test';
import {
  chooseMoreTool,
  createProject,
  enableDeveloperTools,
  openRecent,
  showTool,
} from '../screens';
import {
  clickModalButton,
  createCourse,
  createLesson,
  navigateToCodeEditor,
  openSaveModal,
  selectFirstTreeNodeInDesigner,
  uncheckAutoCommit,
  waitForModalToClose,
} from '../e2e-utils.';

// The folder of the author stands in the private file system of the browser. It
// gives real directory handles without the folder dialog of the system, which a
// test cannot answer.
const parentFolder = 'author-folder';
const projectName = 'local-project';
const slidePath = [projectName, 'first-course', 'introduction', 'slide-1.md'];

function saveButton(page: Page) {
  return page.getByRole('button', { name: 'Save Files', exact: true });
}

function slideEditor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

/** Reads the slide straight from the folder and not through the editor. */
function slideOnDisk(page: Page) {
  return page.evaluate(
    async ({ folders, file }) => {
      let folder = await navigator.storage.getDirectory();
      for (const name of folders)
        folder = await folder.getDirectoryHandle(name);
      return (await (await folder.getFileHandle(file)).getFile()).text();
    },
    {
      folders: [parentFolder, ...slidePath.slice(0, -1)],
      file: slidePath[slidePath.length - 1],
    },
  );
}

async function writeAndSave(page: Page, text: string) {
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(`# Local slide\n\n${text}\n`);
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function createFirstCourse(page: Page) {
  await createProject(page, { name: projectName, course: 'First Course' });
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect(slideEditor(page)).toBeVisible();
}

/** Selects the first slide of the first course and adds a slide to its lesson. */
async function addSlide(page: Page) {
  await selectFirstTreeNodeInDesigner(page);
  await chooseMoreTool(page, 'Add Slide');
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript((folder) => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(folder, {
          create: true,
        }),
    });
  }, parentFolder);
  await page.goto('/');
});

test('the first course of a new local project is saved to its folder', async ({
  page,
}) => {
  await createFirstCourse(page);

  await test.step('save twice and find each text in the folder', async () => {
    for (const text of ['Text of the first save', 'Text of the second save']) {
      await writeAndSave(page, text);
      expect(await slideOnDisk(page)).toContain(text);
      await expect(saveButton(page)).toBeDisabled();
    }
  });

  await test.step('reload and find the text in the reopened project', async () => {
    await page.reload();
    await openRecent(page, projectName);
    await expect(slideEditor(page)).toContainText('Text of the second save');
  });
});

test('opening Git right after an edit of the first course asks to save it', async ({
  page,
}) => {
  const text = 'Text typed just before Git';
  const dialog = page.getByRole('dialog');
  // The clock has to be in place before the page loads. It stops after the
  // course is created, so that Git is opened within the second that the editor
  // waits before it marks an edit as unsaved.
  await page.clock.install();
  await page.reload();
  await createFirstCourse(page);
  await enableDeveloperTools(page);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await expect(saveButton(page)).toBeDisabled();
  await slideEditor(page).click();
  await page.keyboard.type(text);
  await expect(slideEditor(page)).toContainText(text);
  // The clock stands still, so only the waiting edit can ask for the save.
  await expect(saveButton(page)).toBeEnabled();

  await showTool(page, 'git');
  await expect(
    dialog.getByRole('heading', { name: 'Save Changes First?' }),
  ).toBeVisible();
  await page.clock.resume();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('git-editor')).toBeVisible();
  expect(await slideOnDisk(page)).toContain(text);

  await showTool(page, 'design');
  await expect(slideEditor(page)).toContainText(text);
  // A late mark would appear within this time.
  await page.clock.runFor(1_500);
  await expect(saveButton(page)).toBeDisabled();
  await showTool(page, 'git');
  await expect(page.getByTestId('git-editor')).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('a save of a new slide can be cancelled and then made without a commit', async ({
  page,
}) => {
  await createFirstCourse(page);
  await createCourse(page, 'test-course', 'https://test-course', 'test');
  await addSlide(page);

  await openSaveModal(page);
  await clickModalButton(page, 'Cancel');
  await waitForModalToClose(page);
  await expect(saveButton(page)).toBeEnabled();

  await openSaveModal(page);
  await uncheckAutoCommit(page);
  await clickModalButton(page, 'Save');
  await waitForModalToClose(page);
  await expect(saveButton(page)).toBeDisabled();
});

test('opening the files with a new slide asks to save it, and can be cancelled', async ({
  page,
}) => {
  const dialog = page.getByRole('dialog');
  await createFirstCourse(page);
  await addSlide(page);

  await navigateToCodeEditor(page);
  await expect(dialog).toBeVisible();
  await clickModalButton(page, 'Cancel');
  await waitForModalToClose(page);
  await expect(page.getByTestId('file-drawer')).toBeHidden();

  await navigateToCodeEditor(page);
  await expect(dialog).toBeVisible();
  await uncheckAutoCommit(page);
  await clickModalButton(page, 'Save');
  await waitForModalToClose(page);
  await expect(page.getByTestId('file-drawer')).toBeVisible();
});

test('a lesson can be added to a course that was just created', async ({
  page,
}) => {
  await createFirstCourse(page);
  await createCourse(page, 'test', 'https://test', 'new course');
  await createLesson(page, 'newLesson');
});
