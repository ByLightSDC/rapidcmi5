import { test, expect, Page } from './support/test';
import {
  chooseMoreTool,
  confirmSlideDeletion,
  startNewCourse,
  openCourseOptions,
  openSample,
  openTutorial,
  showTool,
  slideNavigation,
  openMoreTools,
  courseInFolder,
} from '../screens';
import { failedEditorError, failRichText } from './support/failedEditor';

// Every test gets a fresh browser context, so each one starts from an empty
// sandbox that the editor keeps in the browser's own storage.

const courseTitle = 'Smoke Course';
const courseDir = 'smoke-course';
const renamedTitle = 'Renamed Smoke';
const renamedDir = 'renamed-smoke';
const marker = 'Smoke test marker text';

function saveButton(page: Page) {
  return page.getByRole('button', { name: 'Save Files', exact: true });
}

function courseDirectory(page: Page) {
  return page.getByRole('combobox', { name: 'Course Directory' });
}

function slideItem(page: Page, name: string) {
  return page
    .getByRole('tree', { name: 'directory tree' })
    .getByRole('treeitem', { name: new RegExp(`^${name} `) });
}

function slideEditor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function launchSandbox(page: Page, open = openTutorial) {
  await open(page);
  await expect(page.getByRole('tree', { name: 'directory tree' })).toBeVisible({
    timeout: 60_000,
  });
  // The save button replaces its spinner once Git has loaded the project.
  await expect(saveButton(page)).toBeVisible({ timeout: 60_000 });
}

async function createCourse(page: Page) {
  await startNewCourse(page);
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'New course' }),
  ).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Course Name' }).fill(courseTitle);
  await openCourseOptions(page);
  await dialog
    .getByRole('textbox', { name: 'Course ID' })
    .fill('https://example.com/smoke');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(courseDirectory(page)).toHaveValue(courseTitle);
}

async function replaceSlideMarkdown(page: Page, markdown: string) {
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(markdown);
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
}

/** Saves through the toolbar without committing, so the change stays in the working tree. */
async function saveWithoutCommit(page: Page, expectedChange: RegExp) {
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Save Course?' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('textbox', { name: 'Commit Message' }),
  ).toHaveValue(expectedChange);
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await launchSandbox(page);
  await expect(courseDirectory(page)).toHaveAccessibleDescription('sandbox');
});

