import { expect, type Page } from './support/test';
import {
  editor,
  focusParagraphEnd,
  openSlide,
  startEmptyParagraph,
  test,
} from './support/clearAnimation';

async function startLine(page: Page) {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
}

async function paste(page: Page, text: string, html?: string) {
  await page.evaluate(
    ({ text, html }) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      if (html) clipboardData.setData('text/html', html);
      document.activeElement?.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData,
        }),
      );
    },
    { text, html },
  );
}

// A block marker must start a line. Inline strong text or a link needs more than one paragraph.
test('a heading and list paste in place as one undoable edit even if the list marker changes', async ({
  page,
}) => {
  await startLine(page);
  await paste(page, '## Places\n\n- River\n- Forest');
  await expect(editor(page).getByRole('heading')).toHaveText('Places');
  await expect(editor(page).getByRole('listitem')).toHaveText([
    'River',
    'Forest',
  ]);
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveText('IntroOutro');
  await page.keyboard.type('Middle');
  await expect(editor(page)).toHaveText('IntroMiddleOutro');
});

test('strong text over two paragraphs is recognized but ordinary and ambiguous text stays literal', async ({
  page,
}) => {
  await startLine(page);
  await paste(page, 'The **first** stop\n\nThe next stop');
  await expect(editor(page).locator('strong')).toHaveText('first');
  await page.keyboard.press('Control+z');
  for (const text of [
    'Count # 5 or *',
    '**one**',
    '## Visit\n\n::unknown',
    '## Visit\n\n:::anim{#stored}\nExample\n:::',
  ]) {
    await paste(page, text);
    await expect(editor(page)).toContainText(text, { useInnerText: true });
    await expect(editor(page).getByRole('heading')).toHaveCount(0);
    await page.keyboard.press('Control+z');
  }
});

test('a block paste leaves a rich clipboard and a sentence on their existing paths', async ({
  page,
}) => {
  await startLine(page);
  await paste(page, '## Title\n\nBody');
  await expect(editor(page).getByRole('heading')).toHaveText('Title');
  await page.keyboard.press('Control+z');
  await paste(page, '## Rich', '<p><strong>Rich</strong></p>');
  await expect(editor(page).locator('strong')).toHaveText('Rich');
  await focusParagraphEnd(
    page,
    editor(page)
      .locator(':scope > p')
      .filter({ hasText: /^Outro$/ }),
  );
  await paste(page, '## literal');
  await expect(editor(page)).toContainText('Outro## literal');
});

test('the line after the final callout accepts typing, plain paste and a formatted paste', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\nOutro\n\n:::note{title="Note"}\nCallout\n:::',
  );
  const slide = editor(page).first();
  const last = slide.locator(':scope > p').last();
  await expect(last).toBeEmpty();
  await last.click();
  await page.keyboard.type('After');
  await expect(last).toHaveText('After');
  await page.keyboard.press('Enter');
  await slide.dispatchEvent('keydown', {
    key: 'V',
    shiftKey: true,
    ctrlKey: true,
  });
  await paste(page, '## Plain');
  await slide.dispatchEvent('keyup', { key: 'V' });
  await expect(last).toHaveText('## Plain');
  await page.keyboard.press('Enter');
  await paste(page, '## Formatted\n\nBody');
  await expect(slide.getByRole('heading', { name: 'Formatted' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(slide).toContainText('After');
  await expect(slide).not.toContainText('Formatted');
});
