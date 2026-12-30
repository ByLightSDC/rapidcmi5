import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';
import type { Consoles } from './support/consoles';
import {
  consoleButton,
  consoleWindow,
  expectConnected,
  openConsole,
  picture,
  pictureShade,
  press,
  pressKey,
} from './support/consoleWindow';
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
  // A new slide takes the focus a moment after it is shown.
  await expect(page.locator('#main-content')).toBeFocused();
  await pressKey(window, 'a');
  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);

  await page.getByRole('button', { name: 'Previous Slide' }).click();
  await expect(consoleButton(page, 'Workstation')).toBeVisible();
  await expect(page.locator('#main-content')).toBeFocused();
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
  await openConsole(page, 'Workstation');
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

test('a docked console that is shown again takes the keys without a click', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  await openConsole(page, 'Workstation');
  await openConsole(page, 'Database');
  const keys = () => consoles.connections.map((one) => one.keys);

  await consoleButton(page, 'Workstation').click();
  await expect(consoleWindow(page, 'Workstation')).toBeVisible();
  await page.keyboard.press('a');
  await expect.poll(keys).toEqual([pressedA, []]);

  await consoleButton(page, 'Database').click();
  await expect(consoleWindow(page, 'Database')).toBeVisible();
  await page.keyboard.press('a');
  await expect.poll(keys).toEqual([pressedA, pressedA]);
});

test('showing an open console again changes nothing', async ({
  page,
  lms,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await openConsole(page, 'Database');
  await expect(window).toBeHidden();
  const button = consoleButton(page, 'Workstation');
  await expect(button).toHaveText('Show console');
  await button.click();
  await expect(button).toHaveText('Close console');
  await expect(consoleButton(page, 'Database')).toHaveText('Show console');
  await pressKey(window, 'a');

  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
  expect(consoles.connections.map(({ isOpen }) => isOpen)).toEqual([
    true,
    true,
  ]);
  expect(consoles.logins).toHaveLength(2);
  await expect
    .poll(() => lms.labEvents)
    .toEqual([opening, { ...opening, console: 'Database' }]);
});

test('the button of a console closes it and keeps the focus', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  const second = await openConsole(page, 'Database');
  const button = consoleButton(page, 'Database');
  await expect(button).toHaveAccessibleName(
    'Close console Database, SSH, Database',
  );
  await button.click();
  await expect(second).toBeHidden();
  await expect(button).toHaveText('Open console');
  await expect(button).toBeFocused();
  await expect
    .poll(() => consoles.connections.map(({ isOpen }) => isOpen))
    .toEqual([true, false]);

  // The other console goes on in the same window.
  await expect(consoleButton(page, 'Workstation')).toHaveText('Close console');
  await pressKey(window, 'a');
  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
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
  await press(window, 'Close Workstation');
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

test('a double click opens one console', async ({
  page,
  lms,
  consoles,
  openLesson,
}) => {
  await openLesson();
  await consoleButton(page, 'Workstation').dblclick();
  await expectConnected(consoleWindow(page, 'Workstation'));
  await expectOpenings(lms, 1);
  expect(consoles.connections).toHaveLength(1);
  expect(consoles.logins).toHaveLength(1);
});

test('a slow login can be tried again, and its late answer opens nothing', async ({
  page,
  consoles,
  openLesson,
}) => {
  await page.clock.install();
  consoles.holdLogins = true;
  await openLesson();
  await consoleButton(page, 'Workstation').click();
  const window = consoleWindow(page, 'Workstation');
  await expect(window.getByRole('heading', { level: 3 })).toHaveText(
    'Connecting',
  );
  await expect.poll(() => consoles.logins).toHaveLength(1);
  await page.clock.runFor(21_000);
  await expect(window.getByRole('heading', { level: 3 })).toHaveText(
    'Still connecting',
  );

  consoles.holdLogins = false;
  await window.getByRole('button', { name: 'Reconnect' }).dblclick();
  await expectConnected(window);
  await consoles.answerHeldLogins();
  await pressKey(window, 'a');
  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
  expect(consoles.connections).toHaveLength(1);
  expect(consoles.logins).toHaveLength(2);
});

test('a refused login is tried again only by Reconnect', async ({
  page,
  consoles,
  openLesson,
}) => {
  await page.clock.install();
  consoles.refuseLogins = true;
  await openLesson();
  await consoleButton(page, 'Workstation').click();
  const window = consoleWindow(page, 'Workstation');
  await expect(window).toContainText('The login did not work.');
  await page.clock.runFor(60_000);
  await expect(window.getByRole('status')).toHaveText('Disconnected');
  expect(consoles.logins).toHaveLength(1);

  consoles.refuseLogins = false;
  await press(window, 'Reconnect');
  await expectConnected(window);
  expect(consoles.logins).toHaveLength(2);
  expect(consoles.connections).toHaveLength(1);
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
  // The server gave no text, so only the kind of error is told.
  await expect(window).not.toContainText('undefined');
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await expect(window).toContainText(`Try ${attempt} of 3.`);
    await page.clock.runFor(11_000);
    await expect.poll(() => consoles.connections.length).toBe(attempt + 1);
  }
  await expect(window.getByRole('status')).toHaveText('Disconnected');
  await page.clock.runFor(60_000);
  expect(consoles.connections).toHaveLength(4);

  consoles.refuseConnections = false;
  await press(window, 'Reconnect');
  await expectConnected(window);
  await consoles.connections[4].lose();
  await expect(window).toContainText('Try 1 of 3.');
});

test('a try that succeeds leaves the focus in the lesson', async ({
  page,
  consoles,
  openLesson,
}) => {
  await page.clock.install();
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await consoles.connections[0].lose();
  await expect(window).toContainText('Try 1 of 3.');
  const next = page.getByRole('button', { name: 'Next Slide' });
  await next.focus();
  await page.clock.runFor(11_000);
  await expectConnected(window);
  await expect(next).toBeFocused();
});

/** Opens a console, loses its connection and gets the picture back. */
async function openAndRetry(page: Page, consoles: Consoles) {
  const window = await openConsole(page, 'Workstation');
  await consoles.connections[0].lose();
  await press(window, 'Reconnect now');
  await expect.poll(() => consoles.connections.length).toBe(2);
  const [, connection] = consoles.connections;
  await expect.poll(() => pictureShade(window)).toBe(connection.shade);
  return { window, connection };
}

test('Reconnect brings the picture back on a new connection', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const { window, connection } = await openAndRetry(page, consoles);
  await expect(window.getByRole('status')).toHaveText('Connected');
  expect(connection.isOpen).toBe(true);
  expect(consoles.connections[0].isOpen).toBe(false);
});

