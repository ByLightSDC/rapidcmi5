import { expect, Page } from '@playwright/test';
import { openBlockActions } from './support/properties';
import { slideText } from './support/replaceText';
import {
  openCourse,
  openSlide,
  richText,
  save,
  typeAfter,
} from './support/slides';
import { test } from './support/test';

const field = (page: Page, label: string) =>
  page.locator(`[contenteditable=true][aria-label="${label}"]`);

async function open(page: Page, text: string) {
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await expect.poll(() => slideText(page)).toBe(text);
}

/** Presses Undo until the slide holds the text, and lets the fields follow. */
async function undoTo(page: Page, text: string) {
  await expect(async () => {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    expect(await slideText(page)).toBe(text);
  }).toPass({ intervals: [0] });
}

for (const [name, block] of [
  [
    'a grid',
    '::::gridContainer\n:::grid\nLake\n:::\n\n:::grid\nCell\n:::\n::::',
  ],
  ['a statement', '::::statements{preset="1"}\n:::statement\nLake\n:::\n::::'],
  ['a tab', '::::tabs\n:::tabContent{title="Bay"}\nLake\n:::\n::::'],
]) {
  test(`${name} shows what the slide holds after Undo`, async ({ page }) => {
    const text = `Intro\n\n${block}\n\nOutro`;
    await open(page, text);
    await typeAfter(page, 'Lake', ' shore');
    await typeAfter(page, 'Outro', ' two');
    await expect
      .poll(() => slideText(page))
      .toBe(text.replace('Lake', 'Lake shore').replace('Outro', 'Outro two'));

    await undoTo(page, text);
    await expect(richText(page)).not.toContainText('shore');
    // A visit of the field leaves the text as it is.
    await richText(page).getByText('Lake').click();
    await richText(page).getByText('Outro').click();
    await page.waitForTimeout(300);
    expect(await slideText(page)).toBe(text);
  });
}

for (const [name, block] of [
  ['a tab', '::::tabs\n:::tabContent{title="Bay"}\nLake\n:::\n::::'],
  [
    'an accordion',
    '::::accordion\n:::accordionContent{title="Bay"}\nLake\n:::\n::::',
  ],
  [
    'a grid',
    '::::gridContainer\n:::grid\nLake\n:::\n\n:::grid\nCell\n:::\n::::',
  ],
]) {
  test(`${name} is empty again after Redo of deleting all its text`, async ({
    page,
  }) => {
    const text = `Intro\n\n${block}\n\nOutro`;
    await open(page, text);
    const lake = richText(page).getByText('Lake', { exact: true });
    await lake.click();
    await openBlockActions(page, lake);
    await page.getByRole('menuitem', { name: /^(Delete|Remove)/ }).click();
    await expect.poll(() => slideText(page)).not.toContain('Lake');
    const emptied = await slideText(page);
    await richText(page).getByText('Outro').click();

    await undoTo(page, text);
    await expect(lake).toBeVisible();
    await expect(async () => {
      await page.keyboard.press('Control+Shift+z');
      await page.waitForTimeout(200);
      expect(await slideText(page)).toBe(emptied);
    }).toPass({ intervals: [0] });
    await expect(lake).toHaveCount(0);
    await typeAfter(page, 'Outro', ' two');
    await expect.poll(() => slideText(page)).toBe(`${emptied} two`);
  });
}

for (const [name, earlier] of [
  ['with nothing to take back', ''],
  ['past the typing before', ' two'],
]) {
  test(`typing in a quote with a table goes with Undo after an Undo ${name}`, async ({
    page,
  }) => {
    const text =
      'Intro\n\n::::quotes{preset="1"}\n:::quoteContent{author="Ada"}\nLake\n\n' +
      '<table class="rc5-table"><thead><tr><th>Depth</th></tr></thead></table>\n:::\n::::';
    await open(page, text);
    const quote = field(page, 'Quote 1, content');
    await quote.getByText('Lake').click();
    await page.keyboard.press('End');
    if (earlier) await page.keyboard.type(earlier);
    // The keys follow each other at once, as when the author holds them.
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await page.keyboard.type(' shore');
    await expect(quote).toContainText('shore');

    await page.keyboard.press('Control+z');
    await expect(quote).not.toContainText('shore');
    await richText(page).getByText('Intro').click();
    await expect.poll(() => slideText(page)).toBe(text);
  });
}

test('a callout that Undo brings back in a tab stays', async ({ page }) => {
  const text =
    'Intro\n\n:::::tabs\n::::tabContent{title="Bay"}\nLake\n\n:::tip{title="Tides"}\nLow\n:::\n::::\n:::::';
  await open(page, text);
  await richText(page).getByText('Lake').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Delete');
  await expect(field(page, 'Admonition Content')).toHaveCount(0);
  await richText(page).getByText('Intro').click();
  await expect.poll(() => slideText(page)).not.toContain('Low');

  await undoTo(page, text);
  await expect(field(page, 'Admonition Content')).toHaveText('Low');
  await typeAfter(page, 'Lake', ' shore');
  await richText(page).getByText('Intro').click();
  await expect
    .poll(() => slideText(page))
    .toBe(text.replace('Lake', 'Lake shore'));
  await save(page);
});
