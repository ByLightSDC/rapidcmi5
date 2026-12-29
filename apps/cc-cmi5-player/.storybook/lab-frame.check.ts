import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

const storybookDir = path.resolve(
  workspaceRoot,
  process.env.STORYBOOK_DIR ?? 'dist/storybook/cc-cmi5-player',
);
const origin = 'http://storybook.test';

const frame = (page: Page) => page.getByRole('region', { name: / console$/ });
const button = (page: Page, name: string) => page.getByRole('button', { name });

async function openStory(page: Page, story: string, mode = 'light') {
  // The browser reads the build from disk, so nothing has to serve it.
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      path: path.join(storybookDir, new URL(route.request().url()).pathname),
    }),
  );
  await page.goto(
    `${origin}/iframe.html?id=player-lab-window--${story}&viewMode=story&globals=playerMode:${mode}`,
  );
  await expect(page.getByText('Find the delay')).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function boxOf(page: Page) {
  const box = await frame(page).boundingBox();
  if (!box) throw new Error('The lab window is not on screen.');
  return box;
}

/** The controls of the frame that are cut off, covered or outside of it. */
function misplaced(page: Page) {
  return frame(page).evaluate((root) => {
    const outer = root.getBoundingClientRect();
    return Array.from(root.querySelectorAll('button'))
      .filter((control) => !control.closest('[aria-label="Machines"]'))
      .filter((control) => {
        const box = control.getBoundingClientRect();
        const top = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        const inside =
          box.left >= outer.left - 0.5 &&
          box.right <= outer.right + 0.5 &&
          box.top >= outer.top - 0.5 &&
          box.bottom <= outer.bottom + 0.5;
        return !inside || top === null || !control.contains(top);
      })
      .map(
        (control) => control.getAttribute('aria-label') ?? control.innerText,
      );
  });
}

for (const mode of ['light', 'dark']) {
  for (const [story, width, height] of [
    ['docked', 1280, 800],
    ['docked', 920, 700],
    ['many-machines', 1280, 800],
    ['floating', 1280, 800],
    ['floating', 1280, 360],
    ['narrow', 320, 568],
    ['narrow', 390, 844],
    ['narrow', 768, 1024],
    ['narrow', 844, 390],
    ['narrow-disconnected', 320, 568],
    ['own-tab', 390, 844],
    ['trying-again', 1280, 420],
  ] as const) {
    test(`${story} at ${width} by ${height}, ${mode}, shows every control whole`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openStory(page, story, mode);
      expect(await misplaced(page)).toEqual([]);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(sideways).toBeLessThanOrEqual(0);
    });
  }
}

