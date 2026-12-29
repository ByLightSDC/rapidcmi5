import { expect, Page, test } from './support/test';
import { imageFolder, openProject } from './support/project';
import { richText, openCourse, writeFiles } from './support/slides';

// The player has a spec with the same pictures and places, so that a learner sees
// what the author saw. Keep the two lists alike.
const pictures = [
  '<img alt="plain" src="./Assets/Images/wide.png" />',
  '<img alt="left" src="./Assets/Images/wide.png" width="300" height="150" />',
  '<img alt="center" src="./Assets/Images/wide.png" width="300" height="150" data-text-align="center" />',
  '<img alt="right" src="./Assets/Images/wide.png" width="300" data-text-align="right" />',
  '<img alt="half" src="./Assets/Images/wide.png" width="50%" />',
  '<img alt="half right" src="./Assets/Images/wide.png" width="50%" data-text-align="right" />',
  '<img alt="huge" src="./Assets/Images/wide.png" width="2000" height="1000" />',
  '<img alt="small" src="./Assets/Images/wide.png" width="2000" data-content-width="small" />',
  '<img alt="full" src="./Assets/Images/wide.png" width="300" height="150" data-content-width="none" data-text-align="center" />',
];

/** Gives the places in a text column of this width. A picture is twice as wide as high. */
function places(column: number) {
  const at = (width: number, side: 'left' | 'center' | 'right' = 'left') => {
    const shown = Math.min(width, column);
    const share = { left: 0, center: 0.5, right: 1 }[side];
    return {
      left: Math.round((column - shown) * share),
      width: Math.round(shown),
      height: Math.round(shown / 2),
    };
  };
  return {
    plain: at(600),
    left: at(300),
    center: at(300, 'center'),
    right: at(300, 'right'),
    half: at(column / 2),
    'half right': at(column / 2, 'right'),
    huge: at(2000),
    small: at(column * 0.55),
    full: at(300, 'center'),
  };
}

async function measure(page: Page) {
  const line = await page
    .locator('p')
    .filter({ hasText: /^Before$/ })
    .first()
    .boundingBox();
  if (!line) throw new Error('The text is not shown.');
  const shown = await page.locator('img[alt]').evaluateAll(
    (images, left) =>
      images
        .filter((image) => image.getAttribute('src'))
        .map((image) => {
          const box = image.getBoundingClientRect();
          return [
            image.getAttribute('alt'),
            {
              left: Math.round(box.left - left),
              width: Math.round(box.width),
              height: Math.round(box.height),
            },
          ];
        }),
    line.x,
  );
  return { column: line.width, shown: Object.fromEntries(shown) };
}

/** Puts a picture of 600 by 300 pixels in the images of the first lesson. */
async function writePicture(page: Page) {
  await page.evaluate(
    async (path) => {
      const picture = new OffscreenCanvas(600, 300);
      picture.getContext('2d')?.fillRect(0, 0, 600, 300);
      let folder = await navigator.storage.getDirectory();
      for (const name of path.split('/')) {
        folder = await folder.getDirectoryHandle(name, { create: true });
      }
      const file = await folder.getFileHandle('wide.png', { create: true });
      const writer = await file.createWritable();
      await writer.write(await picture.convertToBlob({ type: 'image/png' }));
      await writer.close();
    },
    `local-project/${imageFolder.replace(/\/$/, '')}`,
  );
}

for (const width of [1440, 360]) {
  test(`pictures keep their place and width in the preview at ${width} pixels`, async ({
    page,
  }) => {
    await openCourse(page, ['Before']);
    await writePicture(page);
    await writeFiles(page, {
      'first/introduction/slide-1.md': ['Before', ...pictures].join('\n\n'),
    });
    await openProject(page);
    await expect(richText(page).locator('img[alt="full"]')).toBeVisible();
    await page.setViewportSize({ width, height: 900 });
    await expect(async () => {
      const { column, shown } = await measure(page);
      expect(shown).toMatchObject(places(column));
    }).toPass({ timeout: 5_000 });
  });
}
