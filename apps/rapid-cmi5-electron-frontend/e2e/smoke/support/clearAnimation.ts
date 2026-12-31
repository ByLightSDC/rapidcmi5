import { saveCourse } from '../../screens';
import { expect, failOnPageError, Locator, Page, test as base } from './test';
import { load } from 'js-yaml';
import { createFirstCourse, openProject, readProjectFile } from './project';

export const slidePath = 'first/introduction/slide-1.md';
export const nextSlidePath = 'first/introduction/slide-2.md';
const coursePath = 'first/RC5.yaml';

export const entry = (order: number, name: string) =>
  [
    `  - id: entry_${name}`,
    `    order: ${order}`,
    '    targetNodeKey: ""',
    `    directiveId: anim_${name}`,
    '    entranceEffect: fadeIn',
    '    trigger: onSlideOpen',
    '    duration: 1',
    '    delay: 0',
    '    enabled: true',
  ].join('\n');

export const animated = (name: string, content: string) =>
  `:::anim{#anim_${name}}\n${content}\n:::`;

export const trip = (entries: string[], blocks: string[]) =>
  [
    '---',
    'title: Trip',
    'animations:',
    ...entries,
    '---',
    '',
    blocks.join('\n\n'),
  ].join('\n');

/** The animations play in the order they are listed, unless other numbers are given. */
export const slide = (
  names: string[],
  blocks: string[],
  orders = names.map((_, index) => index + 1),
) =>
  trip(
    names.map((name, index) => entry(orders[index], name)),
    blocks,
  );

// The editor has nothing to show the directive in the middle with.
export const unreadable = 'Before\n\n::nope\n\nAfter';
export const readable = 'Morning **visit**\n\n* Bridge\n* Tower';
// This is how the editor saves a table.
export const table =
  '<table class="rc5-table"><thead><tr><th>Name</th></tr></thead><tbody><tr>' +
  '<td><strong>Fort</strong> on the <a href="https://example.com/map">map</a></td>' +
  '</tr></tbody></table>';
export const tableRow = 'Fort on the map';
export const readableWords = ['visit', 'Bridge', 'Tower'];
// The address of the reference link is in a block above, so the link cannot be read alone.
export const address = ':::tip\n[one]: https://example.com/map\n:::';

export function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

export function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

export function animations(page: Page) {
  return editor(page).locator('[data-anim-id]');
}

export function layoutBoxes(page: Page) {
  return page.locator('[class*="layoutbox-ce-root"]');
}

/** The course file of each page as it was created, with one slide. */
const courses = new Map<Page, string>();

// Every case writes the whole slide and opens the project again, so the cases of a
// worker can share one course, which takes longer to create than most cases do.
export const test = base.extend<object, { coursePage: Page }>({
  coursePage: [
    async ({ browser }, provide, { project }) => {
      const page = await browser.newPage(project.use);
      failOnPageError(page.context());
      await createFirstCourse(page);
      expect(await readProjectFile(page, slidePath)).not.toBeNull();
      const course = await readProjectFile(page, coursePath);
      expect(course).not.toBeNull();
      courses.set(page, course ?? '');
      await provide(page);
      await page.close();
    },
    { scope: 'worker' },
  ],
  page: async ({ coursePage }, provide) => {
    // Tests at phone width share this page with later desktop tests.
    const size = coursePage.viewportSize();
    try {
      await provide(coursePage);
    } finally {
      const current = coursePage.viewportSize();
      if (
        size &&
        (current?.width !== size.width || current.height !== size.height)
      )
        await coursePage.setViewportSize(size);
    }
  },
});

// The slides are written to the project folder as another tool would, then opened.
export async function openSlide(
  page: Page,
  text: string,
  nextText?: string,
  readyText = 'Outro',
) {
  const course = courses.get(page) ?? '';
  const files = [{ path: slidePath, text }];
  if (nextText === undefined) {
    files.push({ path: coursePath, text: course });
  } else {
    const listed = (number: number) =>
      `          - slideTitle: Slide ${number}\n            filepath: first/introduction/slide-${number}.md\n`;
    const parts = course.split(listed(1));
    expect(parts).toHaveLength(2);
    files.push(
      { path: nextSlidePath, text: nextText },
      { path: coursePath, text: parts.join(listed(1) + listed(2)) },
    );
  }
  await page.evaluate(async (files) => {
    for (const { path, text } of files) {
      const names = ['local-project', ...path.split('/')];
      const name = names.pop() ?? '';
      let folder = await navigator.storage.getDirectory();
      for (const part of names) {
        folder = await folder.getDirectoryHandle(part);
      }
      const file = await folder.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(text);
      await writer.close();
    }
  }, files);
  expect(await readProjectFile(page, slidePath)).toBe(text);
  await openProject(page);
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 30_000 });
  if (nextText !== undefined) {
    // The editor opens the slide that an earlier case left open.
    await page
      .getByTestId('course-tree')
      .getByText('Slide 1', { exact: true })
      .click();
  }
  await expect(
    editor(page).getByText(readyText, { exact: true }),
  ).toBeVisible();
}