test('author edits a slide, sees it in Git, renames the course and reloads', async ({
  page,
}) => {
  await test.step('create a course', async () => {
    await createCourse(page);
    await expect(slideItem(page, 'Slide 1')).toBeVisible();
  });

  await test.step('edit the first slide and save', async () => {
    await slideItem(page, 'Slide 1').click();
    await replaceSlideMarkdown(page, `# Smoke slide\n\n${marker}\n`);
    await expect(
      slideEditor(page).getByRole('heading', { name: 'Smoke slide' }),
    ).toBeVisible();
    await saveWithoutCommit(
      page,
      new RegExp(`${courseDir}/introduction/slide-1\\.md, Operation: Edit`),
    );
    await expect(saveButton(page)).toBeDisabled();
  });

  await test.step('discard an edit with invalid YAML and see the saved text', async () => {
    await chooseMoreTool(page, 'Edit Markdown');
    const source = page.locator('.cm-content').first();
    await source.fill('---\ntitle: one: two\n---\n\nUnsaved text');
    await expect(saveButton(page)).toBeEnabled();
    await saveButton(page).click();
    const warning = page.getByRole('dialog');
    await expect(warning).toContainText('Invalid YAML Frontmatter');
    await expect(source).toContainText('Unsaved text');
    await warning.getByRole('button', { name: /^Discard all/ }).click();
    await expect(warning).toBeHidden();
    await expect(slideEditor(page)).toContainText(marker);
    await expect(saveButton(page)).toBeDisabled();
  });

  await test.step('see the saved slide in the Git view', async () => {
    await showTool(page, 'git');
    const gitView = page.getByTestId('git-editor');
    await expect(gitView).toBeVisible();
    await expect(
      gitView.getByRole('row', {
        name: new RegExp(
          `slide-1\\.md ${courseDir}/introduction/slide-1\\.md `,
        ),
      }),
    ).toBeVisible();
    await showTool(page, 'design');
    await expect(courseDirectory(page)).toHaveValue(courseTitle);
  });

  await test.step('rename the course', async () => {
    await page.getByRole('button', { name: 'course options' }).click();
    await page
      .getByRole('menu')
      .getByRole('menuitem', { name: 'Rename Course' })
      .click();
    const nameField = page.getByRole('textbox', { name: 'Name', exact: true });
    await expect(nameField).toHaveValue(courseTitle);
    await nameField.fill(renamedTitle);
    await nameField.press('Enter');
    await expect(courseDirectory(page)).toHaveValue(renamedTitle);
    await expect(saveButton(page)).toBeDisabled();
  });

  await test.step('reload and find the work still there', async () => {
    await page.reload();
    await launchSandbox(page, openSample);
    // Network foundations now comes first when the project opens.
    await courseDirectory(page).click();
    await courseInFolder(page, renamedDir).click();
    await expect(courseDirectory(page)).toHaveAccessibleDescription(renamedDir);
    await expect(courseDirectory(page)).toHaveValue(renamedTitle);
    await expect(saveButton(page)).toBeDisabled();
    await expect(slideEditor(page)).toContainText(marker);

    await page.getByRole('button', { name: 'course options' }).click();
    await expect(page.getByRole('menu')).toContainText(renamedTitle);
  });
});

test('author adds a slide, edits and saves it, and finds it after a reload', async ({
  page,
}) => {
  await chooseMoreTool(page, 'Add Slide');
  await expect(slideItem(page, 'Slide 2')).toBeVisible();
  await replaceSlideMarkdown(page, `# Smoke slide\n\n${marker}\n`);
  await expect(slideEditor(page)).toContainText(marker);

  await saveWithoutCommit(page, /sandbox\/intro\/slide-2\.md, Operation: Add/);

  await page.reload();
  await launchSandbox(page);
  await slideItem(page, 'Slide 2').click();
  await expect(
    slideEditor(page).getByRole('heading', { name: 'Smoke slide' }),
  ).toBeVisible();
  await expect(slideEditor(page)).toContainText(marker);
});

test('a slide whose frontmatter cannot be read is kept and can be repaired', async ({
  page,
}) => {
  const warning = page.getByText(
    'The frontmatter of this slide cannot be read',
  );
  await replaceSlideMarkdown(page, `---\n# only a note\n---\n\n${marker}\n`);
  await expect(warning).toBeVisible();
  await saveWithoutCommit(page, /slide-1\.md, Operation: Edit/);

  await page.reload();
  await launchSandbox(page);
  await expect(warning).toBeVisible();
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await expect(source).toContainText(marker);

  // The preview opens the same text as rich text does.
  await source.fill(`---\ntitle: one: two\n---\n\n${marker}\n`);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(warning).toContainText('bad indentation');
  await expect(slideEditor(page)).toBeHidden();

  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  await replaceSlideMarkdown(page, `---\ntitle: fixed\n---\n\n${marker}\n`);
  await expect(slideEditor(page)).toContainText(marker);
  await expect(warning).toBeHidden();
});

