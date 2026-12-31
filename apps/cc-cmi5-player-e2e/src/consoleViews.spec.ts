import type { Locator, Page } from '@playwright/test';
import type { Consoles } from './support/consoles';
import {
  consoleButton,
  consoleWindow,
  expectConnected,
  openConsole,
  picture,
  press,
} from './support/consoleWindow';
import { machine } from './support/labs';
import { expect, test } from './support/test';

const pressedA = [
  [97, true],
  [97, false],
];

const narrow = { width: 800, height: 900 };
const wide = { width: 1440, height: 1000 };

async function boxOf(place: Locator) {
  const box = await place.boundingBox();
  if (!box) throw new Error('It is not on the page.');
  return box;
}

/** Clicks a quarter into the picture and types there. Both have to arrive once. */
async function expectInput(
  window: Locator,
  consoles: Consoles,
  index = 0,
  canResize = false,
) {
  const connection = consoles.connections[index];
  const drawing = picture(window).locator('> div');
  const keys = connection.keys.length;
  const clicks = connection.clicks.length;
  await expect(async () => {
    // The picture follows the window a moment later.
    const area = await boxOf(picture(window));
    const { width, height } = await boxOf(drawing);
    expect(width).toBeLessThanOrEqual(area.width + 1);
    expect(height).toBeLessThanOrEqual(area.height + 1);
    // A fixed picture leaves room on two sides, one that can resize on none.
    const room = [area.width - width, area.height - height];
    expect(
      canResize ? Math.max(...room) : Math.min(...room),
    ).toBeLessThanOrEqual(2);
    if (!canResize) return;
    // The machine takes the new size a moment after the picture is scaled to it.
    expect(Math.abs(connection.size.width - area.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(connection.size.height - area.height)).toBeLessThanOrEqual(
      1,
    );
  }).toPass();
  const { x, y, width, height } = await boxOf(drawing);
  await window.page().mouse.click(x + width / 4, y + height / 4);
  await window.page().keyboard.press('a');
  await expect.poll(() => connection.keys.slice(keys)).toEqual(pressedA);
  expect(connection.clicks).toHaveLength(clicks + 1);
  const [left, top] = connection.clicks[clicks];
  expect(Math.abs(left - connection.size.width / 4)).toBeLessThanOrEqual(3);
  expect(Math.abs(top - connection.size.height / 4)).toBeLessThanOrEqual(3);
}

for (const { kind, canResize, protocol } of [
  { kind: 'a fixed picture', protocol: 'RDP', canResize: false },
  { kind: 'a picture that can resize', protocol: 'RDP', canResize: true },
  {
    kind: 'a terminal without a resize setting',
    protocol: 'SSH',
    canResize: false,
  },
] as const) {
  const fits = canResize || protocol === 'SSH';
  test(`every view keeps the connection of ${kind}`, async ({
    page,
    lms,
    labs,
    consoles,
    openLesson,
  }) => {
    await page.clock.install();
    labs.list[0].machines = [machine('Workstation', { protocol, canResize })];
    await openLesson();
    const window = await openConsole(page, 'Workstation');
    await expect.poll(() => lms.labEvents).toHaveLength(1);
    await expect
      .poll(() => lms.requests)
      .toContainEqual(expect.stringMatching(/^POST .*Progress$/));
    const before = lms.requests.length;
    await picture(window).evaluate((display) => {
      display.dataset.first = 'yes';
    });
    await expectInput(window, consoles, 0, fits);

    for (const change of [
      'Float console',
      'Expand console',
      'Restore console',
      'Dock console',
      'Expand console',
      'Restore console',
    ]) {
      await press(window, change);
      await expectInput(window, consoles, 0, fits);
    }
    await press(window, 'Console options');
    await press(window, 'Full screen');
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement !== null))
      .toBe(true);
    await expectInput(window, consoles, 0, fits);
    // The browser ends full screen by itself, as it does for Escape.
    await page.evaluate(() => document.exitFullscreen());
    await expect(
      window.getByRole('button', { name: 'Float console' }),
    ).toBeVisible();
    await expectInput(window, consoles, 0, fits);

    await expect(picture(window)).toHaveAttribute('data-first', 'yes');
    expect(consoles.connections).toHaveLength(1);
    expect(consoles.logins).toHaveLength(1);

    // Only the next opening reaches the LMS, also after the player's timers ran.
    await page.clock.runFor(10_000);
    await press(window, 'Close Workstation');
    await openConsole(page, 'Workstation');
    await expect.poll(() => lms.labEvents).toHaveLength(2);
    expect(lms.requests.slice(before)).toEqual(['POST /lrs/statements ']);
  });
}

