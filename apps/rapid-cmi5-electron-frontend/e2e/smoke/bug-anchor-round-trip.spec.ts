import { openBlock } from './support/quiz';
import { save } from './support/slides';
import { chooseMoreTool } from '../screens';
import {
  Browser,
  expect,
  failOnPageError,
  Page,
  test,
  TestInfo,
} from './support/test';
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
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
  await button(page, 'Back to editor').click();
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

// Opens a page with the project's browser options for a capture that
// several cases share.
async function newPage(browser: Browser, testInfo: TestInfo) {
  const { baseURL, viewport } = testInfo.project.use;
  const page = await browser.newPage({ baseURL, viewport });
  failOnPageError(page.context());
  return page;
}

// Lists the links that the editor shows, grouped under the marker paragraph
// before them. Links before the first marker are listed under an empty name.
function shownLinks(page: Page, markers: string[] = []) {
  return editor(page).evaluate((root, markers) => {
    const sections: Record<
      string,
      { text: string; href: string | null; icon: boolean; empty: boolean }[]
    > = { '': [] };
    let current = '';
    for (const block of Array.from(root.children)) {
      const text = block.textContent ?? '';
      if (block.tagName === 'P' && markers.includes(text)) {
        current = text;
        sections[current] = [];
        continue;
      }
      for (const anchor of Array.from(block.querySelectorAll('a'))) {
        sections[current].push({
          text: anchor.textContent ?? '',
          href: anchor.getAttribute('href'),
          icon: anchor.querySelector('i.icon') !== null,
          empty:
            anchor.textContent?.trim() === '' &&
            anchor.querySelector('img, i, svg') === null,
        });
      }
    }
    return sections;
  }, markers);
}

// Saves after an unrelated edit, twice across a reopen, and reads the links
// that the editor shows after each of the two reopens.
async function roundTrip(page: Page, body: string, markers: string[] = []) {
  await createSlide(page);
  await writeSource(page, body);
  const first = await editAndSave(page, ' one', 'Intro one');
  await reopen(page);
  const firstShown = await shownLinks(page, markers);
  const second = await editAndSave(page, ' two', 'Intro one two');
  await reopen(page);
  const secondShown = await shownLinks(page, markers);
  expect(Object.keys(firstShown)).toEqual(['', ...markers]);
  expect(Object.keys(secondShown)).toEqual(['', ...markers]);
  return { first, second, shown: [firstShown, secondShown] };
}

// Clicks the slide's icon and follows the link that the editor offers for it.
// Returns the path that the link opens, or null when the editor offers none.
async function followIcon(page: Page) {
  await page.route('**/*.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Linked page</h1>' }),
  );
  const icon = editor(page).locator('i.icon');
  await expect(icon).toHaveCSS('width', '24px');
  await expect(icon).toHaveCSS('height', '24px');
  // The editor closes any link preview shortly after a slide opens.
  await page.clock.runFor(1_500);
  await icon.click();
  // The caret moves into the icon, so a missed click fails here.
  await expect
    .poll(() =>
      icon.evaluate((node) =>
        node.contains(getSelection()?.anchorNode ?? null),
      ),
    )
    .toBe(true);
  await page.clock.runFor(1_500);
  const link = page.getByRole('tooltip').getByRole('link');
  if ((await link.count()) === 0) return null;
  await link.click();
  await expect(page.getByRole('heading')).toHaveText('Linked page');
  return new URL(page.url()).pathname;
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

// Lists each distinct link target once, in sorted order.
function destinations(links: Record<'href', string | null>[]) {
  return Array.from(new Set(links.map((link) => link.href))).sort();
}

// Reads saved Markdown as the learner sees it, without link markup.
function visibleText(markdown: string) {
  return markdown.replace(/<\/?a\b[^>]*>|\]\([^)]*\)|\[/g, '');
}

const nestedList =
  '- <a href="./guide.html">\n  - one\n  - two\n  </a>\n- outer';
// The icon needs a size of its own, because an empty one cannot be clicked.
const iconStyle =
  'display:inline-block;width:24px;height:24px;background:#336699';
const savedIcon = `<i class="icon" style="${iconStyle}" />`;
const savedList = '* * [one](./guide.html)\n  * [two](./guide.html)\n* outer';

test('links whose content the editor reads stay the same across saves and an icon opens its link', async ({
  page,
}) => {
  const body = [
    nestedList,
    'See <a href="./guide.html"><svg/>Guide</a> here.',
    'See <a href="./notes.pdf" title="Notes">the notes</a> here.',
    `See <a href="./next.html"><i class="icon" style="${iconStyle}"></i></a> here.`,
    'See <a href="./outer.html">the inner guide</a> here.',
  ].join('\n\n');
  const { first, second, shown } = await roundTrip(page, body);
  const opened = await followIcon(page);
  const expected = [
    'Intro one two',
    savedList,
    'See [Guide](./guide.html) here.',
    'See [the notes](./notes.pdf "Notes") here.',
    `See [${savedIcon}](./next.html) here.`,
    'See [the inner guide](./outer.html) here.',
    'Outro',
  ].join('\n\n');
  expect(second).toBe(expected);
  expect(first).toBe(expected.replace('Intro one two', 'Intro one'));
  expect(savedLinks(second)[3]).toEqual({
    href: './notes.pdf',
    title: 'Notes',
  });
  const links = shown[1][''];
  expect(links.filter((link) => link.empty)).toEqual([]);
  expect(links.filter((link) => link.icon).map((link) => link.href)).toEqual([
    './next.html',
  ]);
  expect(opened).toBe('/next.html');
});

