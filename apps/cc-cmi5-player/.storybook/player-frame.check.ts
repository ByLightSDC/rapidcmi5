import path from 'node:path';
import { expect, Locator, Page, test } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

const storybookDir = path.resolve(
  workspaceRoot,
  process.env.STORYBOOK_DIR ?? 'dist/storybook/cc-cmi5-player',
);
const origin = 'http://storybook.test';
// Set a folder here to keep a picture of each story.
const pictureDir = process.env.PICTURE_DIR;

const stories = [
  'in-progress',
  'passed-slide',
  'locked-slides',
  'not-saved',
  'not-saved-longest',
  'saving',
  'saved-again',
  'test-mode',
  'team-exercise',
  'with-dock',
  'exit-page',
  'long-lesson',
];
const widths = [320, 390, 768, 919, 920, 1280];
const modes = ['light', 'dark'];

async function openStory(
  page: Page,
  story: string,
  width: number,
  mode = '',
  height = 800,
  args = '',
) {
  await page.setViewportSize({ width, height });
  // The browser reads the build from disk, so nothing has to serve it.
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      path: path.join(storybookDir, new URL(route.request().url()).pathname),
    }),
  );
  await page.goto(
    `${origin}/iframe.html?id=player-player-frame--${story}&viewMode=story&globals=playerMode:${mode || 'light'}&args=${args}`,
  );
  await expect(page.getByRole('banner')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The visible buttons and texts that lie over each other or leave the window. */
function misplaced(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const nameOf = (element: Element) =>
      element.getAttribute('aria-label') ?? element.textContent?.slice(0, 40);
    const bars = [
      document.querySelector('header'),
      document.querySelector('[role="status"]')?.parentElement?.parentElement,
    ];
    for (const bar of bars) {
      if (!bar) {
        found.push('a bar is missing');
        continue;
      }
      const parts = Array.from(
        bar.querySelectorAll('button, p, [role="status"], svg'),
      )
        .filter((part) => !part.parentElement?.closest('button'))
        .map((part) => ({ part, box: part.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.height > 0);
      const edge = bar.getBoundingClientRect();
      parts.forEach(({ part, box }, index) => {
        if (
          box.left < edge.left ||
          box.right > edge.right + 0.5 ||
          box.top < edge.top ||
          box.bottom > edge.bottom + 0.5
        ) {
          found.push(`${nameOf(part)} leaves its bar`);
        }
        for (const other of parts.slice(index + 1)) {
          if (
            box.left < other.box.right - 0.5 &&
            other.box.left < box.right - 0.5 &&
            box.top < other.box.bottom - 0.5 &&
            other.box.top < box.bottom - 0.5
          ) {
            found.push(`${nameOf(part)} lies over ${nameOf(other.part)}`);
          }
        }
      });
    }
    if (document.documentElement.scrollWidth > window.innerWidth) {
      found.push('the page scrolls sideways');
    }
    const slide = document.querySelector(
      '[data-testid="player-slide-content"]',
    );
    if (!slide || slide.scrollWidth > slide.clientWidth) {
      found.push('the slide scrolls sideways');
    }
    return found;
  });
}

const isInside = (inner: Locator, outer: Locator) =>
  Promise.all([inner.boundingBox(), outer.boundingBox()]).then(
    ([a, b]) =>
      a !== null &&
      b !== null &&
      a.y >= b.y - 0.5 &&
      a.y + a.height <= b.y + b.height + 0.5,
  );

for (const story of stories) {
  for (const width of widths) {
    test(`${story} has nothing on top of something else at ${width}`, async ({
      page,
    }) => {
      for (const mode of modes) {
        await openStory(page, story, width, mode);
        expect.soft(await misplaced(page), mode).toEqual([]);
        if (pictureDir) {
          await page.screenshot({
            path: path.join(pictureDir, `${story}-${width}-${mode}.png`),
          });
        }
      }
    });
  }
}

test('the slide shows no ring when the player moves focus to it', async ({
  page,
}) => {
  await openStory(page, 'in-progress', 1280);
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to main content' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  const slide = page.getByRole('main');
  await expect(slide).toBeFocused();
  await expect(slide).toHaveCSS('outline-style', 'none');
  // The next stop is a control of the slide, and that one has a ring.
  await page.keyboard.press('Tab');
  const answer = page.getByRole('button', { name: 'Check answer' });
  await expect(answer).toBeFocused();
  await expect(answer).toHaveCSS('outline-style', 'solid');
});

for (const width of [768, 1280]) {
  test(`the current slide is in view in a long list at ${width}`, async ({
    page,
  }) => {
    await openStory(page, 'long-lesson', width);
    if (width < 920) {
      await page.getByRole('button', { name: 'Course navigation' }).click();
    }
    const list = page
      .getByRole('navigation', { name: 'Slides' })
      .getByRole('list');
    await expect(list).toBeVisible();
    const current = page.locator('nav [aria-current="page"]');
    await expect.poll(() => isInside(current, list.locator('..'))).toBe(true);
    if (pictureDir) {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: path.join(pictureDir, `long-lesson-list-${width}.png`),
      });
    }
  });
}

