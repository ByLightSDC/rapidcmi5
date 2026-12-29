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
import { openTutorial, toRecentProjects } from '../screens';

async function readSlide(page: Page) {
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await expect(editor).toBeVisible();
  const item = page.getByRole('treeitem', { name: /slide options/ });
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
  await page.getByRole('button', { name: 'Rename Slide' }).click();
  const field = page.getByRole('menuitem').getByRole('textbox');
  await field.fill('Revised');
  await field.press('Enter');
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill('# New text\n');
  await page
    .getByRole('button', { name: 'Edit Rich Text', exact: true })
    .click();
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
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
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-writing',
    interrupt ?? 'RC5.yaml',
  );
  if (!interrupt) await expect(dialog).toBeHidden();
  const other = await page.context().newPage();
  await page.close();
  await openProject(other);
  await expect(courseDirectory(other)).toHaveValue('first');
  return { original, reopened: await readSlide(other) };
}

const revised = { title: 'Revised', text: 'New text' };

test('a completed save reopens the revised slide', async ({ page }) => {
  const { reopened } = await saveRevision(page, null);
  expect(reopened).toEqual(revised);
});

for (const file of ['revised.md', 'RC5.yaml'] as const) {
  test(`closing before writing ${file} reopens a complete slide revision`, async ({
    page,
  }) => {
    const { original, reopened } = await saveRevision(page, file);
    // The new text is stored, and the title of the slide is still the old one.
    test.fail(true, 'An interrupted save mixes two revisions of the slide.');
    expect([original, revised]).toContainEqual(reopened);
  });
}

async function startRename(page: Page) {
  await createFirstCourse(page);
  await openProject(page);
  await expect(courseDirectory(page)).toHaveValue('first');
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
    await expect(courseDirectory(page)).toHaveValue('renamed');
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
    await page.getByRole('button', { name: 'create new course' }).click();
    const question = page
      .getByRole('dialog')
      .filter({ hasText: 'Save Changes First?' });
    await question.getByRole('checkbox').uncheck();
    await question.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(question).toBeHidden();
  }
  const dialog = page.getByRole('dialog');
  if (stall && !savesFirst) {
    // The form opens by itself after that save.
    await page.getByTestId('field-courseName').fill('Second');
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
    : await courseDirectory(page).inputValue();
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
    await expect(courseDirectory(page)).toHaveValue('renamed');
  }
  await toRecentProjects(page);
  await openTutorial(page);
  await expect(courseDirectory(page)).toHaveValue('sandbox');
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Rapid CMI5');
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible();
  if (late) await gate.resume();
  // Staging the local rename follows the update to the course selection.
  await expect
    .poll(() => readProjectFile(page, '.rapid-git/index', { duringSave: true }))
    .toContain('renamed/RC5.yaml');
  await page.getByRole('button', { name: 'course options' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu.innerText();
}

test('opening another project after a rename selects its course', async ({
  page,
}) => {
  expect(await switchProject(page, false)).toContain('sandbox');
});

test('a late rename leaves the course in the newly opened project selected', async ({
  page,
}) => {
  const menu = await switchProject(page, true);
  // The author loses the course selection in the new project when the old rename finishes.
  test.fail(
    true,
    'The late rename changes the course selection in a different project.',
  );
  expect(menu).toContain('sandbox');
});