test('the outline and the pictures of a slide keep their place beside a docked console', async ({
  page,
  openLesson,
}) => {
  const roomForBoth = { ...wide, width: 1800 };
  await page.setViewportSize(roomForBoth);
  const drawing =
    "<svg xmlns='http://www.w3.org/2000/svg' width='200' height='100'><rect width='200' height='100' fill='teal'/></svg>";
  await openLesson({
    text: `## Map of the lab\n\n![Map](data:image/svg+xml;base64,${btoa(drawing)})`,
  });
  const dock = await boxOf(await openConsole(page, 'Workstation'));
  const outline = page.getByRole('button', {
    name: 'On this page',
    exact: true,
  });
  await outline.click();
  const list = page.getByRole('navigation', { name: 'Table of Contents' });
  await expect.poll(async () => (await boxOf(list)).width).toBeGreaterThan(200);
  const { x, width } = await boxOf(list);
  expect(x + width).toBeLessThanOrEqual(dock.x);
  await outline.click();

  // The layer for labels lies over the picture and takes the click.
  const map = await boxOf(page.getByRole('img', { name: 'Map' }));
  await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
  const enlarged = page.locator('[id="full screen"]');
  await expect(enlarged).toBeVisible();
  expect(await boxOf(enlarged)).toEqual({ x: 0, y: 0, ...roomForBoth });
  // Nothing of the dock lies over it.
  expect(
    await enlarged.evaluate(
      (viewer, [left, top]) =>
        viewer.contains(document.elementFromPoint(left, top)),
      [dock.x + dock.width / 2, dock.y + dock.height / 2],
    ),
  ).toBe(true);
});

test('the docked console stands beside the slide and below its toolbar', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  const slide = page.locator('#main-content');
  const bar = await boxOf(page.getByRole('group', { name: 'Lesson options' }));
  const box = await boxOf(window);
  expect(box.x).toBeGreaterThanOrEqual(
    (await boxOf(slide)).x + (await boxOf(slide)).width,
  );
  expect(box.x + box.width).toBeLessThanOrEqual(wide.width);
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(wide.width);

  // The reading column is centered inside the pane that shares space with the console.
  const pane = await boxOf(page.getByTestId('player-slide-content'));
  expect(pane.x + pane.width).toBeLessThanOrEqual(box.x);
  const both = box.width + pane.width;
  expect(Math.round((box.width / both) * 100)).toBe(42);
  const divider = page.getByRole('separator', {
    name: 'Resize Lab',
  });
  await divider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect
    .poll(async () => (await boxOf(window)).width)
    .toBeGreaterThan(box.width + 20);
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press('ArrowLeft');
  }
  await expect
    .poll(async () => Math.round(((await boxOf(window)).width / both) * 100))
    .toBe(60);
});

const notConfirmed =
  'Progress not confirmed. You may have to repeat your last steps.';

/** Buttons of the header that lie over another one, are too small or out of their place. */
function misplacedTools(page: Page) {
  return page
    .getByRole('group', { name: 'Lesson options' })
    .evaluate((group) => {
      const end = group.getBoundingClientRect().right;
      const tools = Array.from(group.querySelectorAll('button')).map(
        (tool) => ({
          name: tool.getAttribute('aria-label') ?? tool.textContent,
          box: tool.getBoundingClientRect(),
          isTooSmall: tool.scrollWidth > tool.clientWidth,
        }),
      );
      return tools
        .filter(
          ({ box, isTooSmall }, at) =>
            isTooSmall ||
            box.right > Math.min(end, window.innerWidth) + 1 ||
            (at > 0 && box.left < tools[at - 1].box.right - 1),
        )
        .map(({ name }) => name);
    });
}

