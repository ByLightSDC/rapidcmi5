import { lessonPreview, chooseMoreTool } from '../screens';
import { expect, Page, test } from './support/test';
import { createFirstCourse } from './support/project';

// A block set to full width on a course with a narrow content column reaches
// past the column. Clicks on it there must reach the block as they do inside
// the column.

// The tab body has a short line beside the column and a long one that ends
// inside it.
const sentence = 'A longer sentence that reaches the Middle and ends';
const slide =
  'Intro\n\n::::tabs{contentWidth="large"}\n:::tabContent{title="First"}\n' +
  'Gutter\n\n' +
  sentence +
  '\n:::\n::::\n\nOutro\n';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function slideEditor(page: Page) {
  return page
    .getByRole('textbox', { name: 'editable markdown' })
    .or(lessonPreview(page).getByRole('main'));
}

function tabBody(page: Page) {
  return page
    .getByRole('textbox', { name: 'First tab content' })
    .or(lessonPreview(page).getByRole('tabpanel'));
}

async function narrowCourseWithWideBlock(page: Page) {
  await createFirstCourse(page);
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await source.fill(slide);
  await expect(source).toContainText(sentence);
  await button(page, 'Back to editor').click();
  await expect(tabBody(page).locator('p')).toHaveText(['Gutter', sentence]);

  await chooseMoreTool(page, 'Course Appearance');
  await expect(
    page.getByRole('heading', { name: 'Course appearance', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^(Unpin|Pin) course appearance$/ }),
  ).toBeVisible();
  await page
    .getByText('Content Width', { exact: true })
    .locator('xpath=following-sibling::*[1]')
    .getByRole('button', { name: 'S', exact: true })
    .click();
  await button(page, 'Close Course Appearance').click();
}

/** Returns the box of a word in the tab body as the browser lays it out. */
function wordBox(page: Page, word: string) {
  return tabBody(page).evaluate((body, word) => {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent?.indexOf(word) ?? -1;
      if (start >= 0) {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + word.length);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x, y, width, height };
      }
    }
    throw new Error(`The tab body does not show ${word}.`);
  }, word);
}

/** The first paragraph is held to the content column, so its box is the column. */
async function column(page: Page) {
  const box = await slideEditor(page)
    .locator('p')
    .filter({ hasText: /^Intro$/ })
    .boundingBox();
  if (!box) throw new Error('The first paragraph has no box.');
  return { left: box.x, right: box.x + box.width };
}

/** Checks that a point lies beside the column or inside it, as the case needs. */
async function checkPlace(page: Page, x: number, beside: boolean) {
  const { left, right } = await column(page);
  if (beside) {
    expect(x).toBeLessThan(left);
  } else {
    expect(x).toBeGreaterThan(left);
    expect(x).toBeLessThan(right);
  }
}

/** Waits until the click has moved the focus into the slide, wherever in it. */
async function focusReachesSlide(page: Page) {
  await expect
    .poll(() =>
      slideEditor(page).evaluate((root) =>
        root.contains(document.activeElement),
      ),
    )
    .toBe(true);
}

/**
 * Clicks just after the end of a line of the tab body, where the caret goes to
 * the end of that line, types and returns the paragraphs of the tab body.
 */
async function typeAfterClickPast(page: Page, lastWord: 'Gutter' | 'ends') {
  await narrowCourseWithWideBlock(page);
  const word = await wordBox(page, lastWord);
  const point = { x: word.x + word.width + 8, y: word.y + word.height / 2 };
  await checkPlace(page, point.x, lastWord === 'Gutter');
  await page.mouse.click(point.x, point.y);
  await focusReachesSlide(page);
  await page.keyboard.type(' added');
  await expect(slideEditor(page)).toContainText(' added');
  return tabBody(page).locator('p').allTextContents();
}

async function selectAfterPreviewDoubleClickOn(
  page: Page,
  word: 'Gutter' | 'Middle',
) {
  await narrowCourseWithWideBlock(page);
  await button(page, 'Preview').click();
  await expect(lessonPreview(page).getByRole('main')).toBeVisible();
  const box = await wordBox(page, word);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await checkPlace(page, box.x + box.width, word === 'Gutter');
  await checkPlace(page, box.x, word === 'Gutter');
  await page.mouse.dblclick(point.x, point.y);
  return slideEditor(page).evaluate((root) => {
    const selection = window.getSelection();
    return selection && root.contains(selection.anchorNode)
      ? selection.toString()
      : '';
  });
}

test('typing after a click inside the column goes into the wide block', async ({
  page,
}) => {
  expect(await typeAfterClickPast(page, 'ends')).toEqual([
    'Gutter',
    sentence + ' added',
  ]);
});

test('typing after a click beside the column goes into the wide block', async ({
  page,
}) => {
  const body = await typeAfterClickPast(page, 'Gutter');
  // Text typed after clicking a wide block beside the column lands in the next paragraph.
  test.fail(true, 'The typed text lands outside the wide block.');
  expect(body).toEqual(['Gutter added', sentence]);
});

test('a double click inside the column selects a word in Preview', async ({
  page,
}) => {
  expect(await selectAfterPreviewDoubleClickOn(page, 'Middle')).toBe('Middle');
});

test('a double click beside the column selects a word in Preview', async ({
  page,
}) => {
  const selected = await selectAfterPreviewDoubleClickOn(page, 'Gutter');
  expect(selected).toBe('Gutter');
});
