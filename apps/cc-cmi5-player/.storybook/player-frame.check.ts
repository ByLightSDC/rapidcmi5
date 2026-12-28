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
  'saved-again',
  'test-mode',
  'team-exercise',
  'with-dock',
  'exit-page',
  'long-lesson',
];
const widths = [390, 768, 920, 1280];
const modes = ['light', 'dark'];

async function openStory(
  page: Page,
  story: string,
  width: number,
  mode = '',
  height = 800,
) {
  await page.setViewportSize({ width, height });
  // The browser reads the build from disk, so nothing has to serve it.
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      path: path.join(storybookDir, new URL(route.request().url()).pathname),
    }),
  );
  await page.goto(
    `${origin}/iframe.html?id=player-player-frame--${story}&viewMode=story&globals=playerMode:${mode || 'light'}`,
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
  test(`${story} has nothing on top of something else`, async ({ page }) => {
    for (const width of widths) {
      for (const mode of modes) {
        await openStory(page, story, width, mode);
        expect.soft(await misplaced(page), `${width} ${mode}`).toEqual([]);
        if (pictureDir) {
          await page.screenshot({
            path: path.join(pictureDir, `${story}-${width}-${mode}.png`),
          });
        }
      }
    }
  });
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
    const list = page.getByRole('navigation').getByRole('list');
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
    const nav = page.getByRole('navigation');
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

    await back.click();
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
