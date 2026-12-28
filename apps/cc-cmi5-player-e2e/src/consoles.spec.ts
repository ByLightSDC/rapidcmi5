import type { Locator, Page } from '@playwright/test';
import type { Consoles } from './support/consoles';
import {
  clickPicture,
  consoleButton,
  consoleWindow,
  expectConnected,
  moveAside,
  openConsole,
  pictureShade,
  pressKey,
} from './support/consoleWindow';
import { machine } from './support/labs';
import type { Lms } from './support/lms';
import { expect, test } from './support/test';

const pressedA = [
  [97, true],
  [97, false],
];

const opening = { type: 'console_open', console: 'Workstation' };

async function expectOpenings(lms: Lms, count: number) {
  await expect
    .poll(() => lms.labEvents)
    .toEqual(Array.from({ length: count }, () => opening));
}

test('a console takes keys and clicks', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await pressKey(window, 'a');

  const [connection] = consoles.connections;
  await expect.poll(() => connection.keys).toEqual(pressedA);
  expect(connection.buttons).toEqual([true, false]);
  expect(connection.machine).toBe('Workstation');
  expect(consoles.connections).toHaveLength(1);
  expect(consoles.logins).toEqual(['account']);
});

test('a console keeps its connection on other slides', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await page.getByRole('button', { name: 'Next Slide' }).click();
  await expect(
    page.getByRole('heading', { name: 'Second slide' }),
  ).toBeVisible();
  await pressKey(window, 'a');
  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);

  await page.getByRole('button', { name: 'Previous Slide' }).click();
  await expect(consoleButton(page, 'Workstation')).toBeVisible();
  await pressKey(window, 'a');
  await expect
    .poll(() => consoles.connections[0].keys)
    .toEqual([...pressedA, ...pressedA]);
  expect(consoles.connections).toHaveLength(1);
});

test('each machine has its own connection', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  await moveAside(await openConsole(page, 'Workstation'));
  const second = await openConsole(page, 'Database');
  await pressKey(second, 'a');

  await expect.poll(() => consoles.connections[1].keys).toEqual(pressedA);
  expect(consoles.connections[0].keys).toEqual([]);
  expect(
    consoles.connections.map(({ machine: name, isOpen }) => [name, isOpen]),
  ).toEqual([
    ['Workstation', true],
    ['Database', true],
  ]);
});

test('opening an open console again changes nothing', async ({
  page,
  lms,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await consoleButton(page, 'Workstation').click();
  await pressKey(window, 'a');

  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
  expect(consoles.connections).toHaveLength(1);
  expect(consoles.logins).toHaveLength(1);
  await expectOpenings(lms, 1);
});

test('closing a console ends its connection, and each opening is reported', async ({
  page,
  lms,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await expectOpenings(lms, 1);
  await window.getByRole('button', { name: 'Close' }).click();
  await expect(window).toBeHidden();
  await expect.poll(() => consoles.connections[0].isOpen).toBe(false);

  await openConsole(page, 'Workstation');
  await expectOpenings(lms, 2);
  expect(consoles.connections).toHaveLength(2);
});

test('loading the lesson again ends the connection', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  await openConsole(page, 'Workstation');
  await page.reload();
  await expect(consoleButton(page, 'Workstation')).toBeEnabled();
  await expect.poll(() => consoles.connections[0].isOpen).toBe(false);
  await expect(consoleWindow(page, 'Workstation')).toBeHidden();
});

function windowWidth(window: Locator) {
  return window
    .locator('[id^="display-"]')
    .evaluate((display) => display.clientWidth);
}

for (const { picture, canResize } of [
  { picture: 'a fixed picture', canResize: false },
  { picture: 'a picture that can resize', canResize: true },
]) {
  test(`full screen and back keeps the connection of ${picture}`, async ({
    page,
    lms,
    labs,
    consoles,
    openLesson,
  }) => {
    await page.clock.install();
    labs.list[0].machines = [machine('Workstation', { canResize })];
    await openLesson();
    const window = await openConsole(page, 'Workstation');
    await expectOpenings(lms, 1);
    await expect
      .poll(() => lms.requests)
      .toContainEqual(expect.stringMatching(/^POST .*Progress$/));
    const before = lms.requests.length;
    const width = await windowWidth(window);
    const toggle = window.getByRole('button', { name: 'Fullscreen Toggle' });

    await toggle.click();
    await expect.poll(() => windowWidth(window)).toBeGreaterThan(width);
    await toggle.click();
    await expect.poll(() => windowWidth(window)).toBe(width);
    await pressKey(window, 'a');
    await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
    expect(consoles.connections).toHaveLength(1);

    // Only the next opening reaches the LMS, also after the player's timers ran.
    await page.clock.runFor(10_000);
    await window.getByRole('button', { name: 'Close' }).click();
    await openConsole(page, 'Workstation');
    await expectOpenings(lms, 2);
    expect(lms.requests.slice(before)).toEqual(['POST /lrs/statements ']);
  });
}

test('a login without an answer leaves the window connecting', async ({
  page,
  consoles,
  openLesson,
}) => {
  consoles.holdLogins = true;
  await openLesson();
  await consoleButton(page, 'Workstation').click();
  await expect.poll(() => consoles.logins).toHaveLength(1);
  await expect(consoleWindow(page, 'Workstation')).toContainText(
    'Connecting...',
  );
  expect(consoles.connections).toEqual([]);
});

test('a lost console tries three times and then waits', async ({
  page,
  consoles,
  openLesson,
}) => {
  await page.clock.install();
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  consoles.refuseConnections = true;
  await consoles.connections[0].lose();
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await expect(window).toContainText(`Retry attempt ${attempt} of 3`);
    await page.clock.runFor(11_000);
    await expect.poll(() => consoles.connections.length).toBe(attempt + 1);
  }
  await expect(
    window.getByRole('button', { name: 'Retry Again' }),
  ).toBeVisible();
  await page.clock.runFor(60_000);
  expect(consoles.connections).toHaveLength(4);
});

