import Cmi5 from '@xapi/cmi5';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { startVisit, type UnitVisit } from '../delivery/testSupport/unitVisit';
import { cmi5Instance } from '../session/cmi5';
import { setQuizProgress } from '../utils/Cmi5Helpers';
import ExitSlide from './ExitSlide';

jest.mock('@rapid-cmi5/ui', () => ({
  ButtonMainUi: jest.requireActual(
    '../../../../../packages/ui/src/lib/utility/buttons',
  ).ButtonMainUi,
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

let visit: UnitVisit;
const button = () => screen.getByRole('button');
const press = () => visit.step(() => fireEvent.click(button()));
const ends = () =>
  visit.lms.log.filter((entry) => entry.endsWith('terminated'));

beforeEach(async () => {
  jest.spyOn(window, 'close').mockImplementation(() => undefined);
  visit = startVisit();
  render(<ExitSlide />);
  await visit.openUnit();
});

afterEach(async () => {
  cleanup();
  await visit.end();
  jest.restoreAllMocks();
});

it('offers a way out after five seconds without an end confirmation', async () => {
  const end = visit.lms.hold('terminated');
  await press();
  await visit.wait(4999);
  expect(button().hasAttribute('disabled')).toBe(true);
  await visit.wait(1);
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed the end of the lesson yet. You can wait or exit now.',
  );
  expect(button().textContent).toBe('Exit Anyway');
  expect(window.close).not.toHaveBeenCalled();
  await press();
  expect(ends()).toHaveLength(1);
  expect(window.close).toHaveBeenCalledTimes(1);
  await visit.step(end.disconnect);
  expect(window.close).toHaveBeenCalledTimes(1);
});

it('offers to wait for the end in review without a progress warning', async () => {
  const data = cmi5Instance.getLaunchData();
  Object.assign(cmi5Instance, {
    getLaunchData: () => ({ ...data, launchMode: 'Review' }),
  });
  visit.lms.hold('terminated');
  await press();
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed the end of the lesson yet. You can wait or exit now.',
  );
  expect(window.close).not.toHaveBeenCalled();
  expect(button().textContent).toBe('Exit Anyway');
  await press();
  expect(ends()).toHaveLength(1);
  expect(window.close).toHaveBeenCalledTimes(1);
});

it('does not navigate away from another slide when a late reply arrives', async () => {
  const end = visit.lms.hold('terminated');
  await press();
  cleanup();
  await visit.step(end.disconnect);
  await visit.wait(5000);
  expect(window.close).not.toHaveBeenCalled();
});

it('names the pending answers as well as the end', async () => {
  const save = visit.lms.hold('save');
  await visit.finishSlide(1);
  const answers = visit.lms.hold('other');
  await visit.step(() =>
    setQuizProgress({ quizId: 'quiz', slideNumber: 1, answers: [] }),
  );
  expect(answers.hasArrived()).toBe(true);
  visit.lms.hold('terminated');
  await press();
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed your progress, your answers, and the end of the lesson yet. You can wait, or exit now and risk losing work.',
  );
  await visit.step(save.accept);
  await visit.wait(100);
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed your answers and the end of the lesson yet. You can wait, or exit now and risk losing work.',
  );
  await visit.step(answers.accept);
  await visit.wait(100);
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed the end of the lesson yet. You can wait or exit now.',
  );
});

const settled = 'There is nothing left to wait for. You can leave now.';

function expectChoice() {
  expect(screen.getByRole('status').textContent).toBe(settled);
  expect(screen.getByRole('status').classList).toContain(
    'MuiAlert-standardInfo',
  );
  expect(button().textContent).toBe('Exit Course');
  expect(window.close).not.toHaveBeenCalled();
}

it('offers a choice when the LMS refuses answers after the warning', async () => {
  const answers = visit.lms.hold('other');
  await visit.step(() =>
    setQuizProgress({ quizId: 'quiz', slideNumber: 1, answers: [] }),
  );
  visit.lms.answerAll('terminated', 403);
  await press();
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toMatch(/your answers/);
  await visit.step(() => answers.answer(403));
  await visit.wait(100);
  expectChoice();
});

it('offers a choice after the LMS refuses the result and its retries', async () => {
  const result = visit.lms.hold('passed');
  const client = cmi5Instance.xapi;
  Object.assign(cmi5Instance, {
    launchData: cmi5Instance.getLaunchData(),
    launchParameters: cmi5Instance.getLaunchParameters(),
    initializedDate: new Date(),
    complete: Cmi5.prototype.complete,
    pass: Cmi5.prototype.pass,
    sendXapiStatement: (statement: Parameters<Cmi5['sendXapiStatement']>[0]) =>
      client?.sendStatement({ statement }),
  });
  visit.lms.answerAll('passed', 403);
  visit.lms.answerAll('completed', 403);
  visit.lms.answerAll('terminated', 403);
  for (let i = 0; i < 8; i++) await visit.finishSlide(i);
  await press();
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toMatch(/your result/);
  await visit.step(() => result.answer(403));
  await visit.wait(9000);
  expect(
    visit.lms.log.filter((entry) => entry.endsWith('passed')),
  ).toHaveLength(3);
  expectChoice();
});

