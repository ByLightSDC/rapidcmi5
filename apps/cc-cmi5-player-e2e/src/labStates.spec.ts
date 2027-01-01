import assert from 'node:assert/strict';
import type { Locator, Page } from '@playwright/test';
import {
  consoleButton,
  consoleWindow,
  expectConnected,
  machineRow,
  openConsole,
  press,
} from './support/consoleWindow';
import { machine, type Labs } from './support/labs';
import { expect, test } from './support/test';

// The player waits this long before it asks for the lab again.
const retryDelay = 20_000;

// The state in which the player saves the tasks that the learner finished.
const finishedTasks = 'rangeos.autograder.completed';

/** The autograder panel repeats some texts of the lab, also while it is closed. */
function labBlock(page: Page) {
  return page.getByTestId('directive-activity');
}

function labHeader(page: Page) {
  return page.getByTestId('scenario-header');
}

function accessWarning(page: Page) {
  return labBlock(page).getByTestId('scenario-access-alert');
}

async function expectRequests(labs: Labs, count: number) {
  await expect.poll(() => labs.startRequests.length).toBe(count);
}

async function bounds(control: Locator) {
  const box = await control.boundingBox();
  assert(box);
  return box;
}

test('a lab without tasks announces readiness by name without a score', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list[0].tasks = [];
  await openLesson();
  await expect(labHeader(page).getByRole('status')).toHaveText('Ready');
  const notice = page.getByRole('alert');
  await expect(notice).toHaveText('Lab ready Practice lab');
  await page.setViewportSize({ width: 320, height: 720 });
  await expect
    .poll(() => notice.evaluate((node) => node.getBoundingClientRect().left))
    .toBe(24);
  const message = await bounds(notice);
  const next = await bounds(page.getByRole('button', { name: 'Next Slide' }));
  expect(message.width).toBe(320 - 2 * message.x);
  expect(message.y + message.height).toBeLessThan(next.y);
});

test('the closed Autograders drawer leaves the message above Previous and Next', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list[0].tasks = [];
  await openLesson();
  const notice = page.getByRole('alert');
  await expect(notice).toHaveText('Lab ready Practice lab');
  for (const size of [
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    const message = await bounds(notice);
    expect(message.y).toBeGreaterThan(size.height / 2);
    for (const name of ['Previous Slide', 'Next Slide']) {
      const control = await bounds(page.getByRole('button', { name }));
      expect(message.y + message.height).toBeLessThan(control.y);
    }
  }
});

test('opening a console leaves the current message above its status line', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list[0].tasks = [];
  await openLesson();
  const notice = page.getByRole('alert');
  await expect(notice).toHaveText('Lab ready Practice lab');
  await expect
    .poll(() =>
      notice.evaluate(
        (node) => window.innerWidth - node.getBoundingClientRect().right,
      ),
    )
    .toBe(24);
  const before = await bounds(notice);
  const panel = await openConsole(page, 'Workstation');
  const status = await bounds(panel.getByTestId('console-connected'));
  expect(before.y + before.height).toBeLessThan(status.y);
  expect(await bounds(notice)).toEqual(before);
  await press(panel, 'Float console');
  await press(panel, 'Console options');
  await press(panel, 'Show on-screen keyboard');
  await expect(panel.locator('[id^="keyboard-"]')).toBeVisible();
  expect(await bounds(notice)).toEqual(before);
});

test('a short full-page console keeps the message clear of Reconnect and the tabs', async ({
  page,
  labs,
  consoles,
  openLesson,
}) => {
  labs.list[0].tasks = [];
  consoles.refuseLogins = true;
  await page.setViewportSize({ width: 720, height: 450 });
  await openLesson();
  await consoleButton(page, 'Workstation').click();
  const panel = consoleWindow(page, 'Workstation');
  const reconnect = panel.getByRole('button', {
    name: 'Reconnect',
    exact: true,
  });
  await expect(reconnect).toBeVisible();
  const notice = page.getByRole('alert').filter({ hasText: 'Lab ready' });
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText(/^Lab ready\nPractice lab$/, {
    useInnerText: true,
  });
  const message = await bounds(notice);
  const tabs = await bounds(panel.getByRole('tab'));
  expect(message.y).toBeGreaterThan(tabs.y + tabs.height);
  expect(message.y + message.height).toBeLessThan((await bounds(reconnect)).y);
  consoles.refuseLogins = false;
  await reconnect.click();
  await expectConnected(panel);
  await press(panel, 'Back to the lesson');
  await expect
    .poll(async () => (await bounds(notice)).y)
    .toBeGreaterThan(450 / 2);
});

