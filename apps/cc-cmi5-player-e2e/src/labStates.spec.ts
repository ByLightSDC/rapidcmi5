import type { Page } from '@playwright/test';
import {
  consoleButton,
  expectConnected,
  openConsole,
} from './support/consoleWindow';
import type { Labs } from './support/labs';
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

test('a lab becomes ready while the learner waits', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list[0].status = 'Creating';
  labs.list[0].machines[0].status = 'Creating';
  await openLesson();
  await expect(labHeader(page)).toHaveAttribute(
    'data-scenario-status',
    'Creating',
  );
  await expect(consoleButton(page, 'Workstation')).toBeDisabled();

  await labs.setLabStatus('Practice lab', 'Ready');
  await labs.setMachineStatus('Workstation', 'Ready');
  await expect(labHeader(page)).toHaveAttribute(
    'data-scenario-status',
    'Ready',
  );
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
  await expect(
    labBlock(page).getByText('Loading the scenario...'),
  ).toBeVisible();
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
    labBlock(page).getByText('Maximum attempts reached.'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change ClassRoom' }),
  ).toBeVisible();
  await expectRequests(labs, 6);

  labs.startAnswer = 'ready';
  await page.getByRole('button', { name: 'Try Again' }).click();
  await expect(labHeader(page)).toContainText('Practice lab');
  await expectRequests(labs, 7);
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

test('a class without a lab can be corrected', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.startAnswer = 'none';
  await openLesson({ asksForClass: true });
  const dialog = page.getByRole('dialog');
  const classId = dialog.getByRole('textbox', { name: 'Class Id' });
  const save = dialog.getByRole('button', { name: 'Save' });
  await classId.fill('wrong-class');
  await save.click();
  await expect(dialog).toContainText('No deployed scenarios found');

  labs.startAnswer = 'ready';
  await classId.fill('right-class');
  await save.click();
  await expect(labHeader(page)).toContainText('Practice lab');
  expect(labs.startRequests.map(({ classId: sent }) => sent)).toEqual([
    'wrong-class',
    'right-class',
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
  await expect(consoleButton(page, 'Workstation')).toBeDisabled();
  await expectConnected(window);
  expect(consoles.connections[0].isOpen).toBe(true);

  // Once it drops there is nothing left to connect to.
  await page.clock.install();
  await consoles.connections[0].lose();
  await expect(window).toContainText('This lab has ended');
  await page.clock.runFor(60_000);
  await expect(window.getByRole('button', { name: 'Reconnect' })).toBeHidden();
  expect(consoles.connections).toHaveLength(1);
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
  await page.getByRole('tab', { name: 'AutoGraders' }).click();
  await expect(labBlock(page)).toContainText('0 of 2 complete');

  await labs.finishTask('Close the port', false);
  await labs.finishTask('Find the file');
  await labs.finishTask('Find the file');
  await expect(labBlock(page)).toContainText('1 of 2 complete');
  expect(saved()).toEqual({ autoGraders: ['Find the file'] });
  expect(saves()).toHaveLength(1);

  await labs.finishTask('Close the port');
  await expect(labBlock(page)).toContainText('2 of 2 complete');
  expect(saved()).toEqual({ autoGraders: ['Find the file', 'Close the port'] });
  expect(saves()).toHaveLength(2);
});