// A window of 1280 x 1024 at 400 % zoom, and a low window that keeps the list beside the slide.
const lowWindows = [
  { story: 'in-progress', width: 320, height: 256 },
  { story: 'long-lesson', width: 920, height: 250 },
];

for (const { story, width, height } of lowWindows) {
  test(`two rows of the list and Exit can be reached at ${width} x ${height}`, async ({
    page,
  }) => {
    await openStory(page, story, width, '', height);
    if (width < 920) {
      await page.getByRole('button', { name: 'Course navigation' }).click();
    }
    const nav = page.getByRole('navigation', { name: 'Slides' });
    const list = nav.getByRole('list').locator('..');
    // A row is at least 46 px high.
    await expect
      .poll(async () => (await list.boundingBox())?.height)
      .toBeGreaterThanOrEqual(2 * 46);
    await list.evaluate((element) =>
      element.scrollIntoView({ block: 'nearest' }),
    );
    await expect.poll(() => isInside(list, nav)).toBe(true);
    if (pictureDir) {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: path.join(pictureDir, `low-window-list-${width}x${height}.png`),
      });
    }
    const exit = nav.getByRole('button', { name: 'Exit' });
    await exit.scrollIntoViewIfNeeded();
    await expect(exit).toBeInViewport({ ratio: 1 });
    await exit.click();
    await expect(
      page.getByRole('heading', { name: 'You have reached the end' }),
    ).toBeVisible();
  });
}