test('an open message follows the dialog and the viewport', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list[0].tasks = [];
  await openLesson();
  const notice = page
    .getByRole('alert', { includeHidden: true })
    .filter({ hasText: 'Lab ready' });
  await page.setViewportSize({ width: 1100, height: 450 });
  await expect(notice).toBeVisible();
  expect((await bounds(notice)).y).toBeGreaterThan(450 / 2);
  await page.getByRole('button', { name: 'About RapidCMI5' }).click();
  const dialog = page.getByRole('dialog', { name: 'About RapidCMI5' });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => notice.evaluate((node) => node.getBoundingClientRect().top))
    .toBe(24);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(dialog).toBeVisible();
  expect((await bounds(notice)).y).toBe(24);
});

test('a lab becomes ready while the learner waits', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list[0].status = 'Creating';
  labs.list[0].machines[0] = machine('Workstation', {
    state: 'Provisioning',
    status: 'Creating',
  });
  await openLesson();
  await expect(labHeader(page)).toHaveAttribute(
    'data-scenario-status',
    'Creating',
  );
  await expect(labHeader(page).getByRole('status')).toHaveText('Starting');
  await expect(page.getByTestId('scenario-status-icon')).toBeVisible();
  await expect(machineRow(page, 'Workstation')).toContainText('Starting');
  await expect(consoleButton(page, 'Workstation')).toBeDisabled();
  await expect(consoleButton(page, 'Workstation')).toHaveAccessibleDescription(
    'The console is not available.',
  );

  await labs.setLabStatus('Practice lab', 'Ready');
  await labs.setMachineState('Workstation', 'Running');
  await labs.setMachineStatus('Workstation', 'Ready');
  await expect(labHeader(page)).toHaveAttribute(
    'data-scenario-status',
    'Ready',
  );
  await expect(labHeader(page).getByRole('status')).toHaveText('Ready');
  await expect(page.getByTestId('scenario-status-icon')).toHaveCount(0);
  await expect(machineRow(page, 'Workstation')).toContainText('Ready');
  await expect(consoleButton(page, 'Workstation')).toBeEnabled();
  expect(labs.startRequests).toHaveLength(1);
});

test('the player asks again for a lab that is only scheduled', async ({
  page,
  labs,
  openLesson,
}) => {
  await page.clock.install();
  labs.startAnswer = 'scheduled';
  await openLesson();
  await expect(labBlock(page).getByText('Opening lab…')).toBeVisible();
  await expectRequests(labs, 1);

  labs.startAnswer = 'ready';
  // Nothing shows when the player starts to wait, so the time passes in steps.
  await expect
    .poll(async () => {
      await page.clock.runFor(retryDelay / 4);
      return labs.startRequests.length;
    })
    .toBe(2);
  await expect(labHeader(page)).toContainText('Practice lab');
});

test('a rejected lab start waits for the learner to try again', async ({
  page,
  labs,
  openLesson,
}) => {
  await page.clock.install();
  labs.startAnswer = 400;
  labs.startMessage = 'Please check the lesson.';
  await openLesson();
  const failure = labBlock(page).getByRole('alert');
  await expect(failure).toContainText(labs.startMessage);
  await expect(failure).not.toContainText('Maximum attempts reached.');
  await page.getByRole('button', { name: 'Next Slide' }).click();
  await page.clock.fastForward(retryDelay * 6);
  await page.getByRole('button', { name: 'Previous Slide' }).click();
  await expect(failure).toBeVisible();
  await expectRequests(labs, 1);
  const retry = failure.getByRole('button', { name: 'Try again' });
  await retry.click();
  await expectRequests(labs, 2);
  await expect(failure).toContainText(labs.startMessage);
  labs.startAnswer = 'ready';
  await retry.click();
  await expect(labHeader(page)).toContainText('Practice lab');
  await expect(failure).toBeHidden();
  await expectRequests(labs, 3);
});