// Each source goes under its own marker paragraph, so that one slide holds
// every case and each case reads only its own part of the slide.
const changedLinks = {
  List: '- <a href="./guide.html">\n  - one\n  - two\n\n  <svg viewBox="0 0 8 8"><path d="M0 0h8v8H0z" /></svg>\n  </a>\n- outer',
  Picture: 'See <a href="./guide.html"><svg/><img alt="Guide"/></a> here.',
  Notes:
    'See <a href="./notes.pdf" download="notes.pdf" id="notes-link" target="_blank" rel="noopener">the notes</a> here.',
  Icon: `<a href="./next.html"><i class="icon" style="${iconStyle}"></i></a>`,
  Nested:
    'See <a href="./outer.html">the [inner](./inner.html) guide</a> here.',
};
type Part = keyof typeof changedLinks;
const parts = Object.keys(changedLinks) as Part[];

// Splits a saved slide at its marker paragraphs, which must each appear once
// and in order.
function savedParts(saved: string) {
  const [, ...pieces] = saved.split(
    new RegExp(`\\n\\n(${[...parts, 'Outro'].join('|')})(?:\\n\\n|$)`),
  );
  const names = pieces.filter((_, index) => index % 2 === 0);
  expect(names).toEqual([...parts, 'Outro']);
  return Object.fromEntries(
    parts.map((part, index) => [part, pieces[index * 2 + 1]]),
  ) as Record<Part, string>;
}

