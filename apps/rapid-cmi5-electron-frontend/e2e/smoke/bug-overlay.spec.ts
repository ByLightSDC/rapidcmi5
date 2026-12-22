import { expect, Page, test } from '@playwright/test';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function save(page: Page) {
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

// The picker returns a real folder confined to this test's browser context.
async function createProject(page: Page) {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('work', {
          create: true,
        }),
    });
  });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('create-repo-button').click();
  await page.getByTestId('field-repoDirName').fill('visits');
  await page.getByTestId('field-repoBranch').fill('main');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await button(page, 'create new course').click();
  await page.getByTestId('field-courseName').fill('Tours');
  await page.getByTestId('field-courseId').fill('https://example.com/tours');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(editor(page)).toBeVisible();
}

function readSlide(page: Page) {
  return page.evaluate(async () => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['work', 'visits', 'tours', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    return (await (await folder.getFileHandle('slide-1.md')).getFile()).text();
  });
}

const picture =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="teal"/></svg>',
  );

// Places a text overlay on an image, saves the slide and drags the overlay 60 pixels right.
async function dragOverlay(page: Page, source: string) {
  await createProject(page);
  const text = [
    'Before',
    `<img src="${source}" id="photo" width="400" height="300" />`,
    ':::imageText{imageId="photo" x="40" y="60"}\nCaption\n:::',
    'After',
  ].join('\n\n');
  await button(page, 'Edit Markdown').click();
  const markdown = page.locator('.cm-content').first();
  await markdown.fill(text);
  await expect(markdown.locator('.cm-line')).toHaveText(text.split('\n'));
  await page.clock.fastForward(1_500);
  await button(page, 'Edit Rich Text').click();
  const overlay = page.getByTestId('directive-image-text');
  await expect(overlay).toContainText('Caption');
  await save(page);

  await overlay.hover();
  const handle = await overlay.getByTestId('DragIndicatorIcon').boundingBox();
  if (!handle) throw new Error('The overlay has no drag handle.');
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 5 });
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

test('dragging an overlay sideways keeps its height on the image', async ({
  page,
}) => {
  const position = await dragOverlay(page, picture);
  expect(position).toEqual({ x: '100', y: '60' });
});

test('dragging an overlay sideways over an unavailable image keeps its height', async ({
  page,
}) => {
  // The slide points at an image file that the project does not hold.
  const position = await dragOverlay(page, './missing-photo.png');
  expect(position.x).toMatch(/^-?\d/);
  expect(position.x).not.toBe('40');

  // Dragging an overlay sideways over an unavailable image moves it up or down as well.
  test.fail(true, 'The overlay jumps when the image cannot be shown.');
  expect(position.y).toBe('60');
});
