import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { notSavedYetNoticeMs, savedAgainNoticeMs } from '../delivery/policy';
import { startVisit, type UnitVisit } from '../delivery/testSupport/unitVisit';
import ExitSlide from './ExitSlide';

// The package entry loads every editor plugin, which Jest cannot parse. The exit
// page needs only the button, and the store needs the reducers.
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('./testSupport/controls').controls,
  ButtonMainUi: jest.requireActual(
    '../../../../../packages/ui/src/lib/utility/buttons',
  ).ButtonMainUi,
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

const sentences = {
  nothingYet: 'You have not finished anything in this visit yet',
  saved: 'Your completion and scores are saved.',
  saving: 'Saving your lesson progress…',
  test: 'This is a test. Nothing is saved',
  waiting: 'Your latest lesson progress is not confirmed yet.',
  notSaved: 'Your latest lesson progress could not be confirmed.',
  notLoaded: 'Your earlier lesson progress is not loaded',
  sessionEnded: 'Your session has ended',
};
const longTimeMs = 600_000;
const signInPage = '<!doctype html><title>Sign in</title>';

let visit: UnitVisit;
/** Every sentence that the learner could read, in order. */
let shown: string[];
let observer: MutationObserver;

const page = () => screen.getByTestId('player-exit-slide');
const warning = () => page().querySelector('.MuiAlert-standardWarning');
const words = () =>
  Object.entries(sentences)
    .filter(([, sentence]) => page().textContent?.includes(sentence))
    .map(([name]) => name)
    .join(' and ');

function openExitPage(options?: Parameters<typeof startVisit>[0]) {
  visit = startVisit(options);
  render(<ExitSlide />);
  shown = [words()];
  observer = new MutationObserver(() => {
    if (shown[shown.length - 1] !== words()) shown.push(words());
    // The page may say it only when it is true, whatever a test does.
    if (words() === 'saved' && !visit.isFinishedWorkStored()) {
      shown.push('untrue');
    }
  });
  observer.observe(page(), {
    characterData: true,
    childList: true,
    subtree: true,
  });
}

afterEach(async () => {
  observer.disconnect();
  await visit.end();
});

