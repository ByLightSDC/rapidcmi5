import { expect, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function createSlide(page: Page) {
  await page.clock.install();
  await createFirstCourse(page);
}

// The author writes the slide in Edit Markdown and returns to rich text.
async function writeSource(page: Page, body: string) {
  const text = `Intro\n\n${body}\n\nOutro`;
  await button(page, 'Edit Markdown').click();
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
  await button(page, 'Edit Rich Text').click();
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
}

// Types an unrelated word after Intro, saves without a commit and reads the file.
async function editAndSave(page: Page, word: string, intro: string) {
  await editor(page)
    .getByText(/^Intro/)
    .click();
  await page.keyboard.press('End');
  await page.keyboard.type(word);
  await expect(editor(page).getByText(/^Intro/)).toHaveText(intro);
  // Save turns on only after the editor's dirty flag delay has passed.
  await page.clock.fastForward(1_500);
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
  const saved = await readProjectFile(page, slidePath);
  if (saved === null) throw new Error('The slide was not saved.');
  expect(saved.split('\n', 1)[0]).toBe(intro);
  expect(saved.endsWith('\n\nOutro')).toBe(true);
  return saved;
}

async function reopen(page: Page) {
  await openProject(page);
  await expect(editor(page).getByText(/^Intro/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
}

// Saves after an unrelated edit, twice across a reopen, and reads the links
// that the editor shows after a second reopen.
async function roundTrip(page: Page, body: string) {
  await createSlide(page);
  await writeSource(page, body);
  const first = await editAndSave(page, ' one', 'Intro one');
  await reopen(page);
  const second = await editAndSave(page, ' two', 'Intro one two');
  await reopen(page);
  const shown = await editor(page)
    .locator('a')
    .evaluateAll((anchors) =>
      anchors.map((anchor) => ({
        href: anchor.getAttribute('href'),
        empty:
          anchor.textContent?.trim() === '' &&
          anchor.querySelector('img, i, svg') === null,
        icon: anchor.querySelector('i.icon') !== null,
      })),
    );
  return {
    first,
    second,
    emptyLinks: shown.filter((link) => link.empty).map((link) => link.href),
    iconLinks: shown.filter((link) => link.icon).map((link) => link.href),
  };
}

// Lists the links in saved Markdown in order: each Markdown link with its
// target and title, and each HTML anchor with all of its attributes.
function savedLinks(markdown: string) {
  const pattern = /<a\s([^>]*)>|(?<!\\)\]\(([^\s)]+)(?:\s+"([^"]*)")?\)/g;
  return Array.from(
    markdown.matchAll(pattern),
    ([, attributes, href, title]): Record<string, string> =>
      attributes === undefined
        ? { href, ...(title === undefined ? {} : { title }) }
        : Object.fromEntries(
            Array.from(
              attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g),
              ([, name, value]) => [name, value ?? ''],
            ),
          ),
  );
}

const nestedList =
  '- <a href="./guide.html">\n  - one\n  - two\n  </a>\n- outer';
const savedList = '* * [one](./guide.html)\n  * [two](./guide.html)\n* outer';

test('links whose content the editor reads stay the same across saves', async ({
  page,
}) => {
  const body = [
    nestedList,
    'See <a href="./guide.html"><svg/>Guide</a> here.',
    'See <a href="./notes.pdf" title="Notes">the notes</a> here.',
    'See <a href="./next.html"><i class="icon"></i></a> here.',
    'See <a href="./outer.html">the inner guide</a> here.',
  ].join('\n\n');
  const { first, second, emptyLinks, iconLinks } = await roundTrip(page, body);
  const expected = [
    'Intro one two',
    savedList,
    'See [Guide](./guide.html) here.',
    'See [the notes](./notes.pdf "Notes") here.',
    'See [<i class="icon" />](./next.html) here.',
    'See [the inner guide](./outer.html) here.',
    'Outro',
  ].join('\n\n');
  expect(second).toBe(expected);
  expect(first).toBe(expected.replace('Intro one two', 'Intro one'));
  expect(savedLinks(second)[3]).toEqual({
    href: './notes.pdf',
    title: 'Notes',
  });
  expect(emptyLinks).toEqual([]);
  expect(iconLinks).toEqual(['./next.html']);
});

test('a linked nested list beside an unsupported icon keeps each item once', async ({
  page,
}) => {
  const { second } = await roundTrip(
    page,
    '- <a href="./guide.html">\n  - one\n  - two\n\n  <svg viewBox="0 0 8 8"><path d="M0 0h8v8H0z" /></svg>\n  </a>\n- outer',
  );
  expect(second).toContain('[two](./guide.html)\n');
  expect(second).toContain('* outer\n');
  // The author finds every linked list item saved twice in the slide.
  test.fail(true, 'The linked list items are duplicated.');
  expect(second).toBe(`Intro one two\n\n${savedList}\n\nOutro`);
});

