import {
  chooseMoreTool,
  showTool,
  slideNavigation,
  toolButton,
} from '../screens';
import { expect, Page, test } from './support/test';
import { openProject, readProjectFile, saveFiles } from './support/project';
import {
  breakTableWriter,
  openCourse as openCourseWith,
  openSlide,
  readSlides,
  richText,
  save,
  saveButton,
  slidePath,
  table,
  typeAfter,
  writeFiles,
} from './support/slides';

// Each test opens a course of three slides whose middle one holds a table. A
// slide that the editor cannot write as Markdown must keep its file, and must
// not get the text of the slide that was open before.

// The broken table writer of these cases throws where nothing catches it.
test.use({ expectedPageErrors: ['The table cannot be written'] });

const first = 'First text';
const last = 'Last text';
const openCourse = (page: Page, second: string) =>
  openCourseWith(page, [first, second, last]);

const notice = (page: Page) =>
  page.getByRole('alert').filter({ hasText: 'cannot be edited in rich text' });
const editNotice = (page: Page) =>
  page
    .getByRole('alert')
    .filter({ hasText: 'The last changes to the slide "Slide 2"' })
    .filter({ hasText: 'cannot be saved' });

/** Types after a text of slide 2 what makes the slide impossible to write. */
async function makeRefusedEdit(page: Page, text: string) {
  await typeAfter(page, text, '!');
  await expect(editNotice(page)).toBeVisible();
}

/** Leaves slide 2 for slide 3. The first try only warns, the second goes on. */
async function leaveRefusedEdit(page: Page) {
  await page
    .getByTestId('course-tree')
    .getByText('Slide 3', { exact: true })
    .click();
  const warning = page.getByRole('dialog');
  await expect(warning).toContainText('Changes Not Saved');
  await warning.getByRole('button', { name: 'Ok' }).click();
  await expect(warning).toBeHidden();
  await expect(slideNavigation(page, 2, 3)).toBeVisible();
}

/** Opens source mode, which shows a text, and replaces all of it. */
async function editSource(page: Page, shown: string, text: string) {
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content');
  await expect(source).toContainText(shown);
  await source.fill(text);
}

for (const { direction, order } of [
  { direction: 'forward', order: [1, 3] },
  { direction: 'back', order: [3, 1] },
]) {
  test(`a slide that cannot be written, on the way ${direction}, keeps its text while the others save`, async ({
    page,
  }) => {
    const texts = ['', first, '', last];
    const [before, after] = order;
    await openCourse(page, table('Depth'));
    await breakTableWriter(page);

    await openSlide(page, before);
    await typeAfter(page, texts[before], ' before');
    await openSlide(page, 2);
    await expect(notice(page)).toContainText('The slide "Slide 2"');
    await expect(notice(page)).toContainText('Edit Markdown');
    await expect(richText(page)).toBeHidden();

    await openSlide(page, after);
    await expect(notice(page)).toBeHidden();
    await expect(richText(page)).toHaveText(texts[after]);
    await typeAfter(page, texts[after], ' after');
    await save(page);

    const saved = [first, table('Depth'), last];
    saved[before - 1] += ' before';
    saved[after - 1] += ' after';
    expect(await readSlides(page)).toEqual(saved);
  });
}

test('an edit elsewhere on the slide keeps a highlight and a footnote in the text effects of a table cell', async ({
  page,
}) => {
  const effects = [':fx[==Depth==]', ':fx[Tide[^1]]'];
  const note = '[^1]: Twice a day';
  await openCourse(page, `${table(effects.join(' '))}\n\n${note}`);
  await openSlide(page, 2);
  await typeAfter(page, 'End', ' more');
  await save(page);

  await openSlide(page, 3);
  await expect(richText(page)).toHaveText(last);
  await openSlide(page, 2);
  await expect(richText(page)).toContainText('End more');
  await expect(richText(page)).toContainText('Depth');
  await expect(notice(page)).toBeHidden();

  const [before, saved, after] = await readSlides(page);
  expect([before, after]).toEqual([first, last]);
  for (const text of [...effects, 'End more', note]) {
    expect(saved).toContain(text);
  }
});