test.describe('links that the editor changes across saves', () => {
  let page: Page;
  let first: Record<Part, string>;
  let second: Record<Part, string>;
  let listItems: { text: string; href: string | null }[];
  let iconLinks: (string | null)[];
  let iconOpened: string | null;
  let nestedDestinations: (string | null)[][];
  let notesLink: Record<string, string>;

  // Every action and read of these cases happens here, so a failed capture
  // fails the cases instead of counting as their expected failure.
  test.beforeAll(async ({ browser }, testInfo) => {
    page = await newPage(browser, testInfo);
    const body = parts
      .map((part) => `${part}\n\n${changedLinks[part]}`)
      .join('\n\n');
    const saves = await roundTrip(page, body, parts);
    first = savedParts(saves.first);
    second = savedParts(saves.second);
    expect(saves.first.split('\n', 1)[0]).toBe('Intro one');
    expect(saves.second.split('\n', 1)[0]).toBe('Intro one two');

    expect(second.List).toContain('[two](./guide.html)\n');
    expect(second.List.endsWith('\n* outer')).toBe(true);
    listItems = saves.shown[1].List.map(({ text, href }) => ({ text, href }));

    expect(second.Picture.startsWith('See ')).toBe(true);
    expect(second.Picture.endsWith(' here.')).toBe(true);

    expect(visibleText(second.Notes)).toBe('See the notes here.');
    const notesLinks = savedLinks(second.Notes);
    expect(notesLinks.map((link) => link.href)).toEqual(['./notes.pdf']);
    notesLink = notesLinks[0];

    expect(second.Icon).toContain(savedIcon);
    iconLinks = saves.shown[1].Icon.filter((link) => link.icon).map(
      (link) => link.href,
    );

    // The first save keeps the phrase once and both destinations, whatever
    // form the links are written in.
    expect(visibleText(first.Nested)).toBe('See the inner guide here.');
    expect(destinations(savedLinks(first.Nested))).toEqual([
      './inner.html',
      './outer.html',
    ]);
    nestedDestinations = saves.shown.map((shown) => destinations(shown.Nested));

    // This comes last, because an icon that opens its link leaves the editor.
    iconOpened = await followIcon(page);
  });

  test.afterAll(async () => {
    await page?.context().close();
  });

  test('a linked nested list beside an unsupported icon saves each item once', () => {
    expect(second.List).toBe(savedList);
  });

  test('a linked nested list beside an unsupported icon shows each item once after a reopen', () => {
    expect(listItems).toEqual([
      { text: 'one', href: './guide.html' },
      { text: 'two', href: './guide.html' },
    ]);
  });

  test('a link around an icon and an image without a file keeps the image text as its label', () => {
    expect(second.Picture).toBe('See [Guide](./guide.html) here.');
  });

  test('a text link keeps its download attribute', () => {
    expect(notesLink.download).toBe('notes.pdf');
  });

  test('a text link keeps its ID', () => {
    expect(notesLink.id).toBe('notes-link');
  });

  test('a text link keeps its target and rel', () => {
    expect({ target: notesLink.target, rel: notesLink.rel }).toEqual({
      target: '_blank',
      rel: 'noopener',
    });
  });

  test('an icon link on its own line keeps its destination', () => {
    expect(iconLinks).toEqual(['./next.html']);
  });

  test('an icon link on its own line opens its destination', () => {
    expect(iconOpened).toBe('/next.html');
  });

  test('a link inside a link is saved the same way after a reopen', () => {
    // After a reopen the outer link is saved as plain text.
    test.fail(true, 'The outer link changes on the second save.');
    expect(second.Nested).toBe(first.Nested);
  });

  test('a link inside a link shows both destinations after each reopen', () => {
    // The author sees the outer destination as text instead of a link.
    test.fail(true, 'The outer link is not shown as a link.');
    expect(nestedDestinations).toEqual([
      ['./inner.html', './outer.html'],
      ['./inner.html', './outer.html'],
    ]);
  });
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
  await expect(dialog).toContainText('Image settings');
  const field = dialog.locator('[aria-label="Link URL"] input');
  const shown = await field.inputValue();
  await field.fill('./atlas.html');
  await expect(field).toHaveValue('./atlas.html');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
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

test.describe('a titled link around an image', () => {
  let page: Page;
  let shown: string;
  let links: { href: string; title: string }[];

  // Every action and read of these cases happens here, so a failed capture
  // fails the cases instead of counting as their expected failure.
  test.beforeAll(async ({ browser }, testInfo) => {
    page = await newPage(browser, testInfo);
    ({ shown, links } = await changeImageLink(page, ' title="Map page"'));
  });

  test.afterAll(async () => {
    await page?.context().close();
  });

  test('the image dialog shows the link around the image', () => {
    expect(shown).toBe('./map.html');
  });

  test('the image dialog changes the titled link', () => {
    expect(links).toEqual([{ href: './atlas.html', title: 'Map page' }]);
  });
});

test('insert link keeps the address and tooltip with the selected text', async ({
  page,
}) => {
  await createSlide(page);
  await writeSource(page, 'Atlas');
  await editor(page).getByText('Atlas', { exact: true }).dblclick();
  await button(page, 'Insert Hyperlink').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Insert link');
  const fields = dialog.getByRole('textbox');
  await expect(fields.nth(0)).toHaveValue('Atlas');
  await expect(fields.nth(1)).toHaveAttribute('placeholder', 'https://…');
  await fields.nth(1).fill('./atlas.html');
  await fields.nth(2).fill('Open map');
  await button(page, 'Apply link').click();
  await expect(dialog).toBeHidden();
  const saved = await editAndSave(page, ' one', 'Intro one');
  expect(saved).toContain('[Atlas](./atlas.html "Open map")');
});

for (const change of [true, false]) {
  test(`linking a formatted selection ${change ? 'uses the edited link text' : 'preserves the unchanged formatting'}`, async ({
    page,
  }) => {
    await createSlide(page);
    await writeSource(page, 'See **Atlas** here');
    await editor(page).getByText('Atlas', { exact: true }).dblclick();
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = page.getByRole('dialog');
    const fields = dialog.getByRole('textbox');
    await expect(fields.first()).toHaveValue('Atlas');
    if (change) await fields.first().fill('Map');
    await fields.nth(1).fill('./atlas.html');
    await button(page, 'Apply link').click();
    await expect(dialog).toBeHidden();
    const link = editor(page).locator('a[href="./atlas.html"]');
    await expect(link).toHaveText(change ? 'Map' : 'Atlas');
    const saved = await editAndSave(page, ' one', 'Intro one');
    expect(saved.replaceAll('**', '')).toContain(
      change
        ? 'See [Map](./atlas.html) here'
        : 'See [Atlas](./atlas.html) here',
    );
    if (!change) expect(saved.match(/\*\*/g)).toHaveLength(2);
  });
}

for (const way of ['Ctrl+K', 'link panel']) {
  for (const [kind, original] of [
    ['plain', 'See [the docs](https://example.com/) here'],
    ['bold', 'See [**the docs**](https://example.com/) here'],
    ['standalone', '[the docs](https://example.com/)'],
  ]) {
    test(`editing an existing ${kind} link through ${way} saves the new text and undoes once`, async ({
      page,
    }) => {
      await openBlock(page, original);
      const link = editor(page).locator('a[href="https://example.com/"]');
      await link.click();
      if (way === 'Ctrl+K') await page.keyboard.press('ControlOrMeta+k');
      else await button(page, 'Edit Link').click();
      const text = page.getByRole('dialog').getByRole('textbox').first();
      await expect(text).toHaveValue('the docs');
      await text.fill('the guide');
      await button(page, 'Apply link').click();
      await save(page);
      const expected = original
        .replaceAll('**', '')
        .replace('the docs', 'the guide');
      expect(await readProjectFile(page, slidePath)).toBe(
        `Intro\n\n${expected}\n\nOutro`,
      );
      await button(page, 'Undo').click();
      await expect(link).toHaveText('the docs');
      if (kind === 'bold')
        await expect(link.locator('strong')).toHaveText('the docs');
    });
  }
}