test('a link around an icon and an image without a file leaves no empty link', async ({
  page,
}) => {
  const { first, emptyLinks } = await roundTrip(
    page,
    'See <a href="./guide.html"><svg/><img alt="Guide"/></a> here.',
  );
  expect(first).toContain('\n\nSee ');
  expect(first).toContain(' here.\n\nOutro');
  // The learner gets a link with nothing to see or click.
  test.fail(true, 'An empty link is saved.');
  expect(emptyLinks).toEqual([]);
});

test('a text link keeps its download, ID and navigation attributes', async ({
  page,
}) => {
  const { second } = await roundTrip(
    page,
    'See <a href="./notes.pdf" download="notes.pdf" id="notes-link" target="_blank" rel="noopener">the notes</a> here.',
  );
  expect(second).toContain('the notes');
  // The saved link no longer downloads the file, has its ID or opens in a new tab.
  test.fail(true, 'The link attributes are dropped.');
  expect(savedLinks(second)).toEqual([
    {
      href: './notes.pdf',
      download: 'notes.pdf',
      id: 'notes-link',
      target: '_blank',
      rel: 'noopener',
    },
  ]);
});

test('an icon link on its own line keeps its destination', async ({ page }) => {
  const { second, iconLinks } = await roundTrip(
    page,
    '<a href="./next.html"><i class="icon"></i></a>',
  );
  expect(second).toContain('<i class="icon" />');
  // The icon stays on the slide but no longer leads anywhere.
  test.fail(true, 'The icon loses its link.');
  expect(iconLinks).toEqual(['./next.html']);
});

test('a link inside a link keeps both destinations across saves', async ({
  page,
}) => {
  const { first, second } = await roundTrip(
    page,
    'See <a href="./outer.html">the [inner](./inner.html) guide</a> here.',
  );
  // The first save has each destination once, in whichever form a fix writes it.
  expect(
    savedLinks(first)
      .map((link) => link.href)
      .sort(),
  ).toEqual(['./inner.html', './outer.html']);
  // After a reopen the outer link is saved as plain text and its destination is lost.
  test.fail(true, 'The outer link changes on the second save.');
  expect(second).toBe(first.replace('Intro one', 'Intro one two'));
});

// Writes a 320 by 240 PNG beside the slide, so the image has a real file.
async function writePicture(page: Page) {
  await page.evaluate(async () => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['local-project', 'first', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    const canvas = new OffscreenCanvas(320, 240);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The canvas has no 2D context.');
    context.fillStyle = '#336699';
    context.fillRect(0, 0, 320, 240);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const file = await folder.getFileHandle('map.png', { create: true });
    const writer = await file.createWritable();
    await writer.write(blob);
    await writer.close();
  });
}

// Changes the link target from the image's own dialog and saves the slide.
async function changeImageLink(page: Page, linkAttributes: string) {
  await createSlide(page);
  await writePicture(page);
  await writeSource(
    page,
    `<a href="./map.html"${linkAttributes}><img src="./map.png" alt="Map" title="Map picture" /></a>`,
  );
  const image = editor(page).getByRole('img', { name: 'Map' });
  await expect(image).toHaveJSProperty('naturalWidth', 320);
  await editor(page).locator('[data-editor-block-type="image"]').hover();
  await editor(page).getByRole('button', { name: 'edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Edit Image');
  const field = dialog.locator('[aria-label="Link URL"] input');
  const shown = await field.inputValue();
  await field.fill('./atlas.html');
  await expect(field).toHaveValue('./atlas.html');
  await dialog.getByRole('button', { name: 'apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  const saved = await editAndSave(page, ' one', 'Intro one');
  expect(saved).toContain('title="Map picture"');
  expect(saved).toContain('src="./map.png"');
  expect(saved).toContain('./atlas.html');
  const links = savedLinks(saved).map(({ href, title }) => ({ href, title }));
  return { shown, links };
}

test('the image dialog changes the link around an image', async ({ page }) => {
  const { shown, links } = await changeImageLink(page, '');
  expect(shown).toBe('./map.html');
  expect(links).toEqual([{ href: './atlas.html' }]);
});

test('the image dialog changes a titled link around an image', async ({
  page,
}) => {
  const { links } = await changeImageLink(page, ' title="Map page"');
  // The new target is nested inside the old link, which still takes the learner to the old page.
  test.fail(true, 'The titled link is not changed.');
  expect(links).toEqual([{ href: './atlas.html', title: 'Map page' }]);
});
