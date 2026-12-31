import {
  consoleWindow,
  expectConnected,
  machineRow,
  openConsole,
  press,
  pressKey,
} from './support/consoleWindow';
import { machine } from './support/labs';
import { expect, test } from './support/test';

const pressedA = [
  [97, true],
  [97, false],
];

test('a team exercise opens a console after sign-on', async ({
  page,
  labs,
  consoles,
  openLesson,
}) => {
  await openLesson({ kind: 'team' });
  await expect(page.getByTestId('team-scenario-ready')).toContainText(
    'Practice lab',
  );
  await expect(page.getByTestId('player-slide-content')).not.toHaveText(
    /\)\s*$/,
  );
  const window = await openConsole(page, 'Workstation');
  await pressKey(window, 'a');

  await expect.poll(() => consoles.connections[0].keys).toEqual(pressedA);
  expect(consoles.connections).toHaveLength(1);
  expect(consoles.logins).toEqual(['sign-on']);
  expect(labs.startRequests).toEqual([]);
});

test('two team exercises on one slide keep their consoles apart', async ({
  page,
  labs,
  consoles,
  openLesson,
}) => {
  labs.list.push({
    name: 'Second lab',
    status: 'Ready',
    machines: [machine('Router')],
    tasks: [],
  });
  await openLesson({ kind: 'team', labs: ['Practice lab', 'Second lab'] });
  await expect(page.getByTestId('team-scenario-ready')).toHaveCount(2);
  const window = await openConsole(page, 'Workstation');
  await expect(window.getByRole('heading')).toHaveText('Practice lab');
  const second = await openConsole(page, 'Router');
  await expect(second.getByRole('heading')).toHaveText('Second lab');
  await pressKey(second, 'a');

  await expect.poll(() => consoles.connections[1].keys).toEqual(pressedA);
  expect(consoles.connections[0].keys).toEqual([]);
  expect(
    consoles.connections.map(({ machine: name, isOpen }) => [name, isOpen]),
  ).toEqual([
    ['Workstation', true],
    ['Router', true],
  ]);

  await press(second, 'Float console');
  await expect(window.getByRole('heading')).toHaveText('Practice lab');
  await expect(second.getByRole('heading')).toHaveText('Second lab');
  await press(second, 'Expand console');
  await press(second, 'Restore console');
  await press(second, 'Dock console');
  expect(consoles.connections).toHaveLength(2);

  await press(second, 'Console options');
  await press(second, 'Reconnect');
  await expect.poll(() => consoles.connections.length).toBe(3);
  await expectConnected(consoleWindow(page, 'Router'));
  expect(consoles.connections[2].machine).toBe('Router');
  expect(consoles.logins).toEqual(['sign-on', 'sign-on', 'sign-on']);
});

test('a team exercise that the learner cannot see gives a warning', async ({
  page,
  labs,
  openLesson,
}) => {
  labs.list = [];
  await openLesson({ kind: 'team' });
  await expect(page.getByTestId('team-scenario-access-alert')).toBeVisible();
  await expect(page.getByTestId('team-scenario-ready')).toBeHidden();
});

test('a team exercise tells only the states that are kept current', async ({
  page,
  labs,
  openLesson,
}) => {
  const ended = {
    ...labs.list[0],
    name: 'Second lab',
    status: 'Stopped' as const,
    machines: [machine('Router', { state: 'Stopped' })],
  };
  labs.list.push(ended);
  await openLesson({ kind: 'team', labs: ['Practice lab', 'Second lab'] });
  const [first, second] = ['Practice lab', 'Second lab'].map((name) =>
    page.getByTestId('team-scenario-ready').filter({ hasText: name }),
  );
  await expect(second).toContainText('Ended');
  await expect(second).toContainText('State when this page was opened');
  await expect(first).toBeVisible();
  await expect(first.getByRole('status')).toHaveCount(0);
  await expect(machineRow(page, 'Router')).toContainText('Stopped');

  await expect(machineRow(page, 'Workstation')).toContainText('Ready');
  await labs.setMachineState('Workstation', 'Stopping');
  await expect(machineRow(page, 'Workstation')).toContainText('Stopping');
});