/** How often the whole text can be read on the page. */
function readableTimes(page: Page, text: string) {
  return page.evaluate((wanted) => {
    const isOnTop = (element: Element) => {
      const { left, right, top, height } = element.getBoundingClientRect();
      return [left + 2, right - 2].every((x) => {
        const hit = document.elementFromPoint(x, top + height / 2);
        return hit !== null && hit.contains(element);
      });
    };
    return Array.from(document.querySelectorAll('[role="status"]')).filter(
      (one) =>
        one.textContent === wanted &&
        getComputedStyle(one).clipPath === 'none' &&
        one.clientWidth > 0 &&
        one.scrollHeight <= one.clientHeight &&
        isOnTop(one),
    ).length;
  }, text);
}

for (const width of [925, 1024, 1100, 1280, 1440]) {
  test(`the lesson toolbar and its notice have room at ${width} px`, async ({
    page,
    lms,
    openLesson,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openLesson();
    const expectRoom = async () => {
      await expect.poll(() => misplacedTools(page)).toEqual([]);
      await expect.poll(() => readableTimes(page, notConfirmed)).toBe(1);
    };
    await expect(consoleButton(page, 'Workstation')).toBeVisible();
    lms.refusesWrites = true;
    await page.getByRole('button', { name: 'Next Slide' }).click();
    await expectRoom();
    await page.getByRole('button', { name: 'Previous Slide' }).click();

    const window = await openConsole(page, 'Workstation');
    await expectRoom();
    await page.getByRole('button', { name: 'Course navigation' }).click();
    await expectRoom();
    await page.getByRole('button', { name: 'Split screen' }).click();
    await page.getByRole('button', { name: 'Hide navigation' }).click();
    await expectRoom();
    await page.getByRole('button', { name: 'Split screen' }).click();
    await expectRoom();
    await press(window, 'Close Workstation');
    await expectRoom();
  });
}

test('the lesson toolbar has room beside the widest console', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 925, height: 900 });
  await openLesson();
  await openConsole(page, 'Workstation');
  await page.getByRole('separator', { name: 'Resize Lab' }).focus();
  const slide = page.getByTestId('player-slide-content');
  const { width } = await boxOf(slide);
  // The key goes to the end, where the slide keeps 40 of its 55 percent.
  await page.keyboard.press('Home');
  await expect
    .poll(async () => (await boxOf(slide)).width / width)
    .toBeCloseTo(40 / 55, 1);
  await expect.poll(() => misplacedTools(page)).toEqual([]);
});

test('the left edge of a docked picture belongs to the machine', async ({
  page,
  labs,
  consoles,
  openLesson,
}) => {
  labs.list[0].machines = [machine('Workstation', { canResize: true })];
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await expectInput(window, consoles, 0, true);
  const { x, y, height } = await boxOf(picture(window).locator('> div'));
  const { clicks } = consoles.connections[0];
  const before = clicks.length;
  for (const from of [0, 1, 2, 3, 4]) {
    await page.mouse.click(x + from + 0.5, y + height / 2);
  }
  await expect.poll(() => clicks.length).toBe(before + 5);

  // The divider can still be dragged.
  const divider = await boxOf(
    page.getByRole('separator', { name: 'Resize Lab' }),
  );
  await page.mouse.move(divider.x + divider.width / 2, 500);
  await page.mouse.down();
  await page.mouse.move(divider.x - 60, 500);
  await page.mouse.up();
  await expect.poll(async () => (await boxOf(window)).x).toBeLessThan(x - 40);
  expect(clicks).toHaveLength(before + 5);
});

test('the slide has all the room again once no console is docked', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const split = page.getByRole('button', { name: 'Split screen' });
  const slide = page.getByTestId('player-slide-content');
  await expect(consoleButton(page, 'Workstation')).toBeVisible();
  await expect(split).toHaveCount(0);
  const { width } = await boxOf(slide);
  const window = await openConsole(page, 'Workstation');
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  const { x, width: dock } = await boxOf(window);
  expect(x + dock).toBeGreaterThan(wide.width - 2);
  await expectInput(window, consoles);
  await press(window, 'Close Workstation');
  await expect(split).toHaveCount(0);
  await expect.poll(async () => (await boxOf(slide)).width).toBe(width);
});