test('a lab that does not start can be tried again', async ({
  page,
  labs,
  openLesson,
}) => {
  await page.clock.install();
  labs.startAnswer = 500;
  await openLesson();
  for (let retry = 1; retry <= 5; retry += 1) {
    await expectRequests(labs, retry);
    // Only the closed autograder panel counts the tries from the start.
    await expect(page.getByText(`${retry}/5`).first()).toBeAttached();
    await page.clock.runFor(retryDelay);
  }
  await expect(
    labBlock(page).getByText(
      'The lab didn’t start after several automatic retries. Try again.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Change class/i })).toHaveCount(
    0,
  );
  await expectRequests(labs, 6);

  labs.startAnswer = 'ready';
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(labHeader(page)).toContainText('Practice lab');
  await expectRequests(labs, 7);
});

test('the failure card can change an assigned class', async ({
  page,
  labs,
  openLesson,
}) => {
  await page.clock.install();
  await openLesson({ asksForClass: true });
  const dialog = page.getByRole('dialog');
  const classId = dialog.getByRole('textbox', { name: 'Class Id' });
  await classId.fill('first');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(labHeader(page)).toContainText('Practice lab');

  labs.startAnswer = 500;
  await page.reload();
  for (let retry = 1; retry <= 5; retry += 1) {
    await expect(page.getByText(`${retry}/5`).first()).toBeAttached();
    await page.clock.runFor(retryDelay);
  }
  await labBlock(page).getByRole('button', { name: 'Change class' }).click();
  await expect(classId).toHaveValue('first');
  labs.startAnswer = 'ready';
  await classId.fill('second');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(labHeader(page)).toContainText('Practice lab');
  expect(labs.startRequests.at(-1)?.classId).toBe('second');
});

test('a learner without access gets a warning and no new try', async ({
  page,
  labs,
  openLesson,
}) => {
  await page.clock.install();
  labs.startAnswer = 403;
  await openLesson();
  await expect(accessWarning(page)).toBeVisible();

  await page.clock.runFor(retryDelay);
  await expectRequests(labs, 1);
  await expect(labHeader(page)).toBeHidden();
});

test('a learner who may not read the lab gets the same warning', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.accessStatus = 403;
  await openLesson();
  await expect(accessWarning(page)).toBeVisible();
  await expect(labHeader(page)).toBeHidden();
});

test('a lab block without setup says so and starts nothing', async ({
  page,
  labs,
  openLesson,
}) => {
  await openLesson({ isSetUp: false });
  await expect(accessWarning(page)).toContainText("can't run in this lesson");
  expect(labs.startRequests).toEqual([]);
});

test('a blank optional lab explains that it is disconnected and starts nothing', async ({
  page,
  labs,
  openLesson,
}) => {
  await openLesson({
    labs: [],
    isSetUp: false,
    text: [
      ':::scenario',
      '```json',
      '{"name":"","uuid":"","moveOnCriteria":"not-applicable"}',
      '```',
      ':::',
    ].join('\n'),
  });
  await expect(labBlock(page)).toContainText('No lab service is connected.');
  await expect(labBlock(page).getByRole('alert')).toBeHidden();
  expect(labs.startRequests).toEqual([]);
});

for (const action of ['Close', 'Cancel']) {
  test(`${action} closes the class prompt even when blur would reveal a validation error`, async ({
    page,
    openLesson,
  }) => {
    await openLesson({ asksForClass: true });
    const dialog = page.getByRole('dialog');
    const classId = dialog.getByRole('textbox', { name: 'Class Id' });
    await expect(classId).toBeFocused();
    const trigger = dialog.getByRole('button', { name: action, exact: true });
    await trigger.click({ position: { x: 12, y: 5 } });
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Enter class' }).click();
    await expect(classId).toBeFocused();
  });
}

test('Escape closes a class prompt and Enter submits the edited class', async ({
  page,
  labs,
  openLesson,
}) => {
  await openLesson({ asksForClass: true });
  const dialog = page.getByRole('dialog');
  const classId = dialog.getByRole('textbox', { name: 'Class Id' });
  await expect(dialog).toHaveAccessibleName('Enter Class');
  await expect(classId).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Enter class' }).click();
  await expect(classId).toBeFocused();
  labs.startAnswer = 'none';
  await classId.fill('wrong-class');
  await classId.press('Enter');
  await expect(dialog).toContainText(
    'No lab is available for class wrong-class.',
  );
  labs.startAnswer = 'ready';
  await classId.fill('right-class');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(labHeader(page)).toContainText('Practice lab');
});

