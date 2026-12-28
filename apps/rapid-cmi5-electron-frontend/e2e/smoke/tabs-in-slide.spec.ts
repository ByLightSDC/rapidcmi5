import { expect, Locator, Page, test } from '@playwright/test';
import { readProjectFile } from './support/project';
import {
  openCourse,
  richText,
  save,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';

const tab = (title: string, body: string) =>
  `:::tabContent{title="${title}"}\n${body}\n:::`;
const block = (...sections: string[]) =>
  `::::tabs\n${sections.join('\n\n')}\n::::`;

const visit = tab('Visit', 'Lake');
const stay = tab('Stay', 'Hill');
const eat = tab('Eat', 'Bread');
const newTab = (title: string) => tab(title, 'New Tab Content');
const slide = (content: string) => `Intro\n\n${content}\n\nOutro`;
const threeTabs = slide(block(visit, stay, eat));

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const tabNamed = (page: Page, name: string) =>
  richText(page).getByRole('tab', { name, exact: true });
const tabNames = (page: Page) => richText(page).getByRole('tab');
const nameField = (page: Page) =>
  page.getByRole('textbox', { name: 'Name of the tab' });
const removed = (page: Page) =>
  page.getByRole('status').filter({ hasText: 'Section removed' });
const putBack = (page: Page) => removed(page).getByRole('button');

/** Opens a course with one slide that an earlier session left. */
async function open(page: Page, text: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await openCourse(page, ['Ready']);
  await button(page, 'Edit Markdown').click();
  await page.locator('.cm-content').first().fill(text);
  await button(page, 'Edit Rich Text').click();
  await expect(tabNames(page).first()).toBeVisible();
  return errors;
}

/** Saves the slide and returns its file. */
async function saved(page: Page) {
  // The editor sees an edit only after a short delay.
  await expect(saveButton(page)).toBeEnabled();
  await save(page);
  return readProjectFile(page, slidePath(1));
}

/** The text field of the open tab. */
const bodyOf = (page: Page, name: string) =>
  page.getByRole('textbox', { name: `${name} tab content`, exact: true });

async function renameOpenTab(page: Page, name: string) {
  await button(page, 'Rename tab').click();
  await nameField(page).fill(name);
  await page.keyboard.press('Enter');
}

/** Puts the caret at the end of a field. */
async function goToEnd(page: Page, field: Locator) {
  await field.locator('p').last().click();
  await expect(async () => {
    await page.keyboard.press('End');
    const isAtEnd = await field.evaluate(async (node) => {
      // A late update of the editor can put the caret back where the click was.
      for (let frame = 0; frame < 2; frame++) {
        await new Promise(requestAnimationFrame);
      }
      const caret = getSelection();
      const text = caret?.anchorNode;
      return (
        !!text &&
        node.contains(text) &&
        caret.isCollapsed &&
        caret.anchorOffset === text.textContent?.length
      );
    });
    expect(isAtEnd).toBe(true);
  }).toPass();
}

async function typeInTab(page: Page, name: string, text: string) {
  await goToEnd(page, bodyOf(page, name));
  await page.keyboard.type(text);
}

test('the keyboard adds, names, moves and removes tabs', async ({ page }) => {
  const errors = await open(page, threeTabs);
  await tabNamed(page, 'Visit').focus();
  await page.keyboard.press('Tab');
  // The tab strip leads to its buttons before the text of the tab.
  await expect(button(page, 'Rename tab')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toBeFocused();
  // The name is selected, so typing replaces it.
  await page.keyboard.type('Go');
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Go', 'Stay', 'Eat']);
  await expect(button(page, 'Rename tab')).toBeFocused();
  await expect(nameField(page)).toHaveCount(0);

  await button(page, 'Move tab right').focus();
  await page.keyboard.press('Space');
  await expect(tabNames(page)).toHaveText(['Stay', 'Go', 'Eat']);
  await expect(button(page, 'Move tab right')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Stay', 'Eat', 'Go']);
  // The button is off at the end but keeps the focus and takes the key.
  await expect(button(page, 'Move tab right')).toBeFocused();
  await expect(button(page, 'Move tab right')).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(bodyOf(page, 'Go')).toHaveText('Lake');

  await button(page, 'Move tab left').focus();
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Stay', 'Go', 'Eat']);
  await expect(button(page, 'Move tab left')).toBeFocused();

  await button(page, 'Add tab').focus();
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toBeFocused();
  await expect(nameField(page)).toHaveValue('New Tab');
  await page.keyboard.type('Swim');
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Stay', 'Go', 'Swim', 'Eat']);
  await expect(tabNamed(page, 'Swim')).toHaveAttribute('aria-selected', 'true');

  await tabNamed(page, 'Stay').click();
  await button(page, 'Remove tab').focus();
  await page.keyboard.press('Space');
  await expect(tabNames(page)).toHaveText(['Go', 'Swim', 'Eat']);
  await expect(tabNamed(page, 'Go')).toBeFocused();

  expect(await saved(page)).toBe(
    slide(block(tab('Go', 'Lake'), newTab('Swim'), eat)),
  );
  expect(errors).toEqual([]);
});

test('Escape and a click outside end the name window', async ({ page }) => {
  await open(page, threeTabs);
  await button(page, 'Rename tab').click();
  await nameField(page).fill('Go');
  await page.keyboard.press('Escape');
  await expect(nameField(page)).toHaveCount(0);
  await expect(tabNames(page)).toHaveText(['Visit', 'Stay', 'Eat']);
  await expect(button(page, 'Rename tab')).toBeFocused();

  await button(page, 'Rename tab').click();
  await nameField(page).fill('Go');
  await page.mouse.click(700, 900);
  await expect(tabNames(page)).toHaveText(['Go', 'Stay', 'Eat']);
});

for (const key of ['Enter', 'Space']) {
  test(`${key} pressed twice on Remove removes one tab`, async ({ page }) => {
    await open(page, threeTabs);
    await tabNamed(page, 'Stay').click();
    await button(page, 'Remove tab').focus();
    await page.keyboard.press(key);
    await page.keyboard.press(key);
    await expect(tabNamed(page, 'Visit')).toBeFocused();
    await page.keyboard.press(key);
    await expect(tabNames(page)).toHaveText(['Visit', 'Eat']);
    expect(await saved(page)).toBe(slide(block(visit, eat)));
  });
}

/** Holds Enter on a button until the key has repeated several times. */
async function holdEnter(page: Page, name: string) {
  await button(page, name).focus();
  for (let press = 0; press < 5; press++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
}

test('a held Enter changes the tabs once', async ({ page }) => {
  await open(page, threeTabs);
  await holdEnter(page, 'Move tab right');
  await expect(tabNames(page)).toHaveText(['Stay', 'Visit', 'Eat']);
  await holdEnter(page, 'Remove tab');
  await expect(tabNamed(page, 'Stay')).toBeFocused();
  await expect(tabNames(page)).toHaveText(['Stay', 'Eat']);
  await holdEnter(page, 'Add tab');
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.type('Swim');
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Stay', 'Swim', 'Eat']);
  expect(await saved(page)).toBe(slide(block(stay, newTab('Swim'), eat)));
});

test('a double click on Remove removes one tab', async ({ page }) => {
  await open(page, threeTabs);
  await tabNamed(page, 'Eat').click();
  await button(page, 'Remove tab').dblclick();
  await expect(tabNamed(page, 'Stay')).toBeFocused();
  await expect(tabNames(page)).toHaveText(['Visit', 'Stay']);
  expect(await saved(page)).toBe(slide(block(visit, stay)));
});

test('a double click on Rename leaves the name open', async ({ page }) => {
  await open(page, threeTabs);
  await button(page, 'Rename tab').dblclick();
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.type('Go');
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Go', 'Stay', 'Eat']);
});

test('a double click on Add adds one tab and leaves its name open', async ({
  page,
}) => {
  await open(page, threeTabs);
  await button(page, 'Add tab').dblclick();
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.type('Swim');
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Visit', 'Swim', 'Stay', 'Eat']);
});

test('a removed tab comes back with its text', async ({ page }) => {
  await open(page, threeTabs);
  await tabNamed(page, 'Stay').click();
  await typeInTab(page, 'Stay', ' top');
  await button(page, 'Remove tab').click();
  await expect(tabNames(page)).toHaveText(['Visit', 'Eat']);
  await putBack(page).focus();
  await page.keyboard.press('Enter');
  await expect(tabNames(page)).toHaveText(['Visit', 'Stay', 'Eat']);
  await expect(tabNamed(page, 'Stay')).toBeFocused();
  await expect(bodyOf(page, 'Stay')).toHaveText('Hill top');
  await expect(removed(page)).toHaveCount(0);
  expect(await saved(page)).toBe(
    slide(block(visit, tab('Stay', 'Hill top'), eat)),
  );
});

test('a double click on Undo leaves the tab as it was', async ({ page }) => {
  const table = tab(
    'Stay',
    '<table class="rc5-table"><thead><tr><th>Bay</th></tr></thead><tbody><tr><td>Deep</td></tr></tbody></table>',
  );
  await open(page, slide(block(visit, table, eat)));
  await tabNamed(page, 'Stay').click();
  await button(page, 'Remove tab').click();
  await putBack(page).hover();
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await expect(tabNames(page)).toHaveText(['Visit', 'Stay', 'Eat']);
  await expect(richText(page).getByText('Deep')).toBeVisible();
  // The message is gone, so the pointer is over the table now.
  for (const clickCount of [2, 3]) {
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
  }
  // A lost focus must not hide a lost table.
  await expect.soft(tabNamed(page, 'Stay')).toBeFocused();
  expect(await saved(page)).toBe(slide(block(visit, table, eat)));
});

for (const [place, type] of [
  ['in a tab', (page: Page) => typeInTab(page, 'Visit', ' shore')],
  ['elsewhere on the slide', (page: Page) => typeAfter(page, 'Outro', '!')],
  ['in the name of a tab', (page: Page) => renameOpenTab(page, 'Go')],
] as const) {
  test(`a removal can no longer be taken back after an edit ${place}`, async ({
    page,
  }) => {
    await open(page, threeTabs);
    await tabNamed(page, 'Stay').click();
    await button(page, 'Remove tab').click();
    await expect(putBack(page)).toBeVisible();
    // Another tab only shows other text, so the offer stays.
    await tabNamed(page, 'Eat').click();
    await tabNamed(page, 'Visit').click();
    await expect(putBack(page)).toBeVisible();
    await type(page);
    await expect(removed(page)).toHaveCount(0);
    await expect(tabNames(page)).toHaveCount(2);
  });
}

for (const [place, before, after] of [
  ['a grid', '::::::gridContainer\n:::::grid{size="6"}', ':::::\n::::::'],
  ['a callout', ':::::tip{title="Port"}', ':::::'],
]) {
  test(`tabs inside ${place} change and take text afterwards`, async ({
    page,
  }) => {
    const inside = (content: string) =>
      slide(`${before}\n${content}\n${after}`);
    await open(page, inside(block(visit, stay, eat)));
    await tabNamed(page, 'Stay').click();
    await typeInTab(page, 'Stay', ' top');
    await button(page, 'Move tab left').click();
    await expect(tabNames(page)).toHaveText(['Stay', 'Visit', 'Eat']);
    await tabNamed(page, 'Eat').click();
    await button(page, 'Remove tab').click();
    await putBack(page).click();
    await expect(tabNames(page)).toHaveText(['Stay', 'Visit', 'Eat']);
    await typeInTab(page, 'Eat', ' roll');
    await button(page, 'Add tab').click();
    await page.keyboard.type('Swim');
    await page.keyboard.press('Enter');
    await expect(tabNames(page)).toHaveText(['Stay', 'Visit', 'Eat', 'Swim']);
    await typeInTab(page, 'Swim', '!');
    expect(await saved(page)).toBe(
      inside(
        block(
          tab('Stay', 'Hill top'),
          visit,
          tab('Eat', 'Bread roll'),
          tab('Swim', 'New Tab Content!'),
        ),
      ),
    );
  });
}

test('a field that cannot be saved stops the change and keeps its text', async ({
  page,
}) => {
  await open(
    page,
    slide(
      `:::::tabs\n::::tabContent{title="Visit"}\n:::tip{title="Boat"}\nOar\n:::\n::::\n\n${stay}\n:::::`,
    ),
  );
  const title = page.getByRole('textbox', { name: 'Admonition Title' });
  await goToEnd(page, title);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Sail');
  await button(page, 'Remove tab').click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Nothing was changed.' }),
  ).toContainText('This field holds one paragraph');
  await expect(tabNames(page)).toHaveText(['Visit', 'Stay']);
  await expect(title).toHaveText('BoatSail');
});

test('tabs change after a callout with unsaved text is deleted', async ({
  page,
}) => {
  await open(
    page,
    slide(`:::tip{title="Boat"}\nOar\n:::\n\n${block(visit, stay)}`),
  );
  await goToEnd(page, page.getByRole('textbox', { name: 'Admonition Title' }));
  await page.keyboard.press('Enter');
  await page.keyboard.type('Sail');
  await richText(page).getByText('Oar', { exact: true }).hover();
  await button(page, 'delete').first().click();
  await expect(richText(page).getByText('Oar', { exact: true })).toHaveCount(0);
  await renameOpenTab(page, 'Go');
  await expect(tabNames(page)).toHaveText(['Go', 'Stay']);
  expect(await saved(page)).toBe(slide(block(tab('Go', 'Lake'), stay)));
});

test('tabs change after Undo took back a name and the text typed after it', async ({
  page,
}) => {
  await open(page, threeTabs);
  await renameOpenTab(page, 'Go');
  await expect(tabNames(page)).toHaveText(['Go', 'Stay', 'Eat']);
  await typeInTab(page, 'Go', ' shore');
  // One press takes the text back. The others leave a change in the field that
  // it cannot save any more once the slide replaces the tabs.
  for (let press = 0; press < 5; press++) {
    await page.keyboard.press('ControlOrMeta+z');
  }
  await expect(bodyOf(page, 'Go')).toHaveText('Lake');
  // From the text of the slide, Undo reaches the name as well.
  await richText(page).getByText('Intro', { exact: true }).click();
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z');
    await expect(tabNames(page)).toHaveText(['Visit', 'Stay', 'Eat'], {
      timeout: 500,
    });
  }).toPass({ intervals: [100] });
  await button(page, 'Move tab right').click();
  await expect(tabNames(page)).toHaveText(['Stay', 'Visit', 'Eat']);
});

test('Undo of the slide brings a removed tab back in several presses', async ({
  page,
}) => {
  await open(page, threeTabs);
  await tabNamed(page, 'Stay').click();
  await button(page, 'Remove tab').click();
  await expect(tabNames(page)).toHaveCount(2);
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z');
    await expect(tabNames(page)).toHaveText(['Visit', 'Stay', 'Eat'], {
      timeout: 500,
    });
  }).toPass({ intervals: [100] });
  await expect(tabNamed(page, 'Stay')).toHaveAttribute('aria-selected', 'true');
  await expect(bodyOf(page, 'Stay')).toHaveText('Hill');
});