test('the page is not wider than the window', async ({ page, openLesson }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openLesson();
  await expect(consoleButton(page, 'Workstation')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(1280);
});

/** Drags a floating window over the lesson, away from the docked one. */
async function moveAside(window: Locator) {
  const { mouse } = window.page();
  await window
    .getByRole('button', { name: 'Move console with arrow keys' })
    .hover();
  await mouse.down();
  await mouse.move(260, 60, { steps: 5 });
  await mouse.up();
  await expect.poll(async () => (await boxOf(window)).x).toBeLessThan(300);
}

test('a floating and a docked console both work, one at a time', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  await openConsole(page, 'Workstation');
  const second = await openConsole(page, 'Database');
  await press(second, 'Float console');
  await moveAside(second);
  const first = consoleWindow(page, 'Workstation');
  await expectInput(second, consoles, 1);
  await expectInput(first, consoles, 0);
  await expectInput(second, consoles, 1);

  // The keyboard alone can go from one to the other as well.
  const [inFirst, inSecond] = consoles.connections.map(
    ({ keys }) => keys.length,
  );
  await first.getByRole('tab', { name: 'Workstation RDP' }).click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('a');
  await expect
    .poll(() => consoles.connections[0].keys.slice(inFirst))
    .toEqual(pressedA);
  expect(consoles.connections[1].keys).toHaveLength(inSecond);
  expect(consoles.connections).toHaveLength(2);
});

test('the floating console in use comes to the front', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  await openConsole(page, 'Workstation');
  const first = await openConsole(page, 'Database');
  await press(first, 'Float console');
  await moveAside(first);
  const second = consoleWindow(page, 'Workstation');
  await press(second, 'Float console');
  const left = await boxOf(first);
  const right = await boxOf(second);
  // A point where the two lie over each other.
  const x = (right.x + left.x + left.width) / 2;
  const y = left.y + left.height / 2;
  const inFront = () =>
    page.evaluate(
      ([fromLeft, fromTop]) =>
        document
          .elementFromPoint(fromLeft, fromTop)
          ?.closest('[role="region"]')
          ?.getAttribute('aria-label'),
      [x, y],
    );
  await expect.poll(inFront).toBe('Workstation console');
  await page.mouse.click(left.x + 60, y);
  await expect.poll(inFront).toBe('Database console');
  await second
    .getByRole('button', { name: 'Resize console with arrow keys' })
    .focus();
  await expect.poll(inFront).toBe('Workstation console');
});

/** The first console lies under the second one. Asking for it must not end it. */
async function expectBothBack(page: Page, consoles: Consoles) {
  const button = consoleButton(page, 'Workstation');
  await expect(button).toHaveText('Show console');
  await button.click();
  await expect(button).toHaveText('Close console');
  await expect(consoleButton(page, 'Database')).toHaveText('Show console');
  await expectInput(consoleWindow(page, 'Workstation'), consoles, 0);

  await consoleButton(page, 'Database').click();
  await expectInput(consoleWindow(page, 'Database'), consoles, 1);
}

test('a floating console comes back from under another one', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const first = await openConsole(page, 'Workstation');
  const second = await openConsole(page, 'Database');
  await second.getByRole('tab', { name: 'Workstation RDP' }).click();
  // Their first place covers the buttons of a lesson without a docked console.
  for (const window of [first, second]) {
    await press(window, 'Float console');
    await moveAside(window);
  }
  await expectBothBack(page, consoles);
  expect(consoles.connections.map(({ isOpen }) => isOpen)).toEqual([
    true,
    true,
  ]);
});

test('a docked console comes back from under a floating one', async ({
  page,
  consoles,
  openLesson,
}) => {
  // Here the floating console covers the docked one and not the lesson.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await openLesson();
  await openConsole(page, 'Workstation');
  await press(await openConsole(page, 'Database'), 'Float console');
  await expectBothBack(page, consoles);
  expect(consoles.connections.map(({ isOpen }) => isOpen)).toEqual([
    true,
    true,
  ]);
});