/** Opens a console, loses its connection and gets the picture back. */
async function openAndRetry(page: Page, consoles: Consoles) {
  const window = await openConsole(page, 'Workstation');
  await consoles.connections[0].lose();
  await window.getByRole('button', { name: 'Retry Now' }).click();
  await expect.poll(() => consoles.connections.length).toBe(2);
  const [, connection] = consoles.connections;
  await expect.poll(() => pictureShade(window)).toBe(connection.shade);
  return { window, connection };
}

test('Retry Now brings the picture back on a new connection', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const { window, connection } = await openAndRetry(page, consoles);
  await expect(window.getByRole('alert')).toBeHidden();
  expect(connection.isOpen).toBe(true);
  expect(consoles.connections[0].isOpen).toBe(false);
});

test('a key reaches the machine after Retry Now', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const { window, connection } = await openAndRetry(page, consoles);
  await pressKey(window, 'a');
  // The learner sees the machine again but cannot type in it.
  test.fail(true, 'No key reaches the machine after a retry.');
  await expect.poll(() => connection.keys).toEqual(pressedA);
});

test('a click reaches the machine after Retry Now', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const { window, connection } = await openAndRetry(page, consoles);
  await clickPicture(window);
  // The learner sees the machine again but cannot click in it.
  test.fail(true, 'No click reaches the machine after a retry.');
  await expect.poll(() => connection.buttons).toEqual([true, false]);
});

test('the window says when the server ends the session', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await consoles.connections[0].end();
  // The last picture stays, so the learner works in a console that is gone.
  test.fail(true, 'Nothing tells the learner that the session ended.');
  await expect(window).toContainText(/disconnected|ended/i);
});

test('a new tab takes the console over', async ({
  page,
  context,
  labs,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  const opened = context.waitForEvent('page');
  await window.getByRole('button', { name: 'Open in New Tab' }).click();
  const tab = consoleWindow(await opened);
  await expectConnected(tab);
  await pressKey(tab, 'a');

  await expect.poll(() => consoles.connections[1].keys).toEqual(pressedA);
  await expect(window).toBeHidden();
  expect(
    consoles.connections.map(({ machine: name, isOpen }) => [name, isOpen]),
  ).toEqual([
    ['Workstation', false],
    ['Workstation', true],
  ]);
  expect(consoles.logins).toHaveLength(2);
  expect(labs.startRequests).toHaveLength(2);
});

test('the console stays when the browser blocks the new tab', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await page.evaluate(() => {
    globalThis.open = () => {
      console.info('The tab was blocked.');
      return null;
    };
  });
  const blocked = page.waitForEvent('console', (message) =>
    message.text().includes('The tab was blocked.'),
  );
  await window.getByRole('button', { name: 'Open in New Tab' }).click();
  await blocked;
  // The learner has neither the tab nor the window.
  test.fail(true, 'The console closes before the tab is known to open.');
  await expect(window).toBeVisible();
});