test.describe(() => {
  // The crash that this case needs reaches the page as an error.
  test.use({
    expectedPageErrors: [failedEditorError],
  });

  test('a crash of the slide editor does not empty the slide', async ({
    page,
  }) => {
    await replaceSlideMarkdown(page, `${marker}\n`);
    await saveWithoutCommit(page, /slide-1\.md, Operation: Edit/);

    // The edit has to count as unsaved first, so that leaving the slide offers to
    // save it.
    await chooseMoreTool(page, 'Edit Markdown');
    await page.locator('.cm-content').first().fill('A new text\n');
    await expect(saveButton(page)).toBeEnabled();
    // Nothing opens a notice while the editor fails.
    await expect(page.locator('.MuiSnackbar-root')).toHaveCount(0);
    await failRichText(page);

    await showTool(page, 'files');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(
      'since you last saved or left it are lost',
    );
    await dialog.getByRole('button', { name: 'Ok', exact: true }).click();
    await expect(dialog).toBeHidden();

    await showTool(page, 'files');
    await dialog.getByRole('checkbox').uncheck();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
    await showTool(page, 'design');
    await expect(slideEditor(page)).toContainText(marker);

    // The same crash loses nothing once the text is saved, so nothing is asked.
    await chooseMoreTool(page, 'Edit Markdown');
    await page.locator('.cm-content').first().fill('A new text\n');
    await expect(saveButton(page)).toBeEnabled();
    await saveButton(page).click();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.MuiSnackbar-root')).toHaveCount(0);
    await failRichText(page);
    await showTool(page, 'files');
    await expect(page.getByText('Editor failed to load')).toBeHidden();
    await expect(dialog).toBeHidden();
  });
});

/**
 * Reloads with a clock that only moves by hand. The editor marks an edit as
 * unsaved one second after the last change, so every step that follows an edit
 * lands inside that second however slow the machine is. The clock starts a
 * minute ahead, so that it is never in the past.
 */
async function reloadWithPausedClock(page: Page) {
  await page.clock.install();
  await page.reload();
  await launchSandbox(page);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
}

test('saving right after an edit leaves nothing unsaved', async ({ page }) => {
  await reloadWithPausedClock(page);
  await chooseMoreTool(page, 'Add Slide');
  await replaceSlideMarkdown(page, `# Smoke slide\n\n${marker}\n`);

  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  // The dialog's closing animation runs on timers, well within the second.
  await page.clock.runFor(400);
  await expect(dialog).toBeHidden();

  await page.clock.runFor(1_500);
  await expect(saveButton(page)).toBeDisabled();
});

