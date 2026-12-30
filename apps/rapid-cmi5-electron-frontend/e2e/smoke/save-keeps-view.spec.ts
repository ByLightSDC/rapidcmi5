import { chooseMoreTool, chooseInsert } from '../screens';
import { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { readProjectFile } from './support/project';
import {
  openCourse,
  openSlide,
  richText,
  save,
  saveButton,
  slidePath,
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
  await expect(sourceLines(page)).toHaveText((file ?? '').trim().split('\n'));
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
  test(`the save dialog keeps the focus after typing in ${what}`, async ({
    page,
  }) => {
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