test('closing the shown console shows the next, and the last gives its place back', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  await openConsole(page, 'Workstation');
  const second = await openConsole(page, 'Database');
  await press(second, 'Close Database');
  const first = consoleWindow(page, 'Workstation');
  await expectInput(first, consoles, 0);
  expect(consoles.connections.map(({ isOpen }) => isOpen)).toEqual([
    true,
    false,
  ]);

  const pane = page.getByTestId('player-slide-content');
  const { width } = await boxOf(pane);
  await press(first, 'Close Workstation');
  await expect(consoleButton(page, 'Workstation')).toBeFocused();
  await expect
    .poll(async () => (await boxOf(pane)).width)
    .toBeGreaterThan(width + 200);
  await expect.poll(() => consoles.connections[0].isOpen).toBe(false);
});

test('a floating console gets its place back', async ({ page, openLesson }) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await press(window, 'Float console');
  await window
    .getByRole('button', { name: 'Move console with arrow keys' })
    .focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  const moved = await boxOf(window);
  await press(window, 'Dock console');
  await expect(
    window.getByRole('button', { name: 'Float console' }),
  ).toBeFocused();
  await press(window, 'Float console');
  await expect(
    window.getByRole('button', { name: 'Dock console' }),
  ).toBeFocused();
  expect(await boxOf(window)).toEqual(moved);
});

test('a narrow window shows the consoles or the lesson', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  await openConsole(page, 'Workstation');
  const second = await openConsole(page, 'Database');
  await press(second, 'Float console');
  await moveAside(second);
  const first = consoleWindow(page, 'Workstation');

  // The learner goes on typing in the console that has the focus.
  await expectInput(second, consoles, 1, true);
  const typed = consoles.connections[1].keys.length;
  await page.setViewportSize(narrow);
  await expect(page.getByRole('region', { name: / console$/ })).toHaveCount(1);
  expect(await boxOf(second)).toEqual({ x: 0, y: 0, ...narrow });
  await page.keyboard.press('a');
  await expect
    .poll(() => consoles.connections[1].keys.slice(typed))
    .toEqual(pressedA);
  await second.getByRole('tab', { name: 'Workstation RDP' }).click();
  await expectInput(first, consoles, 0);
  await first.getByRole('tab', { name: 'Database SSH' }).click();
  await expectInput(second, consoles, 1, true);
  await press(second, 'Back to the lesson');
  await expect(second).toBeHidden();
  await expect(consoleButton(page, 'Database')).toBeFocused();
  await consoleButton(page, 'Workstation').click();
  await expectInput(first, consoles, 0);

  await expect(first.getByRole('tab')).toHaveCount(1);
  await page.setViewportSize(wide);
  await expectInput(first, consoles, 0);
  await expect(second).toBeHidden();
  await consoleButton(page, 'Database').click();
  await expectInput(second, consoles, 1, true);
  await expect(
    second.getByRole('button', { name: 'Dock console' }),
  ).toBeVisible();
  expect(consoles.connections).toHaveLength(2);
});

test('a console in use stays in sight each time the window gets narrow', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await page.setViewportSize(narrow);
  await press(window, 'Back to the lesson');
  await expect(window).toBeHidden();
  await page.setViewportSize(wide);
  await expect(window).toBeHidden();
  await page.getByRole('button', { name: 'Split screen' }).click();
  await expectInput(window, consoles);
  await page.setViewportSize(narrow);
  await expect(
    window.getByRole('button', { name: 'Back to the lesson' }),
  ).toBeVisible();
  const { keys } = consoles.connections[0];
  const typed = keys.length;
  await page.keyboard.press('a');
  await expect.poll(() => keys.slice(typed)).toEqual(pressedA);
});