test('a class without a lab can be corrected', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.startAnswer = 'none';
  await openLesson({ asksForClass: true, defaultClassId: 'morning' });
  const dialog = page.getByRole('dialog');
  const classId = dialog.getByRole('textbox', { name: 'Class Id' });
  const save = dialog.getByRole('button', { name: 'Save' });
  await expect(classId).toHaveValue('morning');
  await classId.fill('wrong-class');
  await save.click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'No lab is available for class wrong-class.',
  );

  labs.startAnswer = 'ready';
  await classId.fill('right-class');
  await save.click();
  await expect(labHeader(page)).toContainText('Practice lab');
  expect(labs.startRequests.map(({ classId: sent }) => sent)).toEqual([
    'wrong-class',
    'right-class',
  ]);
});

test('two open lessons each keep their class', async ({
  page,
  context,
  labs,
  lms,
  openLesson,
}) => {
  const chooseClass = async (tab: Page, name: string) => {
    const dialog = tab.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Class Id' }).fill(name);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(labHeader(tab)).toContainText('Practice lab');
  };
  await openLesson({ asksForClass: true });
  await chooseClass(page, 'first-class');

  const otherLaunch = new URLSearchParams(lms.launch);
  otherLaunch.set('activityId', 'https://example.com/course/other');
  const otherTab = await context.newPage();
  await otherTab.goto(`index.html?${otherLaunch}`);
  await chooseClass(otherTab, 'second-class');

  for (const tab of [page, otherTab]) {
    await tab.reload();
    await expect(labHeader(tab)).toContainText('Practice lab');
  }
  expect(labs.startRequests.map(({ classId }) => classId)).toEqual([
    'first-class',
    'second-class',
    'first-class',
    'second-class',
  ]);
});