/** Synthetic paste can run before the editor sees a selection change. */
export async function focusParagraphEnd(page: Page, paragraph: Locator) {
  await paragraph.click();
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() =>
      paragraph.evaluate((element) => {
        const selection = window.getSelection();
        return (
          selection?.isCollapsed &&
          element.contains(selection.anchorNode) &&
          selection.anchorOffset === element.textContent?.length
        );
      }),
    )
    .toBe(true);
}

export async function startEmptyParagraph(page: Page, index: number) {
  await focusParagraphEnd(page, editor(page).locator(':scope > p').nth(index));
  await page.keyboard.press('Enter');
  await expect(
    editor(page)
      .locator(':scope > p')
      .nth(index + 1),
  ).toBeEmpty();
}

export async function append(page: Page, paragraph: string, suffix: string) {
  await editor(page).getByText(paragraph, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(suffix);
  await expect(
    editor(page).getByText(paragraph + suffix, { exact: true }),
  ).toBeVisible();
}

/**
 * Waits until a row of the library is open and no other row still opens or
 * closes. Playwright scrolls to a button that a half open row still hides, which
 * an author cannot do, and the button then moves away before the click ends.
 * @param place The row, or the library when no other row was open before
 */
export async function expectOpen(place: Locator) {
  await expect(place.locator('.MuiCollapse-entered')).toHaveCount(1);
  await expect(
    place
      .page()
      .locator(
        '#animation-library .MuiCollapse-root:not(.MuiCollapse-entered, .MuiCollapse-hidden)',
      ),
  ).toHaveCount(0);
}

/** Opens the row of an animation in the library with a click on its number. */
export async function openAnimation(page: Page, order: number) {
  await editor(page)
    .getByTitle(new RegExp(`\\(Order: ${order}\\)`))
    .click();
  const row = page
    .locator('#animation-library [data-animation-id]')
    .nth(order - 1);
  await expectOpen(row);
  return row;
}

/** Holds the mouse button down as an author does, so a control that moves is missed. */
export async function press(control: Locator) {
  await control.click({ delay: 100, timeout: 15_000 });
}

export async function clearAnimation(
  page: Page,
  order: number,
  label = 'Clear Animation (unwrap content)',
) {
  const row = await openAnimation(page, order);
  await press(row.getByLabel(label).getByRole('button'));
}

export async function expectKept(page: Page) {
  await expect(
    page.getByText('The content of this block cannot be read here'),
  ).toBeVisible();
}

/** Checks that the words, and the row of the table when there is one, are in a block. */
export async function expectContent(
  blocks: Locator,
  words: string[],
  row?: string,
) {
  for (const word of words) {
    await expect(blocks.getByText(word, { exact: true })).toBeVisible();
  }
  if (row) {
    await expect(
      blocks.locator('tbody tr').filter({ hasText: row }),
    ).toBeVisible();
  }
}

/** Clears a block twice, with one Undo in between that brings it back with its content. */
export async function clearTwice(
  clear: () => Promise<void>,
  blocks: Locator,
  words: string[],
  row?: string,
) {
  const count = await blocks.count();
  await expectContent(blocks, words, row);
  await clear();
  await expect(blocks).toHaveCount(count - 1);
  await button(blocks.page(), 'Undo').click();
  await expect(blocks).toHaveCount(count);
  await expectContent(blocks, words, row);
  await clear();
  await expect(blocks).toHaveCount(count - 1);
}

/** Presses Undo until the check passes. A save can add steps that change nothing. */
export async function undoUntil(check: () => Promise<void>, page: Page) {
  const undo = button(page, 'Undo');
  await expect(async () => {
    // The last step can be back before the slide is written.
    if (await undo.isEnabled()) await undo.click();
    await check();
  }).toPass({ timeout: 15_000 });
}

export async function saveFiles(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await saveCourse(page);
  await expect(page.getByRole('dialog')).toBeHidden();
}

export async function save(page: Page) {
  await saveFiles(page);
  await expect(button(page, 'Save Files')).toBeDisabled();
}

/** The fields and the body of a slide, without the keys the editor gives its nodes. */
export function read(text: string | null) {
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text ?? '');
  if (!parts) return { fields: undefined, body: text };
  const fields = JSON.stringify(load(parts[1]), (key, value: unknown) =>
    key === 'targetNodeKey' ? undefined : value,
  );
  return { fields: JSON.parse(fields) as unknown, body: parts[2].trim() };
}

export async function saved(page: Page) {
  await save(page);
  return read(await readProjectFile(page, slidePath));
}
