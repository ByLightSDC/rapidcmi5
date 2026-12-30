import { expect, type Page } from './support/test';
import { editor, openSlide, test } from './support/clearAnimation';

const tools = (page: Page) =>
  page.getByRole('toolbar', { name: 'Format selection' });

async function selectWord(page: Page) {
  await openSlide(page, 'First paragraph\n\nSelect these words\n\nOutro');
  await editor(page).getByText('Select these words').click();
  await page.keyboard.press('Home');
  await page.keyboard.down('Shift');
  for (let i = 0; i < 'Select'.length; i++)
    await page.keyboard.press('ArrowRight');
  await expect(tools(page)).toBeHidden();
  await page.keyboard.up('Shift');
  await expect(tools(page)).toBeVisible();
}

test('selection formatting waits for Shift release and Escape leaves the range in the editor', async ({
  page,
}) => {
  await selectWord(page);
  const bar = tools(page);
  await expect(bar.getByRole('button')).toHaveCount(6);
  const bounds = await bar.evaluate((element) => {
    const toolbar = element.getBoundingClientRect();
    const line = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
    const pane = document.querySelector('.mdxeditor')?.getBoundingClientRect();
    return Boolean(
      line &&
        pane &&
        toolbar.left >= pane.left &&
        toolbar.right <= pane.right &&
        (toolbar.bottom <= line.top || toolbar.top >= line.bottom),
    );
  });
  expect(bounds).toBe(true);
  await page.keyboard.press('Alt+F10');
  await expect(
    bar.getByRole('button', { name: 'Bold', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(editor(page)).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('Select');
  await page.keyboard.type('Replace');
  await expect(editor(page)).toContainText('Replace these words');
  await expect(bar).toBeHidden();
});

test('selection actions use the editor commands and leave the caret ready for typing', async ({
  page,
}) => {
  await selectWord(page);
  await tools(page).getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(editor(page).locator('strong')).toHaveText('Select');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Write');
  await expect(tools(page)).toBeHidden();
  await expect(editor(page)).toContainText('Write these words');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await expect(tools(page)).toBeHidden();
});

test('dragging, composing and inline code leave text unobscured and the preference can hide the toolbar', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro `inline code` end\n\nSelect words here\n\nLast words\n\nOutro',
  );
  const line = editor(page).getByText('Select words here');
  const text = await line.evaluate((node) => {
    const range = new Range();
    range.setStart(node.firstChild ?? node, 1);
    range.setEnd(node.firstChild ?? node, 6);
    const rect = range.getBoundingClientRect();
    return { left: rect.left, right: rect.right, y: rect.y + rect.height / 2 };
  });
  await page.mouse.move(text.left, text.y);
  await page.mouse.down();
  await page.mouse.move(text.right, text.y);
  await expect(tools(page)).toBeHidden();
  await page.mouse.up();
  await expect(tools(page)).toBeVisible();
  await editor(page).dispatchEvent('compositionstart');
  await expect(tools(page)).toBeHidden();
  await editor(page).dispatchEvent('compositionend');
  await editor(page).getByText('inline code').dblclick();
  await expect(tools(page)).toBeHidden();
  await editor(page).getByText('Last words').dblclick();
  await expect(tools(page)).toBeVisible();
  // This worker reuses the same page and storage for the next slide.
  const setPreferences = (value: string | null) =>
    page.evaluate((value) => {
      const key = 'rapidCmi5.editorPreferences';
      const previous = localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      window.dispatchEvent(new Event('rapidCmi5.editorPreferencesChanged'));
      return previous;
    }, value);
  const previous = await setPreferences(
    JSON.stringify({ formattingOnSelection: false }),
  );
  try {
    await editor(page).getByText('Last words').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowLeft');
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('s');
    await expect(tools(page)).toBeHidden();
  } finally {
    await setPreferences(previous);
  }
});

test('formatting at the start of a line keeps the tools at the live range', async ({
  page,
}) => {
  await selectWord(page);
  const bar = tools(page);
  await bar.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(editor(page).locator('strong')).toHaveText('Select');
  await page.mouse.move(1, 1);
  const size = page.viewportSize();
  if (size) await page.setViewportSize({ ...size, width: size.width - 10 });
  await bar.getByRole('button', { name: 'Italic', exact: true }).click();
  await expect(editor(page).locator('strong')).toHaveCSS(
    'font-style',
    'italic',
  );
});