test('changing the course right after an edit asks to save it', async ({
  page,
}) => {
  await createCourse(page);
  await reloadWithPausedClock(page);
  await expect(courseDirectory(page)).toHaveAccessibleDescription('sandbox');
  await expect(saveButton(page)).toBeDisabled();
  await replaceSlideMarkdown(page, `# Smoke slide\n\n${marker}\n`);
  await expect(saveButton(page)).toBeEnabled();

  await courseDirectory(page).click();
  await page.getByRole('option', { name: courseTitle, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Save Changes First?' }),
  ).toBeVisible();
});

test('launching the player saves the slide first and stops on invalid YAML', async ({
  page,
}) => {
  const launch = page.getByRole('button', {
    name: 'Test in Player',
    exact: true,
  });
  const dialog = page.getByRole('dialog');
  await replaceSlideMarkdown(page, `${marker}\n`);
  await openMoreTools(page);
  // Only a development build has the button. The server of this suite is one, so
  // there the button must exist. A server named by BASE_URL can be another build.
  test.skip(
    Boolean(process.env.BASE_URL) && (await launch.count()) === 0,
    'This build has no button to launch the player.',
  );
  await launch.click();
  await expect(
    dialog.getByRole('heading', { name: 'Save Changes First?' }),
  ).toBeVisible();
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  // The test stops here, because the next step needs a running player.
  await expect(
    dialog.getByRole('heading', { name: 'Test In Player' }),
  ).toBeVisible();

  await page.reload();
  await launchSandbox(page);
  await expect(slideEditor(page)).toContainText(marker);

  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await source.fill('---\ntitle: one: two\n---\n\nUnsaved text');
  await openMoreTools(page);
  await launch.click();
  await expect(dialog).toContainText('Invalid YAML Frontmatter');
  await expect(dialog).not.toContainText('Test In Player');
  await expect(source).toContainText('Unsaved text');
});

test('text typed in a deleted slide does not reach the next slide', async ({
  page,
}) => {
  await createCourse(page);
  await replaceSlideMarkdown(page, `${marker}\n`);
  await chooseMoreTool(page, 'Add Slide');
  await replaceSlideMarkdown(page, `${marker}\n`);
  await saveWithoutCommit(page, /slide-2\.md, Operation: Add/);

  // Both slides have the same text and the next one takes the same place, so
  // only the typed text tells them apart.
  await slideItem(page, 'Slide 1').click();
  await expect(slideNavigation(page, 1, 2)).toBeVisible();
  await slideEditor(page).click();
  await page.keyboard.type('Deleted text');
  await expect(slideEditor(page)).toContainText('Deleted text');
  await chooseMoreTool(page, 'Delete Slide');
  await confirmSlideDeletion(page);
  await expect(slideNavigation(page, 1, 1)).toBeVisible();

  await expect(slideEditor(page)).toHaveText(marker);

  // The dialog still has the commit turned off from the save above.
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await launchSandbox(page);
  await courseDirectory(page).click();
  await page.getByRole('option', { name: courseTitle, exact: true }).click();
  await expect(courseDirectory(page)).toHaveValue(courseTitle);
  await expect(slideEditor(page)).toHaveText(marker);
});

/** Deletes a slide through its menu in the lesson tree. */
async function deleteFromTree(page: Page, name: string) {
  await slideItem(page, name)
    .getByRole('button', { name: 'slide options' })
    .click();
  await page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Delete Slide', exact: true })
    .click();
  await confirmSlideDeletion(page);
}

test('deleting the open slide keeps Undo and the view as they were', async ({
  page,
}) => {
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  for (const text of ['Second slide', 'Third slide', 'Fourth slide']) {
    await chooseMoreTool(page, 'Add Slide');
    await replaceSlideMarkdown(page, `${text}\n`);
  }
  await saveWithoutCommit(page, /slide-4\.md, Operation: Add/);
  await page.reload();
  await launchSandbox(page);
  await slideItem(page, 'Slide 4').click();
  await expect(slideNavigation(page, 4, 4)).toBeVisible();

  await test.step('Undo offers only the edits of the next slide', async () => {
    await chooseMoreTool(page, 'Delete Slide');
    await confirmSlideDeletion(page);
    await expect(slideNavigation(page, 3, 3)).toBeVisible();
    await expect(slideEditor(page)).toHaveText('Third slide');
    await expect(undo).toBeDisabled();
    await slideEditor(page).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' edited');
    await expect(slideEditor(page)).toHaveText('Third slide edited');
    await undo.click();
    await expect(slideEditor(page)).toHaveText('Third slide');
    await expect(undo).toBeDisabled();
  });

  await test.step('the source stays open', async () => {
    await chooseMoreTool(page, 'Edit Markdown');
    await chooseMoreTool(page, 'Delete Slide');
    await confirmSlideDeletion(page);
    await expect(slideNavigation(page, 2, 2)).toBeVisible();
    await expect(page.locator('.cm-content').first()).toHaveText(
      'Second slide',
    );
  });

  await test.step('the preview stays open', async () => {
    const preview = page.getByRole('button', { name: 'Preview', exact: true });
    await preview.click();
    await expect(preview).toBeDisabled();
    await deleteFromTree(page, 'Slide 2');
    await expect(slideNavigation(page, 1, 1)).toBeVisible();
    await expect(preview).toBeDisabled();
  });
});

test('Escape cancels the named course form without creating a course', async ({
  page,
}) => {
  await page.goto('/');
  await openTutorial(page);
  const original = await courseDirectory(page).inputValue();
  await startNewCourse(page);
  const dialog = page.getByRole('dialog', { name: 'New course' });
  const name = dialog.getByRole('textbox', { name: 'Course Name' });
  await expect(name).toBeFocused();
  await name.fill('An unfinished course');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(courseDirectory(page)).toHaveValue(original);
});