for (const [story, width, height] of [
  ['narrow', 320, 568],
  ['floating', 1024, 768],
  // In a low window the bars are lower, but not what a finger has to hit.
  ['floating', 1024, 500],
] as const) {
  test.describe(`with a touch screen, ${story} at ${width} by ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test('every control is large enough and fits', async ({ page }) => {
      await openStory(page, story);
      await button(page, 'Console options').click();
      for (const control of await frame(page).getByRole('button').all()) {
        const box = await control.boundingBox();
        const name =
          (await control.getAttribute('aria-label')) ??
          (await control.innerText());
        expect(box?.width, `${name}, width`).toBeGreaterThanOrEqual(44);
        expect(box?.height, `${name}, height`).toBeGreaterThanOrEqual(44);
      }
      await page.keyboard.press('Escape');
      expect(await misplaced(page)).toEqual([]);
    });
  });
}

test.describe('a floating window', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openStory(page, 'floating');
  });

  test('moves with the header and stays inside the browser window', async ({
    page,
  }) => {
    const before = await boxOf(page);
    await page.mouse.move(before.x + 120, before.y + 26);
    await page.mouse.down();
    await page.mouse.move(before.x + 20, before.y + 66, { steps: 4 });
    expect(await boxOf(page)).toEqual({
      ...before,
      x: before.x - 100,
      y: before.y + 40,
    });
    await page.mouse.move(-400, 2000, { steps: 4 });
    await page.mouse.up();
    const after = await boxOf(page);
    expect(after.x).toBe(8);
    expect(after.y + after.height).toBe(792);
    // The drag has ended, so the pointer moves nothing any more.
    await page.mouse.move(600, 300);
    expect(await boxOf(page)).toEqual(after);
  });

  test('changes its size with the corner, down to the smallest one', async ({
    page,
  }) => {
    const before = await boxOf(page);
    const x = before.x + before.width - 16;
    const y = before.y + before.height - 16;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y - 50, { steps: 4 });
    expect(await boxOf(page)).toEqual({
      ...before,
      width: before.width - 60,
      height: before.height - 50,
    });
    await page.mouse.move(before.x, before.y, { steps: 4 });
    await page.mouse.up();
    expect(await boxOf(page)).toEqual({ ...before, width: 372, height: 340 });
    expect(await misplaced(page)).toEqual([]);
  });

  test('follows the first finger while a second one is down', async ({
    page,
  }) => {
    const before = await boxOf(page);
    const header = page.getByRole('heading', { level: 2 });
    await page.mouse.move(before.x + 120, before.y + 26);
    await page.mouse.down();
    await page.mouse.move(before.x + 100, before.y + 26);
    const second = { pointerId: 9, button: 0, buttons: 1, bubbles: true };
    await header.dispatchEvent('pointerdown', second);
    await page.mouse.move(before.x + 90, before.y + 26);
    expect(await boxOf(page)).toEqual({ ...before, x: before.x - 30 });
    await header.dispatchEvent('lostpointercapture', second);
    await page.mouse.move(before.x + 80, before.y + 26);
    expect(await boxOf(page)).toEqual({ ...before, x: before.x - 40 });
    await page.mouse.up();
    await page.mouse.move(before.x + 20, before.y + 26);
    expect(await boxOf(page)).toEqual({ ...before, x: before.x - 40 });

    // The next drag starts anew.
    await page.mouse.down();
    await page.mouse.move(before.x + 30, before.y + 26);
    await page.mouse.up();
    expect(await boxOf(page)).toEqual({ ...before, x: before.x - 30 });
  });

  test('ends a drag that the page getting narrow cuts off', async ({
    page,
  }) => {
    const before = await boxOf(page);
    await page.mouse.move(before.x + 120, before.y + 26);
    await page.mouse.down();
    await page.mouse.move(before.x + 100, before.y + 26);
    const moved = { ...before, x: before.x - 20 };
    expect(await boxOf(page)).toEqual(moved);
    // Neither another finger nor a move without the button is part of the drag.
    const header = page.getByRole('heading', { level: 2 });
    for (const other of [{ pointerId: 9, buttons: 1 }, { pointerId: 1 }]) {
      await header.dispatchEvent('pointermove', { ...other, bubbles: true });
      expect(await boxOf(page)).toEqual(moved);
    }
    await page.setViewportSize({ width: 800, height: 800 });
    await expect(button(page, 'Back to the lesson')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(() => boxOf(page)).toEqual(moved);
    await page.mouse.move(before.x + 60, before.y + 40);
    await page.mouse.up();
    await page.mouse.move(before.x + 140, before.y + 30);
    expect(await boxOf(page)).toEqual(moved);
  });

  test('gives its size to the keyboard before the machine takes Tab', async ({
    page,
  }) => {
    const before = await boxOf(page);
    await button(page, 'Web service').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowLeft');
    expect(await boxOf(page)).toEqual({ ...before, width: before.width - 12 });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('application')).toBeFocused();
  });

  test('does not move when a drag begins on a button', async ({ page }) => {
    const before = await boxOf(page);
    await button(page, 'Expand console').hover();
    await page.mouse.down();
    await page.mouse.move(300, 300, { steps: 4 });
    await page.mouse.up();
    expect(await boxOf(page)).toEqual(before);
  });

  test('comes back inside when the browser window shrinks', async ({
    page,
  }) => {
    // Only a window that was moved has a place of its own to come back to.
    await button(page, 'Move console with arrow keys').press('ArrowDown');
    const before = await boxOf(page);
    await page.setViewportSize({ width: 940, height: 500 });
    await expect
      .poll(async () => {
        const box = await boxOf(page);
        return [box.x + box.width, box.y + box.height];
      })
      .toEqual([932, 492]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(() => boxOf(page)).toEqual(before);
  });

  test('keeps the whole list of options reachable when it is small', async ({
    page,
  }) => {
    await button(page, 'Resize console with arrow keys').focus();
    for (let press = 0; press < 8; press += 1) {
      await page.keyboard.press('Shift+ArrowUp');
    }
    expect((await boxOf(page)).height).toBe(340);
    await button(page, 'Console options').press('Enter');
    const last = button(page, 'Show on-screen keyboard');
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 1 });
  });
});

test('closes one machine with a double click', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStory(page, 'docked');
  await button(page, 'Close Workstation 01').dblclick();
  await expect(frame(page)).toHaveAccessibleName('Web service console');
});

test('keeps a window inside that began without a machine', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStory(page, 'empty');
  await page.setViewportSize({ width: 960, height: 480 });
  await button(page, 'Open console').click();
  await page.setViewportSize({ width: 940, height: 400 });
  await expect.poll(() => misplaced(page)).toEqual([]);
});

test('gives the tasks a view of their own in a very low window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 180 });
  await openStory(page, 'many-machines');
  // By its attribute, because a hidden element has no role to be found by.
  const display = page.locator('[role="application"]');
  const tasks = page.getByRole('region', { name: 'Autograders' });
  await button(page, 'Autograders').press('Enter');
  expect((await tasks.boundingBox())?.height).toBeGreaterThan(40);
  await tasks.press('Tab');
  await expect(display).not.toBeFocused();
  await button(page, 'Autograders').press('Enter');
  await display.focus();
  await expect(display).toBeFocused();

  // A caller that asks for the console gets it, although the tasks hide it.
  await button(page, 'Autograders').press('Enter');
  await expect(tasks).toBeVisible();
  await page
    .getByRole('button', { name: 'Open console', includeHidden: true })
    .evaluate((control: HTMLElement) => control.click());
  await expect(display).toBeFocused();
  await expect(tasks).toBeHidden();
});

test('keeps the machine in use on screen when the window gets very low', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openStory(page, 'docked');
  const display = page.getByRole('application');
  await button(page, 'Autograders').click();
  await display.focus();
  await page.setViewportSize({ width: 320, height: 180 });
  await expect(button(page, 'Back to the lesson')).toBeVisible();
  await page.keyboard.press('a');
  await expect(display).toHaveText('Last key: a');
  const seen = await display.evaluate((element) => {
    const { x, y } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(x + 60, y + 20));
  });
  expect(seen).toBe(true);
});

test('works by keyboard alone, into the machine and out of it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStory(page, 'docked');
  const display = page.getByRole('application');
  await button(page, 'Autograders').focus();
  for (const name of [
    'Float console',
    'Expand console',
    'Console options',
    'Close Workstation 01',
    'Workstation 01',
    'Web service',
  ]) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(display).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(display).toHaveText('Last key: Escape');
  await page.keyboard.press('Tab');
  await expect(display).toHaveText('Last key: Tab');
  await page.keyboard.press('Control+Alt+Shift');
  await expect(button(page, 'Console options')).toBeFocused();
});

test('leads the focus through a lost connection', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStory(page, 'docked');
  const display = page.getByRole('application');
  await display.focus();
  // A click by script leaves the focus where it is, as a real loss does.
  await button(page, 'Lose the connection').evaluate((control) =>
    control.dispatchEvent(new MouseEvent('click', { bubbles: true })),
  );
  await expect(
    page.getByRole('group', { name: 'Console disconnected' }),
  ).toBeFocused();
  await expect(display).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Reconnect')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(display).toBeFocused();
});

test('keeps the focus on the control that expands the console', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStory(page, 'docked');
  await button(page, 'Expand console').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Restore console')).toBeFocused();
});
