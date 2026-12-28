import { expect, Locator, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';
import { recentProjects, toRecentProjects } from '../screens';

// Each case edits a field inside a block on the first slide of a new course
// in a picked folder, so the saved slide can be read back from that folder.

const slidePath = 'first/introduction/slide-1.md';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function slideEditor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

function sourceLines(page: Page) {
  return page.locator('.cm-content').first().locator('.cm-line');
}

/** Returns where a collapsed caret sits inside the text, or -1 elsewhere. */
function caretOffset(text: Locator) {
  return text.evaluate((element) => {
    const selection = window.getSelection();
    const node = selection?.focusNode;
    if (!node || !selection?.isCollapsed || !element.contains(node)) return -1;
    return selection.focusOffset;
  });
}

/** Clicks just inside the end of a text and waits for the caret to be there. */
async function clickAtEnd(text: Locator) {
  const box = await text.boundingBox();
  if (!box) throw new Error('The text has no box.');
  const length = (await text.textContent())?.length;
  await text.click({ position: { x: box.width - 1, y: box.height / 2 } });
  await expect.poll(() => caretOffset(text)).toBe(length);
}

async function writeSlide(page: Page, markdown: string) {
  await createFirstCourse(page);
  await button(page, 'Edit Markdown').click();
  await page.locator('.cm-content').first().fill(markdown);
  await expect(sourceLines(page).first()).toHaveText('Intro');
  await button(page, 'Edit Rich Text').click();
  await expect(slideEditor(page).getByText('Intro')).toBeVisible();
}

/** Reads the slide as the source view shows it, then returns to rich text. */
async function readSource(page: Page) {
  await button(page, 'Edit Markdown').click();
  await expect(sourceLines(page).first()).toHaveText(/^Intro/);
  const lines = await sourceLines(page).allTextContents();
  await button(page, 'Edit Rich Text').click();
  await expect(slideEditor(page).getByText('Intro')).toBeVisible();
  return lines.join('\n');
}

async function save(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

test.describe('a single line title', () => {
  const titleSlide = 'Intro\n\n:::tip{title="North South"}\nBody\n:::\n';

  function title(page: Page) {
    return page.getByRole('textbox', { name: 'Admonition Title' });
  }

  /**
   * Puts the caret before South in the title, presses the given keys, saves
   * and reopens the project. Returns the title as shown before saving and as
   * shown after reopening.
   */
  async function editAndReopen(page: Page, keys: () => Promise<void>) {
    await writeSlide(page, titleSlide);
    await expect(title(page)).toHaveText('North South');
    const words = title(page).getByText('North South');
    await clickAtEnd(words);
    for (let step = 0; step < 'South'.length; step++) {
      await page.keyboard.press('ArrowLeft');
    }
    await expect.poll(() => caretOffset(words)).toBe('North '.length);
    await keys();
    await expect(title(page)).toContainText('East');
    const shown = await title(page).innerText();
    await slideEditor(page).getByText('Intro', { exact: true }).click();
    await save(page);
    expect(await readProjectFile(page, slidePath)).toContain(':::tip{title=');
    await openProject(page);
    await expect(title(page)).toContainText('North');
    return { shown, reopened: await title(page).innerText() };
  }

  test('a word typed into the title is there after reopening', async ({
    page,
  }) => {
    const { shown, reopened } = await editAndReopen(page, () =>
      page.keyboard.type('East '),
    );
    expect(shown).toBe('North East South');
    expect(reopened).toBe(shown);
  });

  test('a word typed after Enter in the title is there after reopening', async ({
    page,
  }) => {
    const { shown, reopened } = await editAndReopen(page, async () => {
      await page.keyboard.press('Enter');
      await page.keyboard.type('East ');
    });
    // All three words must still be in the field, on one line or two.
    expect(shown.replace(/\s+/g, ' ')).toBe('North East South');
    // The author sees a second line in the title that the saved slide drops.
    test.fail(true, 'The word after Enter is not saved.');
    expect(reopened).toBe(shown);
  });
});

test.describe('undo, redo and saving around a tabs block', () => {
  const tabsSlide =
    'Intro\n\n::::tabs\n:::tabContent{title="Visit"}\nLake\n:::\n::::\n\nOutro\n';
  const withoutTabs = 'Intro\n\nOutro';
  const editedTabs =
    'Intro\n\n::::tabs\n:::tabContent{title="Visit"}\nLake shore\n:::\n::::\n\nOutro';

  function tabBody(page: Page) {
    return page.getByRole('textbox', { name: 'Visit tab content' });
  }

  /** Edits the tab body, deletes the block by its button and presses Undo once. */
  async function deleteEditedTabsAndUndo(page: Page) {
    await writeSlide(page, tabsSlide);
    await clickAtEnd(tabBody(page).getByText('Lake'));
    await page.keyboard.type(' shore');
    await expect(tabBody(page)).toHaveText('Lake shore');
    await button(page, 'delete').click();
    await expect(tabBody(page)).toHaveCount(0);
    await slideEditor(page).getByText('Intro', { exact: true }).click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(tabBody(page)).toHaveText('Lake shore');
  }

  /** Opens the toolbar Block type menu and closes it without a choice. */
  async function openAndCloseBlockTypeMenu(page: Page) {
    await page.getByRole('combobox', { name: 'Block type' }).click();
    await expect(page.getByRole('option', { name: 'Paragraph' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
  }

  /**
   * Saves the slide, runs the edit, opens and closes the Block type menu and
   * goes to All Projects. Returns whether the editor asked to save first.
   */
  async function leaveAfterBlockTypeMenu(
    page: Page,
    edit: () => Promise<void>,
  ) {
    await writeSlide(page, tabsSlide);
    await save(page);
    await edit();
    await openAndCloseBlockTypeMenu(page);
    await toRecentProjects(page);
    const warning = page.getByText('Save Changes First?');
    await expect(warning.or(recentProjects(page))).toBeVisible();
    return warning.isVisible();
  }

  test('one Undo brings back the deleted block with its last edit', async ({
    page,
  }) => {
    await deleteEditedTabsAndUndo(page);
    expect(await readSource(page)).toBe(editedTabs);
  });

  test('Redo brings back undone text and a mouse save keeps the tab body edit', async ({
    page,
  }) => {
    await writeSlide(page, tabsSlide);
    await clickAtEnd(slideEditor(page).getByText('Intro', { exact: true }));
    await page.keyboard.type('!');
    await expect(slideEditor(page)).toContainText('Intro!');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(
      slideEditor(page).getByText('Intro', { exact: true }),
    ).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(slideEditor(page)).toContainText('Intro!');
    expect(await readSource(page)).toBe(
      tabsSlide.replace('Intro', 'Intro!').trim(),
    );
    await expect(button(page, 'Save Files')).toBeEnabled();
    await clickAtEnd(tabBody(page).getByText('Lake'));
    await page.keyboard.type(' shore');
    await expect(tabBody(page)).toHaveText('Lake shore');
    await expect(tabBody(page)).toBeFocused();
    // Pressing the mouse on Save moves focus out of the tab body, which sends
    // its text to the slide before the save reads the slide.
    await save(page);
    expect(await readProjectFile(page, slidePath)).toBe(
      editedTabs.replace('Intro', 'Intro!'),
    );
  });

  test('a save after closing the Block type menu keeps the tab body edit', async ({
    page,
  }) => {
    await writeSlide(page, tabsSlide);
    await clickAtEnd(slideEditor(page).getByText('Intro', { exact: true }));
    await page.keyboard.type('!');
    await expect(button(page, 'Save Files')).toBeEnabled();
    await clickAtEnd(tabBody(page).getByText('Lake'));
    await page.keyboard.type(' shore');
    await expect(tabBody(page)).toHaveText('Lake shore');
    await openAndCloseBlockTypeMenu(page);
    await expect(tabBody(page)).toHaveText('Lake shore');
    await save(page);
    const bytes = await readProjectFile(page, slidePath);
    expect(bytes).toContain('Intro!');
    // The tab body edit is still on screen, but the saved slide does not have it.
    test.fail(true, 'The tab body edit is not saved.');
    expect(bytes).toBe(editedTabs.replace('Intro', 'Intro!'));
  });

  test('leaving after the Block type menu asks to save a slide edit', async ({
    page,
  }) => {
    const asked = await leaveAfterBlockTypeMenu(page, async () => {
      await clickAtEnd(slideEditor(page).getByText('Intro', { exact: true }));
      await page.keyboard.type(' moon');
      await expect(slideEditor(page)).toContainText('Intro moon');
    });
    expect(asked).toBe(true);
  });

  test('leaving after the Block type menu asks to save a tab body edit', async ({
    page,
  }) => {
    const asked = await leaveAfterBlockTypeMenu(page, async () => {
      await clickAtEnd(tabBody(page).getByText('Lake'));
      await page.keyboard.type(' shore');
      await expect(tabBody(page)).toHaveText('Lake shore');
    });
    // Without the question the editor closes and the tab body edit is gone.
    test.fail(true, 'The editor closes without asking to save.');
    expect(asked).toBe(true);
  });

  test('Redo after that Undo deletes the block again', async ({ page }) => {
    await deleteEditedTabsAndUndo(page);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    const source = await readSource(page);
    // Redo cannot take back the Undo of a deleted block, so the author cannot delete it again that way.
    test.fail(true, 'Redo leaves the restored block in place.');
    expect(source).toBe(withoutTabs);
  });
});

test.describe('a selected image as the only content of a statement', () => {
  const imageSlide =
    'Intro\n\n::::statements\n:::statement\n![photo](./photo.png)\n:::\n::::\n\nOutro\n';
  // The paragraph that held the image stays as an empty line.
  const withoutImage =
    'Intro\n\n::::statements\n:::statement\n\n:::\n::::\n\nOutro';

  /** Selects the image with a click where it is drawn and presses the key. */
  async function pressOnSelectedImage(page: Page, key: string) {
    await writeSlide(page, imageSlide);
    const statement = page.getByRole('textbox', {
      name: 'Statement 1 content',
    });
    const image = statement.getByRole('img', { name: 'photo' });
    const box = await image.boundingBox();
    if (!box) throw new Error('The image has no box.');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(statement).toBeFocused();
    await expect(image).toHaveClass(/focusedImage/);
    await page.keyboard.press(key);
    const source = await readSource(page);
    expect(source).toContain(':::statement');
    return source;
  }

  test('Backspace removes only the image', async ({ page }) => {
    expect(await pressOnSelectedImage(page, 'Backspace')).toBe(withoutImage);
  });

  test('Delete removes only the image', async ({ page }) => {
    const source = await pressOnSelectedImage(page, 'Delete');
    // Delete does nothing to the selected image, so the author has to use Backspace.
    test.fail(true, 'Delete leaves the selected image in the statement.');
    expect(source).toBe(withoutImage);
  });
});