describe('the exit page after the unit is loaded', () => {
  beforeEach(async () => {
    openExitPage();
    await visit.openUnit();
    expect(words()).toBe('saved');
    shown = [];
  });

  it('says saved only after the save is accepted', async () => {
    const save = visit.lms.hold('save');
    await visit.finishSlide(1);
    expect(save.hasArrived()).toBe(true);
    expect(words()).toBe('saving');

    await visit.step(save.accept);
    expect(shown).toEqual(['saving', 'saved']);
    expect(visit.storedSlides()).toEqual([1]);
  });

  it.each([
    [400, 'notSaved'],
    [413, 'notSaved'],
    [503, 'notSaved'],
    [401, 'sessionEnded'],
  ])(
    'does not say saved after a rejected save, and sends nothing by itself: %i',
    async (status, expected) => {
      expect(warning()).toBeNull();
      visit.lms.answerAll('save', status);
      await visit.finishSlide(1);
      expect(warning()?.textContent).toBe(
        page().querySelector('p, .MuiAlert-message')?.textContent,
      );
      const requests = visit.lms.log.length;
      await visit.wait(longTimeMs);
      expect(shown).toEqual(['saving', expected]);
      expect(visit.storedSlides()).toEqual([]);
      expect(visit.lms.log).toHaveLength(requests);

      visit.lms.acceptAgain('save');
      await visit.finishSlide(2);
      expect(shown).toEqual(['saving', expected, 'saved']);
      expect(visit.storedSlides()).toEqual([1, 2]);
    },
  );

  it.each([
    ['a page, as after a sign-in that has run out', 200, signInPage],
    ['a success that is still to be done', 202, undefined],
    ['a success that is not the one for a stored record', 200, undefined],
    ['an empty object', 200, {}],
  ])(
    'does not say saved after an answer that proves nothing: %s',
    async (_name, status, body) => {
      visit.lms.answerAll('save', status, body);
      await visit.finishSlide(1);
      expect(shown).toEqual(['saving', 'notSaved']);
      expect(visit.storedSlides()).toEqual([]);

      // A warning stays too, whatever comes next.
      visit.lms.answerAll('save', 503);
      await visit.finishSlide(2);
      visit.lms.answerAll('save', status, body);
      await visit.finishSlide(3);
      await visit.wait(longTimeMs);
      expect(shown).toEqual(['saving', 'notSaved']);
      expect(visit.storedSlides()).toEqual([]);

      visit.lms.acceptAgain('save');
      await visit.finishSlide(4);
      expect(shown).toEqual(['saving', 'notSaved', 'saved']);
      expect(visit.storedSlides()).toEqual([1, 2, 3, 4]);
    },
  );

  it('does not say saved after an answer from another address', async () => {
    visit.lms.redirectAll('save');
    await visit.finishSlide(1);
    expect(shown).toEqual(['saving', 'notSaved']);
    expect(visit.storedSlides()).toEqual([]);

    // A warning stays too.
    await visit.finishSlide(2);
    await visit.wait(longTimeMs);
    expect(shown).toEqual(['saving', 'notSaved']);
    expect(visit.storedSlides()).toEqual([]);

    visit.lms.acceptAgain('save');
    await visit.finishSlide(3);
    expect(shown).toEqual(['saving', 'notSaved', 'saved']);
    expect(visit.storedSlides()).toEqual([1, 2, 3]);
  });

  it('says that a save without an answer is not confirmed', async () => {
    const save = visit.lms.hold('save');
    await visit.finishSlide(1);
    const requests = visit.lms.log.length;
    await visit.wait(notSavedYetNoticeMs - 1);
    expect(words()).toBe('saving');
    await visit.wait(longTimeMs);
    expect(words()).toBe('waiting');
    expect(visit.lms.log).toHaveLength(requests);

    await visit.step(save.accept);
    expect(shown).toEqual(['saving', 'waiting', 'saved']);
    expect(visit.storedSlides()).toEqual([1]);
  });

  it('confirms the newest slide record when the older one lands last', async () => {
    const saves = visit.lms.countSaves();
    const older = visit.lms.hold('save');
    const newer = visit.lms.hold('save');
    await visit.finishSlide(1);
    await visit.finishSlide(2);
    await visit.step(newer.accept);
    const confirmation = visit.lms.hold('save');
    await visit.step(older.accept);
    expect(confirmation.hasArrived()).toBe(true);
    expect(visit.storedSlides()).toEqual([1]);
    expect(words()).not.toBe('saved');
    await visit.step(confirmation.accept);
    expect(visit.storedSlides()).toEqual([1, 2]);
    expect(words()).toBe('saved');
    expect(shown).not.toContain('untrue');
    expect(visit.lms.countSaves() - saves).toBe(3);

    await visit.finishSlide(3);
    expect(words()).toBe('saved');
    expect(visit.storedSlides()).toEqual([1, 2, 3]);
  });

  it('does not doubt the newest save when only an older one is refused', async () => {
    const older = visit.lms.hold('save');
    await visit.finishSlide(1);
    await visit.finishSlide(2);
    await visit.step(() => older.answer(400));

    // The first save was refused, so the newer one and its confirmation both count.
    expect(shown).toEqual(['saving', 'saved', 'saving', 'saved']);
    expect(visit.storedSlides()).toEqual([1, 2]);
  });

  it('does not say that work is lost when only the answer of the save is', async () => {
    const save = visit.lms.hold('save');
    await visit.finishSlide(1);
    await visit.step(save.loseAnswer);

    expect(visit.isRecordStored()).toBe(true);
    expect(words()).toBe('notSaved');
    expect(page().textContent).not.toMatch(/lost|not saved/);
  });

  it('does not say saved while an answer is graded', async () => {
    let endGrading: () => void = () => undefined;
    await visit.step(() => {
      endGrading = visit.startGrading(1);
    });
    expect(words()).toBe('saving');

    await visit.finishSlide(1);
    await visit.step(() => endGrading());
    expect(shown).toEqual(['saving', 'saved']);
    expect(visit.isRecordStored()).toBe(true);
  });

  it('does not say saved when the unit is loaded again during a grading', async () => {
    let endGrading: () => void = () => undefined;
    await visit.step(() => {
      endGrading = visit.startGrading(1);
    });
    await visit.openUnit();
    expect(words()).toBe('notSaved');

    // The grading belongs to the earlier load, so nothing waits for its end.
    await visit.finishSlide(2);
    await visit.step(() => endGrading());
    expect(shown).toEqual(['saving', 'notSaved', 'saved']);
  });

  it('does not say saved before the slide of a solved exercise is credited', async () => {
    const statement = visit.lms.hold('slidePassing');
    await visit.passExercise(2);
    await visit.finishSlide(1);
    expect(statement.hasArrived()).toBe(true);
    expect(visit.storedSlides()).toEqual([1]);
    await visit.wait(longTimeMs);
    expect(shown).toEqual(['saving', 'waiting']);

    await visit.step(statement.accept);
    expect(shown).toEqual(['saving', 'waiting', 'saved']);
    expect(visit.storedSlides()).toEqual([1, 2]);
  });

  it.each(['newer refused', 'older reply lost'])(
    'confirms overlapping progress after a failure (%s)',
    async (failure) => {
      await visit.passExercise(0);
      const older = visit.lms.hold('save');
      await visit.finishSlide(1);
      const newer = visit.lms.hold('save');
      await visit.finishSlide(2);
      if (failure === 'newer refused') {
        await visit.step(() => newer.answer(503));
        await visit.step(older.accept);
      } else {
        await visit.step(newer.accept);
        await visit.step(older.loseAnswer);
      }
      expect(visit.isFinishedWorkStored()).toBe(true);
      expect(words()).toBe('saved');
      expect(shown).not.toContain('untrue');
    },
  );

  describe('never says saved when the newest save fails and its confirmation', () => {
    type Save = ReturnType<UnitVisit['lms']['hold']>;

    it.each<[string, (save: Save) => void, string]>([
      ['has no connection', (save) => save.disconnect(), 'notSaved'],
      ['meets an error of the server', (save) => save.answer(500), 'notSaved'],
      ['is one request too many', (save) => save.answer(429), 'notSaved'],
      ['is refused', (save) => save.answer(403), 'notSaved'],
      ['comes after the session', (save) => save.answer(401), 'sessionEnded'],
    ])('%s', async (_name, endLast, expected) => {
      const saves = visit.lms.countSaves();
      const older = visit.lms.hold('save');
      const newer = visit.lms.hold('save');
      await visit.finishSlide(1);
      await visit.finishSlide(2);
      const confirmation = visit.lms.hold('save');
      await visit.step(older.accept);
      await visit.step(() => endLast(newer));
      expect(confirmation.hasArrived()).toBe(true);
      await visit.step(() => endLast(confirmation));
      await visit.wait(longTimeMs);

      expect(visit.lms.countSaves() - saves).toBe(3);
      expect(visit.storedSlides()).toEqual([1]);
      expect(shown).toEqual(['saving', expected]);
    });
  });

  it('keeps the warning on a slide that sends no save, and on the exit page', async () => {
    visit.lms.answerAll('save', 503);
    await visit.finishSlide(1);
    visit.lms.acceptAgain('save');
    const saves = visit.lms.countSaves();
    await visit.openExercise(2);
    await visit.openExitTab();

    expect(visit.lms.countSaves()).toBe(saves);
    expect(shown).toEqual(['saving', 'notSaved']);
    expect(page().textContent).toContain(
      'You may have to repeat your last steps.',
    );
  });
});

