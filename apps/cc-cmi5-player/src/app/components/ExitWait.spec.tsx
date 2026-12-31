import Cmi5 from '@xapi/cmi5';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { startVisit, type UnitVisit } from '../delivery/testSupport/unitVisit';
import { cmi5Instance } from '../session/cmi5';
import { setQuizProgress } from '../utils/Cmi5Helpers';
import ExitSlide from './ExitSlide';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('./testSupport/controls').controls,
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
  await visit.wait(4999);
  expect(ends()).toHaveLength(0);
  await visit.wait(1);
  expect(ends()).toHaveLength(1);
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
  expect(button().textContent).toBe('Exit lesson');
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

function enableUnitResults() {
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
}

it('reports the pass while the confirming grade save has no reply', async () => {
  enableUnitResults();
  await visit.openExercise(1);
  for (const index of [0, 2, 3, 4, 5, 6]) await visit.finishSlide(index);
  const older = visit.lms.hold('save');
  await visit.finishSlide(7);
  const grade = visit.lms.hold('save');
  await visit.passExercise(1);
  await visit.step(older.accept);
  const confirmation = visit.lms.hold('save');
  const before = visit.lms.log.length;
  await visit.step(grade.accept);
  expect(confirmation.hasArrived()).toBe(true);
  await visit.wait(60_000);
  const reports = visit.lms.log.slice(before);
  expect(reports).toContain('other POST slidePassing');
  expect(reports).toContain('other POST passed');
  expect(visit.lms.hasOpenSave()).toBe(true);
  expect(window.close).not.toHaveBeenCalled();
  await visit.step(confirmation.accept);
  expect(visit.isFinishedWorkStored()).toBe(true);
});

it('offers a choice after the LMS refuses the result and its retries', async () => {
  const result = visit.lms.hold('passed');
  enableUnitResults();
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

it('sends the end after the confirmation of overlapping slide saves', async () => {
  const first = visit.lms.hold('save');
  await visit.finishSlide(1);
  await visit.finishSlide(2);
  const confirmation = visit.lms.hold('save');
  visit.lms.answerAll('terminated', 403);
  await press();
  expect(ends()).toHaveLength(0);
  await visit.step(first.accept);
  expect(confirmation.hasArrived()).toBe(true);
  await visit.wait(100);
  expect(ends()).toHaveLength(0);
  expect(window.close).not.toHaveBeenCalled();
  await visit.step(confirmation.accept);
  await visit.wait(100);
  expect(visit.storedSlides()).toEqual([1, 2]);
  expect(ends()).toHaveLength(1);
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

it('sends the end once when the page closes before the saves are confirmed', async () => {
  const save = visit.lms.hold('save');
  // A refused end is forgotten, so the next test starts anew.
  visit.lms.answerAll('terminated', 403);
  await visit.finishSlide(1);
  await press();
  await visit.wait(1000);
  expect(ends()).toHaveLength(0);
  fireEvent(document, new Event('visibilitychange'));
  expect(ends()).toHaveLength(0);
  fireEvent(window, new Event('pagehide'));
  expect(ends()).toHaveLength(1);
  // A page that the browser keeps alive after all does not send it again.
  await visit.step(save.accept);
  await visit.wait(6000);
  fireEvent(window, new Event('pagehide'));
  expect(ends()).toHaveLength(1);
});

it('waits for progress and the last quiz position when the end arrives first', async () => {
  const save = visit.lms.hold('save');
  const end = visit.lms.hold('terminated');
  await visit.finishSlide(1);
  const earlier = visit.lms.hold('other');
  const place = (currentQuestion: number) =>
    visit.step(() =>
      setQuizProgress({ quizId: 'last', slideNumber: 1, currentQuestion }),
    );
  await place(21);
  expect(earlier.hasArrived()).toBe(true);
  await place(22);
  await press();
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed your progress, your answers, and the end of the lesson yet. You can wait, or exit now and risk losing work.',
  );
  expect(button().textContent).toBe('Exit Anyway');
  await visit.step(end.accept);
  await visit.wait(100);
  expect(window.close).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toBe(
    'The LMS has not confirmed your progress and your answers yet. You can wait, or exit now and risk losing work.',
  );
  cleanup();
  render(<ExitSlide />);
  await visit.wait(5000);
  expect(screen.getByRole('alert').textContent).toMatch(/progress/i);
  await visit.step(save.accept);
  await visit.wait(100);
  expect(screen.getByRole('alert').textContent).toMatch(/your answers/);
  expect(window.close).not.toHaveBeenCalled();
  const final = visit.lms.hold('other');
  await visit.step(earlier.accept);
  expect(final.hasArrived()).toBe(true);
  await visit.wait(100);
  expect(screen.getByRole('alert').textContent).toMatch(/your answers/);
  await visit.step(final.accept);
  await visit.wait(100);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('status').textContent).toBe(settled);
  expect(button().textContent).toBe('Exit lesson');
  expect(window.close).not.toHaveBeenCalled();
  await press();
  expect(window.close).toHaveBeenCalledTimes(1);
  expect(ends()).toHaveLength(1);
});
