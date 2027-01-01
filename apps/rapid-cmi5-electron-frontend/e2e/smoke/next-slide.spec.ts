import { chooseMoreTool, slideNavigation } from '../screens';
import { expect, Page, test } from './support/test';
import { createFirstCourse, readProjectFile } from './support/project';
import {
  breakTableWriter,
  openCourse,
  openSlide,
  otherSlidePath,
  readSlides,
  richText,
  save,
  slidePath,
  table,
  typeAfter,
} from './support/slides';

// Slides can have the same text, for example after a slide was copied. Each
// test edits one slide, opens another one and saves without an edit there. The
// other slide must show its own text and keep its file.

const first = 'First text';
const readable = '# Harbor\n\nEnd';
const unreadable = 'Broken <Test';

const source = (page: Page) => page.locator('.cm-content');

/** Checks the text that source mode shows, or else the rich text. */
async function expectShown(page: Page, mode: string, text: string) {
  if (mode === 'source') {
    await expect(source(page).locator('.cm-line')).toHaveText(text.split('\n'));
  } else {
    await expect(richText(page)).toHaveText(text.replace(/^# |\n/g, ''));
  }
}

/** Types at the end of the open slide, whose last line has the given text. */
async function typeAtEnd(
  page: Page,
  mode: string,
  line: string,
  typed: string,
) {
  if (mode === 'rich text') {
    await typeAfter(page, line, typed);
    return;
  }
  await chooseMoreTool(page, 'Edit Markdown');
  await source(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(typed);
  await expect(source(page)).toContainText(line + typed);
}

for (const { name, second, third, kept } of [
  { name: 'with the same text', second: readable, third: readable },
  { name: 'with another text', second: readable, third: '# Other\n\nEnd' },
  {
    name: 'that cannot be read',
    second: unreadable,
    third: unreadable,
    kept: true,
  },
  {
    name: 'that cannot be written',
    second: table('Depth'),
    third: table('Depth'),
    kept: true,
  },
]) {
  test(`text typed in source mode stays out of a slide ${name}`, async ({
    page,
  }) => {
    await openCourse(page, [first, second, third]);
    if (third === table('Depth')) await breakTableWriter(page);
    await openSlide(page, 2);
    await typeAtEnd(page, 'source', '', ' slide two');
    await openSlide(page, 3);
    await expectShown(page, 'source', third);
    await save(page, kept ? 'kept' : 'line');
    expect(await readSlides(page)).toEqual([
      first,
      `${second} slide two`,
      third,
    ]);
  });
}

test('a new text in source mode stays out of the next slide', async ({
  page,
}) => {
  await openCourse(page, [first, unreadable, unreadable]);
  await openSlide(page, 2);
  await chooseMoreTool(page, 'Edit Markdown');
  await source(page).fill('Only on two');
  await openSlide(page, 3);
  await expectShown(page, 'source', unreadable);
  await save(page, 'kept');
  expect(await readSlides(page)).toEqual([first, 'Only on two', unreadable]);
});

for (const { name, text } of [
  { name: 'read', text: unreadable },
  { name: 'written', text: table('Depth') },
]) {
  test(`a slide that cannot be ${name} keeps its last line breaks`, async ({
    page,
  }) => {
    await openCourse(page, [first, text, `${text}\n\n`]);
    if (name === 'written') await breakTableWriter(page);
    await typeAfter(page, first, ' good');
    await openSlide(page, 2);
    await openSlide(page, 3);
    await save(page, 'kept');
    expect(await readSlides(page)).toEqual([
      `${first} good`,
      text,
      `${text}\n\n`,
    ]);
  });
}

for (const mode of ['rich text', 'source']) {
  test(`an edit in ${mode} stays out of another new slide`, async ({
    page,
  }) => {
    await createFirstCourse(page);
    await chooseMoreTool(page, 'Add Slide');
    await expect(slideNavigation(page, 2, 2)).toBeVisible();
    await chooseMoreTool(page, 'Add Slide');
    await expect(slideNavigation(page, 3, 3)).toBeVisible();
    await expect(richText(page)).toHaveText('Slide');
    await typeAtEnd(page, mode, 'Slide', ' three');
    await openSlide(page, 2);
    await expectShown(page, mode, '# Slide');
    await save(page);
    expect((await readSlides(page)).slice(1)).toEqual([
      '# Slide',
      '# Slide three',
    ]);
  });

  // The first slides of two lessons have the same place as well.
  test(`an edit in ${mode} stays out of the next lesson`, async ({ page }) => {
    await openCourse(page, [first], first);
    await typeAtEnd(page, mode, first, ' one');
    const tree = page.getByTestId('course-tree');
    const other = tree.getByText('Other', { exact: true });
    if (!(await other.isVisible())) {
      await tree.getByText('Second', { exact: true }).click();
    }
    await other.click();
    await expectShown(page, mode, first);
    await save(page);
    expect([
      await readProjectFile(page, slidePath(1)),
      await readProjectFile(page, otherSlidePath),
    ]).toEqual([`${first} one`, first]);
  });

  // The edit makes both slides equal, so only the undo tells them apart.
  test(`undo in ${mode} stays in the open slide`, async ({ page }) => {
    const text = `${readable} two`;
    await openCourse(page, [first, readable, text]);
    await openSlide(page, 2);
    await typeAtEnd(page, mode, 'End', ' two');
    await openSlide(page, 3);
    await expectShown(page, mode, text);
    if (mode === 'source') await source(page).click();
    else await richText(page).getByText('End two').click();
    for (let step = 0; step < 3; step++) {
      await page.keyboard.press('ControlOrMeta+z');
    }
    await expectShown(page, mode, text);
    await save(page);
    expect(await readSlides(page)).toEqual([first, text, text]);
  });
}

test('an edit in rich text stays out of a copied slide', async ({ page }) => {
  await openCourse(page, [first, readable, readable]);
  await openSlide(page, 2);
  await typeAfter(page, 'End', ' two');
  await openSlide(page, 3);
  await expectShown(page, 'rich text', readable);
  await save(page);
  expect(await readSlides(page)).toEqual([first, `${readable} two`, readable]);
});