const savedExcept = (page: Page) =>
  page.getByRole('alert').filter({ hasText: /^Saved\./ });

test('a save on a slide that cannot be written names it, and source mode edits it', async ({
  page,
}) => {
  await openCourse(page, table('Depth'));
  await breakTableWriter(page);
  await typeAfter(page, first, ' more');
  await openSlide(page, 2);
  await expect(notice(page)).toBeVisible();

  await save(page, 'kept');
  await expect(savedExcept(page)).toContainText(
    'The slide "Slide 2" was left as it was',
  );
  expect(await readSlides(page)).toEqual([
    `${first} more`,
    table('Depth'),
    last,
  ]);

  // A new title changes the course, but not the text of the slide.
  await page.getByRole('button', { name: 'slide options' }).nth(1).click();
  await page.getByRole('menuitem', { name: 'Rename Slide' }).click();
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await field.fill('Renamed');
  await field.press('Enter');
  await expect(
    page.getByTestId('course-tree').getByText('Renamed', { exact: true }),
  ).toBeVisible();
  const menu = page.getByRole('menu');
  if (await menu.isVisible()) await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await save(page, 'kept');
  await expect(savedExcept(page)).toContainText(
    'The slide "Renamed" was left as it was',
  );
  const renamedPath = 'first/introduction/renamed.md';
  expect(await readProjectFile(page, renamedPath)).toBe(table('Depth'));

  await editSource(page, '| Depth |', 'Only text');
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(notice(page)).toBeHidden();
  await expect(richText(page)).toHaveText('Only text');

  await expect(savedExcept(page)).toBeHidden();
  await save(page);
  expect(await savedExcept(page).count()).toBe(0);
  expect(await readProjectFile(page, renamedPath)).toBe('Only text');
});

test('a slide that cannot be edited in rich text lets the author open its file', async ({
  page,
}) => {
  await openCourse(page, table('Depth'));
  await breakTableWriter(page);
  await openSlide(page, 2);
  await expect(notice(page)).toBeVisible();
  await showTool(page, 'files');
  await expect(toolButton(page, 'files')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('an edit that cannot be written is named, and the slide keeps its last good text', async ({
  page,
}) => {
  await openCourse(page, table('Depth'));
  await openSlide(page, 2);
  await typeAfter(page, 'End', ' good');
  await expect(saveButton(page)).toBeEnabled();
  await breakTableWriter(page, '!');
  await makeRefusedEdit(page, 'End good');
  await leaveRefusedEdit(page);
  const dialog = await saveFiles(page);
  await expect(dialog).toContainText(
    'The last changes to the slide "Slide 2" are not saved.',
  );
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  expect((await readSlides(page))[1]).toMatch(/Depth[^]*\n\nEnd good$/);

  await openSlide(page, 3);
  await expect(editNotice(page)).toBeHidden();
  await expect(richText(page)).toHaveText(last);

  // Text from source mode replaces the edit, so it is saved like any other.
  await openSlide(page, 2);
  await makeRefusedEdit(page, 'End good');
  await editSource(page, 'End good', 'Only text');
  await expect(editNotice(page)).toBeHidden();
  await expect(savedExcept(page)).toBeHidden();
  await save(page);
  expect(await savedExcept(page).count()).toBe(0);
  expect((await readSlides(page))[1]).toBe('Only text');
});

test('an edit that cannot be written stays out of the next slide with the same text', async ({
  page,
}) => {
  await openCourse(page, table('Depth'));
  await openSlide(page, 2);
  await typeAfter(page, 'End', ' good');
  await save(page);
  const text = (await readSlides(page))[1] ?? '';
  expect(text).toContain('End good');
  await writeFiles(page, { [slidePath(3)]: text });
  await openProject(page);
  await openSlide(page, 2);
  await breakTableWriter(page, '!');
  await makeRefusedEdit(page, 'End good');
  await leaveRefusedEdit(page);

  await openSlide(page, 3);
  await expect(richText(page)).not.toContainText('!');
  await expect(editNotice(page)).toBeHidden();
  await typeAfter(page, 'End good', ' new');
  await save(page);
  expect(await readSlides(page)).toEqual([
    first,
    text,
    text.replace('End good', 'End good new'),
  ]);
});
