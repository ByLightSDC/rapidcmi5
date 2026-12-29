import { expect, Page, test } from './support/test';
import { openBlock } from './support/quiz';
import { moveToEnd, richText, saveButton } from './support/slides';

const slide = [
  ':::tip{title="Note"}\nHigh water\n:::',
  '::::tabs\n:::tabContent{title="Visit"}\nInside\n:::\n::::',
  '::::accordion\n:::accordionContent{title="Part"}\nFolded\n:::\n::::',
  '| Bay | Depth |\n| --- | --- |\n| North | 4 |',
].join('\n\n');

/** What the slide editor holds. */
const slideState = (page: Page) =>
  richText(page).evaluate((element) =>
    JSON.stringify(Reflect.get(element, '__lexicalEditor').getEditorState()),
  );

// A browser does not press a button on Control and Enter.
for (const [key, presses] of [
  ['Enter', 1],
  ['Shift+Enter', 1],
  ['Control+Enter', 0],
] as const) {
  test(`${key} on a block button leaves the text and presses the button ${presses} times`, async ({
    page,
  }) => {
    await openBlock(page, slide);
    const buttons = richText(page).locator('button:visible');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(10);
    // The slide keeps this cursor while the focus is on a button.
    await richText(page).getByText('Outro', { exact: true }).click();
    const before = await slideState(page);
    for (let index = 0; index < count; index++) {
      const button = buttons.nth(index);
      // The press is counted and goes no further, so every button stays in place.
      const pressed = await button.evaluateHandle((element) => {
        const clicks = { count: 0 };
        element.addEventListener(
          'click',
          (event) => {
            clicks.count++;
            event.preventDefault();
            event.stopImmediatePropagation();
          },
          true,
        );
        element.focus();
        return clicks;
      });
      await page.keyboard.press(key);
      const label = await button.evaluate(
        (element) => element.getAttribute('aria-label') ?? element.textContent,
      );
      expect(
        await pressed.evaluate(({ count }) => count),
        `presses of ${label}`,
      ).toBe(presses);
      expect(await slideState(page), `${label} leaves the text`).toBe(before);
    }
    await expect(saveButton(page)).toBeDisabled();
  });
}

test('Enter still starts a new line in the text of a slide', async ({
  page,
}) => {
  await openBlock(page, ':::tip\nHigh water\n:::');
  const text = richText(page);
  await text.getByText('Intro', { exact: true }).click();
  await moveToEnd(text);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Next');
  await expect(text.locator('> p')).toHaveText(['Intro', 'Next', 'Outro']);
});
