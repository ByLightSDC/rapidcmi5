import { notSavedYetNoticeMs, savedAgainNoticeMs } from './policy';
import { SaveLine } from './SaveLine';
import { type FakeClock, installFakeClock } from './testSupport/fakeClock';

let clock: FakeClock;
let line: SaveLine;
let states: string[];

/** Starts a request that the test answers. */
function request() {
  let accept: (answer: unknown) => void = () => undefined;
  let refuse: (status?: number) => void = () => undefined;
  const promise = new Promise<unknown>((resolve, reject) => {
    accept = resolve;
    refuse = (status) =>
      reject(status ? { response: { status } } : new Error());
  });
  return {
    promise,
    /** Without a status it is the answer to a completed write. */
    accept: (answer: unknown = { status: 204 }) => {
      accept(answer);
      return clock.settle();
    },
    refuse: (status?: number) => {
      refuse(status);
      return clock.settle();
    },
  };
}

let saveCount: number;
/** Every save has a content of its own, unless the test gives it one. */
function save(content = String(++saveCount)) {
  const write = request();
  line.trackSave(write.promise, content);
  return write;
}

function read() {
  const answer = request();
  line.trackRead(answer.promise);
  return answer;
}

const state = () => line.getState();

beforeEach(() => {
  clock = installFakeClock();
  saveCount = 0;
  line = new SaveLine();
  line.startLoad();
  states = [];
  line.subscribe(() => states.push(state()));
});

afterEach(() => clock.restore());

describe('a single save', () => {
  it('is confirmed only by its answer', async () => {
    const write = save();
    expect(state()).toBe('saving');

    await write.accept();
    await clock.advance(savedAgainNoticeMs);

    expect(states).toEqual(['saving', 'saved']);
  });

  it('is in doubt after the time limit, and an answer still confirms it', async () => {
    const write = save();
    await clock.advance(notSavedYetNoticeMs - 1);
    expect(state()).toBe('saving');
    await clock.advance(1);
    expect(state()).toBe('waiting');
    await clock.advance(600_000);
    expect(state()).toBe('waiting');

    await write.accept();
    expect(state()).toBe('savedAgain');
    await clock.advance(savedAgainNoticeMs);
    expect(states).toEqual(['saving', 'waiting', 'savedAgain', 'saved']);
  });

  it.each([
    ['without a connection', undefined, 'notSaved'],
    ['that is too large', 413, 'notSaved'],
    ['that the server cannot handle', 503, 'notSaved'],
    ['after the session', 401, 'sessionEnded'],
  ])(
    'is not confirmed %s until a later one is accepted',
    async (_name, status, expected) => {
      await save().refuse(status);
      await clock.advance(600_000);
      expect(states).toEqual(['saving', expected]);

      const later = save();
      expect(state()).toBe(expected);
      await later.accept();
      expect(state()).toBe('savedAgain');
      await clock.advance(savedAgainNoticeMs);
      expect(state()).toBe('saved');
    },
  );

  it.each([
    ['a page', { status: 200, data: '<!doctype html>' }],
    ['a success without a body', { status: 200, data: '' }],
    ['a write that is still to be done', { status: 202 }],
    ['an answer without a status', {}],
    ['no answer at all', null],
  ])('is not confirmed by %s, also after a warning', async (_name, answer) => {
    await save().accept(answer);
    expect(states).toEqual(['saving', 'notSaved']);
    await save().accept(answer);
    await clock.advance(600_000);
    expect(states).toEqual(['saving', 'notSaved']);

    await save().accept();
    expect(state()).toBe('savedAgain');
  });

  it('that fails right after saving worked again is not covered by that notice', async () => {
    await save().refuse(503);
    await save().accept();
    expect(state()).toBe('savedAgain');

    await save().refuse(503);
    await clock.advance(600_000);
    expect(state()).toBe('notSaved');
  });

  it('that could not start is not confirmed by an older one', async () => {
    const older = save();
    line.failToSend();
    await older.accept();

    expect(state()).toBe('notSaved');
  });

  it('keeps the reason when a later one fails in another way', async () => {
    await save().refuse(401);
    await save().refuse(503);

    expect(states).toEqual(['saving', 'sessionEnded']);
  });
});