describe('the exit page after a slide that is open but not finished', () => {
  beforeEach(() => openExitPage());

  it('promises nothing about a view that was never sent', async () => {
    await visit.openUnit();
    await visit.finishSlide(1);
    const saves = visit.lms.countSaves();
    await visit.openExercise(2);

    expect(visit.lms.countSaves()).toBe(saves);
    expect(visit.isRecordStored()).toBe(false);
    expect(words()).toBe('saved');
    expect(page().textContent).toContain(
      'You may have to enter your answers again, and repeat what you only opened or did not submit.',
    );
  });

  it('does not say saved when no save was ever made', async () => {
    const read = visit.lms.hold('read');
    await visit.openUnit();
    await visit.openExercise(1);
    await visit.openExitTab();
    expect(words()).toBe('nothingYet');

    await visit.step(read.accept);
    expect(visit.lms.countSaves()).toBe(0);
    expect(words()).toBe('nothingYet');
  });

  it('says saved when the stored record holds all finished work', async () => {
    visit.seedEarlierVisit(4);
    const read = visit.lms.hold('read');
    await visit.openUnit();
    await visit.openExitTab();
    expect(words()).not.toBe('saved');

    await visit.step(read.accept);
    expect(visit.storedSlides()).toEqual([4]);
    expect(words()).toBe('saved');
  });

  it('does not say saved when a save could not start', async () => {
    await visit.openUnit();
    visit.loseClient();
    await visit.finishSlide(1);

    expect(visit.storedSlides()).toEqual([]);
    expect(words()).toBe('notSaved');
  });
});

