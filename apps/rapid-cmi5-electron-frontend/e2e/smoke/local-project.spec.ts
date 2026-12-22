import { test, expect, Page } from '@playwright/test';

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
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill(`# Local slide\n\n${text}\n`);
  await page
    .getByRole('button', { name: 'Edit Rich Text', exact: true })
    .click();
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function createFirstCourse(page: Page) {
  const dialog = page.getByRole('dialog');

  await test.step('create a project, which has no course yet', async () => {
    await page.getByTestId('create-repo-button').click();
    await page.getByTestId('field-repoDirName').fill(projectName);
    await page.getByTestId('field-repoBranch').fill('main');
    await dialog.getByTestId('view-expand').click();
    await page.getByTestId('field-authorName').fill('Smoke Author');
    await page.getByTestId('field-authorEmail').fill('author@example.com');
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await expect(
      page.getByText('Please create or open a course to begin editing'),
    ).toBeVisible();
  });

  await test.step('create the first course', async () => {
    await page.getByRole('button', { name: 'create new course' }).click();
    await page.getByTestId('field-courseName').fill('First Course');
    await page
      .getByTestId('field-courseId')
      .fill('https://example.com/first-course');
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await expect(slideEditor(page)).toBeVisible();
  });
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
    await page
      .getByTestId('recent-projects-card')
      .getByRole('button', { name: new RegExp(`^${projectName}`) })
      .click();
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
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await expect(saveButton(page)).toBeDisabled();
  await slideEditor(page).click();
  await page.keyboard.type(text);
  await expect(slideEditor(page)).toContainText(text);
  // Nothing else has marked the course, so only the edit can ask for the save.
  await expect(saveButton(page)).toBeDisabled();

  await page.getByRole('button', { name: 'select-git' }).click();
  await expect(
    dialog.getByRole('heading', { name: 'Save Changes First?' }),
  ).toBeVisible();
  await page.clock.resume();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('git-editor')).toBeVisible();
  expect(await slideOnDisk(page)).toContain(text);

  await page.getByRole('button', { name: 'select-design' }).click();
  await expect(slideEditor(page)).toContainText(text);
  // A late mark would appear within this time.
  await page.clock.runFor(1_500);
  await expect(saveButton(page)).toBeDisabled();
  await page.getByRole('button', { name: 'select-git' }).click();
  await expect(page.getByTestId('git-editor')).toBeVisible();
  await expect(dialog).toBeHidden();
});
