import type { Page } from '@playwright/test';
import { expect, test } from './support/test';

// The editor has a spec with the same pictures and places, so that a learner sees
// what the author saw. Keep the two lists alike.
const pictures = [
  '<img alt="plain" src="./Assets/Images/wide.svg" />',
  '<img alt="left" src="./Assets/Images/wide.svg" width="300" height="150" />',
  '<img alt="center" src="./Assets/Images/wide.svg" width="300" height="150" data-text-align="center" />',
  '<img alt="right" src="./Assets/Images/wide.svg" width="300" data-text-align="right" />',
  '<img alt="half" src="./Assets/Images/wide.svg" width="50%" />',
  '<img alt="half right" src="./Assets/Images/wide.svg" width="50%" data-text-align="right" />',
  '<img alt="huge" src="./Assets/Images/wide.svg" width="2000" height="1000" />',
  '<img alt="small" src="./Assets/Images/wide.svg" width="2000" data-content-width="small" />',
  '<img alt="full" src="./Assets/Images/wide.svg" width="300" height="150" data-content-width="none" data-text-align="center" />',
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
              // Ignore the sign of zero after rounding a subpixel offset.
              left: Math.round(box.left - left) || 0,
              width: Math.round(box.width),
              height: Math.round(box.height),
            },
          ];
        }),
    line.x,
  );
  return { column: line.width, shown: Object.fromEntries(shown) };
}

for (const width of [1440, 360]) {
  test(`pictures take the place and width of their author at ${width} pixels`, async ({
    page,
    context,
    openLesson,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await context.route('**/Assets/Images/wide.svg', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="gray"/></svg>',
      }),
    );
    await openLesson({
      labs: [],
      isSetUp: false,
      text: ['Before', ...pictures].join('\n\n'),
    });
    await expect(page.locator('img[alt="full"]')).toBeVisible();
    await expect(async () => {
      const { column, shown } = await measure(page);
      expect(shown).toMatchObject(places(column));
    }).toPass({ timeout: 5_000 });

    // No part of the page scrolls sideways.
    const scrolling = await page.evaluate(() =>
      Array.from(document.querySelectorAll('*'))
        .filter(
          (element) =>
            element.querySelector('img[alt="huge"]') &&
            element.scrollWidth > element.clientWidth + 1 &&
            element.clientWidth > 0,
        )
        .map((element) => `${element.tagName}.${element.className}`),
    );
    expect(scrolling).toEqual([]);
  });
}

for (const [name, size, width, height] of [
  ['small', 'width="400" height="200"', 400, 200],
  ['wide', 'width="1200" height="600"', 768, 384],
  ['tall', 'width="600" height="1800"', 192, 576],
  ['scalable', 'viewBox="0 0 2 1"', 768, 384],
] as const) {
  test(`a ${name} picture uses its own proportions in full screen`, async ({
    page,
    context,
    openLesson,
  }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await context.route('**/lake.svg', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" ${size}><rect width="100%" height="100%" fill="teal"/></svg>`,
      }),
    );
    const overlay =
      name === 'small'
        ? '\n\n:::imageText{title="Lake" imageId="photo" x="10" y="10"}\nLake view\n:::'
        : '';
    await openLesson({
      labs: [],
      isSetUp: false,
      text: `<img alt="Lake" id="photo" src="./lake.svg" width="180" height="90" />${overlay}`,
    });
    const picture = page.locator('img[alt="Lake"]').first();
    await expect(picture).toHaveCSS('width', '180px');
    await picture.press('Enter');
    const large = page
      .getByRole('dialog', { name: /Full screen image/ })
      .getByRole('img');
    await expect(large).toBeVisible();
    expect(await large.boundingBox()).toMatchObject({ width, height });
    await page.keyboard.press('Escape');
    await expect(picture).toBeFocused();
    await expect(picture).toHaveCSS('width', '180px');
    if (overlay)
      await expect(page.getByText('Lake view').first()).toBeVisible();
  });
}

test('a viewBox alone fills the column without overflowing it', async ({
  page,
  context,
  openLesson,
}) => {
  await context.route('**/view.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><rect width="2" height="1" fill="teal"/></svg>',
    }),
  );
  await openLesson({ labs: [], isSetUp: false, text: '![Lake](./view.svg)' });
  const image = page.locator('img[alt="Lake"]').first();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 920 });
    await expect(image).toBeVisible();
    const column = await image.evaluate((el) => el.closest('p')?.clientWidth);
    const rect = await image.boundingBox();
    expect(rect?.width).toBeCloseTo(column ?? NaN, 0);
    expect(rect?.height).toBeCloseTo((column ?? NaN) / 2, 0);
  }
});

test('a viewBox alone fills the column of a tab that opens later', async ({
  page,
  context,
  openLesson,
}) => {
  await context.route('**/view.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><rect width="2" height="1" fill="teal"/></svg>',
    }),
  );
  await openLesson({
    labs: [],
    isSetUp: false,
    text: '::::tabs\n:::tabContent{title="First"}\nWelcome\n:::\n:::tabContent{title="Second"}\n![Lake](./view.svg)\n:::\n::::',
  });
  await page.getByRole('tab', { name: 'Second' }).click();
  const image = page.locator('img[alt="Lake"]').first();
  await expect(image).toBeVisible();
  const column = await image.evaluate((el) => el.closest('p')?.clientWidth);
  const rect = await image.boundingBox();
  expect(rect?.width).toBeCloseTo(column ?? NaN, 0);
  expect(rect?.height).toBeCloseTo((column ?? NaN) / 2, 0);
});

test('a styled picture keeps its marker above the image and can still be enlarged', async ({
  page,
  context,
  openLesson,
}) => {
  await context.route('**/lake.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="teal"/></svg>',
    }),
  );
  await openLesson({
    labs: [],
    isSetUp: false,
    text: [
      '<img alt="Lake" id="photo" src="./lake.svg" width="400" height="300" style="opacity: 0.6; transform: scaleX(-1)" />',
      ':::imageLabel{title="Lake" imageId="photo" x="120" y="100"}\nWater\n:::',
      ':::imageText{imageId="photo" x="210" y="180"}\nCaption\n:::',
    ].join('\n\n'),
  });
  await page.getByText('Caption', { exact: true }).click({ timeout: 5000 });
  await page
    .getByRole('button', { name: 'Show label content' })
    .click({ timeout: 5000 });
  await expect(page.getByText('Water', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Hide label content' }).click();
  await page
    .locator('#image-labels-photo')
    .click({ position: { x: 20, y: 20 } });
  await expect(
    page.getByRole('dialog', { name: /Full screen image/ }),
  ).toBeVisible();
});
