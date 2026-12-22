import { expect, Locator, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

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

/** Clicks just inside the end of a text and waits for the caret to be there. */
async function clickAtEnd(text: Locator) {
  const box = await text.boundingBox();
  if (!box) throw new Error('The text has no box.');
  await text.click({ position: { x: box.width - 1, y: box.height / 2 } });
  await expect
    .poll(() =>
      text.evaluate((element) => {
        const selection = window.getSelection();
        const node = selection?.focusNode;
        return (
          !!node &&
          !!selection?.isCollapsed &&
          element.contains(node) &&
          selection.focusOffset === node.textContent?.length
        );
      }),
    )
    .toBe(true);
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
   * Puts the caret at the end of the title, presses the given keys, saves and
   * reopens the project. Returns the title as shown before saving and as shown
   * after reopening.
   */
  async function editAndReopen(page: Page, keys: () => Promise<void>) {
    await writeSlide(page, titleSlide);
    await expect(title(page)).toHaveText('North South');
    await clickAtEnd(title(page).getByText('North South'));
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
      page.keyboard.type(' East'),
    );
    expect(shown).toBe('North South East');
    expect(reopened).toBe(shown);
  });

  test('a word typed after Enter in the title is there after reopening', async ({
    page,
  }) => {
    const { shown, reopened } = await editAndReopen(page, async () => {
      await page.keyboard.press('Enter');
      await page.keyboard.type(' East');
    });
    // All three words must still be in the field, on one line or two.
    expect(shown.replace(/\s+/g, ' ')).toBe('North South East');
    // The author sees a second line in the title that the saved slide drops.
    test.fail(true, 'The word after Enter is not saved.');
    expect(reopened).toBe(shown);
  });
});

test.describe('undo and redo around a deleted block', () => {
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

  test('one Undo brings back the deleted block with its last edit', async ({
    page,
  }) => {
    await deleteEditedTabsAndUndo(page);
    expect(await readSource(page)).toBe(editedTabs);
  });

  test('Redo brings back text that Undo removed', async ({ page }) => {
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
    const box = await statement
      .getByRole('img', { name: 'photo' })
      .boundingBox();
    if (!box) throw new Error('The image has no box.');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(statement).toBeFocused();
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

test('saving from a focused tab body keeps its last edit', async ({ page }) => {
  await writeSlide(
    page,
    'Intro\n\n::::tabs\n:::tabContent{title="Visit"}\nLake\n:::\n::::\n\nOutro\n',
  );
  await clickAtEnd(slideEditor(page).getByText('Intro', { exact: true }));
  await page.keyboard.type('!');
  await expect(button(page, 'Save Files')).toBeEnabled();
  const body = page.getByRole('textbox', { name: 'Visit tab content' });
  await clickAtEnd(body.getByText('Lake'));
  await page.keyboard.type(' shore');
  await expect(body).toHaveText('Lake shore');
  await expect(body).toBeFocused();
  await save(page);
  expect(await readProjectFile(page, slidePath)).toBe(
    'Intro!\n\n::::tabs\n:::tabContent{title="Visit"}\nLake shore\n:::\n::::\n\nOutro',
  );
});