test('a key reaches the machine after Reconnect', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const { connection } = await openAndRetry(page, consoles);
  // The console has the focus again without a click.
  await page.keyboard.press('a');
  await expect.poll(() => connection.keys).toEqual(pressedA);
});

test('a click reaches the machine after Reconnect', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const { window, connection } = await openAndRetry(page, consoles);
  await picture(window).click();
  await expect.poll(() => connection.buttons).toEqual([true, false]);
});

test('Reconnect leaves nothing of the login in the page', async ({
  page,
  consoles,
  openLesson,
}) => {
  const log: string[] = [];
  page.on('console', (message) => log.push(message.text()));
  await openLesson();
  await openAndRetry(page, consoles);
  const stored = await page.evaluate(() =>
    JSON.stringify([
      { ...localStorage },
      { ...sessionStorage },
      history.state,
      document.cookie,
    ]),
  );
  for (const place of [page.url(), stored, log.join()]) {
    expect(place).not.toContain('made-up-login');
  }
});

test('the window says when the server ends the session', async ({
  page,
  consoles,
  openLesson,
}) => {
  await page.clock.install();
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await consoles.connections[0].end();
  await expect(window).toContainText('Console disconnected');
  await page.clock.runFor(60_000);
  expect(consoles.connections).toHaveLength(1);

  await press(window, 'Reconnect');
  await expectConnected(window);
  await pressKey(window, 'a');
  await expect.poll(() => consoles.connections[1].keys).toEqual(pressedA);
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
  await press(window, 'Console options');
  await press(window, 'Open in new tab');
  const tab = (await opened).locator('body');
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
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await page.evaluate(() => {
    globalThis.open = () => null;
  });
  await press(window, 'Console options');
  await press(window, 'Open in new tab');
  await expect(
    page.getByText(
      'Your browser blocked the new tab. The console is still here.',
    ),
  ).toBeVisible();
  const notice = page
    .getByRole('alert')
    .filter({ hasText: 'Your browser blocked' });
  const close = notice.getByRole('button', { name: 'Close' });
  await expect
    .poll(() =>
      notice.evaluate(
        (node) => globalThis.innerWidth - node.getBoundingClientRect().right,
      ),
    )
    .toBe(24);
  const bounds = await notice.boundingBox();
  const dock = await window.boundingBox();
  const status = await window.getByTestId('console-connected').boundingBox();
  assert(bounds);
  assert(dock);
  assert(status);
  expect(bounds.x).toBeGreaterThan(dock.x);
  expect(bounds.x + bounds.width).toBeLessThan(dock.x + dock.width);
  expect(bounds.y + bounds.height).toBeLessThan(status.y);
  const ink = await notice.evaluate((node) => getComputedStyle(node).color);
  await close.hover();
  await expect(close.locator('svg')).toHaveCSS('color', ink);
  await expect(notice).not.toHaveCSS('background-color', ink);
  await close.click();
  await expect(notice).toBeHidden();
  await pressKey(window, 'a');
  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
  expect(consoles.connections).toHaveLength(1);
});