test('the preview of a slide shows the tabs without their buttons', async ({
  page,
}) => {
  await open(page, threeTabs);
  await expect(button(page, 'Rename tab')).toBeVisible();
  await button(page, 'Preview').click();
  await expect(button(page, 'Preview')).toBeDisabled();
  await expect(page.getByRole('tab', { name: 'Stay' })).toBeVisible();
  for (const name of ['Rename', 'Add', 'Remove']) {
    await expect(button(page, `${name} tab`)).toHaveCount(0);
  }
});

test('loose text between the tabs leaves out the buttons', async ({ page }) => {
  await open(page, slide(`::::tabs\n${visit}\n\nLoose\n\n${stay}\n::::`));
  await expect(tabNamed(page, 'Stay')).toBeVisible();
  await expect(button(page, 'Rename tab')).toHaveCount(0);
});

test('the buttons stay in reach on a narrow screen', async ({ page }) => {
  await open(page, threeTabs);
  await page.setViewportSize({ width: 390, height: 844 });
  await tabNamed(page, 'Stay').click();
  for (const name of [
    'Rename tab',
    'Move tab left',
    'Move tab right',
    'Add tab',
    'Remove tab',
  ]) {
    await expect(button(page, name)).toBeInViewport({ ratio: 1 });
    // A trial click fails when something else covers the button.
    await button(page, name).click({ trial: true });
  }
  await button(page, 'Remove tab').click();
  await putBack(page).click();
  await expect(tabNames(page)).toHaveText(['Visit', 'Stay', 'Eat']);
});
