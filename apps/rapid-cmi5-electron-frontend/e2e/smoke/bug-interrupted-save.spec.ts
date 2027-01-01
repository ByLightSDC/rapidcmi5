import {
  courseButton,
  chooseMoreTool,
  startNewCourse,
  waitForCourseSave,
  openAdvancedCourseFields,
  openSample,
  toRecentProjects,
} from '../screens';
import { expect, Page, test } from './support/test';
import {
  courseDirectory,
  createFirstCourse,
  openProject,
  pauseCreation,
  readProjectFile,
  renameCourse,
  saveFiles,
  submitCourse,
} from './support/project';

async function readSlide(page: Page) {
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await expect(editor).toBeVisible();
  const item = page
    .getByRole('treeitem', { name: /slide options/ })
    .locator('.outline-name');
  return {
    title: (await item.innerText()).trim(),
    text: (await editor.innerText()).trim(),
  };
}

async function saveRevision(
  page: Page,
  interrupt: 'revised.md' | 'RC5.yaml' | null,
) {
  await createFirstCourse(page);
  const original = await readSlide(page);
  await page.getByRole('button', { name: 'slide options' }).click();
  await page.getByRole('menuitem', { name: 'Rename Slide' }).click();
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await field.fill('Revised');
  await field.press('Enter');
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill('# New text\n');
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  // The save writes the slide, moves it, then writes the manifest.
  await page.evaluate((stop) => {
    const prototype = FileSystemFileHandle.prototype;
    const create = prototype.createWritable;
    prototype.createWritable = async function (options) {
      if (this.name === (stop ?? 'RC5.yaml')) {
        prototype.createWritable = create;
        document.documentElement.dataset.writing = this.name;
        if (stop)
          await new Promise(() => {
            // Closing the tab abandons this storage request.
          });
      }
      return create.call(this, options);
    };
  }, interrupt);
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-writing',
    interrupt ?? 'RC5.yaml',
  );
  if (!interrupt) await waitForCourseSave(page);
  const other = await page.context().newPage();
  await page.close();
  await openProject(other);
  await expect(courseDirectory(other)).toHaveAccessibleDescription('first');
  return { original, other };
}

const revised = { title: 'Revised', text: 'New text' };

test('a completed save reopens the revised slide', async ({ page }) => {
  const { other } = await saveRevision(page, null);
  expect(await readSlide(other)).toEqual(revised);
});

test('closing before writing revised.md reopens a complete slide revision', async ({
  page,
}) => {
  const { original, other } = await saveRevision(page, 'revised.md');
  const reopened = await readSlide(other);
  test.fail(true, 'An interrupted save mixes two revisions of the slide.');
  expect([original, revised]).toContainEqual(reopened);
});

test('closing before writing RC5.yaml names the missing slide and keeps its text in the new file', async ({
  page,
}) => {
  const { other } = await saveRevision(page, 'RC5.yaml');
  // The course still names the old file until the new course file is written.
  await expect(
    other.getByText(
      'The file "first/introduction/slide-1.md" of this slide is missing.',
    ),
  ).toBeVisible();
  await expect(
    other.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeHidden();
  expect(
    await readProjectFile(other, 'first/introduction/revised.md'),
  ).toContain(revised.text);
});

async function startRename(page: Page) {
  await createFirstCourse(page);
  await openProject(page);
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');
  const gate = await pauseCreation(page, 'renamed', 'folder');
  await renameCourse(page, 'Renamed');
  await gate.wait();
  return gate;
}

async function createAfterRename(
  page: Page,
  stall: boolean,
  savesFirst = false,
) {
  await page.clock.install();
  const gate = await startRename(page);
  if (!stall) {
    await gate.resume();
    await expect(courseDirectory(page)).toHaveAccessibleDescription('renamed');
    // The rename ends with a read of the course, and the editor is locked until
    // then. A new course is refused during that read.
    await expect(page.locator('[inert]')).toHaveCount(0);
  }
  await page.clock.fastForward('02:00');
  if (stall)
    await expect(page.getByTestId('folder-trouble-notice')).toBeVisible();
  if (savesFirst) {
    // The rename was given up, so the course is saved under its old name first.
    await expect(await saveFiles(page)).toBeHidden();
  } else if (stall) {
    // Without that, the editor asks for it when the author adds a course.
    await startNewCourse(page);
    const question = page
      .getByRole('dialog')
      .filter({ hasText: 'Save your changes?' });
    await question.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(question).toBeHidden();
  }
  const dialog = page.getByRole('dialog');
  if (stall && !savesFirst) {
    // The form opens by itself after that save.
    await page.getByTestId('field-courseName').fill('Second');
    await openAdvancedCourseFields(page);
    await page.getByTestId('field-courseId').fill('https://example.com/second');
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  } else {
    await submitCourse(page, 'Second', 'second');
  }
  const refusal = dialog
    .getByRole('alert')
    .filter({ hasText: 'already being saved' });
  await expect
    .poll(async () => (await refusal.isVisible()) || (await dialog.isHidden()))
    .toBe(true);
  const result = (await refusal.isVisible())
    ? await refusal.innerText()
    : await page.getByTestId('course-folder').textContent();
  if (stall) await gate.resume();
  return result;
}

test('a new course opens after a delayed rename finishes', async ({ page }) => {
  expect(await createAfterRename(page, false)).toBe('second');
});

test('a new course can be created right after a stalled rename', async ({
  page,
}) => {
  expect(await createAfterRename(page, true)).toBe('second');
});

test('a new course can be created once the old one is saved after a stalled rename', async ({
  page,
}) => {
  expect(await createAfterRename(page, true, true)).toBe('second');
  expect(await readProjectFile(page, 'first/RC5.yaml')).not.toBeNull();
  expect(await readProjectFile(page, 'renamed/RC5.yaml')).toBeNull();
});

async function switchProject(page: Page, late: boolean) {
  const gate = await startRename(page);
  if (!late) {
    await gate.resume();
    await expect(courseDirectory(page)).toHaveAccessibleDescription('renamed');
  }
  await toRecentProjects(page);
  await openSample(page);
  await expect(courseDirectory(page)).toHaveText('Network foundations');
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }).first(),
  ).toContainText('The journey of a packet');
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible();
  if (late) await gate.resume();
  // Staging the local rename follows the update to the course selection.
  await expect
    .poll(() => readProjectFile(page, '.rapid-git/index', { duringSave: true }))
    .toContain('renamed/RC5.yaml');
  await courseButton(page).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAccessibleName('Course menu, Network foundations');
  await page.keyboard.press('Escape');
  return courseButton(page);
}

test('opening another project after a rename selects its course', async ({
  page,
}) => {
  await expect(await switchProject(page, false)).toContainText(
    'Network foundations',
  );
});

test('a late rename leaves the course in the newly opened project selected', async ({
  page,
}) => {
  await expect(await switchProject(page, true)).toContainText(
    'Network foundations',
  );
});