test('the lesson stays in sight after the window was wide for a moment', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await page.setViewportSize(narrow);
  await press(window, 'Back to the lesson');
  await expect(window).toBeHidden();
  // Something in the lesson that fills the screen changes the width like this.
  await page.setViewportSize(wide);
  await expect(window).toBeHidden();
  await page.setViewportSize(narrow);
  await expect(window).toBeHidden();
  await expect(consoleButton(page, 'Workstation')).toBeFocused();

  await expect(consoleButton(page, 'Workstation')).toHaveText('Show console');
  await consoleButton(page, 'Workstation').click();
  await expectInput(window, consoles);
  expect(consoles.connections).toHaveLength(1);
});

/** Whether the keyboard can get into the lesson. */
function lessonTakesFocus(page: Page) {
  return page.evaluate(() =>
    ['#main-content', '[data-testid="scenario-console-button"]'].map((part) => {
      const element = document.querySelector<HTMLElement>(part);
      element?.focus();
      return document.activeElement === element;
    }),
  );
}

test('a lesson that a console covers is out of reach until it shows again', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  const covers = [
    [['Expand console'], ['Restore console']],
    [
      ['Console options', 'Full screen'],
      ['Console options', 'Exit full screen'],
    ],
  ];
  for (const [change, back] of covers) {
    for (const name of change) await press(window, name);
    await expect.poll(() => lessonTakesFocus(page)).toEqual([false, false]);
    for (const name of back) await press(window, name);
    await expect.poll(() => lessonTakesFocus(page)).toEqual([true, true]);
  }
  await press(window, 'Expand console');
  await expect.poll(() => lessonTakesFocus(page)).toEqual([false, false]);
  await press(window, 'Close Workstation');
  await expect.poll(() => lessonTakesFocus(page)).toEqual([true, true]);
});

test('the divider behind a full page console is out of reach', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  const dividerTakesFocus = () =>
    page.evaluate(() => {
      const divider = document.querySelector<HTMLElement>(
        '[aria-label="Resize Lab"]',
      );
      divider?.focus();
      return divider && document.activeElement === divider;
    });
  await press(window, 'Expand console');
  await expect.poll(dividerTakesFocus).toBe(false);
  await page.setViewportSize(narrow);
  await expect.poll(dividerTakesFocus).toBeNull();
  await page.setViewportSize(wide);
  await expect.poll(dividerTakesFocus).toBe(false);
  await press(window, 'Restore console');
  await expect.poll(dividerTakesFocus).toBe(true);
});

test('the keyboard leaves the console by its shortcut', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  // It has the focus from its opening.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Alt+Shift');
  await expect(
    window.getByRole('button', { name: 'Console options' }),
  ).toBeFocused();
  const { keys } = consoles.connections[0];
  const down = (key: number) =>
    keys.filter(([one, isDown]) => one === key && isDown).length;
  expect([down(0xff09), down(0xff1b)]).toEqual([1, 1]);
  // Each key that went down went up again.
  const held = new Map(keys);
  expect([...held.values()]).not.toContain(true);
});

test('a key held while the view changes is let go in the machine', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await picture(window).click();
  await page.keyboard.down('Shift');
  await expect
    .poll(() => new Map(consoles.connections[0].keys).get(0xffe1))
    .toBe(true);
  await page.setViewportSize(narrow);
  await expect
    .poll(() => new Map(consoles.connections[0].keys).get(0xffe1))
    .toBe(false);
  await page.keyboard.up('Shift');
  // The console kept the focus.
  const before = consoles.connections[0].keys.length;
  await page.keyboard.press('a');
  await expect
    .poll(() => consoles.connections[0].keys.slice(before))
    .toEqual(pressedA);
});

test('consoles stay connected on the slides after the lab', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  const next = page.getByRole('button', { name: 'Next Slide' });
  await next.click();
  await next.click();
  await expect(
    page.getByRole('heading', { name: 'Third slide' }),
  ).toBeVisible();
  // A new slide takes the focus a moment after it is shown.
  await expect(page.locator('#main-content')).toBeFocused();
  await expectInput(window, consoles);
  await press(window, 'Close Workstation');
  await expect(page.locator('#main-content')).toBeFocused();
});

