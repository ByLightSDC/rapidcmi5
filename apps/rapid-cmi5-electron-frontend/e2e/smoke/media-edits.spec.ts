import { lessonPreview, chooseInsert, chooseMoreTool } from '../screens';
import { expect, Page, test } from './support/test';
import { createFirstCourse } from './support/project';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function openSlide(page: Page, block: string) {
  await createFirstCourse(page);
  await chooseMoreTool(page, 'Edit Markdown');
  const markdown = page.locator('.cm-content').first();
  const text = ['Above', block, 'Below'].join('\n\n');
  await markdown.fill(text);
  await expect(markdown.locator('.cm-line')).toHaveText(text.split('\n'));
  await button(page, 'Back to editor').click();
  await page.getByText('Below', { exact: true }).click();
}

test('editing a YouTube address keeps the video in place through Undo and Redo', async ({
  page,
}) => {
  await page.route('https://www.youtube.com/**', (route) =>
    route.fulfill({ body: '' }),
  );
  await openSlide(page, '::youtube[Lake]{#aaaaaaaaaaa}');
  const video = page.getByTitle('YouTube video player');
  const source = 'https://www.youtube.com/embed/';
  await button(page, 'Edit video ID').click();
  const input = page.getByLabel('YouTube URL or Video ID');
  await input.fill('https://youtu.be/aqz-KE-bpKQ');
  await button(page, 'Save').click();
  await expect(video).toHaveAttribute('src', source + 'aqz-KE-bpKQ');
  await button(page, 'Undo').click();
  await expect(video).toHaveAttribute('src', source + 'aaaaaaaaaaa');
  await button(page, 'Edit video ID').click();
  await expect(input).toHaveValue(
    'https://www.youtube.com/watch?v=aaaaaaaaaaa',
  );
  await input.press('Escape');
  await button(page, 'Redo').click();
  await expect(video).toHaveAttribute('src', source + 'aqz-KE-bpKQ');
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(
    page.locator('.cm-content').first().locator('.cm-line'),
  ).toHaveText(['Above', '', '::youtube[Lake]{#aqz-KE-bpKQ}', '', 'Below']);
});

test('a YouTube address can be corrected before inserting or replacing a video', async ({
  page,
}) => {
  await page.route('https://www.youtube.com/**', (route) =>
    route.fulfill({ body: '' }),
  );
  await openSlide(page, '::youtube{#legacy}');
  const video = page.getByTitle('YouTube video player');
  const input = page.getByRole('textbox', { name: 'YouTube URL or Video ID' });
  await button(page, 'Edit video ID').click();
  await input.fill('https://example.com/watch?v=aaaaaaaaaaa');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(video).toHaveAttribute('src', /\/legacy$/);
  await input.press('Escape');
  await page.getByText('Below', { exact: true }).click();
  await chooseInsert(page, 'YouTube');
  await input.fill('Packet'.repeat(42));
  const insert = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Insert', exact: true });
  await insert.click();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(video).toHaveCount(1);
  await input.fill('https://youtube.com/shorts/aaaaaaaaaaa?t=20');
  await insert.click();
  await expect(video).toHaveCount(2);
  await expect(video.last()).toHaveAttribute('src', /\/aaaaaaaaaaa$/);
});

test('a long link keeps all its actions inside a narrow window', async ({
  page,
}) => {
  await openSlide(
    page,
    '[Lake](https://example.com/' + 'Packet'.repeat(42) + ')',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('Lake', { exact: true }).click();
  for (const action of ['Edit Link', 'Copy Link', 'Remove Link']) {
    await expect(button(page, action)).toBeInViewport({ ratio: 1 });
  }
});
const picture =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="teal"/></svg>',
  );
const photo = `<img src="${picture}" id="photo" alt="Lake" width="400" height="300" style="opacity: 0.6; transform: scaleX(-1); filter: drop-shadow(3px 4px 5px black);" />`;

