import { Page } from '@playwright/test';
import { chooseMoreTool } from '../screens';
import { expect, test } from './support/test';
import { readProjectFile } from './support/project';
import {
  openCourse,
  openSlide,
  richText,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';
import { slideText, takeBack } from './support/replaceText';

const animation = `animations:
  - id: anim_1
    order: 1
    targetNodeKey: ""
    directiveId: anim_a
    entranceEffect: fadeIn
    trigger: onSlideOpen
    duration: 1
    delay: 0
    enabled: true
`;
const block = ':::anim{#anim_a}\nMove\n:::\n\nText';
const named = `---\ntitle: &t Trip\nname: *t\n${animation}---\n\n${block}`;
const animated = `---\ntitle: Trip\n${animation}---\n\n${block}`;
const plain = '---\ntitle: Trip\n---\n\nText';
const emptyList = '---\ntitle: Trip\nanimations: []\n---\n\nText';
/** Each header, and what a save writes in its place up to the animations. */
const headers: Record<string, [string, string]> = {
  'an empty list': [emptyList, '---\ntitle: Trip\n---\n\nText'],
  'only an empty list': ['---\nanimations: []\n---\n\nText', '\nText'],
  'a repeated name and an animation': [
    named,
    '---\ntitle: Trip\nname: Trip\nanimations:\n',
  ],
  'nothing to write out': ['---\ntitle: Trip\n---\n\nText', ''],
  'no lines': ['Text', ''],
};

const source = (page: Page) => page.locator('.cm-sourceView .cm-content');
const line = (page: Page, text: string | RegExp) =>
  source(page).locator('.cm-line').filter({ hasText: text });
const saved = (page: Page) =>
  page.getByRole('alert').filter({ hasText: /^Saved$/ });
const readFile = (page: Page) => readProjectFile(page, slidePath(2));
const type = (page: Page, text: string) =>
  page.keyboard.type(text, { delay: 15 });

async function sourceText(page: Page) {
  const lines = await source(page).locator('.cm-line').allInnerTexts();
  return lines.map((text) => text.replace(/^\n$/, '')).join('\n');
}

async function open(page: Page, text: string) {
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await expect.poll(() => slideText(page)).toBe(text);
}

async function openSource(page: Page) {
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(source(page)).toBeVisible();
}

async function typeAtEnd(page: Page, text: string) {
  await source(page).click();
  await page.keyboard.press('Control+End');
  await type(page, text);
}

/** Saves with the keyboard, because a click would move the focus. */
async function save(page: Page) {
  await expect(saved(page)).toBeHidden();
  await page.keyboard.press('Control+s');
  await expect(saved(page)).toBeVisible();
  await expect(saveButton(page)).toBeDisabled();
}

/** Waits for the save that ran while the author went on typing. */
async function endSave(page: Page) {
  await expect(
    page.getByRole('alert').filter({ hasText: /^Saved$|^Newer changes/ }),
  ).toBeVisible();
  await expect(saveButton(page)).toBeEnabled();
}

async function undoUntil(page: Page, isUndone: () => Promise<boolean>) {
  await expect(async () => {
    if (await isUndone()) return;
    await page.keyboard.press('Control+z');
    expect(await isUndone()).toBe(true);
  }).toPass();
}

/** Lets each write of a slide wait, or fail while the page says so. */
const changeWrites = (page: Page, change: { wait?: number; fails?: boolean }) =>
  page.evaluate(({ wait, fails }) => {
    const files = FileSystemFileHandle.prototype;
    const write = files.createWritable;
    Reflect.set(window, 'failsWrites', fails);
    files.createWritable = async function (...options) {
      if (this.name.endsWith('.md')) {
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        if (Reflect.get(window, 'failsWrites')) throw new Error('Disk full');
      }
      return write.apply(this, options);
    };
  }, change);

for (const [what, [text, written]] of Object.entries(headers)) {
  for (const [when, wait] of [
    ['during and after', 700],
    ['right after', 0],
  ] as const) {
    test(`every letter ${when} a save stays with ${what} in the header`, async ({
      page,
    }) => {
      await open(page, text);
      await openSource(page);
      if (wait) await changeWrites(page, { wait });
      await typeAtEnd(page, ' one');
      await page.keyboard.press('Control+s');
      await type(page, ' two three four five');
      await expect(source(page)).toBeFocused();
      await expect(line(page, 'Text one two three four five')).toBeVisible();
      await endSave(page);
      await save(page);
      await type(page, ' six');
      await expect(
        line(page, 'Text one two three four five six'),
      ).toBeVisible();
      await save(page);
      const file = (await readFile(page)) ?? '';
      expect(file).toContain('Text one two three four five six');
      expect(file.startsWith(written.replace(/Text$/, ''))).toBe(true);
      expect(file).not.toMatch(/\[\]|[&*]t/);
      expect((await sourceText(page)).trim()).toBe(file.trim());
    });
  }

  test(`Undo and Redo go on after a save with ${what} in the header`, async ({
    page,
  }) => {
    await open(page, text);
    await openSource(page);
    await typeAtEnd(page, ' one');
    await save(page);
    const shown = await sourceText(page);
    await page.waitForTimeout(1200);
    await type(page, 'X');
    await expect(line(page, 'Text oneX')).toBeVisible();
    await page.keyboard.press('Control+z');
    expect(await sourceText(page)).toBe(shown);
    await page.keyboard.press('Control+z');
    expect(await sourceText(page)).toBe(shown.replace('Text one', 'Text'));
    await page.keyboard.press('Control+z');
    expect(await sourceText(page)).toBe(shown.replace('Text one', 'Text'));
    await expect(saveButton(page)).toBeEnabled();
    await save(page);
    expect((await readFile(page))?.trim()).toBe(
      shown.replace('Text one', 'Text').trim(),
    );
    await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+y');
    expect(await sourceText(page)).toBe(shown.replace('Text one', 'Text oneX'));
    await expect(source(page)).toBeFocused();
  });
}

test('the cursor stays in the header line that a save writes out', async ({
  page,
}) => {
  await open(page, named);
  await openSource(page);
  await line(page, /^title:/).click();
  await page.keyboard.press('End');
  await type(page, ' one');
  await page.keyboard.press('Control+s');
  await type(page, ' two');
  await expect(line(page, 'title: Trip one two')).toBeVisible();
  await expect(line(page, 'name: Trip one')).toBeVisible();
  await endSave(page);
  await save(page);
  expect(await readFile(page)).toContain(
    'title: Trip one two\nname: Trip one\n',
  );
});

test('a header line that is edited during the write reaches the next save', async ({
  page,
}) => {
  await open(page, emptyList);
  await openSource(page);
  await changeWrites(page, { wait: 700 });
  await typeAtEnd(page, ' one');
  await page.keyboard.press('Control+s');
  await line(page, /^title:/).click();
  await page.keyboard.press('End');
  await type(page, '\nnote: Day # Explain this');
  await endSave(page);
  await expect(line(page, 'note: Day # Explain this')).toBeVisible();
  await save(page);
  expect(await readFile(page)).toBe(
    '---\ntitle: Trip\nnote: Day # Explain this\n---\n\nText one',
  );
});

test('Undo after a save shows the header as the author typed it', async ({
  page,
}) => {
  const rows = Array.from({ length: 80 }, (_, row) => `Row ${row}`);
  const text = `---\ntitle: Trip\n---\n\n${rows.join('\n\n')}`;
  await open(page, text);
  await openSource(page);
  await line(page, /^title:/).click();
  await page.keyboard.press('End');
  await type(page, '\nfirst: &t Day\nsecond: *t\nanimations: []');
  await page.waitForTimeout(1200);
  await page.keyboard.press('Control+End');
  await type(page, ' one');
  await save(page);
  await expect(line(page, 'Row 79 one')).toBeInViewport();
  await page.keyboard.press('Control+z');
  await expect(line(page, 'animations: []')).toBeInViewport();
  await page.keyboard.press('Control+z');
  await expect(line(page, 'Row 79 one')).toHaveCount(0);
  // The source only draws the lines on the screen.
  await page.keyboard.press('Control+Home');
  await expect(line(page, /^first/)).toBeVisible();
  await undoUntil(
    page,
    async () => (await line(page, /^first|^second|^animations/).count()) === 0,
  );
  await save(page);
  expect(await readFile(page)).toBe(text);
  await page.keyboard.press('Control+y');
  await expect(line(page, /^first/)).toBeVisible();
});

test('Undo after Take back and a save gives the text from before', async ({
  page,
}) => {
  const before = '---\ntitle: &t Day\nname: *t\n---\n\nBefore';
  await open(page, before);
  await openSource(page);
  await takeBack(page, emptyList);
  await typeAtEnd(page, ' one');
  await save(page);
  await expect(source(page)).not.toContainText('[]');
  await page.keyboard.press('Control+z');
  expect(await sourceText(page)).toBe(`${emptyList} one`);
  await page.keyboard.press('Control+z');
  expect(await sourceText(page)).toBe(emptyList);
  await page.keyboard.press('Control+z');
  expect(await sourceText(page)).toBe(before);
  await save(page);
  expect(await readFile(page)).toBe(before);
});

test('a failed save keeps the letters, the cursor and Undo in the source', async ({
  page,
}) => {
  await open(page, emptyList);
  await openSource(page);
  await changeWrites(page, { wait: 300, fails: true });
  await typeAtEnd(page, ' one');
  await page.keyboard.press('Control+s');
  await type(page, ' two');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  expect(await readFile(page)).toBe(emptyList);
  await expect(source(page)).toBeFocused();
  await type(page, ' three');
  await expect(line(page, 'Text one two three')).toBeVisible();
  await page.evaluate(() => Reflect.set(window, 'failsWrites', false));
  await save(page);
  expect(await readFile(page)).toBe(
    '---\ntitle: Trip\n---\n\nText one two three',
  );
  await page.keyboard.press('Control+z');
  await expect(line(page, 'Text one two three')).toHaveCount(0);
});

test('the slide shows the letters after a save in the source', async ({
  page,
}) => {
  await open(page, named);
  await openSource(page);
  await typeAtEnd(page, ' one');
  await page.keyboard.press('Control+s');
  await type(page, ' two');
  await endSave(page);
  await save(page);
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(richText(page)).toContainText('Text one two');
  await page.waitForTimeout(1200);
  await expect(saveButton(page)).toBeDisabled();
  await typeAfter(page, 'Text one two', ' three');
  await save(page);
  expect(await readFile(page)).toContain('Text one two three');
});

test('a look at the saved header is no edit', async ({ page }) => {
  await open(page, emptyList);
  await typeAfter(page, 'Text', ' one');
  await save(page);
  await openSource(page);
  await expect(line(page, 'Text one')).toBeVisible();
  await expect(source(page)).not.toContainText('[]');
  await source(page).click();
  await page.keyboard.press('Control+z');
  await expect(source(page)).not.toContainText('[]');
  await page.waitForTimeout(1200);
  await expect(saveButton(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(richText(page)).toContainText('Text one');
  await page.waitForTimeout(1200);
  await expect(saveButton(page)).toBeDisabled();
});

test('the letters stay when the slide was undone before the source opened', async ({
  page,
}) => {
  await open(page, animated);
  await typeAfter(page, 'Text', ' gone');
  await undoUntil(page, async () => (await slideText(page)).endsWith('Text'));
  await openSource(page);
  await typeAtEnd(page, ' one');
  await page.keyboard.press('Control+s');
  await type(page, ' two');
  await expect(line(page, 'Text one two')).toBeVisible();
  await expect(source(page)).toBeFocused();
});

test('the source does not scroll when a save shortens its header', async ({
  page,
}) => {
  const rows = Array.from({ length: 120 }, (_, row) => `Row ${row} end`);
  const text = `---\nanimations: []\n---\n\n${rows.join('\n\n')}`;
  await open(page, text);
  await openSource(page);
  await line(page, /^animations/).click();
  await page.keyboard.press('Control+End');
  await line(page, 'Row 110 end').click();
  await page.keyboard.press('End');
  await type(page, ' one');
  // One line is about twenty pixels high.
  const top = async () =>
    Math.round((await line(page, 'Row 110 end one').boundingBox())?.y ?? -1);
  const before = await top();
  await save(page);
  await expect(source(page)).not.toContainText('[]');
  expect(Math.abs((await top()) - before)).toBeLessThan(10);
  await type(page, ' two');
  await expect(line(page, 'Row 110 end one two')).toBeInViewport();
});

for (const [what, text, typed] of [
  ['a repeated name', animated, '\nday: &d Monday\nend: *d'],
  ['an empty list', plain, '\nanimations: []'],
]) {
  test(`a note is saved after Undo of a save that wrote out ${what}`, async ({
    page,
  }) => {
    await open(page, text);
    await openSource(page);
    await line(page, /^title:/).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(typed);
    await save(page);
    await page.keyboard.press('Control+z');
    await expect(saveButton(page)).toBeEnabled();
    await save(page);
    await expect(source(page)).not.toContainText(/&d|\[\]/);
    expect((await sourceText(page)).trim()).toBe(
      (await readFile(page))?.trim(),
    );
    await line(page, /^title:/).click();
    await page.keyboard.press('End');
    await type(page, ' # Explain this');
    await save(page);
    expect(await readFile(page)).toContain('title: Trip # Explain this\n');
    await expect(line(page, 'title: Trip # Explain this')).toBeVisible();
  });
}

test('an empty list that a save leaves out does not stay on the screen', async ({
  page,
}) => {
  await open(page, plain);
  await openSource(page);
  await line(page, /^title:/).click();
  await page.keyboard.press('End');
  await type(page, '\nanimations: []');
  await save(page);
  await expect(source(page)).not.toContainText('[]');
  await expect(source(page)).toBeFocused();
  expect(await readFile(page)).toBe(plain);
  await page.waitForTimeout(1200);
  await expect(saveButton(page)).toBeDisabled();
});

for (const [when, wait] of [
  ['right after', 0],
  ['long after', 1500],
] as const) {
  test(`letters ${when} a save stay in their line of a slide with a repeated name`, async ({
    page,
  }) => {
    await open(page, named);
    await typeAfter(page, 'Text', ' one');
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(wait);
    await type(page, ' two');
    await expect(
      richText(page).getByText('Text one two', { exact: true }),
    ).toBeVisible();
    await endSave(page);
    await save(page);
    const file = (await readFile(page)) ?? '';
    expect(file).toContain('Text one two');
    expect(file.split('title: Trip')).toHaveLength(2);
    expect(file.startsWith('---\ntitle: Trip\nname: Trip\n')).toBe(true);
  });
}

test('letters after Undo and a save stay in their line of a slide with an animation', async ({
  page,
}) => {
  const tip = ':::tip{title="Tides"}\nMorning\n:::\n\nText';
  await open(page, animated.replace(/Text$/, tip));
  const inTip = richText(page)
    .getByRole('textbox')
    .filter({ hasText: /^Morning/ });
  await inTip.click();
  await page.keyboard.press('End');
  await type(page, ' gone');
  await page.waitForTimeout(1200);
  await undoUntil(page, async () => (await inTip.textContent()) === 'Morning');
  await typeAfter(page, 'Text', ' one');
  await page.keyboard.press('Control+s');
  await type(page, ' two');
  await expect(
    richText(page).getByText('Text one two', { exact: true }),
  ).toBeVisible();
  await endSave(page);
  await expect(inTip).toHaveText('Morning');
  await inTip.click();
  await page.keyboard.press('End');
  await type(page, ' visit');
  await save(page);
  const file = (await readFile(page)) ?? '';
  expect(file.split('title: Trip')).toHaveLength(2);
  expect(
    file.endsWith(tip.replace('Morning', 'Morning visit') + ' one two'),
  ).toBe(true);
});

test('a note that Undo brought back stays after a look at the slide', async ({
  page,
}) => {
  await open(page, animated);
  await openSource(page);
  await line(page, /^title:/).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' # Explain this\nday: &d Monday\nend: *d');
  await save(page);
  await page.keyboard.press('Control+z');
  await expect(line(page, 'title: Trip # Explain this')).toBeVisible();
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(richText(page)).toContainText('Move');
  await openSource(page);
  await expect(line(page, 'title: Trip # Explain this')).toBeVisible();
  await expect(line(page, 'day: &d Monday')).toBeVisible();
});