test('task progress follows the same console into full screen and a phone', async ({
  page,
  openLesson,
  labs,
  consoles,
}) => {
  await openLesson();
  await expect(page.getByRole('button', { name: 'Split screen' })).toHaveCount(
    0,
  );
  const viewer = await openConsole(page, 'Workstation');
  const progress = (done: number) =>
    viewer.getByRole('button', { name: `Autograders, ${done} of 2 done` });
  await expect(progress(0)).toBeVisible();
  await press(viewer, 'Console options');
  await press(viewer, 'Full screen');
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true);
  await progress(0).click();
  await labs.finishTask('Find the file');
  await expect(viewer.getByText('1 of 2 complete')).toBeVisible();
  await progress(1).click();
  await page.evaluate(() => document.exitFullscreen());
  await page.setViewportSize({ width: 320, height: 720 });
  await progress(1).click();
  await expect(viewer.getByText('1 of 2 complete')).toBeVisible();
  expect(consoles.connections).toHaveLength(1);
});

test('the header hides the lab and each tab closes only its own connection', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  for (const name of ['Workstation', 'Server', 'Database'])
    await openConsole(page, name);
  await press(consoleWindow(page, 'Database'), 'Close lab panel');
  await expect(page.getByRole('tablist', { name: 'Consoles' })).toBeHidden();
  await expect(consoleButton(page, 'Database')).toBeFocused();
  for (const name of ['Workstation', 'Server', 'Database']) {
    await expect(consoleButton(page, name)).toHaveText('Show console');
  }
  const first = await openConsole(page, 'Workstation');
  await expect(first.getByRole('tab')).toHaveCount(3);
  expect(consoles.connections.map((c) => c.isOpen)).toEqual([true, true, true]);
  await first.getByRole('tab', { name: 'Server SSH' }).press('Delete');
  const last = page.getByRole('tab', { name: 'Database SSH' });
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-selected', 'false');
  await expect(first).toBeVisible();
  await expect
    .poll(() => consoles.connections.map((c) => c.isOpen))
    .toEqual([true, false, true]);
  await last.press('Delete');
  const survivor = first.getByRole('tab', { name: 'Workstation RDP' });
  await expect(survivor).toBeFocused();
  await survivor.press('Delete');
  await expect(consoleButton(page, 'Workstation')).toBeFocused();
  await expect
    .poll(() => consoles.connections.map((c) => c.isOpen))
    .toEqual([false, false, false]);
});

for (const { mode, enter, restoredControl } of [
  {
    mode: 'floating',
    enter: (window: Locator) => press(window, 'Float console'),
    restoredControl: 'Dock console',
  },
  {
    mode: 'expanded',
    enter: (window: Locator) => press(window, 'Expand console'),
    restoredControl: 'Expand console',
  },
  {
    mode: 'narrow',
    enter: (window: Locator) => window.page().setViewportSize(narrow),
    restoredControl: 'Back to the lesson',
  },
]) {
  test(`the header keeps the connection when hiding the ${mode} window`, async ({
    page,
    consoles,
    openLesson,
  }) => {
    await openLesson();
    const window = await openConsole(page, 'Workstation');
    await enter(window);
    await press(window, 'Close lab panel');
    await expect(window).toBeHidden();
    const action = consoleButton(page, 'Workstation');
    await expect(action).toBeFocused();
    await expect(action).toHaveText('Show console');
    await action.click();
    await expectInput(window, consoles, 0);
    expect(consoles.connections.map((c) => c.isOpen)).toEqual([true]);
    await expect(
      window.getByRole('button', { name: restoredControl }),
    ).toBeVisible();
  });
}