test('an open console stays when its lab stops', async ({
  page,
  labs,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openConsole(page, 'Workstation');
  await labs.setLabStatus('Practice lab', 'Stopped');
  await labs.setMachineStatus('Workstation', 'Stopped');

  await expect(labHeader(page)).toHaveAttribute(
    'data-scenario-status',
    'Stopped',
  );
  await expect(labHeader(page).getByRole('status')).toHaveText('Ended');
  await expect(consoleButton(page, 'Workstation')).toHaveText('Close console');
  await expectConnected(window);
  expect(consoles.connections[0].isOpen).toBe(true);

  // Once it drops there is nothing left to connect to.
  await page.clock.install();
  await consoles.connections[0].lose();
  await expect(window).toContainText('This lab has ended');
  await page.clock.runFor(60_000);
  await expect(window.getByRole('button', { name: 'Reconnect' })).toBeHidden();
  expect(consoles.connections).toHaveLength(1);
  await press(window, 'Close Workstation');
  await expect(window).toBeHidden();
  await expect(consoleButton(page, 'Workstation')).toHaveText('Open console');
  await expect(consoleButton(page, 'Workstation')).toBeDisabled();
});

test('a machine that stops working says so and leaves the others alone', async ({
  page,
  labs,
  openLesson,
}) => {
  await openLesson();
  await expect(machineRow(page, 'Workstation')).toContainText('Ready');
  await labs.setMachineState('Workstation', 'CrashLoopBackoff', 'Made-up text');
  await labs.setMachineStatus('Workstation', 'Error', 'No made-up display');
  await labs.setMachineState('Database', 'Stopped');

  const row = machineRow(page, 'Workstation');
  await expect(row).toContainText('Not working');
  await expect(row).toContainText('Made-up text');
  await expect(consoleButton(page, 'Workstation')).toHaveAccessibleDescription(
    'The console is not available. No made-up display',
  );
  await expect(machineRow(page, 'Database')).toContainText('Stopped');
  await expect(machineRow(page, 'Server')).toContainText('Ready');
  await expect(consoleButton(page, 'Server')).toBeEnabled();

  // The lab was ready before, so it did not fail to start.
  await labs.setLabStatus('Practice lab', 'Error', 'Made-up reason');
  await expect(labHeader(page).getByRole('status')).toHaveText('Not working');
  await expect(labHeader(page)).toContainText('Made-up reason');
});

test('only a lab that was seen starting is said not to have started', async ({
  page,
  labs,
  openLesson,
}) => {
  const state = labHeader(page).getByRole('status');
  labs.list[0].status = 'Creating';
  labs.list[0].message = 'Made-up wait';
  await openLesson();
  await expect(state).toHaveText('Starting');
  await expect(labHeader(page)).toContainText('Made-up wait');
  await labs.setLabStatus('Practice lab', 'Error', 'Made-up reason');
  await expect(state).toHaveText('Could not start');

  // A page that opens later cannot know how the lab came to this.
  await page.reload();
  await expect(state).toHaveText('Not working');
  await expect(labHeader(page)).toContainText('Made-up reason');
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('the buttons of a lab are large enough for a finger', async ({
    page,
    labs,
    openLesson,
  }) => {
    labs.failing.add('rangeVMs');
    await openLesson();
    const buttons = [
      labHeader(page).getByRole('button', { name: 'Show Clock' }),
      consoleButton(page, 'Database'),
      labBlock(page).getByRole('button', { name: 'Try again' }),
    ];
    for (const button of buttons) {
      // The player repeats a failed request a few times before it says so.
      await expect(button).toBeVisible({ timeout: 20_000 });
      const box = await button.boundingBox();
      assert(box);
      // Firefox measures 44 pixels as 43.99998, so thousandths are rounded.
      const round = (size: number) => Math.round(size * 1000) / 1000;
      expect(round(box.width)).toBeGreaterThanOrEqual(44);
      expect(round(box.height)).toBeGreaterThanOrEqual(44);
    }
  });
});

test('a lab and a list that fail to load can be tried again', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.failing.add('scenario').add('rangeVMs');
  await openLesson();
  const failure = (text: string) =>
    labBlock(page).getByRole('alert').filter({ hasText: text });
  // The player repeats a failed request a few times before it says so.
  await expect(failure('Could not load the lab.')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('scenario-loading')).toHaveCount(0);

  labs.failing.delete('scenario');
  await failure('Could not load the lab.')
    .getByRole('button', { name: 'Try again' })
    .click();
  await expect(labHeader(page)).toContainText('Practice lab');
  await expect(failure('Could not load the machines.')).toBeVisible({
    timeout: 20_000,
  });
  await expect(labBlock(page)).not.toContainText(
    'There is nothing to open in this lab.',
  );
  await expect(consoleButton(page, 'Database')).toBeEnabled();

  labs.failing.delete('rangeVMs');
  await failure('Could not load the machines.')
    .getByRole('button', { name: 'Try again' })
    .click();
  await expect(consoleButton(page, 'Workstation')).toBeEnabled();
  await expect(labBlock(page).getByRole('alert')).toHaveCount(0);
});

test('each task is saved once, when it is passed', async ({
  page,
  lms,
  labs,
  openLesson,
}) => {
  const saves = () =>
    lms.requests.filter(
      (entry) => entry.endsWith(finishedTasks) && !entry.startsWith('GET'),
    );
  const saved = () => JSON.parse(lms.states.get(finishedTasks) ?? '{}');
  await openLesson();
  const tab = page.getByRole('tab', { name: 'Autograders' });
  await expect(tab).toHaveText('Autograders 0/2');
  await tab.click();
  await expect(labBlock(page)).toContainText('0 of 2 complete');

  await labs.finishTask('Close the port', false);
  await labs.finishTask('Find the file');
  await labs.finishTask('Find the file');
  await expect(labBlock(page)).toContainText('1 of 2 complete');
  expect(saved()).toEqual({ autoGraders: ['Find the file'] });
  expect(saves()).toHaveLength(1);

  await labs.finishTask('Close the port');
  await expect(labBlock(page)).toContainText('2 of 2 complete');
  await expect(tab).toHaveText('Autograders 2/2');
  expect(saved()).toEqual({ autoGraders: ['Find the file', 'Close the port'] });
  expect(saves()).toHaveLength(2);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Scenario passed' }),
  ).toHaveText(
    'Scenario passed Practice lab - you scored 100%. You needed 100%.',
  );
});

