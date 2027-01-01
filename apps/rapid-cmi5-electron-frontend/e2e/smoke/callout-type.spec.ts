import { lessonPreview, chooseMoreTool, chooseInsert } from '../screens';
import { expect, Locator, Page } from '@playwright/test';
import {
  append,
  button,
  editor,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

const attributes =
  '{#pier .wide title="Lake" collapse="open" backgroundColor="#ffeecc" contentWidth="small" data-note="keep"}';
const callout = (type: string, settings = '{title="Lake"}', body = 'Deep') =>
  `:::${type}${settings}\n${body}\n:::`;
const slideWith = (block: string) => ['Intro', block, 'Outro'].join('\n\n');

const typeButton = (page: Page, type: string) =>
  button(page, `Callout type: ${type}`);
const list = (page: Page) => page.getByRole('menu', { name: 'Callout type' });
const field = (page: Page, name: 'Title' | 'Content') =>
  editor(page).getByRole('textbox', { name: `Admonition ${name}` });
const readSlide = (page: Page) => readProjectFile(page, slidePath);

async function choose(page: Page, from: string, to: string) {
  await typeButton(page, from).click();
  await list(page).getByRole('menuitem', { name: to, exact: true }).click();
  await expect(list(page)).toBeHidden();
  await expect(typeButton(page, to)).toBeFocused();
}

async function typeIn(page: Page, name: 'Title' | 'Content', text: string) {
  await field(page, name).click();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
  await expect(field(page, name)).toContainText(text);
}

async function saved(page: Page) {
  await save(page);
  return readSlide(page);
}

test('a new type changes only the type word in the saved file', async ({
  page,
}) => {
  await openSlide(page, slideWith(callout('tip', attributes)));
  await choose(page, 'Tip', 'Danger');
  expect(await saved(page)).toBe(slideWith(callout('danger', attributes)));
});

test('the button lies over the one icon of the title', async ({ page }) => {
  await openSlide(page, slideWith(callout('tip')));
  const icon = editor(page).locator('.admonition-header svg').first();
  await expect(typeButton(page, 'Tip').locator('svg')).toHaveCount(0);
  const centre = async (part: Locator) => {
    const box = await part.boundingBox();
    if (!box) throw new Error('The callout is not on the screen.');
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const [x, y] = await centre(icon);
  const [buttonX, buttonY] = await centre(typeButton(page, 'Tip'));
  expect(Math.abs(buttonX - x)).toBeLessThan(1);
  expect(Math.abs(buttonY - y)).toBeLessThan(1);
});

test('the same type and a closed list leave nothing to save', async ({
  page,
}) => {
  await openSlide(page, slideWith(callout('tip')));
  await choose(page, 'Tip', 'Tip');
  await typeButton(page, 'Tip').click();
  await page.keyboard.press('Escape');
  await expect(list(page)).toBeHidden();
  // Save Files turns on within this time after a change.
  await page.waitForTimeout(3_000);
  await expect(button(page, 'Save Files')).toBeDisabled();
});

for (const [name, edited] of [
  ['Title', callout('tip', '{title="Lake shore"}')],
  ['Content', callout('tip', undefined, 'Deep shore')],
] as const) {
  test(`text typed in the ${name} right before is kept and has its own Undo step`, async ({
    page,
  }) => {
    await openSlide(page, slideWith(callout('tip')));
    await typeIn(page, name, ' shore');
    await choose(page, 'Tip', 'Warning');
    await button(page, 'Undo').click();
    await expect(typeButton(page, 'Tip')).toBeVisible();
    await expect(field(page, name)).toContainText(' shore');
    expect(await saved(page)).toBe(slideWith(edited));

    await button(page, 'Redo').click();
    await expect(typeButton(page, 'Warning')).toBeVisible();
    expect(await saved(page)).toBe(
      slideWith(edited.replace(':::tip', ':::warning')),
    );
  });

  test(`text typed in the ${name} afterwards keeps the new type`, async ({
    page,
  }) => {
    await openSlide(page, slideWith(callout('tip')));
    await choose(page, 'Tip', 'Warning');
    await typeIn(page, name, ' shore');
    await editor(page).getByText('Outro', { exact: true }).click();
    await expect(typeButton(page, 'Warning')).toBeVisible();
    expect(await saved(page)).toBe(
      slideWith(edited.replace(':::tip', ':::warning')),
    );
  });
}

test('one Undo takes back the type, and a visit to a field keeps that', async ({
  page,
}) => {
  const before = slideWith(callout('tip'));
  await openSlide(page, before);
  const bar = field(page, 'Title').locator(
    'xpath=ancestor::*[contains(@class,"MuiAccordion-root")]',
  );
  const color = () =>
    bar.evaluate((element) => getComputedStyle(element).borderLeftColor);
  const tipColor = await color();
  await choose(page, 'Tip', 'Danger');
  await expect.poll(color).not.toBe(tipColor);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(typeButton(page, 'Tip')).toBeVisible();
  await expect.poll(color).toBe(tipColor);
  await field(page, 'Title').click();
  await field(page, 'Content').click();
  await editor(page).getByText('Outro', { exact: true }).click();
  await expect(typeButton(page, 'Tip')).toBeVisible();
  await choose(page, 'Tip', 'Note');
  expect(await saved(page)).toBe(slideWith(callout('note')));
});

for (const open of ['a click', 'Enter', 'Space']) {
  test(`${open} opens the list and leaves a collapsed callout closed`, async ({
    page,
  }) => {
    const settings = '{title="Lake" collapse="closed"}';
    await openSlide(page, slideWith(callout('tip', settings)));
    const row = editor(page).locator('.admonition-header');
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(row.getByRole('button')).toHaveCount(0);
    if (open === 'a click') {
      await typeButton(page, 'Tip').click();
    } else {
      await typeButton(page, 'Tip').focus();
      await page.keyboard.press(open);
    }
    await expect(list(page)).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press(open === 'Space' ? 'Space' : 'Enter');
    await expect(typeButton(page, 'Note')).toBeFocused();
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(await saved(page)).toBe(slideWith(callout('note', settings)));
  });
}

test('Tab reaches the button and Escape returns to it', async ({ page }) => {
  const before = slideWith(callout('tip'));
  await openSlide(page, before);
  await field(page, 'Title').click();
  const row = editor(page).locator('.admonition-header');
  await page.keyboard.press('Shift+Tab');
  await expect(row).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(typeButton(page, 'Tip')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(row).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  const item = (name: string) =>
    list(page).getByRole('menuitem', { name, exact: true });
  await expect(item('Tip')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item('Warning')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list(page)).toBeHidden();
  await expect(typeButton(page, 'Tip')).toBeFocused();
});

test('keys on the button do not edit the slide at its last cursor', async ({
  page,
}) => {
  await openSlide(page, slideWith(callout('tip')));
  await editor(page).getByText('Outro', { exact: true }).click();
  await typeButton(page, 'Tip').focus();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Tab');
  await expect(editor(page).locator('.admonition-header')).toBeFocused();
  await typeButton(page, 'Tip').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  for (const name of ['Backspace', 'Delete', 'Enter']) {
    await page.keyboard.press(`ControlOrMeta+${name}`);
    await page.keyboard.press('Escape');
  }
  expect(await saved(page)).toBe(slideWith(callout('quote')));
});

test('Tab goes from the button through the title row to the title', async ({
  page,
}) => {
  await openSlide(page, slideWith(callout('tip')));
  await editor(page).getByText('Outro', { exact: true }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await choose(page, 'Tip', 'Danger');
  await page.keyboard.press('Tab');
  const row = editor(page).locator('.admonition-header');
  await expect(row).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(typeButton(page, 'Danger')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(field(page, 'Title')).toBeFocused();
  expect(await saved(page)).toBe(slideWith(callout('danger')));
});

test('Enter and Space on the title row close and open only the callout', async ({
  page,
}) => {
  const settings = '{title="Lake" collapse="open"}';
  await openSlide(page, slideWith(callout('tip', settings)));
  await editor(page).getByText('Outro', { exact: true }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await choose(page, 'Tip', 'Danger');
  await page.keyboard.press('Tab');
  const row = editor(page).locator('.admonition-header');
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Space');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(await saved(page)).toBe(slideWith(callout('danger', settings)));
});

for (const [name, start, end] of [
  ['tabs', ':::::tabs\n::::tabContent{title="Visit"}', '::::\n:::::'],
  ['steps', ':::::steps\n::::stepContent{title="Visit"}', '::::\n:::::'],
  [
    'an accordion',
    ':::::accordion\n::::accordionContent{title="Visit"}',
    '::::\n:::::',
  ],
  ['a grid', ':::::gridContainer\n::::grid{size="6"}', '::::\n:::::'],
  ['a layout box', '::::layout', '::::'],
  ['another callout', '::::note{title="Outer"}', '::::'],
]) {
  const slide = (type: string, body?: string) =>
    slideWith([start, callout(type, undefined, body), end].join('\n'));

  const openTip = async (page: Page) => {
    await openSlide(page, slide('tip'));
    if (name === 'an accordion') {
      await expect(button(page, 'Visit')).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    }
  };

  test(`a new type and the text typed before it are saved in ${name}`, async ({
    page,
  }) => {
    await openTip(page);
    await editor(page).getByText('Deep', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' shore');
    await choose(page, 'Tip', 'Danger');
    expect(await saved(page)).toBe(slide('danger', 'Deep shore'));
  });

  // In these two the slide has steps of its own, which Undo takes back first.
  if (name === 'a layout box' || name === 'another callout') continue;

  test(`Undo restores the original callout type and keeps later typing in ${name}`, async ({
    page,
  }) => {
    await openTip(page);
    await append(page, 'Outro', ' now');
    await choose(page, 'Tip', 'Danger');
    await button(page, 'Undo').click();
    await append(page, 'Deep', ' shore');
    await expect(typeButton(page, 'Tip')).toBeVisible();
    expect(await saved(page)).toBe(
      slide('tip', 'Deep shore').replace('Outro', 'Outro now'),
    );
  });
}

test('a table goes below the paragraph of the cursor after a choice in a tab', async ({
  page,
}) => {
  const slide = (type: string, last: string) =>
    slideWith(
      [
        ':::::tabs\n::::tabContent{title="Visit"}',
        callout(type),
        '::::\n:::::',
      ].join('\n'),
    ).replace('Outro', last);
  await openSlide(page, slide('tip', 'Outro'));
  await append(page, 'Outro', ' now');
  await choose(page, 'Tip', 'Danger');
  // The cursor is already here, so the browser reports no new selection.
  const last = editor(page).getByText('Outro now', { exact: true });
  const end = await last.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { right } = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return { x: right - box.left - 1, y: box.height / 2 };
  });
  await last.click({ position: end });
  await chooseInsert(page, 'Table');
  await expect(editor(page).getByRole('table')).toBeVisible();
  const [above, ...tables] = (await saved(page))?.split('<table') ?? [];
  expect(above).toBe(`${slide('danger', 'Outro now')}\n\n`);
  expect(tables).toHaveLength(1);
});

test('the source editor shows the new type and keeps it', async ({ page }) => {
  await openSlide(page, slideWith(callout('tip')));
  await choose(page, 'Tip', 'Danger');
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(page.locator('.cm-content').first()).toContainText(':::danger');
  await button(page, 'Back to editor').click();
  await expect(typeButton(page, 'Danger')).toBeVisible();
  expect(await saved(page)).toBe(slideWith(callout('danger')));
});

test('the list fits a narrow window, and Preview has no button', async ({
  page,
}) => {
  await openSlide(page, slideWith(callout('tip')));
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await typeButton(page, 'Tip').click();
  const last = list(page).getByRole('menuitem', { name: 'Quote' });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await last.click();
  await expect(typeButton(page, 'Quote')).toBeFocused();
  if (size) await page.setViewportSize(size);
  await button(page, 'Preview').click();
  await expect(lessonPreview(page).getByRole('main')).toBeVisible();
  await expect(typeButton(page, 'Quote')).toHaveCount(0);
});

test('Edit Settings takes its click in a narrow grid cell', async ({
  page,
}) => {
  const grid = [
    ':::::gridContainer',
    '::::grid{size="6"}',
    callout('tip'),
    '::::',
    ':::::',
  ];
  await openSlide(page, slideWith(grid.join('\n')));
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(button(page, 'Callout settings')).toBeVisible({ timeout: 5000 });
  await button(page, 'Callout settings').click();
  await page.getByRole('menuitem', { name: 'Edit Settings' }).click();
  await expect(page.getByText('Always show content').first()).toBeVisible();
  await expect(list(page)).toBeHidden();
  await page.keyboard.press('Escape');
  if (size) await page.setViewportSize(size);
});

test('changing a default Note updates its title and Undo restores it', async ({
  page,
}) => {
  await openSlide(page, slideWith(callout('note', '{title="Note"}')));
  await choose(page, 'Note', 'Danger');
  await expect(field(page, 'Title')).toHaveText('Danger', { timeout: 3000 });
  await button(page, 'Undo').click();
  await expect(field(page, 'Title')).toHaveText('Note');
  await expect(typeButton(page, 'Note')).toBeVisible();
});

test('an untitled callout shows its kind without writing a title', async ({
  page,
}) => {
  const source = slideWith(callout('note', ''));
  await openSlide(page, source);
  await expect(editor(page).locator('.admonition-header')).toContainText(
    'Note',
  );
  await expect(button(page, 'Save Files')).toBeDisabled();
  await append(page, 'Outro', '!');
  await save(page);
  expect(await readSlide(page)).toBe(source + '!');
});

test('a content width keeps the callout selected', async ({ page }) => {
  await openSlide(page, slideWith(callout('tip')));
  await button(page, 'Callout settings').click();
  await page.getByRole('menuitem', { name: 'Block properties' }).click();
  const pane = page.getByRole('complementary', { name: 'Properties' });
  await pane.getByRole('button', { name: 'S', exact: true }).click();
  await expect(
    pane.getByRole('button', { name: 'S', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('the Insert menu opens the callout for typing in its body', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await editor(page).getByText('Outro').click();
  await page.keyboard.press('End');
  await chooseInsert(page, 'Callouts');
  await page.getByRole('option', { name: 'Tip', exact: true }).click();
  await expect(field(page, 'Content')).toBeFocused();
  await page.keyboard.type('Keep this in mind');
  await expect(field(page, 'Content')).toHaveText('Keep this in mind');
});