test('the list of a phone works with the keyboard alone', async ({ page }) => {
  await openStory(page, 'locked-slides', 390);
  const toggle = page.getByRole('button', { name: 'Course navigation' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Course navigation' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(toggle).toBeFocused();

  await page.keyboard.press('Enter');
  const locked = dialog.getByRole('button', { name: /^Summary, locked/ });
  await locked.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  if (pictureDir) {
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(pictureDir, 'locked-slides-list-390.png'),
    });
  }

  await dialog.getByRole('button', { name: 'Welcome, passed' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
});

for (const width of [390, 1280]) {
  test(`Tab stays off a covered lesson at ${width}`, async ({ page }) => {
    await openStory(page, 'covered-by-console', width);
    const back = page.getByRole('button', { name: 'Back to the lesson' });
    // The console has one control, so each press reaches it or leaves the page.
    const reached = new Set<string>();
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      reached.add(
        await page.evaluate(() => {
          const active = document.activeElement;
          return active === document.body
            ? 'the page'
            : `${active?.textContent || active?.outerHTML}`;
        }),
      );
    }
    expect([...reached].sort()).toEqual(['Back to the lesson', 'the page']);

    // The console gives the focus back before React draws the lesson again.
    await back.click();
    await expect(page.getByRole('main')).toBeFocused();
    await page.getByRole('link', { name: 'Skip to main content' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
  });
}

test('the arrow keys change the width of the lab', async ({ page }) => {
  await openStory(page, 'with-dock', 1280);
  const lab = page.getByRole('region', { name: 'Lab' });
  const widthOf = async () => (await lab.boundingBox())?.width ?? 0;
  const before = await widthOf();
  await page.getByRole('separator', { name: 'Resize Lab' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(widthOf).toBeGreaterThan(before);
});

// The longest texts that the player has, on the phones they have to fit.
for (const width of [320, 390]) {
  test(`a warning is shown in full at ${width}`, async ({ page }) => {
    await openStory(page, 'saving', width);
    const status = page.getByRole('status');
    const bar = status.locator('xpath=../..');
    const heightOf = async () => (await bar.boundingBox())?.height;
    // A short text takes the room of the count, and the slide keeps its height.
    await expect(status).toHaveText('Saving');
    await expect(page.getByText('2 of 6 · Complete')).toBeHidden();
    expect(await heightOf()).toBe(66);

    for (const story of ['not-saved', 'not-saved-longest']) {
      await openStory(page, story, width);
      await expect(page.getByText(/^\d of 6/)).toBeVisible();
      expect(
        await status.evaluate((text) => {
          const range = document.createRange();
          range.selectNodeContents(text);
          const { left, right, top, bottom } = range.getBoundingClientRect();
          // Nothing around the text may cut it.
          for (let box = text.parentElement; box; box = box.parentElement) {
            const edge = box.getBoundingClientRect();
            const cuts = getComputedStyle(box).overflow !== 'visible';
            if (
              cuts &&
              (left < edge.left ||
                right > edge.right ||
                top < edge.top ||
                bottom > edge.bottom)
            ) {
              return 'cut';
            }
          }
          return bottom <= window.innerHeight && right <= window.innerWidth
            ? 'whole'
            : 'cut';
        }),
        story,
      ).toBe('whole');
      expect(await heightOf(), story).toBeGreaterThan(66);
    }
  });
}

/** Scrolls until the end of the slide is this far below the lower edge of the window. */
const scrollEndTo = (page: Page, below: number) =>
  page.getByTestId('player-slide-content').evaluate((slide, distance) => {
    const end = slide.querySelector('[data-testid="slide-end"]');
    if (!end) throw new Error('The slide has no end.');
    const offset =
      end.getBoundingClientRect().top -
      slide.getBoundingClientRect().top +
      slide.scrollTop;
    // Without the frame the slide begins at the top of the window and fills it.
    const target = Math.round(offset - window.innerHeight - distance);
    slide.scrollTop = target;
    return { target, reached: slide.scrollTop };
  }, below);

// The widths cover the tall and the low header, with and without a lab.
const slides = [
  { story: 'in-progress', width: 320 },
  { story: 'in-progress', width: 390 },
  { story: 'in-progress', width: 919 },
  { story: 'in-progress', width: 920 },
  { story: 'with-dock', width: 920 },
  { story: 'in-progress', width: 1280 },
  { story: 'with-dock', width: 1280 },
];

for (const { story, width } of slides) {
  test(`the end of a slide counts as without the frame: ${story} at ${width}`, async ({
    page,
  }) => {
    await openStory(page, story, width, '', 720, 'paragraphs:40');
    const end = page.getByTestId('slide-end');
    await expect(end).toHaveAttribute('data-in-view', 'false');
    const before = await scrollEndTo(page, 5);
    expect(before.reached).toBe(before.target);
    // The browser tells about the end within a few frames.
    await page.waitForTimeout(300);
    await expect(end).toHaveAttribute('data-in-view', 'false');
    const after = await scrollEndTo(page, -5);
    expect(after.reached).toBe(after.target);
    await expect(end).toHaveAttribute('data-in-view', 'true');
  });
}

// A bar or a notice that takes more height must not let the slide count earlier.
for (const { story, width } of [
  { story: 'not-saved', width: 320 },
  { story: 'not-saved-longest', width: 320 },
  { story: 'not-saved', width: 390 },
  { story: 'not-saved-longest', width: 390 },
  { story: 'long-lesson', width: 1280 },
]) {
  test(`a message leaves the end of a slide where it counts: ${story} at ${width}`, async ({
    page,
  }) => {
    await openStory(page, story, width, '', 720, 'paragraphs:40');
    const end = page.getByTestId('slide-end');
    // The height of the header and of a bar with one row.
    const usual = 131;
    const slide = await page.getByTestId('player-slide-content').boundingBox();
    const lost = 720 - (slide?.height ?? 720);
    expect(lost).toBeGreaterThan(usual);
    await scrollEndTo(page, usual - lost + 5);
    await page.waitForTimeout(300);
    await expect(end).toHaveAttribute('data-in-view', 'false');
    await scrollEndTo(page, usual - lost - 5);
    await expect(end).toHaveAttribute('data-in-view', 'true');
  });
}

test('a slide that fits the window counts without a scroll', async ({
  page,
}) => {
  await openStory(page, 'in-progress', 1280, '', 720, 'paragraphs:7');
  const slide = page.getByTestId('player-slide-content');
  const [content, height] = await slide.evaluate((element) => [
    element.scrollHeight,
    element.clientHeight,
  ]);
  expect(content).toBeGreaterThan(height);
  expect(content).toBeLessThanOrEqual(720);
  await expect(page.getByTestId('slide-end')).toHaveAttribute(
    'data-in-view',
    'true',
  );
});

/** Opens a story in a page of an LMS on another origin that shows it 1400 px high. */
async function openInTallLmsFrame(
  page: Page,
  args: string,
  story = 'in-progress',
  width = 1280,
) {
  await openStory(page, story, width, '', 720, args);
  const address = page.url();
  await page.route('http://lms.test/', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<body style="margin: 0"><iframe style="display: block; border: 0; width: 100%; height: 1400px"></iframe>`,
    }),
  );
  await page.goto('http://lms.test/');
  await page
    .locator('iframe')
    .evaluate((frame, url) => frame.setAttribute('src', url), address);
  const lesson = page.frameLocator('iframe');
  await expect(lesson.getByRole('banner')).toBeVisible();
  return lesson;
}

// The first slide is longer than the frame of the LMS, the second one fits it.
for (const paragraphs of [40, 20]) {
  test(`the end of a slide has to be seen in a tall LMS frame: ${paragraphs} paragraphs`, async ({
    page,
  }) => {
    const lesson = await openInTallLmsFrame(page, `paragraphs:${paragraphs}`);
    const end = lesson.getByTestId('slide-end');
    await lesson
      .getByTestId('player-slide-content')
      .evaluate((slide) => slide.scrollTo(0, slide.scrollHeight));
    await page.waitForTimeout(500);
    await expect(end).toHaveAttribute('data-in-view', 'false');

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(end).toHaveAttribute('data-in-view', 'true');
  });
}

for (const width of [320, 390, 1280]) {
  test(`the save status is in view in a tall LMS frame at ${width}`, async ({
    page,
  }) => {
    const lesson = await openInTallLmsFrame(
      page,
      'paragraphs:40',
      'not-saved-longest',
      width,
    );
    const text = lesson.getByText(/^Your earlier lesson progress is not/);
    const status = lesson.getByRole('status');
    await expect(text).toHaveCount(2);
    await expect(text.first()).toBeInViewport({ ratio: 1 });
    await expect(status).toHaveCount(1);
    await expect(status).not.toBeInViewport();
    if (pictureDir) {
      await page.screenshot({
        path: path.join(pictureDir, `tall-frame-top-${width}.png`),
      });
    }

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(status).toBeInViewport({ ratio: 1 });
    await expect(text).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(text.first()).toBeInViewport({ ratio: 1 });
  });
}

for (const width of [320, 390, 1280]) {
  test(`the notice of a test is in view in a tall LMS frame at ${width}`, async ({
    page,
  }) => {
    const lesson = await openInTallLmsFrame(
      page,
      'paragraphs:40',
      'test-mode',
      width,
    );
    const notice = lesson.getByRole('note');
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(lesson.getByText(/^This is a test/)).toHaveCount(1);
    await expect(lesson.getByRole('status')).toHaveCount(1);
    if (pictureDir) {
      await page.screenshot({
        path: path.join(pictureDir, `test-mode-tall-${width}.png`),
      });
    }
  });
}

test('a short slide after Next has to be seen in a tall LMS frame', async ({
  page,
}) => {
  const lesson = await openInTallLmsFrame(page, 'paragraphs:2');
  const end = lesson.getByTestId('slide-end');
  await expect(end).toHaveAttribute('data-in-view', 'true');
  // The learner scrolls the page of the LMS down to the slide controls.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await lesson.getByRole('button', { name: 'Next slide' }).click();
  await expect(lesson.getByRole('heading', { level: 1 })).toHaveText(
    'Check your understanding',
  );
  await page.waitForTimeout(500);
  await expect(end).toHaveAttribute('data-in-view', 'false');

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(end).toHaveAttribute('data-in-view', 'true');
});

test('Tab goes from the slide over its controls to the lab', async ({
  page,
}) => {
  await openStory(page, 'with-dock', 1280);
  await page.getByRole('button', { name: 'Check answer' }).focus();
  const stops: (string | null)[] = [];
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press('Tab');
    stops.push(
      await page.evaluate(
        () =>
          document.activeElement?.getAttribute('aria-label') ??
          document.activeElement?.textContent ??
          null,
      ),
    );
  }
  expect(stops).toEqual(['Previous slide', 'Resize Lab', 'Connect']);
});

for (const width of [320, 390, 920, 1280]) {
  test(`the outline stays over the slide at ${width}`, async ({ page }) => {
    await openStory(page, 'with-dock', width, '', 720, 'paragraphs:40');
    const outline = page.getByRole('button', {
      name: 'Open Table of Contents',
    });
    const slide = page.getByTestId('player-slide-content');
    const before = await outline.boundingBox();
    const area = await slide.boundingBox();
    if (!before || !area) throw new Error('The outline is not on the page.');
    expect(before.y).toBeGreaterThanOrEqual(area.y);
    expect(before.x + before.width).toBeLessThanOrEqual(area.x + area.width);
    await slide.evaluate((element) => {
      element.scrollTop = 200;
    });
    expect(await outline.boundingBox()).toEqual(before);
    // The layer of the outline lets the wheel and the pointer through to the slide.
    await page.mouse.move(area.x + 60, area.y + 200);
    await page.mouse.wheel(0, 100);
    await expect
      .poll(() => slide.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(200);
  });
}