describe('the exit page when the stored record could not be read', () => {
  beforeEach(() => {
    openExitPage();
    visit.seedEarlierVisit(4);
  });

  it.each([
    [503, 'notLoaded'],
    [401, 'sessionEnded'],
  ])(
    'says that new work is not confirmed until a later save: %i',
    async (status, expected) => {
      visit.lms.answerAll('read', status);
      await visit.openUnit();
      await visit.finishSlide(1);
      const requests = visit.lms.log.length;
      await visit.wait(longTimeMs);
      expect(words()).toBe(expected);
      expect(visit.lms.log).toHaveLength(requests);
      expect(visit.lms.countSaves()).toBe(0);

      visit.lms.acceptAgain('read');
      await visit.finishSlide(2);
      await visit.finishSlide(3);
      await visit.wait(savedAgainNoticeMs);
      expect(words()).toBe('saved');
      expect(shown).not.toContain('untrue');
      expect(visit.storedSlides()).toEqual([1, 2, 3, 4]);
    },
  );

  it('says so when the read has no answer', async () => {
    const read = visit.lms.hold('read');
    await visit.openUnit();
    await visit.finishSlide(1);
    expect(words()).toBe('saving');
    await visit.wait(notSavedYetNoticeMs);
    expect(words()).toBe('notLoaded');

    await visit.step(read.accept);
    await visit.finishSlide(2);
    expect(words()).toBe('saved');
    expect(shown).not.toContain('untrue');
    expect(visit.storedSlides()).toEqual([1, 2, 4]);
  });
});

it('leaves the text of a test to the frame, and promises nothing', async () => {
  openExitPage({ isTest: true });
  await visit.openUnit();
  await visit.finishSlide(1);
  await visit.wait(longTimeMs);

  expect(shown).toEqual(['']);
  expect(page().textContent).toBe('Lesson summaryExit Course');
  expect(visit.lms.log).toEqual([]);
});

it('keeps the lesson ended on this page once its end was sent', async () => {
  const close = jest.spyOn(window, 'close').mockImplementation(() => undefined);
  const exitButton = () => screen.getByRole('button', { name: 'Exit Course' });
  const press = () => visit.step(() => fireEvent.click(exitButton()));
  /** The learner goes to another slide and back. */
  const comeBack = () => {
    cleanup();
    render(<ExitSlide />);
  };
  const ends = () =>
    visit.lms.log.filter((entry) => entry.endsWith('terminated'));
  const ended = 'This lesson has ended. You can close this tab.';
  openExitPage();
  await visit.openUnit();
  await visit.finishSlide(1);

  // An end that could not be sent can be tried again.
  visit.lms.answerAll('terminated', 503);
  await press();
  expect(close).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status').textContent).toBe('');
  await visit.wait(longTimeMs);
  expect(screen.getByRole('status').textContent).toBe(ended);
  comeBack();
  visit.lms.acceptAgain('terminated');
  const sending = visit.lms.hold('terminated');
  await press();
  expect(ends()).toHaveLength(2);

  // The learner comes back while the end is still on its way.
  comeBack();
  expect(screen.getByRole('button').hasAttribute('disabled')).toBe(true);
  await visit.step(sending.accept);
  expect(screen.getByRole('status').textContent).toBe(ended);

  comeBack();
  expect(screen.getByRole('status').textContent).toBe(ended);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText('Lesson summary')).toBeNull();
  expect(ends()).toHaveLength(2);
  close.mockRestore();
});