describe('saves that overlap', () => {
  it.each([
    ['in order', [0, 1]],
    ['the other way round', [1, 0]],
  ])('are confirmed only by a later one, answered %s', async (_name, order) => {
    const saves = [save(), save()];
    for (const index of order) await saves[index].accept();
    await clock.advance(600_000);
    expect(states).toEqual(['saving', 'unordered']);

    await save().accept();
    expect(state()).toBe('saved');
  });

  it('are confirmed when both carry the same record', async () => {
    const saves = [save('same'), save('same')];
    await saves[1].accept();
    expect(state()).toBe('saving');
    await saves[0].accept();

    expect(states).toEqual(['saving', 'saved']);
  });

  it('are confirmed when the older one was refused', async () => {
    const older = save();
    const newer = save();
    await older.refuse(400);
    expect(state()).toBe('saving');
    await newer.accept();

    expect(states).toEqual(['saving', 'saved']);
  });

  it.each([
    ['without an answer', undefined],
    ['with an answer that leaves it open', 408],
    ['with an error of the server', 503],
  ])('are in doubt when the older one ends %s', async (_name, status) => {
    const older = save();
    await save().accept();
    await older.refuse(status);

    expect(states).toEqual(['saving', 'notSaved']);
  });

  it('are in doubt when the answer of the older one proves nothing', async () => {
    const older = save();
    await save().accept();
    await older.accept({ status: 202 });

    expect(states).toEqual(['saving', 'notSaved']);
  });

  it('are not confirmed when both fail', async () => {
    const older = save();
    await save().refuse(503);
    await older.refuse(413);

    expect(states).toEqual(['saving', 'notSaved']);
  });

  it('are in doubt while the older one is open', async () => {
    const older = save();
    await save().accept();
    await clock.advance(notSavedYetNoticeMs);
    expect(states).toEqual(['saving', 'waiting']);

    // Nobody knows which of the two arrived last.
    await older.accept();
    expect(state()).toBe('notSaved');
  });
});

describe('a grading', () => {
  it('is not confirmed before it ends, whatever is saved until then', async () => {
    const endGrading = line.trackGrading();
    expect(state()).toBe('saving');
    await clock.advance(notSavedYetNoticeMs);
    expect(state()).toBe('waiting');

    await save().accept();
    expect(state()).toBe('waiting');
    endGrading();
    expect(state()).toBe('savedAgain');
  });

  it('is not confirmed by a save that started before it', async () => {
    const earlier = save();
    line.trackGrading();
    await earlier.accept();

    expect(state()).toBe('saving');
  });

  it('waits for its last save when it ends before the answer', async () => {
    const endGrading = line.trackGrading();
    const write = save();
    endGrading();
    expect(state()).toBe('saving');

    await write.accept();
    expect(states).toEqual(['saving', 'saved']);
  });

  it('that ends without a save is not confirmed until a later one', async () => {
    const endGrading = line.trackGrading();
    endGrading();
    expect(state()).toBe('notSaved');

    await save().accept();
    expect(state()).toBe('savedAgain');
  });

  it('that ends without a save stays in doubt beside one that has a save', async () => {
    const endFirst = line.trackGrading();
    await save().accept();
    const endSecond = line.trackGrading();
    endSecond();
    expect(state()).toBe('saving');

    endFirst();
    expect(state()).toBe('notSaved');
  });
});

describe('a save that waits for the stored record', () => {
  it('is confirmed by the write that follows the read', async () => {
    const answer = read();
    expect(state()).toBe('saving');
    await answer.accept();
    expect(state()).toBe('saving');

    await save().accept();
    expect(states).toEqual(['saving', 'saved']);
  });

  it.each([
    [503, 'notLoaded'],
    [401, 'sessionEnded'],
  ])('is in doubt when the read is refused: %i', async (status, expected) => {
    await read().refuse(status);
    await clock.advance(600_000);

    expect(states).toEqual(['saving', expected]);
  });

  it('is in doubt when the read has no answer', async () => {
    const answer = read();
    await clock.advance(notSavedYetNoticeMs);
    expect(state()).toBe('notLoaded');

    await answer.accept();
    expect(state()).toBe('waiting');
    await save().accept();
    expect(state()).toBe('savedAgain');
  });
});

describe('loading the unit again', () => {
  it('has nothing to tell when everything was confirmed', async () => {
    await save().accept();
    line.startLoad();
    await clock.advance(600_000);

    expect(states).toEqual(['saving', 'saved']);
  });

  it('still tells that earlier work was not confirmed', async () => {
    await save().refuse();
    line.startLoad();
    line.confirmRead();
    expect(state()).toBe('notSaved');

    await save().accept();
    expect(state()).toBe('savedAgain');
  });

  it('tells that a grading was cut off, and ignores its end', async () => {
    const endGrading = line.trackGrading();
    line.startLoad();
    expect(state()).toBe('notSaved');
    endGrading();
    expect(state()).toBe('notSaved');

    await save().accept();
    expect(state()).toBe('savedAgain');
  });

  it('tells that a grading was cut off, also while a save is open', async () => {
    line.trackGrading();
    const older = save();
    line.startLoad();
    expect(state()).toBe('notSaved');

    await older.accept();
    expect(state()).toBe('notSaved');
  });

  it('ignores a read of the earlier load', async () => {
    const answer = read();
    line.startLoad();
    await save().accept();
    expect(state()).toBe('savedAgain');
    await answer.refuse(401);

    expect(state()).toBe('savedAgain');
  });

  it('follows a save of the earlier load, which can still land', async () => {
    const older = save();
    line.startLoad();
    expect(state()).toBe('saving');

    await older.accept();
    expect(state()).toBe('saved');
  });
});
