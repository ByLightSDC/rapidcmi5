import {
  chooseMoreTool,
  chooseInsert,
  showTool,
  lessonPreview,
  previewButton,
  expectSaved,
  expectNoSaveNotice,
} from '../screens';
import { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { confirmSaveFiles, holdSave, readProjectFile } from './support/project';
import {
  openCourse,
  openSlide,
  richText,
  save,
  saveButton,
  slidePath,
  table,
  typeAfter,
} from './support/slides';

const animated = `---
title: Trip
animations:
  - id: anim_1
    order: 1
    targetNodeKey: ""
    directiveId: anim_a
    entranceEffect: fadeIn
    trigger: onSlideOpen
    duration: 1
    delay: 0
    enabled: true
---

Intro!

:::anim{#anim_a}
Morning visit
:::

Outro
`;

const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();

const sourceLines = (page: Page) => page.locator('.cm-content .cm-line');

/** Expects the source view to show the text that the file holds. */
async function expectSourceOfFile(page: Page) {
  const file = await readProjectFile(page, slidePath(2));
  await expect(sourceLines(page)).toHaveText(
    (file ?? '').trimEnd().split('\n'),
  );
}

test('a save keeps the view at the line that was typed', async ({ page }) => {
  const lines = Array.from({ length: 80 }, (_, index) => `Line ${index + 1}`);
  const long = lines.join('\n\n');
  await openCourse(page, ['Start', long, long.replace('Line 1\n', 'Top\n')]);
  await openSlide(page, 2);
  await typeAfter(page, 'Line 80', ' typed');
  const last = richText(page).getByText('Line 80 typed', { exact: true });
  await expect(last).toBeInViewport();

  await save(page);
  // The view would move only after the page has drawn the saved text.
  await page.waitForTimeout(500);
  await expect(last).toBeInViewport();

  // Another slide still starts at its top.
  await openSlide(page, 3);
  await expect(
    richText(page).getByText('Top', { exact: true }),
  ).toBeInViewport();
});

for (const [what, text] of [
  ['with an animation', animated],
  ['without an animation', 'Intro!\n\nOutro'],
]) {
  test(`typing goes on in its line after a save of a slide ${what}`, async ({
    page,
  }) => {
    await openCourse(page, ['Start', text]);
    await openSlide(page, 2, 2);
    await typeAfter(page, 'Intro!', ' one');

    let line = 'Intro! one';
    for (const word of [' two', ' three']) {
      await save(page);
      await richText(page).focus();
      await page.keyboard.type(word);
      line += word;
      await expect(
        richText(page).getByText(line, { exact: true }),
      ).toBeVisible();
    }
    await save(page);
    await expect(saveButton(page)).toBeDisabled();
    const file = await readProjectFile(page, slidePath(2));
    // The editor stores the key that the block has while the slide is open.
    expect(file?.replace(/targetNodeKey: "\d+"/, 'targetNodeKey: ""')).toBe(
      text.trimEnd().replace('Intro!', line),
    );
  });
}

for (const [where, text] of [
  ['the slide', 'Intro!\n\nLine\n\nOutro'],
  ['a cell', table('Line')],
  [
    'a cell after a header rewrite',
    '---\nanimations: []\n---\n\n' + table('Line'),
  ],
  [
    'a callout after a header rewrite',
    '---\nanimations: []\n---\n\nIntro!\n\n:::tip\nLine\n:::',
  ],
  [
    'a tab after a header rewrite',
    '---\nanimations: []\n---\n\nIntro!\n\n::::tabs\n:::tabContent{title="Bay"}\nLine\n:::\n::::',
  ],
  ['a callout', 'Intro!\n\n:::tip\nLine\n:::'],
  ['a tab', 'Intro!\n\n::::tabs\n:::tabContent{title="Bay"}\nLine\n:::\n::::'],
]) {
  test(`typing after Ctrl+S continues in ${where} without refocusing`, async ({
    page,
  }) => {
    await openCourse(page, ['Start', text]);
    await openSlide(page, 2, 2);
    await typeAfter(page, 'Line', ' one');
    await page.keyboard.press('ControlOrMeta+s');
    await expect(await confirmSaveFiles(page)).toBeHidden();
    await page.keyboard.type(' two');
    await expect(richText(page)).toContainText('Line one two');
    expect(await readProjectFile(page, slidePath(2))).toContain('Line one');
  });
}

test('a note in the header is saved after a save that wrote out its names', async ({
  page,
}) => {
  const note = ' # Explain this in class';
  const named = animated.replace('title: Trip', 'title: &t Trip\nsubtitle: *t');
  await openCourse(page, ['Start', named]);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Outro', ' revised');
  await save(page);

  await chooseMoreTool(page, 'Edit Markdown');
  await sourceLines(page)
    .filter({ hasText: /^title:/ })
    .click();
  await page.keyboard.press('End');
  await page.keyboard.type(note);
  await save(page);
  expect(await readProjectFile(page, slidePath(2))).toContain(
    `title: Trip${note}\nsubtitle: Trip\n`,
  );

  // The slide shows the note again when it is opened anew.
  await openSlide(page, 1, 2);
  await openSlide(page, 2, 2);
  await expectSourceOfFile(page);
});

test('the source shows the file after a save that left out an empty list', async ({
  page,
}) => {
  await openCourse(page, ['Start', '---\nanimations: []\n---\n\nIntro!']);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Intro!', ' one');
  await save(page);
  expect(await readProjectFile(page, slidePath(2))).not.toContain('animations');

  await chooseMoreTool(page, 'Edit Markdown');
  await expectSourceOfFile(page);
});

for (const [what, text] of [
  ['with an animation', animated],
  ['without an animation', 'Intro!\n\nOutro\n'],
]) {
  test(`a lab can be inserted after a save without the team exercise of a slide ${what}`, async ({
    page,
  }) => {
    const team =
      '\n:::consoles\n```json\n{"uuid":"1","name":"Harbor"}\n```\n:::\n';
    await openCourse(page, ['Start', text + team]);
    await openSlide(page, 2, 2);
    await expect(richText(page)).toContainText('Outro');
    const lab = page
      .locator('#block-library')
      .getByRole('option', { name: 'Lab' });
    await chooseInsert(page, 'Block Library');
    await expect(lab).toBeDisabled();
    await press(page, 'Close Block Library');

    await chooseMoreTool(page, 'Edit Markdown');
    await page.locator('.cm-content').fill(text.trimEnd());
    await press(page, 'Back to editor');
    await save(page);
    await chooseInsert(page, 'Block Library');
    await expect(lab).toBeEnabled();
  });
}

const withFootnote = (text: string) =>
  `${text.trimEnd().replace('Intro!', 'Intro![^1]\n\nLine')}\n\n[^1]: Note`;
const tip = 'Intro!\n\n:::tip{title="Tides"}\nMorning visit\n:::\n\nOutro';

/** Counts from now on how often the slide or a field in it takes the focus. */
const watchSlideFocus = async (page: Page) => {
  const count = await richText(page).evaluateHandle((slide) => {
    const taken = { times: 0 };
    slide.addEventListener('focusin', () => (taken.times += 1));
    return taken;
  });
  return () => count.evaluate(({ times }) => times);
};

for (const [what, text, isUndone] of [
  ['a callout', withFootnote(tip), false],
  ['a callout after an Undo', withFootnote(tip), true],
  ['a callout on a slide without a footnote', tip, false],
  ['an animated block', withFootnote(animated), false],
] as const) {
  test(`Save keeps the focus after typing in ${what}`, async ({ page }) => {
    await openCourse(page, ['Start', text]);
    await openSlide(page, 2, 2);
    if (isUndone) {
      await typeAfter(page, 'Outro', ' taken back');
      await page.keyboard.press('Control+z');
      await expect(richText(page)).not.toContainText('taken back');
    }
    await richText(page).getByText('Outro').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' revised');
    // The slide has no caret of its own while the caret is in a block.
    await typeAfter(page, 'Morning visit', ' typed');

    const slideFocus = await watchSlideFocus(page);
    await save(page);
    expect(await slideFocus()).toBe(0);
    await expect(saveButton(page)).toBeDisabled();
    const file = await readProjectFile(page, slidePath(2));
    expect(file).toMatch(/^Morning visit typed$/m);
    expect(file).toMatch(/^Outro.* revised$/m);
    if (text.includes('[^1]')) expect(file).toMatch(/^\[\^1\]: Note$/m);
  });
}

