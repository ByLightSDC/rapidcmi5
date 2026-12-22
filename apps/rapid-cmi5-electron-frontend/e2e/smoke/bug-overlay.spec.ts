import { expect, Page, test } from '@playwright/test';
import { createFirstCourse, readProjectFile } from './support/project';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function save(page: Page) {
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

async function readSlide(page: Page) {
  const saved = await readProjectFile(page, 'first/introduction/slide-1.md');
  if (saved === null) throw new Error('The slide was not saved.');
  return saved;
}

const picture =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="teal"/></svg>',
  );

// The slide points at an image file that the project does not hold.
const missing = './missing-photo.png';

// Places a text overlay on an image, saves the slide and drags the overlay 60 pixels right.
async function dragOverlay(page: Page, source: string, id: string) {
  await page.clock.install();
  await createFirstCourse(page);
  const text = [
    'Before',
    `<img src="${source}" id="${id}" width="400" height="300" />`,
    `:::imageText{imageId="${id}" x="40" y="60"}\nCaption\n:::`,
    'After',
  ].join('\n\n');
  await button(page, 'Edit Markdown').click();
  const markdown = page.locator('.cm-content').first();
  await markdown.fill(text);
  await expect(markdown.locator('.cm-line')).toHaveText(text.split('\n'));
  await page.clock.fastForward(1_500);
  await button(page, 'Edit Rich Text').click();
  const element = page.getByTestId('directive-image-text');
  await expect(element).toContainText('Caption');
  await save(page);

  await element.hover();
  const handle = await element.getByTestId('DragIndicatorIcon').boundingBox();
  if (!handle) throw new Error('The overlay has no drag handle.');
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  // The page records where the pointer ended, because the overlay itself may be clamped.
  await page.evaluate(() =>
    window.addEventListener(
      'mousemove',
      (event) => {
        document.documentElement.dataset.pointerX = String(
          Math.round(event.clientX),
        );
      },
      { capture: true },
    ),
  );
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 5 });
  await expect(page.locator('html')).toHaveAttribute(
    'data-pointer-x',
    String(Math.round(x + 60)),
  );
  await page.mouse.up();
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
  await save(page);

  const saved = await readSlide(page);
  const attributes = /^:::imageText\{(.*)\}$/m.exec(saved)?.[1];
  if (attributes === undefined) throw new Error('No overlay in the slide.');
  expect(saved).toContain('Caption');
  return {
    x: /\bx="([^"]*)"/.exec(attributes)?.[1],
    y: /\by="([^"]*)"/.exec(attributes)?.[1],
  };
}

// This control on a present image with an ID serves both marks below.
test('dragging an overlay sideways keeps its height on the image', async ({
  page,
}) => {
  const position = await dragOverlay(page, picture, 'photo');
  expect(position).toEqual({ x: '100', y: '60' });
});

test('dragging an overlay sideways on an image with an empty ID keeps its height', async ({
  page,
}) => {
  const position = await dragOverlay(page, picture, '');
  expect(position.x).toBe('100');

  // Dragging an overlay sideways on an image without an ID moves it up or down as well.
  test.fail(true, 'Without image bounds the drag reads the height from X.');
  expect(position.y).toBe('60');
});

test('dragging an overlay sideways over an unavailable image keeps its height', async ({
  page,
}) => {
  const position = await dragOverlay(page, missing, 'photo');
  expect(position.x).toMatch(/^-?\d/);
  expect(position.x).not.toBe('40');

  // Dragging an overlay sideways over an image that cannot be loaded moves it up or down as well.
  test.fail(true, 'The placeholder clamp moves the overlay vertically.');
  expect(position.y).toBe('60');
});