test('closing the last full screen tab gives the keyboard back to the lesson', async ({
  page,
  openLesson,
  consoles,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await press(window, 'Console options');
  await press(window, 'Full screen');
  const isFull = () => page.evaluate(() => document.fullscreenElement !== null);
  await expect.poll(isFull).toBe(true);
  await press(window, 'Close Workstation');
  await expect.poll(isFull).toBe(false);
  await expect(consoleButton(page, 'Workstation')).toBeFocused();
  await expect.poll(() => consoles.connections[0].isOpen).toBe(false);
  await openConsole(page, 'Workstation');
  expect(consoles.connections).toHaveLength(2);
});

test('a terminal in its own tab follows the space below the controls', async ({
  page,
  context,
  openLesson,
  consoles,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Server');
  const opened = context.waitForEvent('page');
  await press(window, 'Console options');
  await press(window, 'Open in new tab');
  const tab = await opened;
  const body = tab.locator('body');
  await expectConnected(body);
  for (const size of [wide, narrow]) {
    await tab.setViewportSize(size);
    await expect
      .poll(async () => {
        const box = await boxOf(picture(body));
        return Math.max(
          Math.abs(box.width - consoles.connections[1].size.width),
          Math.abs(box.height - consoles.connections[1].size.height),
          Math.abs(box.width - size.width),
          Math.abs(box.y + box.height - size.height),
        );
      })
      .toBeLessThanOrEqual(2);
  }
});

test('only the terminal on screen follows the divider', async ({
  page,
  openLesson,
  consoles,
}) => {
  await openLesson();
  const server = await openConsole(page, 'Server');
  await expectInput(server, consoles, 0, true);
  const before = consoles.connections[0].size;
  const database = await openConsole(page, 'Database');
  await page.getByRole('separator', { name: 'Resize Lab' }).press('Home');
  await expectInput(database, consoles, 1, true);
  expect(consoles.connections[1].size.width).toBeGreaterThan(before.width);
  expect(consoles.connections[0].size).toEqual(before);
  await database.getByRole('tab', { name: 'Server SSH' }).click();
  await expectInput(server, consoles, 0, true);
  expect(consoles.connections[0].size).toEqual(consoles.connections[1].size);
});

test('closing a background tab leaves typing with the active machine', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  for (const name of ['Workstation', 'Server', 'Database'])
    await openConsole(page, name);
  const window = consoleWindow(page, 'Database');
  const display = picture(window).locator('> div');
  await display.click();
  await press(window, 'Close Workstation');
  await expect(display).toBeFocused();
  await page.keyboard.press('a');
  await expect.poll(() => consoles.connections[2].keys).toEqual(pressedA);
  expect(consoles.connections[1].keys).toEqual([]);
});

for (const mode of ['floating', 'docked']) {
  const enter = mode === 'floating' ? ['Float console'] : [];
  const control = mode === 'floating' ? 'Dock console' : 'Float console';
  test(`a hidden ${mode} console can be restored on another slide after resizing`, async ({
    page,
    consoles,
    openLesson,
  }) => {
    await openLesson();
    const window = await openConsole(page, 'Workstation');
    for (const action of [...enter, 'Close lab panel'])
      await press(window, action);
    await page.getByRole('button', { name: 'Next Slide' }).click();
    await expect(
      page.getByRole('heading', { name: 'Second slide' }),
    ).toBeVisible();
    const split = page.getByRole('button', { name: 'Split screen' });
    await expect(split).toBeVisible();
    await page.setViewportSize(narrow);
    await expect(window).toBeHidden();
    await expect(split).toBeVisible();
    await page.setViewportSize(wide);
    await expect(window).toBeHidden();
    await split.click();
    await expect(picture(window).locator('> div')).toBeFocused();
    await page.keyboard.press('a');
    await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
    await expect(
      window.getByRole('button', {
        name: control,
      }),
    ).toBeVisible();
    expect(consoles.connections).toHaveLength(1);
    expect(consoles.connections[0].isOpen).toBe(true);
  });
}

test('showing a console on a narrow screen leaves a hidden float alone', async ({
  page,
  openLesson,
  consoles,
}) => {
  await openLesson();
  const floating = await openConsole(page, 'Workstation');
  await press(floating, 'Float console');
  await press(floating, 'Close lab panel');
  const docked = await openConsole(page, 'Database');
  await press(docked, 'Close lab panel');
  await page.setViewportSize(narrow);
  await consoleButton(page, 'Database').click();
  await expectConnected(docked);
  await expect(docked.getByRole('tab')).toHaveCount(1);
  await page.setViewportSize(wide);
  await expect(floating).toBeHidden();
  await expect(docked).toBeVisible();
  await expect(consoleButton(page, 'Workstation')).toHaveText('Show console');
  expect(consoles.connections.map((c) => c.isOpen)).toEqual([true, true]);
});