for (const [what, text] of [
  ['with a footnote', withFootnote('Intro!\n\nOutro')],
  ['without a footnote', 'Intro!\n\nLine\n\nOutro'],
]) {
  test(`typing right after a save reaches no other line of a slide ${what}`, async ({
    page,
  }) => {
    await openCourse(page, ['Start', text]);
    await openSlide(page, 2, 2);
    await typeAfter(page, 'Line', ' one');
    const lines = await richText(page).innerText();

    await save(page);
    await page.keyboard.type(' two');
    // The slide takes text only while it has the focus.
    await page.waitForTimeout(500);
    expect([lines, lines.replace('Line one', 'Line one two')]).toContain(
      await richText(page).innerText(),
    );

    await richText(page).focus();
    await page.keyboard.type(' three');
    await expect(richText(page)).toContainText(/Line one( two)? three/);
  });
}

test('a slide takes the focus when it is opened', async ({ page }) => {
  await openCourse(page, ['Start', withFootnote(tip)]);
  await openSlide(page, 2, 2);
  await expect(richText(page)).toContainText('Outro');
  await expect(richText(page)).toBeFocused();
});

test('tabbing back into an untouched slide keeps the caret at the end', async ({
  page,
}) => {
  await openCourse(page, ['Start', 'First line\n\nLast line']);
  await openSlide(page, 2, 2);
  await expect(richText(page)).toBeFocused();
  await page.getByRole('button', { name: 'Insert at end of slide' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(richText(page)).toBeFocused();
  await page.keyboard.type('New ');
  await expect(richText(page)).toContainText('Last lineNew');
});

test('typing replaces the match found by the browser after leaving the slide', async ({
  page,
}) => {
  await openCourse(page, ['Start', 'First words\n\nSecond line']);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Second line', '!');
  await richText(page).evaluate((root) => {
    root.blur();
    const browser = window as typeof window & {
      find: (
        text: string,
        matchCase: boolean,
        backwards: boolean,
        wrap: boolean,
      ) => boolean;
    };
    browser.find('words', true, false, true);
    root.focus();
  });
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('words');
  await page.keyboard.type('z');
  await expect(richText(page)).toHaveText('First zSecond line!');
});

for (const mode of ['source', 'code', 'preview']) {
  test(`Ctrl+S handles repeated keys in ${mode} when nothing has changed`, async ({
    page,
  }) => {
    await openCourse(page, ['Start', 'Intro\n\n```js\nSample\n```']);
    await openSlide(page, 2, 2);
    if (mode === 'source') await chooseMoreTool(page, 'Edit Markdown');
    if (mode === 'preview') {
      await press(page, 'Preview');
      await expect(lessonPreview(page)).toBeVisible();
      await holdSave(page);
      await expect(page.getByText('No changes to save')).toHaveCount(0);
      await expect(page.getByRole('dialog')).toHaveCount(1);
      return;
    }
    if (mode === 'code')
      await page.locator('.cm-content:visible').first().click();
    await holdSave(page);
    await expect(page.getByText('No changes to save')).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

for (const view of ['Preview', 'Edit Markdown']) {
  test(`Ctrl+S after clicking ${view} only saves in the editor`, async ({
    page,
  }) => {
    await openCourse(page, ['Start', 'Intro']);
    await openSlide(page, 2, 2);
    await typeAfter(page, 'Intro', ' revised');
    if (view === 'Preview') {
      await press(page, view);
      await expect(lessonPreview(page)).toContainText('Intro revised');
      await holdSave(page);
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(previewButton(page)).toBeFocused();
      await expect(saveButton(page)).toBeEnabled();
      expect(await readProjectFile(page, slidePath(2))).toBe('Intro');
    } else await chooseMoreTool(page, view);
    await expectNoSaveNotice(page);
    await holdSave(page);
    await expectSaved(page, 'line');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(await confirmSaveFiles(page)).toBeHidden();
    expect(await readProjectFile(page, slidePath(2))).toContain(
      'Intro revised',
    );
  });
}

const longSlide = Array.from({ length: 100 }, (_, i) => 'Line ' + (i + 1)).join(
  '\n\n',
);
const viewport = (page: Page) =>
  page.locator('.mdxeditor-diff-source-wrapper').first();

test('Ctrl+S keeps line 80 in view and ready for typing', async ({ page }) => {
  await openCourse(page, ['Start', longSlide]);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Line 80', ' typed');
  const scrollTop = () =>
    viewport(page).evaluate((element) => element.scrollTop);
  const top = await scrollTop();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(await confirmSaveFiles(page)).toBeHidden();
  await expect(richText(page).getByText('Line 80 typed')).toBeInViewport();
  expect(await scrollTop()).toBe(top);
  await page.keyboard.type('ZZ');
  await expect(richText(page)).toContainText('Line 80 typedZZ');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(await confirmSaveFiles(page)).toBeHidden();
  expect(await scrollTop()).toBe(top);
  await page.keyboard.type('Y');
  await expect(richText(page)).toContainText('Line 80 typedZY');
});

const quiz = `:::quiz\n\`\`\`json\n${JSON.stringify({
  cmi5QuizId: 'lakes',
  title: 'Lakes',
  passingScore: 80,
  moveOnCriteria: 'passed',
  completionRequired: 'passed',
  questions: [
    {
      question: 'Which lake?',
      type: 'freeResponse',
      typeAttributes: { correctAnswer: 'yes', grading: 'exact' },
      cmi5QuestionId: 'lakes_q1',
    },
  ],
})}\n\`\`\`\n:::`;
for (const [name, block] of [
  ['callout', ':::tip\nInside\n:::'],
  ['steps', '::::steps\n:::stepContent{title="Look"}\nInside\n:::\n::::'],
  [
    'accordion',
    '::::accordion\n:::accordionContent{title="Bay"}\nWest\n:::\n::::',
  ],
  ['tabs', '::::tabs\n:::tabContent{title="Bay"}\nInside\n:::\n::::'],
  [
    'layout',
    '::::gridContainer\n:::grid\nLeft\n:::\n\n:::grid\nRight\n:::\n::::',
  ],
  ['table', '| Bay |\n| --- |\n| Cell |'],
  ['quiz', quiz],
]) {
  test(`Ctrl+S keeps the caret after a leading ${name}`, async ({ page }) => {
    await openCourse(page, ['Start', block + '\n\nMiddle\n\nOutro']);
    await openSlide(page, 2, 2);
    await typeAfter(page, 'Middle', ' typed');
    await page.keyboard.press('ControlOrMeta+s');
    await expect(await confirmSaveFiles(page)).toBeHidden();
    await page.keyboard.type('ZZ');
    await expect(richText(page)).toContainText('Middle typedZZ');
  });
}

test('Save preserves a backward selection', async ({ page }) => {
  await openCourse(page, ['Start', 'Intro\n\nMiddle\n\nOutro']);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Middle', ' word');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(await confirmSaveFiles(page)).toBeHidden();
  await expect(richText(page)).toBeFocused();
  expect(
    await page.evaluate(() => {
      const range = window.getSelection();
      return [range?.toString(), range?.anchorOffset, range?.focusOffset];
    }),
  ).toEqual(['word', 11, 7]);
  await page.keyboard.type('Replaced');
  await expect(richText(page)).toContainText('Middle Replaced');

  await openSlide(page, 1, 2);
  await expect(richText(page)).toHaveText('Start');
  await expect(richText(page)).toBeFocused();
  await page.keyboard.type('New ');
  await expect(richText(page)).toHaveText('StartNew');
});

test('a window switch leaves the scroll position and a script can choose the first character', async ({
  page,
  context,
}) => {
  await openCourse(page, ['Start', longSlide]);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Line 4', '!');
  const root = richText(page);
  const scroller = viewport(page);
  await scroller.evaluate((element) => (element.scrollTop = 1500));
  const other = await context.newPage();
  await other.bringToFront();
  await page.bringToFront();
  await root.evaluate((element) => {
    element.blur();
    element.focus({ preventScroll: true });
  });
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(1500);
  await root.getByText('Line 1', { exact: true }).evaluate((line) => {
    (document.activeElement as HTMLElement).blur();
    document.getSelection()?.collapse(line.firstChild, 0);
  });
  await expect(root).toBeFocused();
  await page.keyboard.type('First ');
  await expect(root).toContainText('First Line 1');
});

const ends = {
  paragraph: 'Plain words',
  callout: ':::tip\nInside\n:::',
  table: '| Header |\n| --- |\n| Cell |',
  code: '```js\ncode()\n```',
  tabs: '::::tabs\n:::tabContent{title="Look"}\nInside\n:::\n::::',
  picture:
    '<img width="120" height="60" alt="Harbour" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22%3E%3C/svg%3E" />',
  quiz,
};
for (const [name, first] of Object.entries(ends)) {
  if (name !== 'paragraph' && name !== 'quiz') continue;
  test(`typing on opening a slide starting with a ${name} appends to its end`, async ({
    page,
  }) => {
    const slides = Object.values(ends).map((last) =>
      [first, 'Middle', last].join('\n\n'),
    );
    await openCourse(page, ['Start', ...slides]);
    for (const [index, last] of Object.keys(ends).entries()) {
      await openSlide(page, index + 2, slides.length + 1);
      await page.keyboard.type('ZZ');
      await expect(
        richText(page).locator(':scope > :last-child'),
        last,
      ).toHaveText(last === 'paragraph' ? 'Plain wordsZZ' : 'ZZ');
    }
  });
}

test('Escape from the slash menu keeps the caret after the slash', async ({
  page,
}) => {
  await openCourse(page, ['Start', 'Intro\n\nMiddle\n\nOutro']);
  await openSlide(page, 2, 2);
  await richText(page).getByText('Middle').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('/');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.keyboard.type('ZZ');
  await expect(richText(page)).toContainText('/ZZ');
});

for (const tool of ['changes', 'git'] as const) {
  test(`Ctrl+S stays in the app in ${tool}`, async ({ page }) => {
    await openCourse(page, ['Start']);
    await showTool(page, tool);
    await holdSave(page);
    await expect(page.getByText('No changes to save')).toBeVisible();
  });
}

test('Ctrl+S keeps the offset when Save rewrites the header', async ({
  page,
}) => {
  await openCourse(page, [
    'Start',
    '---\nanimations: []\n---\n\nIntro!\n\nMiddle line\n\nOutro',
  ]);
  await openSlide(page, 2, 2);
  await typeAfter(page, 'Middle line', ' typed');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(await confirmSaveFiles(page)).toBeHidden();
  await page.keyboard.type('ZZ');
  await expect(richText(page)).toContainText('Middle line typeZZd');
});