it('offers a choice when the LMS refuses the end after the warning', async () => {
  const end = visit.lms.hold('terminated');
  await press();
  await visit.wait(5000);
  expect(button().textContent).toBe('Exit Anyway');
  await visit.step(() => end.answer(403));
  expectChoice();
  await press();
  expect(ends()).toHaveLength(1);
  expect(window.close).toHaveBeenCalledTimes(1);
});

it('shows a later save failure in place of the message that waiting is over', async () => {
  const end = visit.lms.hold('terminated');
  await press();
  await visit.wait(5000);
  await visit.step(() => end.answer(403));
  expect(screen.getByRole('status').textContent).toContain(
    'You can leave now.',
  );
  visit.lms.answerAll('save', 503);
  await visit.finishSlide(1);
  expect(screen.getByText(/could not be confirmed/)).toBeTruthy();
  expect(screen.queryByText(settled)).toBeNull();
  expect(window.close).not.toHaveBeenCalled();
});

it('closes immediately once both overlapping saves are accepted', async () => {
  const first = visit.lms.hold('save');
  await visit.finishSlide(1);
  await visit.finishSlide(2);
  await visit.step(first.accept);
  expect(screen.getByText(/could not be confirmed/)).toBeTruthy();
  visit.lms.answerAll('terminated', 403);
  await press();
  expect(window.close).toHaveBeenCalledTimes(1);
});

it('immediately offers to leave with the session ended message', async () => {
  visit.lms.answerAll('save', 401);
  await visit.finishSlide(1);
  const message = screen.getByText(/Your session has ended/).textContent;
  visit.lms.answerAll('terminated', 403);
  await press();
  expect(button().textContent).toBe('Exit Anyway');
  expect(screen.getByRole('alert').textContent).toBe(message);
  expect(window.close).not.toHaveBeenCalled();
});

it('names an unanswered unit result even after progress is stored', async () => {
  const result = visit.lms.hold('passed');
  Object.assign(cmi5Instance, {
    pass: () =>
      fetch('https://lms.example.com/xapi/statements', {
        method: 'POST',
        body: JSON.stringify({ verb: { id: 'passed' } }),
      }),
  });
  for (let i = 0; i < 8; i++) await visit.finishSlide(i);
  expect(result.hasArrived()).toBe(true);
  visit.lms.hold('terminated');
  await press();
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toMatch(/result/i);
  await visit.step(result.accept);
});

it.each(['save', 'read'] as const)(
  'offers an immediate choice after a failed %s when the end settles',
  async (request) => {
    visit.lms.answerAll(request, 503);
    if (request === 'read') {
      visit.seedEarlierVisit(4);
      await visit.openUnit();
    }
    await visit.finishSlide(1);
    const warning = screen.getByText(
      request === 'read' ? /not loaded/ : /could not be confirmed/,
    ).textContent;
    const end = visit.lms.hold('terminated');
    await press();
    expect(button().hasAttribute('disabled')).toBe(true);
    await visit.step(end.disconnect);
    expect(button().textContent).toBe('Exit Anyway');
    expect(screen.getByRole('alert').textContent).toBe(warning);
    expect(window.close).not.toHaveBeenCalled();
    await press();
    expect(window.close).toHaveBeenCalledTimes(1);
    expect(ends()).toHaveLength(1);
  },
);

it('waits for a progress save even when the end arrives first', async () => {
  const save = visit.lms.hold('save');
  const end = visit.lms.hold('terminated');
  await visit.finishSlide(1);
  await press();
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed your progress and the end of the lesson yet. You can wait, or exit now and risk losing work.',
  );
  expect(button().textContent).toBe('Exit Anyway');
  await visit.step(end.accept);
  await visit.wait(100);
  expect(window.close).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed your progress yet. You can wait, or exit now and risk losing work.',
  );
  cleanup();
  render(<ExitSlide />);
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toMatch(/progress/i);
  await visit.step(save.accept);
  await visit.wait(100);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('status').textContent).toBe(settled);
  expect(button().textContent).toBe('Exit Course');
  expect(window.close).not.toHaveBeenCalled();
  await press();
  expect(window.close).toHaveBeenCalledTimes(1);
  expect(ends()).toHaveLength(1);
});
