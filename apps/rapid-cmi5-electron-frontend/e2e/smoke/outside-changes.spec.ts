import { expect, Page, test } from './support/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';
import { expandFileFolder, saveCourse, showTool } from '../screens';

const slide = 'first/introduction/slide-1.md';

/** Changes a file of the open folder as another program does. */
const changeOutside = (page: Page, path: string, text: string | null) =>
  page.evaluate(
    async ({ path, text }) => {
      let folder = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle('local-project');
      const parts = path.split('/');
      const name = parts.pop() ?? '';
      for (const part of parts) folder = await folder.getDirectoryHandle(part);
      if (text === null) return folder.removeEntry(name);
      const file = await folder.getFileHandle(name, { create: true });
      const writable = await file.createWritable();
      await writable.write(text);
      await writable.close();
    },
    { path, text },
  );

const editor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });
const question = (page: Page) =>
  page.getByRole('dialog', {
    name: 'This slide was changed outside the app.',
  });
const type = async (page: Page, text: string) => {
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
};

test('a save asks before it replaces text from another program', async ({
  page,
}) => {
  await createFirstCourse(page);
  await type(page, ' mine');
  await changeOutside(page, slide, 'From elsewhere');
  const save = page.getByRole('button', { name: 'Save Files', exact: true });
  await save.click();
  await expect(question(page)).toContainText(slide);
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(editor(page)).toContainText('mine');
  expect(await readProjectFile(page, slide)).toBe('From elsewhere');

  await save.click();
  await question(page)
    .getByRole('button', { name: 'Use the other text' })
    .click();
  await expect(editor(page)).toHaveText('From elsewhere');
  await expect(save).toBeDisabled();
  expect(await readProjectFile(page, slide)).toBe('From elsewhere');

  // The page reads the course again, so it knows the text of every file.
  await openProject(page);
  await expect(editor(page)).toHaveText('From elsewhere');
  await type(page, ' and here');
  await saveCourse(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await readProjectFile(page, slide)).toBe('From elsewhere and here');

  // The same question comes before the save on the way to another view.
  await type(page, ' again');
  await changeOutside(page, slide, 'Newer');
  await showTool(page, 'files');
  await question(page).getByRole('button', { name: 'Keep my text' }).click();
  await expect(
    page.getByRole('heading', { name: 'Project Files', exact: true }),
  ).toBeVisible();
  expect(await readProjectFile(page, slide)).toBe(
    'From elsewhere and here again',
  );
});

test('a slide keeps its file in Project Files, and says when the file is missing', async ({
  page,
}) => {
  await createFirstCourse(page);
  await showTool(page, 'files');
  const tree = page.getByRole('tree');
  for (const folder of ['first', 'introduction'])
    await expandFileFolder(tree.getByText(folder, { exact: true }));
  await tree
    .getByText('slide-1.md', { exact: true })
    .click({ button: 'right' });
  await page.getByRole('menu').getByTestId('DeleteIcon').click();
  await page.getByRole('menu').getByTestId('CheckIcon').click();
  await expect(
    page.getByText('"slide-1.md" belongs to a course', { exact: false }),
  ).toBeVisible();
  expect(await readProjectFile(page, slide)).not.toBeNull();

  await changeOutside(page, slide, null);
  await openProject(page);
  await expect(
    page.getByText(`The file "${slide}" of this slide is missing.`),
  ).toBeVisible();
  await expect(editor(page)).toBeHidden();
  await changeOutside(page, slide, 'Back again');
  await openProject(page);
  await expect(editor(page)).toHaveText('Back again');
});
