import { expect, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
  saveFiles,
} from './support/project';

// Each test opens a course of three slides whose middle one holds a table. A
// slide that the editor cannot write as Markdown must keep its file, and must
// not get the text of the slide that was open before.

const first = 'First text';
const last = 'Last text';
const table = (cell: string) => `Bays\n\n| Bay |\n| --- |\n| ${cell} |\n\nEnd`;
const slidePath = (number: number) => `first/introduction/slide-${number}.md`;

const saveButton = (page: Page) =>
  page.getByRole('button', { name: 'Save Files', exact: true });
const richText = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' }).first();
const notice = (page: Page) =>
  page.getByRole('status').filter({ hasText: 'cannot be edited in rich text' });

/** Writes the course as an earlier session left it, and opens the project. */
async function openCourse(page: Page, cell: string) {
  await createFirstCourse(page);
  const course = await readProjectFile(page, 'first/RC5.yaml');
  const entry = (number: number) =>
    `          - slideTitle: Slide ${number}\n            filepath: ${slidePath(number)}\n`;
  expect(course).toContain(entry(1));
  const files = {
    'first/RC5.yaml': course?.replace(
      entry(1),
      () => entry(1) + entry(2) + entry(3),
    ),
    [slidePath(1)]: first,
    [slidePath(2)]: table(cell),
    [slidePath(3)]: last,
  };
  await page.evaluate(async (files) => {
    const root = await navigator.storage.getDirectory();
    for (const [path, text] of Object.entries(files)) {
      const names = ['local-project', ...path.split('/')];
      const name = names.pop() ?? '';
      let folder = root;
      for (const part of names) folder = await folder.getDirectoryHandle(part);
      const file = await folder.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(text ?? '');
      await writer.close();
    }
  }, files);
  await openProject(page);
  await expect(richText(page)).toHaveText(first);
  await expect(saveButton(page)).toBeDisabled();
}

async function openSlide(page: Page, number: number) {
  await page
    .getByTestId('course-tree')
    .getByText(`Slide ${number}`, { exact: true })
    .click();
  await expect(page.getByText(`${number} / 3`, { exact: true })).toBeVisible();
}

async function typeAfter(page: Page, text: string, typed: string) {
  await richText(page).getByText(text, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(typed);
  await expect(richText(page)).toContainText(text + typed);
}

/** Makes the writer of the editor fail for every table from now on. */
const breakTableWriter = (page: Page) =>
  richText(page).evaluate((element) => {
    const { _nodes: nodes } = Reflect.get(element, '__lexicalEditor');
    nodes.get('table').klass.prototype.getMdastNode = () => {
      throw new Error('The table cannot be written');
    };
  });

/** Saves and gives the message of the save. */
async function save(page: Page) {
  const dialog = await saveFiles(page);
  await expect(dialog).toBeHidden();
  const message = page.getByRole('alert').filter({ hasText: 'Files Saved' });
  await expect(message).toBeVisible();
  return message;
}

const readSlides = async (page: Page) => [
  await readProjectFile(page, slidePath(1)),
  await readProjectFile(page, slidePath(2)),
  await readProjectFile(page, slidePath(3)),
];

for (const { name, order, cell, isBroken } of [
  {
    name: 'a highlight in a text effect in a table cell',
    order: [1, 3],
    cell: ':fx[==Depth==]',
    isBroken: false,
  },
  {
    name: 'a table that the editor cannot write, on the way forward',
    order: [1, 3],
    cell: 'Depth',
    isBroken: true,
  },
  {
    name: 'a table that the editor cannot write, on the way back',
    order: [3, 1],
    cell: 'Depth',
    isBroken: true,
  },
]) {
  test(`${name}, keeps its slide while the others save`, async ({ page }) => {
    const texts = ['', first, '', last];
    const [before, after] = order;
    await openCourse(page, cell);
    if (isBroken) await breakTableWriter(page);

    await openSlide(page, before);
    await typeAfter(page, texts[before], ' before');
    await openSlide(page, 2);
    await expect(notice(page)).toContainText('The slide "Slide 2"');
    await expect(notice(page)).toContainText('source mode');
    await expect(richText(page)).toBeHidden();

    await openSlide(page, after);
    await expect(notice(page)).toBeHidden();
    await expect(richText(page)).toHaveText(texts[after]);
    await typeAfter(page, texts[after], ' after');
    await save(page);

    const saved = [first, table(cell), last];
    saved[before - 1] += ' before';
    saved[after - 1] += ' after';
    expect(await readSlides(page)).toEqual(saved);
  });
}

test('a save on a slide that cannot be written names it, and source mode edits it', async ({
  page,
}) => {
  await openCourse(page, 'Depth');
  await breakTableWriter(page);
  await typeAfter(page, first, ' more');
  await openSlide(page, 2);
  await expect(notice(page)).toBeVisible();

  await expect(await save(page)).toContainText(
    'The slide "Slide 2" was left as it was',
  );
  expect(await readSlides(page)).toEqual([
    `${first} more`,
    table('Depth'),
    last,
  ]);

  await page.getByRole('button', { name: 'Edit Markdown' }).click();
  const source = page.locator('.cm-content');
  await expect(source).toContainText('| Depth |');
  await source.fill('Only text');
  await page.getByRole('button', { name: 'Edit Rich Text' }).click();
  await expect(notice(page)).toBeHidden();
  await expect(richText(page)).toHaveText('Only text');

  await expect(await save(page)).not.toContainText('left as it was');
  expect((await readSlides(page))[1]).toBe('Only text');
});

test('an edit that cannot be written is named, and the slide keeps its last good text', async ({
  page,
}) => {
  await openCourse(page, 'Depth');
  await openSlide(page, 2);
  await typeAfter(page, 'End', ' good');
  await expect(saveButton(page)).toBeEnabled();
  await breakTableWriter(page);
  await typeAfter(page, 'End good', ' lost');
  const editNotice = page
    .getByRole('status')
    .filter({ hasText: 'The last changes to the slide "Slide 2"' });
  await expect(editNotice).toBeVisible();

  // The first try to leave the slide only warns, and the second one goes on.
  await page
    .getByTestId('course-tree')
    .getByText('Slide 3', { exact: true })
    .click();
  const warning = page.getByRole('dialog');
  await expect(warning).toContainText('Changes Not Saved');
  await warning.getByRole('button', { name: 'Ok' }).click();
  await expect(warning).toBeHidden();
  await expect(page.getByText('2 / 3', { exact: true })).toBeVisible();
  await expect(await save(page)).toContainText(
    'The last changes to the slide "Slide 2" are not saved.',
  );
  expect((await readSlides(page))[1]).toMatch(/Depth[^]*\n\nEnd good$/);

  await openSlide(page, 3);
  await expect(editNotice).toBeHidden();
  await expect(richText(page)).toHaveText(last);
});