for (const kind of ['individual', 'team'] as const) {
  test(`the ${kind} task count and link follow the lab across slides`, async ({
    page,
    openLesson,
  }) => {
    await openLesson({ kind });
    const tasks = page
      .getByRole('group', { name: 'Lesson options' })
      .getByRole('button', { name: 'Autograders' });
    await expect(tasks).toContainText('0/2');
    const clock = page.getByRole('button', { name: 'Show Clock' });
    await expect.soft(clock.locator('svg')).toHaveCSS('width', '20px');
    await page.getByRole('button', { name: 'Next Slide' }).click();
    await tasks.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('Pending')).toHaveCount(2);
    const list = drawer.getByRole('list', { name: 'Autograder tasks' });
    await expect(list.locator('svg').first()).toHaveCSS('width', '16px');
    await drawer.getByRole('button', { name: 'Go to slide 1' }).click();
    await expect(drawer).toBeHidden();
    await expect(consoleButton(page, 'Workstation')).toBeVisible();
  });
}

test('a narrow lab shows both tabs with the task count', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await openLesson();
  const tasks = labBlock(page).getByRole('tab', { name: /Autograders/ });
  await expect(tasks).toContainText('0/2');
  await expect(tasks).toBeInViewport({ ratio: 0.99 });
  const machine = machineRow(page, 'Workstation');
  await expect(machine.locator('svg').first()).toHaveCSS('width', '20px');
});

test('every machine has an outlined console action with space after its icon', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  for (const name of ['Workstation', 'Server', 'Database']) {
    const action = consoleButton(page, name);
    await expect(action).toBeVisible();
    await expect(action).toHaveClass(/MuiButton-outlined/);
    await expect(action).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const gap = await action.evaluate((button) =>
      parseFloat(getComputedStyle(button).columnGap),
    );
    expect(gap).toBeGreaterThan(0);
  }
});

test('a single machine and container share a divided list without group titles', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list[0].machines = [
    machine('Workstation'),
    machine('Database', { kind: 'container', protocol: 'SSH' }),
  ];
  await openLesson();
  await expect(machineRow(page, 'Workstation')).toContainText(
    'Virtual machine · RDP',
  );
  await expect(machineRow(page, 'Database')).toContainText('Container · SSH');
  const containers = labBlock(page).getByRole('list', { name: 'Containers' });
  await expect(containers.locator('..')).toHaveCSS('border-top-width', '1px');
  await expect(
    labBlock(page).getByText('Machines', { exact: true }),
  ).toHaveCount(0);
  await expect(
    labBlock(page).getByText('Containers', { exact: true }),
  ).toHaveCount(0);
});

test('one machine offers each console by name and type and shows which is in front', async ({
  page,
  consoles,
  labs,
  openLesson,
}) => {
  labs.list[0].machines = [
    machine('Workstation', {
      consoles: [
        { name: 'Desktop', protocol: 'HYPERVISOR' },
        { name: 'Terminal', protocol: 'SSH' },
        { name: 'Workstation', protocol: 'RDP' },
      ],
    }),
  ];
  await openLesson();
  const actions = page.getByTestId('scenario-console-button');
  await expect(actions).toHaveText([
    'Desktop Hypervisor',
    'Terminal SSH',
    'Workstation RDP',
  ]);
  const desktop = actions.first();
  const terminal = actions.nth(1);
  await expect(desktop).toHaveAccessibleName(
    'Open console Desktop, Hypervisor, Workstation',
  );
  expect(
    await actions.evaluateAll(
      (buttons) =>
        new Set(buttons.map((b) => b.getBoundingClientRect().top)).size,
    ),
  ).toBe(1);
  await terminal.click();
  await expect(terminal.getByTestId('console-connected')).toBeVisible();
  await expect(terminal).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await desktop.click();
  await expect(terminal).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(terminal).toHaveAccessibleName(
    'Show console Terminal, SSH, Workstation',
  );
  await expect(desktop).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(actions.getByTestId('console-connected')).toHaveCount(2);
  await consoles.connections[0].end();
  await expect(terminal.getByTestId('console-connected')).toHaveCount(0);
  await expect(desktop.getByTestId('console-connected')).toBeVisible();
});
