import {
  chooseInProjectMenu,
  exportCourseFromHeader,
  saveCourse,
  toRecentProjects,
  tutorialButton,
  openSettingsSection,
  expectSaved,
  expectNoSaveNotice,
} from '../screens';
import { expect, Page, test } from './support/test';
import { openProject, readProjectFile } from './support/project';
import {
  moveToEnd,
  openCourse,
  openSlide,
  pasteSecondLine,
  table,
  richText,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';

async function addGitAccount(page: Page) {
  await openSettingsSection(page, 'Integrations');
  await page.getByRole('button', { name: 'Add Git account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Git account' });
  await dialog.getByLabel('Server address').fill('https://git.example.com');
  await dialog.getByLabel('User name').fill('ada');
  await dialog.getByLabel('Token').fill('made up');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function holdSlideWrite(page: Page, file = 'slide-1.md') {
  return page.evaluateHandle((filename) => {
    let resume!: (fail?: boolean) => void;
    const held = new Promise<boolean | undefined>((resolve) => {
      resume = resolve;
    });
    const files = FileSystemFileHandle.prototype;
    const create = files.createWritable;
    files.createWritable = async function (options) {
      if (this.name === filename) {
        files.createWritable = create;
        document.documentElement.dataset.writing = this.name;
        if (await held) throw new DOMException('Full', 'QuotaExceededError');
      }
      return create.call(this, options);
    };
    return resume;
  }, file);
}

test('typing while saving stays in the editor for the next save', async ({
  page,
}) => {
  await openCourse(page, ['Base']);
  await addGitAccount(page);
  await typeAfter(page, 'Base', 'Plus');
  const release = await holdSlideWrite(page);
  await saveButton(page).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-writing',
    'slide-1.md',
  );
  await expect(
    page.getByRole('button', { name: 'Saving', exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.keyboard.type('Late');
  await page.keyboard.press('ControlOrMeta+s');
  await release.evaluate((resume) => resume());
  await expect(saveButton(page)).toBeEnabled();
  await expect(richText(page)).toHaveText('BasePlusLate');
  expect((await readProjectFile(page, slidePath(1)))?.trim()).toBe('BasePlus');
  await saveCourse(page);
  await openProject(page);
  await expect(richText(page)).toHaveText('BasePlusLate');
});

test('typing in a cell during a held write leaves only the newer text unsaved', async ({
  page,
}) => {
  await openCourse(page, ['Start', table('Line')]);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Line', 'A');
  const release = await holdSlideWrite(page, 'slide-2.md');
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-writing',
    'slide-2.md',
  );
  await page.keyboard.type('B');
  await release.evaluate((resume) => resume());
  await expect(
    page.getByText('Newer changes are still unsaved.'),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(saveButton(page)).toBeEnabled();
  const first = await readProjectFile(page, slidePath(2));
  expect(first).toContain('LineA');
  expect(first).not.toContain('LineAB');
  await page.keyboard.type('C');
  await expectNoSaveNotice(page);
  await page.keyboard.press('Control+s');
  await expectSaved(page, 'line');
  expect(await readProjectFile(page, slidePath(2))).toContain('LineABC');
});

for (const [block, markdown] of [
  ['table cell', table('Line')],
  ['callout', 'Intro\n\n:::tip\nLine\n:::'],
  ['tab', 'Intro\n\n::::tabs\n:::tabContent{title="Bay"}\nLine\n:::\n::::'],
]) {
  test(`typing through Ctrl+S in a ${block} keeps every letter`, async ({
    page,
  }) => {
    await openCourse(page, ['Start', markdown]);
    await openSlide(page, 2, 2);
    await page.getByText('Line', { exact: true }).first().click();
    await page.keyboard.press('End');
    await expect(saveButton(page)).toBeDisabled();
    await page.keyboard.type(' abc', { delay: 60 });
    await expect(saveButton(page)).toBeEnabled();
    await expect(page.getByTestId('save-line')).toContainText('Not saved yet');
    await page.keyboard.press('Control+s');
    await page.keyboard.type('defghijklmnopqrstuvwxyz', { delay: 60 });
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(richText(page)).toContainText(
      'Line abcdefghijklmnopqrstuvwxyz',
    );
    await expect(saveButton(page)).toBeEnabled();
    await saveCourse(page);
    expect(await readProjectFile(page, slidePath(2))).toContain(
      'Line abcdefghijklmnopqrstuvwxyz',
    );
  });
}

test('a refused title stops blocking Export when its block is deleted', async ({
  page,
}) => {
  await openCourse(page, [
    'Start',
    'First text\n\n:::tip{title="Note"}\nLake\n:::\n',
  ]);
  await openSlide(page, 2, 2);
  const title = page.getByRole('textbox', { name: 'Admonition Title' });
  await title.click();
  await moveToEnd(title);
  await pasteSecondLine(title, 'Second line');
  await expect(title).toContainText('Second line');
  await richText(page).getByText('First text').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type('Only text');
  await expect(title).toHaveCount(0);
  await exportCourseFromHeader(page);
  await expect(page.getByRole('textbox', { name: 'File name' })).toBeVisible();
  expect((await readProjectFile(page, slidePath(2)))?.trim()).toBe('Only text');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await typeAfter(page, 'Only text', ' remains');
  await toRecentProjects(page);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(tutorialButton(page)).toBeVisible();
  expect((await readProjectFile(page, slidePath(2)))?.trim()).toBe(
    'Only text remains',
  );
});

test('a save failure waits for project settings to close', async ({ page }) => {
  await openCourse(page, ['Base']);
  await typeAfter(page, 'Base', 'Plus');
  const release = await holdSlideWrite(page);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-writing',
    'slide-1.md',
  );
  await chooseInProjectMenu(page, 'Project settings');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await release.evaluate((resume) => resume(true));
  await expect(page.locator('[aria-label="Saving"]')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeVisible();
  await dialog
    .getByRole('button', { name: 'Close', exact: true })
    .last()
    .click();
  await expect(saveButton(page)).toBeEnabled();
  await expect(saveButton(page)).toHaveAccessibleDescription(
    /last save failed/,
  );
  await expect(richText(page)).toHaveText('BasePlus');
  await saveCourse(page);
  expect((await readProjectFile(page, slidePath(1)))?.trim()).toBe('BasePlus');
});
