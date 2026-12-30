import { chooseMoreTool } from '../screens';
import { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { readProjectFile, saveFiles } from './support/project';
import {
  openCourse,
  openSlide,
  richText,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';
import {
  checkText,
  replaceText,
  slideText,
  takeBack,
} from './support/replaceText';

const note = ' # Explain this in class';
const entry = `  - id: anim_1
    order: 1
    targetNodeKey: ""
    directiveId: anim_a
    entranceEffect: fadeIn
    trigger: onSlideOpen
    duration: 1
    delay: 0
    enabled: true
`;
const slideWith = (header: string) =>
  `---\n${header}---\n\nIntro!\n\n:::anim{#anim_a}\nMorning visit\n:::\n\nOutro`;
const plain = slideWith(`title: Trip\nanimations:\n${entry}`);
/** The title is written once and used twice, which a save writes out. */
const named = slideWith(`title: &t Trip\nsubtitle: *t\nanimations:\n${entry}`);

const source = (page: Page) => page.locator('.cm-sourceView .cm-content');
const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();
const readFile = (page: Page) => readProjectFile(page, slidePath(2));

async function open(page: Page, text: string) {
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await expect.poll(() => slideText(page)).toBe(text);
}

async function openSource(page: Page) {
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(source(page)).toBeVisible();
}

async function typeAtTitle(page: Page, text: string) {
  await source(page)
    .locator('.cm-line')
    .filter({ hasText: /^title:/ })
    .click();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
}

/** Saves while the message of an earlier save, which is not repeated, can show. */
async function save(page: Page) {
  await expect(await saveFiles(page)).toBeHidden();
  await expect(saveButton(page)).toBeDisabled();
}

async function undo(page: Page, text: string) {
  await richText(page).getByText('Outro', { exact: true }).click();
  await page.keyboard.press('Control+z');
  await expect(richText(page)).toContainText(text);
}

/** Expects the source view to show the file, apart from the key of the session. */
async function expectSourceOfFile(page: Page) {
  const withoutKeys = (text: string) =>
    text.replace(/targetNodeKey: "\d*"/g, 'targetNodeKey: ""').trim();
  const lines = await source(page).locator('.cm-line').allInnerTexts();
  const shown = lines.map((line) => line.replace(/^\n$/, '')).join('\n');
  expect(withoutKeys(shown)).toBe(withoutKeys((await readFile(page)) ?? ''));
}

/** Types a note in the header and expects it in the file and on the screen. */
async function expectNoteIsSaved(page: Page) {
  await typeAtTitle(page, note);
  await save(page);
  expect(await readFile(page)).toContain(`title: Trip${note}\n`);
  await expectSourceOfFile(page);
}

test('a note in the header of a new text is saved after an earlier save', async ({
  page,
}) => {
  await open(page, 'Before');
  await replaceText(page, named);
  await save(page);
  await openSource(page);
  await expectSourceOfFile(page);
  await expectNoteIsSaved(page);
});

for (const [ends, text] of [
  ['its own', named],
  ['Windows', named.replaceAll('\n', '\r\n')],
]) {
  test(`a note in a new text with ${ends} line ends is saved with the first save`, async ({
    page,
  }) => {
    await open(page, 'Before');
    await replaceText(page, text);
    await openSource(page);
    await expectNoteIsSaved(page);
  });
}

test('a note in the header of a new text of the source view is saved', async ({
  page,
}) => {
  await open(page, 'Before');
  await openSource(page);
  await replaceText(page, named);
  await press(page, 'Back to editor');
  await expect(richText(page)).toContainText('Morning visit');
  await typeAfter(page, 'Outro', ' revised');
  await save(page);
  await openSource(page);
  await expectNoteIsSaved(page);
});

for (const [what, text] of [
  ['an empty list', '---\ntitle: Trip\nanimations: []\n---\n\nIntro!'],
  ['an empty entry', plain.replace('  - id', '  - null\n  - id')],
]) {
  test(`${what} of animations in a new text is not left on the screen`, async ({
    page,
  }) => {
    await open(page, 'Before');
    await replaceText(page, text);
    await openSource(page);
    await expect(source(page)).not.toContainText(/null|\[\]/);
    await expectNoteIsSaved(page);
  });
}

test('the check of a new text shows the header that the slide gets', async ({
  page,
}) => {
  await open(page, 'Before');
  const check = await checkText(page, named);
  expect(check.status).toBe('ready');
  expect(check.text).toContain('title: Trip\nsubtitle: Trip\n');
  await replaceText(page, named);
  expect((await checkText(page, named)).status).toBe('unchanged');
});

test('the text of the slide is no new one when its header repeats a name', async ({
  page,
}) => {
  await open(page, named);
  expect((await checkText(page, named)).status).toBe('unchanged');
  expect((await replaceText(page, named)).status).toBe('unchanged');
  expect(await slideText(page)).toBe(named);
});

test('another spelling of the slide keeps a header that repeats a name', async ({
  page,
}) => {
  const text = `${named.replace('Trip', `Trip${note}`)} **now**`;
  await open(page, text);
  const respelled = text.replace('**now**', '__now__');
  expect((await checkText(page, respelled)).status).toBe('unchanged');
  expect((await replaceText(page, respelled)).status).toBe('unchanged');
  expect(await slideText(page)).toBe(text);
});

test('Redo works after Undo of a new text and a save', async ({ page }) => {
  // The editor leaves out the last line end, so the file differs from it.
  const stored = `${named}\n`;
  await open(page, stored);
  await replaceText(page, named.replace('Morning', 'Evening'));
  await save(page);
  await undo(page, 'Morning visit');
  await expect.poll(() => slideText(page)).toBe(stored);
  await save(page);
  expect(await readFile(page)).toBe(stored);
  await page.getByRole('button', { name: 'redo' }).click();
  await expect(richText(page)).toContainText('Evening visit');
  expect(await slideText(page)).toContain('title: Trip\nsubtitle: Trip\n');
});

test('the caret stays at a save after Undo when the header repeats a name', async ({
  page,
}) => {
  // The editor shows other line ends than the file has.
  await open(page, named.replaceAll('\n', '\r\n'));
  await replaceText(page, named.replace('Morning', 'Evening'));
  await save(page);
  await undo(page, 'Morning visit');
  await richText(page).getByText('Intro!', { exact: true }).click();
  await page.keyboard.press('End');
  await save(page);
  await richText(page).focus();
  await page.keyboard.type(' two');
  await expect(
    richText(page).getByText('Intro! two', { exact: true }),
  ).toBeVisible();
});

test('typing goes on in its line after Undo of a new text and a save', async ({
  page,
}) => {
  await open(page, plain);
  await replaceText(page, 'New\n\nOutro');
  await undo(page, 'Morning visit');
  await typeAfter(page, 'Outro', ' one');
  await save(page);
  await richText(page).focus();
  await page.keyboard.type(' two');
  await expect(
    richText(page).getByText('Outro one two', { exact: true }),
  ).toBeVisible();
});

test('Take back puts the header in as its file held it', async ({ page }) => {
  await open(page, 'Before\n\nOutro');
  await takeBack(page, named);
  await save(page);
  expect(await readFile(page)).toBe(named);
  await undo(page, 'Before');
});

const laterHeaders: Record<string, [string, (page: Page) => Promise<void>]> = {
  'the author repeats a name in the header of a new text': [
    'Before',
    async (page) => {
      await replaceText(page, plain);
      await openSource(page);
      await typeAtTitle(page, '\nsubtitle: &t Day\nsummary: *t');
    },
  ],
  'an edit that follows Undo of a new text': [
    named,
    async (page) => {
      await replaceText(page, 'New\n\nOutro');
      await undo(page, 'Morning visit');
      await expect.poll(() => slideText(page)).toBe(named);
      await typeAfter(page, 'Outro', ' revised');
    },
  ],
  'an edit that follows Take back': [
    'Before',
    async (page) => {
      await takeBack(page, named);
      await typeAfter(page, 'Outro', ' revised');
    },
  ],
};
for (const [what, [before, change]] of Object.entries(laterHeaders)) {
  test(`a note in the header is saved after ${what}`, async ({ page }) => {
    await open(page, before);
    await change(page);
    await save(page);
    if (!(await source(page).isVisible())) await openSource(page);
    await expectSourceOfFile(page);
    await expectNoteIsSaved(page);
  });
}
