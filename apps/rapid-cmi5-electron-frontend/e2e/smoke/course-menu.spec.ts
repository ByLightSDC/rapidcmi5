import {
  courseButton,
  courseInFolder,
  openCourseList,
  expandFileFolder,
  showTool,
} from '../screens';
import { expect, Page, test } from './support/test';
import {
  createFirstCourse,
  submitCourse,
  openProject,
  readProjectFile,
} from './support/project';
import { richText, writeFiles } from './support/slides';
async function two(page: Page) {
  await page.setViewportSize({ width: 1366, height: 850 });
  await createFirstCourse(page);
  await submitCourse(page, 'Second', 'second');
  await expect(courseButton(page)).toHaveAccessibleDescription('second');
  await expect(richText(page)).toBeVisible();
}

/** Opens the first slide of the second course as a file and types over it without saving. */
async function typeInProjectFile(page: Page) {
  await showTool(page, 'files');
  const tree = page.getByRole('tree');
  await expandFileFolder(tree.getByText('second', { exact: true }));
  await expandFileFolder(
    tree.getByText('introduction', { exact: true }).first(),
  );
  await tree.getByText('slide-1.md', { exact: true }).first().click();
  const line = page.locator('.monaco-editor .view-lines .view-line').first();
  await expect(line).toContainText('Slide');
  await line.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('RAWDRAFT');
  return line;
}

for (const action of ['Rename course', 'Delete course…'])
  test(`${action} asks about an unsaved project file first`, async ({
    page,
  }) => {
    await two(page);
    const line = await typeInProjectFile(page);
    await courseButton(page).click();
    await page.getByRole('menuitem', { name: action }).click();
    const ask = page.getByRole('dialog', { name: 'Save your changes?' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(line).toContainText('RAWDRAFT');
    await expect(courseButton(page)).toHaveAccessibleDescription('second');
  });

for (const answer of ['Save', 'Discard']) {
  test(`a rename goes on after ${answer} for an unsaved project file`, async ({
    page,
  }) => {
    await two(page);
    await typeInProjectFile(page);
    await courseButton(page).click();
    await page.getByRole('menuitem', { name: 'Rename course' }).click();
    await page
      .getByRole('dialog', { name: 'Save your changes?' })
      .getByRole('button', { name: answer, exact: true })
      .click();
    const name = page.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('Renamed');
    await name.press('Enter');
    await expect(courseButton(page)).toHaveAccessibleDescription('renamed');
    const slide = await readProjectFile(
      page,
      'renamed/introduction/slide-1.md',
    );
    expect(slide.includes('RAWDRAFT')).toBe(answer === 'Save');
  });

  test(`a delete goes on after ${answer} for an unsaved project file`, async ({
    page,
  }) => {
    await two(page);
    await typeInProjectFile(page);
    await courseButton(page).click();
    await page.getByRole('menuitem', { name: 'Delete course…' }).click();
    await page
      .getByRole('dialog', { name: 'Save your changes?' })
      .getByRole('button', { name: answer, exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await expect(courseButton(page)).toHaveAccessibleDescription('first');
    await showTool(page, 'design');
    await expect(richText(page)).toBeVisible();
  });
}

test('conflicts in another course', async ({ page }) => {
  await two(page);
  await writeFiles(page, {
    'first/introduction/slide-1.md':
      '<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> origin/main\n',
    '.rapid-git/MERGE_HEAD': '0123456789012345678901234567890123456789\n',
  });
  await openCourseList(page);
  await courseInFolder(page, 'first').click();
  await expect(page.getByRole('dialog')).toContainText('open the course again');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Ok', exact: true })
    .click();
  await expect(courseButton(page)).toHaveAccessibleDescription('second');
  await openCourseList(page);
  await expect(courseInFolder(page, 'first')).toBeVisible();
});

test('the course search takes spaces and Escape returns to the menu', async ({
  page,
}) => {
  await createFirstCourse(page);
  const yaml = await readProjectFile(page, 'first/RC5.yaml');
  if (!yaml) throw new Error('Missing course file');
  const files: Record<string, string> = {};
  for (let i = 0; i < 8; i++) {
    const path = 'extra' + i;
    files[path + '/RC5.yaml'] = yaml
      .replaceAll('first', path)
      .replaceAll('First', 'Extra title ' + i);
    files[path + '/introduction/slide-1.md'] = '# New';
  }
  await writeFiles(page, files);
  await openProject(page);
  await courseButton(page).press('Enter');
  const change = page.getByRole('menuitem', { name: 'Switch course' });
  await expect(change).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('textbox', { name: 'Search courses' }),
  ).toBeFocused();
  await page.keyboard.type('extra title 5');
  await expect(page.getByRole('menuitemradio')).toHaveCount(1);
  await expect(courseInFolder(page, 'extra5')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(change).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(courseButton(page)).toBeFocused();
});

test('Discard waits for a change, and a new lesson is open in the outline', async ({
  page,
}) => {
  await createFirstCourse(page);
  const discard = page.getByRole('menuitem', {
    name: 'Discard unsaved changes',
  });
  await courseButton(page).click();
  await expect(discard).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await page.getByTestId('create-lesson').click();
  await page.getByTestId('field-auName').fill('Water');
  await page.getByTestId('field-auName').press('Enter');
  const lesson = page.getByRole('treeitem', { name: /Water/ });
  await expect(lesson).toHaveAttribute('aria-expanded', 'true');
  await expect(lesson.getByText('Slide 1')).toBeVisible();

  await courseButton(page).click();
  await expect(discard).not.toHaveAttribute('aria-disabled', 'true');
});