test('the marker and text can be clicked on a styled image', async ({
  page,
}) => {
  await openSlide(
    page,
    [
      photo,
      ':::imageLabel{imageId="photo" x="120" y="100" title="Lake"}\nWater\n:::',
      ':::imageText{imageId="photo" x="210" y="180"}\nCaption\n:::',
    ].join('\n\n'),
  );
  await page
    .getByTestId('directive-image-text')
    .getByText('Caption')
    .click({ timeout: 5000 });
  await button(page, 'Show label content').click({ timeout: 5000 });
  await expect(page.getByText('Water', { exact: true })).toBeVisible();
});
test('image styles preview the selected picture', async ({ page }) => {
  await openSlide(page, photo);
  const image = page.getByAltText('Lake');
  await image.hover();
  await button(page, 'edit styles').click();
  await expect(page.getByRole('dialog').getByRole('img')).toHaveAttribute(
    'src',
    picture,
  );
});

for (const style of [
  'margin: 40px',
  'display:block; width:50%; margin:0 auto',
]) {
  test(
    'a new label follows the click on a picture with ' + style,
    async ({ page }) => {
      await openSlide(
        page,
        '<img id="photo" alt="Lake" src="' +
          picture +
          '" style="' +
          style +
          '" />',
      );
      const image = page.getByAltText('Lake');
      await image.hover();
      await button(page, 'Add Label').click({ timeout: 5000 });
      const rect = await image.boundingBox();
      if (!rect) throw new Error('Missing picture');
      const x = Math.floor(rect.x + rect.width / 2);
      const y = Math.floor(rect.y + rect.height / 2);
      await page.mouse.click(x, y);
      const marker = page.getByRole('button', {
        name: /^(Show|Hide) label content$/,
      });
      await expect(marker).toBeVisible();
      const point = await marker.boundingBox();
      if (!point) throw new Error('Missing marker');
      expect(Math.abs(point.x + point.width / 2 - x)).toBeLessThan(6);
      expect(Math.abs(point.y + point.height / 2 - y)).toBeLessThan(6);
    },
  );
}

test('an inline picture keeps the text column and uses the gutter once', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const image = (name: string) =>
    `<img src="${picture}" alt="${name}" contentWidth="small" width="400" height="300" />`;
  await openSlide(page, `Lake view ${image('Bay')}\n\n${image('Shore')}`);
  const above = await page.getByText('Above', { exact: true }).boundingBox();
  const caption = await page
    .getByText('Lake view', { exact: true })
    .boundingBox();
  expect(caption?.x).toBe(above?.x);
  const bay = await page.getByAltText('Bay').boundingBox();
  const shore = await page.getByAltText('Shore').boundingBox();
  expect(bay?.width).toBe(shore?.width);
});

test('cancel placing a label or text before selecting the image again', async ({
  page,
}) => {
  await openSlide(page, photo);
  const image = page.getByAltText('Lake');
  await image.hover();
  await button(page, 'Add Label').click();
  await page.keyboard.press('Escape');
  await image.click();
  await button(page, 'Add Text').click();
  await page.getByText('Below', { exact: true }).click();
  await image.click({ position: { x: 30, y: 70 } });
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(page.locator('.cm-content').first()).not.toContainText(
    ':::image',
  );
});
test('a label on a linked picture opens independently by mouse and keyboard', async ({
  page,
}) => {
  await openSlide(
    page,
    '<a href="https://example.com/">' +
      photo +
      '</a>\n\n:::imageLabel{imageId="photo" x="120" y="100" title="Lake"}\nWater\n:::',
  );
  await button(page, 'Preview').click();
  await button(page, 'Keep reviewing').click();
  const preview = lessonPreview(page);
  const link = preview
    .getByRole('link')
    .filter({ has: page.getByAltText('Lake') });
  await expect(link).toBeVisible();
  await page
    .context()
    .route('https://example.com/**', (route) =>
      route.fulfill({ body: 'Lake' }),
    );
  const popped: Page[] = [];
  page.on('popup', (p) => popped.push(p));
  const label = preview.getByRole('button', { name: 'Show label content' });
  await label.click();
  await expect(preview.getByText('Water', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await label.press('Enter');
  await expect(preview.getByText('Water', { exact: true })).toBeVisible();
  expect(popped).toHaveLength(0);
  await page.keyboard.press('Escape');
  await Promise.all([page.waitForEvent('popup'), link.press('Enter')]);
  await Promise.all([
    page.waitForEvent('popup'),
    link.click({ position: { x: 30, y: 90 } }),
  ]);
});
