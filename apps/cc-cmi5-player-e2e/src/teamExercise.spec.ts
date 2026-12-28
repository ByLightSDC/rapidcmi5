import { moveAside, openConsole, pressKey } from './support/consoleWindow';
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
  await moveAside(await openConsole(page, 'Workstation'));
  const second = await openConsole(page, 'Router');
  await pressKey(second, 'a');

  await expect.poll(() => consoles.connections[1].keys).toEqual(pressedA);
  expect(consoles.connections[0].keys).toEqual([]);
  expect(
    consoles.connections.map(({ machine: name, isOpen }) => [name, isOpen]),
  ).toEqual([
    ['Workstation', true],
    ['Router', true],
  ]);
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
