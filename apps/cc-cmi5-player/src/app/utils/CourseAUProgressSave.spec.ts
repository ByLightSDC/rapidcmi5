import type { CourseAU } from '@rapid-cmi5/cmi5-build-common';
import type { CourseAUProgress } from '../types/CourseAUProgress';

/**
 * Runs the real resume, statement and reducer code against a stubbed LRS
 * client, so that each test covers a save path from the learner's action to the
 * stored progress document.
 */
const PROGRESS_STATE_ID = 'https://example.com/course/states/courseAUProgress';

const mockClient = {
  getState: jest.fn(),
  createState: jest.fn(),
  sendStatement: jest.fn(),
};

const mockCmi5 = {
  xapi: mockClient,
  getLaunchParameters: () => ({
    actor: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
    activityId: 'https://example.com/course',
    registration: 'registration-id',
  }),
  getLaunchData: () => ({
    launchMode: 'Normal',
    contextTemplate: { extensions: {}, contextActivities: {} },
  }),
  getAuthToken: () => 'token',
  progress: jest.fn(),
  pass: jest.fn(),
  complete: jest.fn(),
  fail: jest.fn(),
};

const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

jest.mock('../session/cmi5', () => ({ cmi5Instance: mockCmi5 }));
jest.mock('../debug', () => ({ logger: mockLogger }));
jest.mock('./DevMode', () => ({ checkForDevMode: () => false }));
jest.mock('@rapid-cmi5/ui', () => ({
  config: { AUTH_URL: 'https://example.com/auth' },
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  getValidDirectiveMap: (content: string) => ({
    quiz: content.startsWith('quiz:')
      ? content
          .slice(5)
          .split(',')
          .map((quiz) => {
            const [cmi5QuizId, completionRequired = 'passed'] = quiz.split('=');
            return { cmi5QuizId, completionRequired };
          })
      : [],
    ctf: [],
    codeRunner: [],
    scenario: [],
    consoles: [],
  }),
  parseCourseDataYaml: () => ({}),
  parseAuConfigJson: (content: unknown) => content,
}));
// The content loader is a hook, but only its load function matters here.
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: (value: unknown) => [value, () => undefined],
}));
jest.mock('react-redux', () => ({
  useDispatch: () => jest.requireMock('../redux/store').store.dispatch,
}));
// The scoring rules have their own tests. Here the score is simply given.
jest.mock('./Cmi5Helpers', () => ({
  ...jest.requireActual('./Cmi5Helpers'),
  calculateQuizScore: (_content: unknown, { raw }: { raw: number }) => ({
    raw,
    min: 0,
    max: 100,
  }),
  sendDetailedInteractionStatements: () => Promise.resolve(),
}));
jest.mock('../redux/store', () => {
  const { configureStore } = jest.requireActual('@reduxjs/toolkit');
  const au = jest.requireActual('../redux/auReducer').default;
  const navigation = jest.requireActual('../redux/navigationReducer').default;
  const progressNotification = jest.requireActual(
    '../redux/progressNotificationReducer',
  ).default;
  return {
    store: configureStore({
      reducer: { au, navigation, progressNotification },
    }),
  };
});

const auJson = {
  auName: 'Test AU',
  dirPath: 'test-au',
  moveOn: 'CompletedOrPassed',
  slides: [
    { slideTitle: 'One', filepath: 'one.md', content: '# One' },
    { slideTitle: 'Two', filepath: 'two.md', content: '# Two' },
    { slideTitle: 'Quiz A', filepath: 'quiz-a.md', content: 'quiz:a' },
    { slideTitle: 'Quiz B', filepath: 'quiz-b.md', content: 'quiz:b' },
  ],
} as unknown as CourseAU;

const ONE = 0;
const TWO = 1;
const QUIZ_A = 2;
const QUIZ_B = 3;

/** Loads fresh modules, because the player keeps the session state in them. */
async function loadPlayer(unit: CourseAU = auJson) {
  jest.resetModules();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    text: async () => '',
    json: async () => unit,
  });
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { store } = require('../redux/store');
  const { setActiveTab } = require('../redux/navigationReducer');
  const {
    useAuContent: createContentLoader,
  } = require('../hooks/useAuContent');
  const helpers = require('./CourseAUProgressHelpers');
  const au = require('./AuUtils');
  const statements = require('./LmsStatementManager');
  /* eslint-enable @typescript-eslint/no-var-requires */

  // The content loader puts a blank record in the store before the resume. A
  // remounted player runs it again in the same module instance.
  const loadContent: () => Promise<void> = createContentLoader().loadContent;
  await loadContent();

  return {
    loadContent,
    unitResult: () => store.getState().progressNotification.unitResult,
    activeTab: (): number => store.getState().navigation.activeTab,
    helpers: helpers as typeof import('./CourseAUProgressHelpers'),
    verbs: statements.RANGEOS_VERBS as Record<string, string>,
    progress: (): CourseAUProgress => store.getState().au.courseAUProgress,
    resume: (initialized = { current: false }): Promise<void> =>
      au.resumeAU(store.dispatch, initialized, unit),
    /** Opens a slide as the player does, which records it only once allowed. */
    openSlide: (index: number, initialized: { current: boolean }) => {
      store.dispatch(setActiveTab(index));
      if (initialized.current) {
        au.progressAU(index, true, auJson, store.dispatch, store.getState);
      }
    },
    readSlide: (index: number) =>
      au.recordSlideEngagement(
        index,
        'dwell_complete',
        unit,
        store.dispatch,
        store.getState,
      ),
    setProgress: (index: number) =>
      au.progressAU(index, true, auJson, store.dispatch, store.getState),
    /** What the player does when it moves to a slide with an activity. */
    viewActivitySlide: (index: number) =>
      au.progressAU(index, false, auJson, store.dispatch, store.getState),
    submitQuiz: (index: number, score: number) =>
      statements.handleActivityScoring(
        {
          activityData: {
            activityType: 'Quiz',
            activityContent: {
              cmi5QuizId: index === QUIZ_A ? 'a' : 'b',
              passingScore: 70,
              questions: [],
            },
            scoreData: { raw: score },
          },
          slideGuid: null,
          slideIndex: index,
        },
        store.dispatch,
        store.getState,
      ),
  };
}

type Player = Awaited<ReturnType<typeof loadPlayer>>;

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

const unavailable = () => Promise.reject({ response: { status: 503 } });
const missing = () => Promise.reject({ response: { status: 404 } });
const missingWith = (data: unknown) => () =>
  Promise.reject({ response: { status: 404, data } });
const found = (record: unknown) => () => Promise.resolve({ data: record });

/** A read that stays pending until the test answers it. */
function pendingRead() {
  let answer: (record: unknown) => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const response = new Promise((resolve, reject) => {
    answer = (record) => resolve({ data: record });
    fail = reject;
  });
  return {
    read: () => response,
    answer: (record: unknown) => answer(record),
    fail: (error: unknown) => fail(error),
  };
}

type PendingRead = ReturnType<typeof pendingRead>;

/** Scripts the reads of the progress document. The last one repeats. */
function scriptReads(...reads: Array<() => Promise<unknown>>) {
  let next = 0;
  mockClient.getState.mockImplementation(({ stateId }) =>
    stateId === PROGRESS_STATE_ID
      ? reads[Math.min(next++, reads.length - 1)]()
      : missing(),
  );
}

const reads = () =>
  mockClient.getState.mock.calls.filter(
    ([request]) => request.stateId === PROGRESS_STATE_ID,
  );

const saved = (): CourseAUProgress[] =>
  mockClient.createState.mock.calls
    .filter(([request]) => request.stateId === PROGRESS_STATE_ID)
    .map(([request]) => request.state);

const lastSaved = () => saved()[saved().length - 1];

const statementVerbs = () =>
  mockClient.sendStatement.mock.calls.map(
    ([{ statement }]) => statement.verb.id as string,
  );

const quizKey = (index: number) =>
  index === QUIZ_A ? 'quiz-a.md::a' : 'quiz-b.md::b';

/** Builds the document that an earlier session left in the LRS. */
function storedRecord(
  player: Player,
  done: { slides?: number[]; quizzes?: Record<number, boolean> },
) {
  const record = player.helpers.initializeCourseAUProgress({ auJson });
  for (const index of done.slides ?? []) {
    Object.assign(
      record.progress.slideStatus[auJson.slides[index].filepath as string],
      { viewed: true, dwellCompleted: true, completed: true, passed: true },
    );
  }
  for (const [index, passed] of Object.entries(done.quizzes ?? {})) {
    Object.assign(record.progress.activityStatus[quizKey(Number(index))], {
      completed: true,
      passed,
      meetsCriteria: passed,
      completedAt: '2026-01-01T00:00:00.000Z',
      score: { raw: passed ? 90 : 10, min: 0, max: 100, scaled: 0.5 },
    });
    player.helpers.getSlideChangedStatus(
      record,
      auJson.slides[Number(index)].filepath as string,
    );
  }
  record.progress.auProgress = 50;
  record.lastUpdated = '2026-01-01T00:00:00.000Z';
  return JSON.parse(
    JSON.stringify({
      progress: record.progress,
      lastUpdated: record.lastUpdated,
      version: record.version,
    }),
  );
}

const savePaths: Array<[string, (player: Player) => unknown]> = [
  ['reading a slide without activities', (p) => p.readSlide(TWO)],
  ['submitting a scored activity', (p) => p.submitQuiz(QUIZ_B, 100)],
  ['a quiz that sets progress', (p) => p.setProgress(QUIZ_B)],
];

let player: Player;

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  mockClient.createState.mockResolvedValue(undefined);
  mockClient.sendStatement.mockResolvedValue(undefined);
  mockCmi5.progress.mockResolvedValue(undefined);
  player = await loadPlayer();
});

afterEach(() => jest.restoreAllMocks());

describe('while the stored progress cannot be read', () => {
  it.each(savePaths)('%s does not write the record', async (_name, act) => {
    scriptReads(unavailable);
    await player.resume();

    await act(player);
    await settle();

    expect(saved()).toEqual([]);
  });

  it('keeps the session record, logs only the status and still sends statements', async () => {
    scriptReads(unavailable);
    await player.resume();
    mockLogger.warn.mockClear();

    await player.submitQuiz(QUIZ_B, 100);
    await settle();

    expect(
      player.progress().progress.activityStatus[quizKey(QUIZ_B)].passed,
    ).toBe(true);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      'Course progress was not saved because the stored progress is unknown',
      { status: 503 },
      'lms',
    );
    expect(statementVerbs()).toContain(player.verbs.ACTIVITY_PASSED);
  });

  it('reads again on every later save until a read succeeds', async () => {
    scriptReads(unavailable, unavailable, unavailable, missing);
    await player.resume();

    player.readSlide(ONE);
    await settle();
    player.readSlide(TWO);
    await settle();
    expect(reads()).toHaveLength(3);
    expect(saved()).toEqual([]);

    player.setProgress(ONE);
    await settle();
    expect(reads()).toHaveLength(4);
    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { viewed: true, dwellCompleted: true },
      'two.md': { dwellCompleted: true },
    });
  });
});

describe('when a later read succeeds', () => {
  it.each(savePaths)(
    '%s saves the stored and the session progress',
    async (_name, act) => {
      const stored = storedRecord(player, {
        slides: [ONE],
        quizzes: { [QUIZ_A]: true },
      });
      scriptReads(unavailable, found(stored));
      await player.resume();

      await act(player);
      await settle();

      expect(saved().length).toBeGreaterThan(0);
      for (const { progress } of saved()) {
        expect(progress.slideStatus['one.md']).toMatchObject({ passed: true });
        expect(progress.slideStatus['quiz-a.md']).toMatchObject({
          passed: true,
        });
        expect(progress.activityStatus[quizKey(QUIZ_A)]).toMatchObject({
          passed: true,
          score: { raw: 90 },
        });
      }
      expect(lastSaved().progress).toEqual(player.progress().progress);
    },
  );

  it('keeps what the session earned on slides that are also in the stored record', async () => {
    // A stored record holds an entry for every slide, so a plain overlay of the
    // stored entries would drop everything from this session.
    const stored = storedRecord(player, { slides: [ONE] });
    scriptReads(unavailable, unavailable, found(stored));
    await player.resume();
    player.readSlide(TWO);
    await settle();

    await player.submitQuiz(QUIZ_B, 100);
    await settle();

    expect(lastSaved().progress).toMatchObject({
      slideStatus: {
        'one.md': { passed: true },
        'two.md': { dwellCompleted: true },
        'quiz-b.md': { completed: true, passed: true },
      },
      activityStatus: { [quizKey(QUIZ_B)]: { passed: true } },
    });
    expect(lastSaved().progress.auProgress).toBeGreaterThan(0);
    expect(lastSaved().lastUpdated > stored.lastUpdated).toBe(true);
  });

  it.each([
    ['keeps a stored pass over a failed attempt', true, 0, true],
    ['replaces a stored failure with a pass', false, 100, true],
    ['keeps the newer of two failures', false, 20, false],
  ])('%s', async (_name, storedPassed, score, passed) => {
    const stored = storedRecord(player, {
      quizzes: { [QUIZ_A]: storedPassed },
    });
    scriptReads(unavailable, found(stored));
    await player.resume();
    await player.submitQuiz(QUIZ_A, score);
    await settle();

    const status = lastSaved().progress.activityStatus[quizKey(QUIZ_A)];
    expect(status.passed).toBe(passed);
    expect(status.score?.raw).toBe(storedPassed ? 90 : score);
  });

  it('reads once for saves that arrive together, and saves them all', async () => {
    const stored = storedRecord(player, { quizzes: { [QUIZ_A]: true } });
    let answer: () => void = () => undefined;
    scriptReads(
      unavailable,
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ data: stored });
        }),
    );
    await player.resume();

    player.readSlide(ONE);
    player.setProgress(TWO);
    await settle();
    player.readSlide(TWO);
    await settle();
    expect(reads()).toHaveLength(2);
    expect(saved()).toEqual([]);

    answer();
    await settle();

    expect(reads()).toHaveLength(2);
    for (const { progress } of saved()) {
      expect(progress).toMatchObject({
        slideStatus: {
          'one.md': { dwellCompleted: true },
          'two.md': { viewed: true, dwellCompleted: true, passed: true },
          'quiz-a.md': { passed: true },
        },
      });
    }
    expect(saved().length).toBeGreaterThan(0);
  });

  it('does not write a copy of the record that was taken before the merge', async () => {
    const stored = storedRecord(player, { slides: [ONE] });
    scriptReads(unavailable, found(stored));
    await player.resume();
    const copy = JSON.parse(JSON.stringify(player.progress()));
    player.readSlide(TWO);
    await settle();

    await player.helpers.saveCourseAUProgressToLRS(copy);

    expect(lastSaved().progress.slideStatus['one.md'].passed).toBe(true);
  });

  it('never replaces a document that it cannot merge', async () => {
    scriptReads(unavailable, found({ unexpected: true }));
    await player.resume();

    player.readSlide(ONE);
    await settle();
    player.readSlide(TWO);
    await settle();

    expect(reads()).toHaveLength(3);
    expect(saved()).toEqual([]);
  });

  it('reports the unit when only the merged record completes it', async () => {
    const stored = storedRecord(player, {
      slides: [ONE, TWO],
      quizzes: { [QUIZ_A]: true },
    });
    scriptReads(unavailable, found(stored));
    await player.resume();

    await player.submitQuiz(QUIZ_B, 100);
    await settle();

    expect(lastSaved().progress).toMatchObject({
      auProgress: 100,
      auCompleted: true,
      auPassed: true,
    });
    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
  });

  it('does not report the unit again when the session already did', async () => {
    const stored = storedRecord(player, { slides: [ONE] });
    let online = false;
    scriptReads(() => (online ? found(stored)() : unavailable()));
    await player.resume();
    for (const index of [ONE, TWO]) {
      player.setProgress(index);
      player.readSlide(index);
    }
    await player.submitQuiz(QUIZ_A, 100);
    await player.submitQuiz(QUIZ_B, 100);
    await settle();
    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);

    online = true;
    player.setProgress(ONE);
    await settle();

    expect(lastSaved().progress.auPassed).toBe(true);
    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
  });
});

describe('when a later read finds no stored progress', () => {
  it.each(savePaths)('%s saves the session record', async (_name, act) => {
    scriptReads(unavailable, missing);
    await player.resume();

    await act(player);
    await settle();

    expect(saved().length).toBeGreaterThan(0);
    expect(lastSaved().progress).toEqual(player.progress().progress);
  });
});

describe('when the first read is still pending', () => {
  it('holds a save back, shares the read and keeps both records', async () => {
    const stored = storedRecord(player, { slides: [ONE] });
    let answer: () => void = () => undefined;
    scriptReads(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ data: stored });
        }),
    );
    const resumed = player.resume();
    player.readSlide(TWO);
    await settle();
    expect(saved()).toEqual([]);

    answer();
    await resumed;
    await settle();

    expect(reads()).toHaveLength(1);
    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { passed: true },
      'two.md': { dwellCompleted: true },
    });
    expect(player.progress().progress).toEqual(lastSaved().progress);
  });
});

describe('when the first read succeeds', () => {
  it.each(savePaths)(
    '%s saves the record without another read',
    async (_name, act) => {
      scriptReads(found(storedRecord(player, { slides: [ONE] })));
      await player.resume();
      expect(saved()).toEqual([]);

      await act(player);
      await settle();

      expect(reads()).toHaveLength(1);
      expect(lastSaved().progress).toEqual(player.progress().progress);
      expect(lastSaved().progress.slideStatus['one.md'].passed).toBe(true);
    },
  );

  it.each([
    ['finished', [ONE]],
    ['unfinished', []],
  ])(
    'credits the open slide when only its view is not stored and an earlier one is %s',
    async (_name, finished) => {
      // An earlier version could save the dwell time without the view.
      const stored = storedRecord(player, { slides: finished });
      stored.progress.slideStatus['two.md'].dwellCompleted = true;
      const first = pendingRead();
      scriptReads(first.read);
      const resuming = player.resume();
      player.openSlide(TWO, { current: false });

      first.answer(stored);
      await resuming;
      await settle();

      expect(player.activeTab()).toBe(TWO);
      expect(lastSaved().progress.slideStatus['two.md']).toMatchObject({
        viewed: true,
        completed: true,
        passed: true,
      });
      expect(lastSaved().progress).toEqual(player.progress().progress);
      expect(
        statementVerbs().filter((verb) => verb === player.verbs.SLIDE_VIEWED),
      ).toHaveLength(1);
    },
  );

  describe('and the learner already worked in this load', () => {
    const viewed = (record: CourseAUProgress, ...slides: number[]) => {
      for (const index of slides) {
        record.progress.slideStatus[
          auJson.slides[index].filepath as string
        ].viewed = true;
      }
      return record;
    };

    /** Works while the save fails to read, then restores the stored record. */
    async function resumeAfterFailedSave(
      record: CourseAUProgress,
      work: () => unknown,
      openTab: number,
    ) {
      scriptReads(unavailable, found(record));
      await work();
      await settle();
      player.openSlide(openTab, { current: false });
      expect(saved()).toEqual([]);

      await player.resume();
      await settle();
    }

    it('saves a new credit once when the learner stays on the slide', async () => {
      const record = viewed(storedRecord(player, {}), ONE, TWO);
      await resumeAfterFailedSave(record, () => player.readSlide(ONE), TWO);

      expect(player.activeTab()).toBe(TWO);
      expect(saved()).toHaveLength(1);
      expect(lastSaved().progress).toEqual(player.progress().progress);
      expect(lastSaved().progress.slideStatus['one.md'].passed).toBe(true);
      expect(Date.parse(lastSaved().lastUpdated)).toBeGreaterThan(
        Date.parse(record.lastUpdated),
      );
    });

    it('saves the view of the open slide together with the earlier work', async () => {
      await resumeAfterFailedSave(
        storedRecord(player, { slides: [ONE] }),
        () => player.readSlide(TWO),
        TWO,
      );

      expect(saved()).toHaveLength(1);
      expect(lastSaved().progress.slideStatus['two.md']).toMatchObject({
        viewed: true,
        passed: true,
      });
    });

    it('saves an activity result once when the exit page is open', async () => {
      await resumeAfterFailedSave(
        storedRecord(player, { slides: [ONE] }),
        () => player.submitQuiz(QUIZ_A, 100),
        auJson.slides.length,
      );

      expect(saved()).toHaveLength(1);
      expect(lastSaved().progress.activityStatus[quizKey(QUIZ_A)].passed).toBe(
        true,
      );
    });

    it('saves a unit once that only the merged record finishes', async () => {
      await resumeAfterFailedSave(
        storedRecord(player, {
          slides: [ONE, TWO],
          quizzes: { [QUIZ_A]: true },
        }),
        () => player.submitQuiz(QUIZ_B, 100),
        ONE,
      );

      expect(saved()).toHaveLength(1);
      expect(lastSaved().progress.auPassed).toBe(true);
      expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
    });

    it('saves nothing when the stored record has that work already', async () => {
      const stored = storedRecord(player, { slides: [ONE] });
      scriptReads(found(stored));
      player.readSlide(TWO);
      await player.submitQuiz(QUIZ_A, 100);
      await settle();
      const before = saved().length;
      expect(before).toBeGreaterThan(0);
      scriptReads(found(JSON.parse(JSON.stringify(lastSaved()))));

      await player.resume();
      await settle();

      expect(saved()).toHaveLength(before);
    });
  });

  it('writes the record in the store and not an older copy', async () => {
    scriptReads(found(storedRecord(player, { slides: [ONE] })));
    await player.resume();
    const olderCopy = player.helpers.initializeCourseAUProgress({ auJson });
    const record = player.progress();

    await player.helpers.saveCourseAUProgressToLRS(olderCopy);

    expect(mockClient.createState).toHaveBeenCalledWith({
      agent: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
      stateId: PROGRESS_STATE_ID,
      state: {
        progress: record.progress,
        lastUpdated: record.lastUpdated,
        version: record.version,
      },
    });
  });

  it('keeps a stored pass when a new attempt fails', async () => {
    const stored = storedRecord(player, { quizzes: { [QUIZ_A]: true } });
    scriptReads(found(stored));
    await player.resume();

    await player.submitQuiz(QUIZ_A, 0);
    await settle();

    expect(lastSaved().progress.activityStatus[quizKey(QUIZ_A)]).toMatchObject({
      passed: true,
      meetsCriteria: true,
      score: { raw: 0 },
    });
  });

  it.each([
    ['first', []],
    ['later', [unavailable]],
  ])(
    'restores a record without activities that the %s read returns',
    async (_name, before) => {
      // The Moodle plugin returns an empty map as an empty list.
      const stored = storedRecord(player, { slides: [ONE] });
      stored.progress.activityStatus = [];
      scriptReads(...before, found(stored));
      await player.resume();

      player.readSlide(TWO);
      await settle();

      expect(lastSaved().progress.slideStatus).toMatchObject({
        'one.md': { passed: true },
        'two.md': { dwellCompleted: true },
      });
      expect(lastSaved().progress.activityStatus).toHaveProperty([
        quizKey(QUIZ_A),
      ]);
    },
  );

  it('saves fresh progress when there is no stored record', async () => {
    scriptReads(missing);

    await player.resume();
    await settle();

    expect(reads()).toHaveLength(1);
    expect(saved()).toHaveLength(1);
    expect(lastSaved().progress.slideStatus['one.md'].viewed).toBe(true);
  });
});

describe('when a read succeeds without a progress record', () => {
  const unusable: Array<[string, unknown]> = [
    ['another document', { unexpected: true }],
    ['a record without slides and activities', { progress: {} }],
    ['a record without activities', { progress: { slideStatus: {} } }],
    [
      'a record with lists',
      { progress: { slideStatus: [{}], activityStatus: [{}] } },
    ],
    ['an error page', '<html></html>'],
    ['empty text', ''],
    ['nothing', undefined],
  ];

  it.each(unusable)(
    '%s in the first read holds saves back',
    async (_name, body) => {
      scriptReads(found(body));
      await player.resume();

      for (const [, act] of savePaths) {
        await act(player);
        await settle();
      }

      expect(saved()).toEqual([]);
      expect(reads().length).toBeGreaterThan(1);
    },
  );

  it.each(unusable)(
    '%s in a later read holds saves back',
    async (_name, body) => {
      scriptReads(unavailable, found(body));
      await player.resume();

      for (const [, act] of savePaths) {
        await act(player);
        await settle();
      }

      expect(saved()).toEqual([]);
      expect(reads().length).toBeGreaterThan(2);
    },
  );

  it('saves again once a usable record was read and merged', async () => {
    const stored = storedRecord(player, { slides: [ONE] });
    scriptReads(found({ unexpected: true }), found(stored));
    await player.resume();

    player.readSlide(TWO);
    await settle();

    expect(saved().length).toBeGreaterThan(0);
    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { passed: true },
      'two.md': { dwellCompleted: true },
    });
  });
});

describe('when a read answers with status 404', () => {
  const otherThings: Array<[string, unknown]> = [
    ['a missing session', { error: 'Session not found' }],
    ['a missing session as text', '{"error":"Session not found"}'],
  ];
  const noRecord: Array<[string, unknown]> = [
    ['a missing document', { error: 'State document not found' }],
    [
      'a missing document as text',
      'There is no activity state associated with the id: progress',
    ],
    ['an empty body', ''],
    ['null', null],
    ['no body', undefined],
  ];

  it.each(otherThings)(
    '%s keeps the work of the learner and holds saves back',
    async (_name, body) => {
      const later = storedRecord(player, { slides: [ONE] });
      let hasSession = false;
      scriptReads(() => (hasSession ? found(later)() : missingWith(body)()));
      await player.resume();
      await player.submitQuiz(QUIZ_A, 100);
      await settle();

      expect(saved()).toEqual([]);
      expect(
        player.progress().progress.activityStatus[quizKey(QUIZ_A)].passed,
      ).toBe(true);

      hasSession = true;
      player.readSlide(TWO);
      await settle();

      expect(lastSaved().progress.slideStatus).toMatchObject({
        'one.md': { passed: true },
        'two.md': { dwellCompleted: true },
        'quiz-a.md': { passed: true },
      });
    },
  );

  it.each(otherThings)(
    '%s does not replace work from before the answer',
    async (_name, body) => {
      const first = pendingRead();
      scriptReads(first.read, missingWith(body));
      const resumed = player.resume();
      void player.submitQuiz(QUIZ_A, 100);
      await settle();

      first.fail({ response: { status: 404, data: body } });
      await resumed;
      await settle();

      expect(saved()).toEqual([]);
      expect(
        player.progress().progress.activityStatus[quizKey(QUIZ_A)].passed,
      ).toBe(true);
    },
  );

  it.each(otherThings)('%s is logged without its text', async (_name, body) => {
    scriptReads(missingWith(body));
    await player.resume();
    player.readSlide(ONE);
    await settle();

    const logged = [mockLogger.warn, mockLogger.error].flatMap(
      ({ mock }) => mock.calls,
    );
    expect(JSON.stringify(logged)).not.toMatch(/session not found/i);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      'Could not read CourseAUProgress from LRS',
      { status: 404 },
      'lms',
    );
  });

  it.each(noRecord)(
    '%s means that there is no record yet',
    async (_name, body) => {
      scriptReads(missingWith(body));
      await player.resume();
      await settle();

      expect(reads()).toHaveLength(1);
      expect(lastSaved().progress.slideStatus['one.md'].viewed).toBe(true);
    },
  );
});

describe('the percentage that the LMS gets after a recovery', () => {
  const twoQuizzes = {
    ...auJson,
    slides: [{ slideTitle: 'Both', filepath: 'both.md', content: 'quiz:a,b' }],
  } as unknown as CourseAU;

  /** Grades the first of two quizzes on a slide while the record arrives. */
  async function recoverDuringGrading() {
    player = await loadPlayer(twoQuizzes);
    const later = pendingRead();
    let isOnline = false;
    scriptReads(() => (isOnline ? later.read() : unavailable()));
    await player.resume();
    await settle();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockClient.sendStatement.mockImplementation(({ statement }) =>
      statement.verb.id === player.verbs.ACTIVITY_PASSED
        ? held
        : Promise.resolve(),
    );

    isOnline = true;
    player.setProgress(ONE);
    void player.submitQuiz(QUIZ_A, 100);
    await settle();
    const blank = player.helpers.initializeCourseAUProgress({
      auJson: twoQuizzes,
    });
    later.answer(JSON.parse(JSON.stringify(blank)));
    await settle();
    expect(player.progress().progress.auProgress).toBe(33);
    expect(mockCmi5.progress).not.toHaveBeenCalled();
    return release;
  }

  it('is sent by scoring when the recovery already counted the activity', async () => {
    const release = await recoverDuringGrading();

    release();
    await settle();

    expect(mockCmi5.progress.mock.calls).toEqual([[33]]);
    expect(mockCmi5.pass).not.toHaveBeenCalled();
    expect(player.unitResult()).toBeNull();

    player.setProgress(ONE);
    await settle();
    expect(mockCmi5.progress).toHaveBeenCalledTimes(1);
  });

  it('does not report a unit again that the stored record had passed', async () => {
    const stored = storedRecord(player, {
      slides: [ONE, TWO],
      quizzes: { [QUIZ_A]: true, [QUIZ_B]: true },
    });
    Object.assign(stored.progress, {
      auProgress: 100,
      auPassed: true,
      auCompleted: true,
    });
    let isOnline = false;
    scriptReads(() => (isOnline ? found(stored)() : unavailable()));
    await player.resume();
    player.readSlide(ONE);
    await settle();
    expect(mockCmi5.progress.mock.calls).toEqual([[17]]);

    isOnline = true;
    player.setProgress(ONE);
    await settle();
    player.setProgress(ONE);
    await settle();

    expect(mockCmi5.progress.mock.calls).toEqual([[17], [100]]);
    expect(mockCmi5.pass).not.toHaveBeenCalled();
    expect(player.unitResult()).toBeNull();
  });

  it('is not repeated after an ordinary resume', async () => {
    scriptReads(found(storedRecord(player, { slides: [ONE] })));
    await player.resume();

    player.setProgress(ONE);
    await settle();

    expect(mockCmi5.progress).not.toHaveBeenCalled();
  });
});

describe('when the slides are named by their number', () => {
  const unitOf = (...paths: string[]) =>
    ({
      ...auJson,
      slides: paths.map((filepath) => ({
        slideTitle: filepath,
        filepath,
        content: '# Text',
      })),
    }) as unknown as CourseAU;
  const read = {
    viewed: true,
    dwellCompleted: true,
    completed: true,
    passed: true,
    failed: false,
  };
  const unread = {
    ...read,
    dwellCompleted: false,
    completed: false,
    passed: false,
  };
  const recordOf = (slideStatus: unknown) => ({
    progress: { slideStatus, activityStatus: [] },
    lastUpdated: '2026-01-01T00:00:00.000Z',
    version: '1.0.0',
  });
  const whichRead: Array<[string, Array<() => Promise<unknown>>]> = [
    ['first', []],
    ['later', [unavailable, unavailable]],
  ];

  // The Moodle plugin returns a map with the keys 0 to n-1 as a list.
  it.each(whichRead)(
    'restores a list of slides that the %s read returns',
    async (_name, before) => {
      player = await loadPlayer(unitOf('0', '1', '2'));
      scriptReads(...before, found(recordOf([read, unread, unread])));
      await player.resume();
      await settle();

      player.readSlide(TWO);
      await settle();

      expect(lastSaved().progress.slideStatus).toMatchObject({
        '0': { passed: true },
        '1': { viewed: true, dwellCompleted: true, passed: true },
        '2': { viewed: true, passed: false },
      });
    },
  );

  it('restores a list whose statuses lack the optional flags', async () => {
    player = await loadPlayer(unitOf('0', '1'));
    const { viewed, completed, passed, failed } = read;
    scriptReads(
      found(recordOf([{ viewed, completed, passed, failed }, unread])),
    );
    await player.resume();

    player.readSlide(TWO);
    await settle();

    expect(lastSaved().progress.slideStatus['0'].passed).toBe(true);
  });

  it('restores a list from before a slide was added', async () => {
    player = await loadPlayer(unitOf('0', '1', '2'));
    scriptReads(found(recordOf([read, read])));
    await player.resume();

    player.readSlide(QUIZ_A);
    await settle();

    expect(lastSaved().progress.slideStatus).toMatchObject({
      '0': { passed: true },
      '1': { passed: true },
      '2': { dwellCompleted: true },
    });
  });

  const untrusted: Array<[string, string[], unknown[]]> = [
    ['an entry that is not a status', ['0', '1'], [read, null]],
    ['an entry that is a list', ['0', '1'], [read, []]],
    ['a flag as text', ['0', '1'], [read, { ...read, passed: 'false' }]],
    ['an error object', ['0', '1'], [read, { error: 'bad data' }]],
    ['a lone passed flag', ['0', '1'], [read, { passed: true }]],
    [
      'a missing failed flag',
      ['0', '1'],
      [read, { ...unread, failed: undefined }],
    ],
    ['slides that start at 1', ['1', '2'], [read, read]],
    ['slides with a gap', ['0', '2'], [read, read]],
    ['a slide with another name', ['0', 'one.md'], [read, read]],
  ];
  it.each(untrusted)(
    'does not trust a list with %s',
    async (_name, paths, list) => {
      player = await loadPlayer(unitOf(...paths));
      scriptReads(found(recordOf(list)));
      await player.resume();

      player.setProgress(ONE);
      await settle();

      expect(saved()).toEqual([]);
      expect(player.progress().progress.slideStatus[paths[1]].passed).toBe(
        false,
      );
    },
  );
});

describe('when a stored record has members of another type', () => {
  type Stored = ReturnType<typeof storedRecord>;
  const unusable: Array<[string, (progress: Stored['progress']) => unknown]> = [
    [
      'credit of a slide as text',
      ({ slideStatus }) =>
        Object.assign(slideStatus['one.md'], {
          completed: 'false',
          passed: 'false',
        }),
    ],
    [
      'a view as a number',
      ({ slideStatus }) => (slideStatus['one.md'].viewed = 1),
    ],
    ['an empty slide', ({ slideStatus }) => (slideStatus['one.md'] = null)],
    [
      'a slide as text',
      ({ slideStatus }) => (slideStatus['one.md'] = 'passed'),
    ],
    [
      'credit of an activity as text',
      ({ activityStatus }) =>
        (activityStatus[quizKey(QUIZ_A)].passed = 'false'),
    ],
    [
      'met criteria as text',
      ({ activityStatus }) =>
        (activityStatus[quizKey(QUIZ_A)].meetsCriteria = 'false'),
    ],
    [
      'an empty activity',
      ({ activityStatus }) => (activityStatus[quizKey(QUIZ_A)] = null),
    ],
    ['a passed unit as text', (progress) => (progress.auPassed = 'false')],
  ];

  it.each(unusable)(
    '%s gives no credit and holds saves back',
    async (_name, spoil) => {
      const stored = storedRecord(player, {});
      spoil(stored.progress);
      scriptReads(found(stored));
      await player.resume();

      player.readSlide(TWO);
      await settle();

      expect(saved()).toEqual([]);
      expect(player.progress().progress.slideStatus['one.md']).toMatchObject({
        completed: false,
        passed: false,
      });
    },
  );

  it('still restores a record without the optional flags', async () => {
    const stored = storedRecord(player, {
      slides: [ONE],
      quizzes: { [QUIZ_A]: true },
    });
    for (const status of Object.values<Record<string, unknown>>(
      stored.progress.slideStatus,
    )) {
      delete status.audioCompleted;
      delete status.scrolledToBottom;
      delete status.dwellCompleted;
    }
    delete stored.progress.activityStatus[quizKey(QUIZ_A)].meetsCriteria;
    stored.progress.slideStatus['renamed.md'] = { viewed: true };
    scriptReads(found(stored));
    await player.resume();

    player.readSlide(TWO);
    await settle();

    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { passed: true },
      'two.md': { dwellCompleted: true },
      'quiz-a.md': { passed: true },
    });
  });
});

describe('when a slide is finished before the stored record is known', () => {
  const VIEW_AND_CREDIT = () => [
    player.verbs.SLIDE_VIEWED,
    player.verbs.SLIDE_EVENT,
    player.verbs.SLIDE_COMPLETED,
    player.verbs.SLIDE_PASSING,
  ];
  const isRestore = [
    ['the restore', true],
    ['the recovery that a save starts', false],
  ] as Array<[string, boolean]>;

  /** Finishes the open slide while the first read is still open. */
  async function finishBeforeAnswer(hasRestore: boolean, slides = [ONE]) {
    const first = pendingRead();
    scriptReads(first.read);
    const resumed = hasRestore ? player.resume() : Promise.resolve();
    for (const index of slides) {
      player.openSlide(index, { current: false });
      player.readSlide(index);
      await settle();
    }
    const finish = async () => {
      await resumed;
      await settle();
    };
    return {
      answer: (record: unknown) => {
        first.answer(record);
        return finish();
      },
      fail: (status: number) => {
        first.fail({ response: { status } });
        return finish();
      },
    };
  }

  describe.each(isRestore)('and %s reads the record', (_name, hasRestore) => {
    it('does not report a passed unit of one slide again', async () => {
      player = await loadPlayer({ ...auJson, slides: [auJson.slides[ONE]] });
      const stored = storedRecord(player, { slides: [ONE] });
      const { slideStatus } = stored.progress;
      Object.assign(stored.progress, {
        auProgress: 100,
        auCompleted: true,
        auPassed: true,
        slideStatus: { 'one.md': slideStatus['one.md'] },
        activityStatus: {},
      });
      const expectNothingReported = () => {
        expect(statementVerbs()).toEqual([player.verbs.SLIDE_EVENT]);
        expect(mockCmi5.progress).not.toHaveBeenCalled();
        expect(mockCmi5.pass).not.toHaveBeenCalled();
        expect(mockCmi5.complete).not.toHaveBeenCalled();
        expect(player.unitResult()).toBeNull();
      };

      const { answer } = await finishBeforeAnswer(hasRestore);
      expectNothingReported();
      expect(saved()).toEqual([]);

      await answer(stored);
      expectNothingReported();
      expect(player.progress().progress.auPassed).toBe(true);
    });

    it('adds nothing to a slide that is stored as passed without a view', async () => {
      const stored = storedRecord(player, { slides: [ONE] });
      stored.progress.slideStatus['one.md'].viewed = false;
      const { answer } = await finishBeforeAnswer(hasRestore, [ONE]);
      player.openSlide(TWO, { current: false });
      await answer(stored);

      expect(player.progress().progress.slideStatus['one.md']).toMatchObject({
        viewed: false,
        passed: true,
      });
      expect(mockCmi5.progress).not.toHaveBeenCalledWith(17);
    });

    it('sends no percentage below the stored one', async () => {
      const { answer } = await finishBeforeAnswer(hasRestore);
      expect(mockCmi5.progress).not.toHaveBeenCalled();

      await answer(storedRecord(player, { slides: [ONE, TWO] }));
      expect(player.progress().progress.auProgress).toBe(33);
      expect(mockCmi5.progress).not.toHaveBeenCalled();
      expect(statementVerbs()).toEqual([player.verbs.SLIDE_EVENT]);

      await player.submitQuiz(QUIZ_A, 100);
      await settle();
      expect(mockCmi5.progress.mock.calls).toEqual([[67]]);
    });

    it.each([
      ['no record', 'missing'],
      ['a record without the slide', 'found'],
    ])('reports a new slide once after %s', async (_record, answerWith) => {
      const { answer, fail } = await finishBeforeAnswer(hasRestore);
      expect(statementVerbs()).toEqual([player.verbs.SLIDE_EVENT]);
      expect(mockCmi5.progress).not.toHaveBeenCalled();
      expect(saved()).toEqual([]);

      if (answerWith === 'missing') await fail(404);
      else await answer(storedRecord(player, {}));
      // The learner can still be reading, so the slide stays open.
      expect(player.activeTab()).toBe(ONE);
      player.openSlide(ONE, { current: true });
      await settle();

      expect(statementVerbs()).toEqual([
        player.verbs.SLIDE_EVENT,
        ...VIEW_AND_CREDIT(),
      ]);
      expect(mockCmi5.progress.mock.calls).toEqual([[17]]);
      expect(lastSaved().progress.slideStatus['one.md']).toMatchObject({
        viewed: true,
        dwellCompleted: true,
        passed: true,
      });
    });

    it.each([
      ['no record', 'missing'],
      ['a record without the slides', 'found'],
    ])(
      'credits slides that were left after %s',
      async (_record, answerWith) => {
        const { answer, fail } = await finishBeforeAnswer(hasRestore, [
          ONE,
          TWO,
        ]);
        player.openSlide(QUIZ_A, { current: false });

        if (answerWith === 'missing') await fail(404);
        else await answer(storedRecord(player, {}));

        expect(player.activeTab()).toBe(QUIZ_A);
        expect(lastSaved().progress.slideStatus).toMatchObject({
          'one.md': { viewed: true, passed: true },
          'two.md': { viewed: true, passed: true },
          'quiz-a.md': { passed: false },
        });
        expect(player.progress().progress).toEqual(lastSaved().progress);
        expect(mockCmi5.progress.mock.calls).toEqual([[17], [33]]);
      },
    );
  });

  it.each([
    ['no record', missing],
    ['a record without the slide', () => found(storedRecord(player, {}))()],
  ])(
    'credits a slide that was left once a later read finds %s',
    async (_name, later) => {
      const { fail } = await finishBeforeAnswer(true);
      player.openSlide(TWO, { current: false });
      scriptReads(unavailable);
      await fail(503);
      expect(player.progress().progress.slideStatus['one.md']).toMatchObject({
        viewed: false,
        dwellCompleted: true,
      });
      expect(mockCmi5.progress).not.toHaveBeenCalled();
      expect(saved()).toEqual([]);

      scriptReads(later);
      player.setProgress(TWO);
      await settle();

      expect(lastSaved().progress.slideStatus).toMatchObject({
        'one.md': { viewed: true, passed: true },
        'two.md': { viewed: true, passed: false },
      });
      expect(mockCmi5.progress.mock.calls).toEqual([[17]]);
    },
  );

  it.each([
    ['no record', missing],
    ['a record without the slide', () => found(storedRecord(player, {}))()],
  ])(
    'credits the slide in one save when only the restore finds %s',
    async (_name, later) => {
      scriptReads(unavailable, later);
      player.readSlide(ONE);
      await settle();
      player.openSlide(auJson.slides.length, { current: false });
      expect(saved()).toEqual([]);

      await player.resume();
      await settle();

      expect(saved()).toHaveLength(1);
      expect(lastSaved().progress.slideStatus['one.md']).toMatchObject({
        viewed: true,
        passed: true,
      });
      expect(mockCmi5.progress.mock.calls).toEqual([[17]]);
    },
  );

  it('forgets the slides when the unit is loaded again', async () => {
    const { fail } = await finishBeforeAnswer(false, [TWO]);
    player.openSlide(ONE, { current: false });
    await player.loadContent();
    await fail(404);
    scriptReads(missing);
    await player.resume();
    await settle();

    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { viewed: true, passed: false },
      'two.md': { viewed: false, dwellCompleted: false, passed: false },
    });
  });

  it('adds no view to a slide of which only the dwell time is stored', async () => {
    const stored = storedRecord(player, {});
    stored.progress.slideStatus['two.md'].dwellCompleted = true;
    const { answer } = await finishBeforeAnswer(true);
    await answer(stored);

    expect(player.progress().progress.slideStatus).toMatchObject({
      'one.md': { viewed: true, passed: true },
      'two.md': { viewed: false, dwellCompleted: true, passed: false },
    });
  });

  it('records the view at once when a save made the record known', async () => {
    // The manager has not restored yet, so it records no navigation.
    const { fail } = await finishBeforeAnswer(false);
    await fail(404);
    mockClient.sendStatement.mockClear();
    player.openSlide(TWO, { current: false });
    player.readSlide(TWO);

    expect(lastSaved().progress.slideStatus['two.md']).toMatchObject({
      viewed: true,
      dwellCompleted: true,
      passed: true,
    });
    await settle();
    expect(
      statementVerbs().filter((verb) => verb === player.verbs.SLIDE_VIEWED),
    ).toHaveLength(1);
  });
});

describe('when a read of the progress never settles', () => {
  it.each([
    ['first', []],
    ['second', [unavailable]],
  ])('the %s read does not delay the statements', async (_name, before) => {
    scriptReads(...before, pendingRead().read);
    const resumed = player.resume();
    if (before.length) await resumed;
    for (const index of [ONE, TWO]) {
      player.setProgress(index);
      player.readSlide(index);
    }
    void player.submitQuiz(QUIZ_A, 100);
    await settle();
    mockClient.sendStatement.mockClear();

    void player.submitQuiz(QUIZ_B, 100);
    await settle();

    expect(statementVerbs()).toEqual([
      player.verbs.ACTIVITY_PASSED,
      player.verbs.SLIDE_COMPLETED,
      player.verbs.SLIDE_PASSING,
      player.verbs.AU_PASSED,
    ]);
    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual([]);
  });

  it('reports the unit once when the first read settles after the pass', async () => {
    const first = pendingRead();
    scriptReads(first.read);
    const resumed = player.resume();
    for (const index of [ONE, TWO]) {
      player.setProgress(index);
      player.readSlide(index);
    }
    void player.submitQuiz(QUIZ_A, 100);
    void player.submitQuiz(QUIZ_B, 100);
    await settle();

    first.answer(storedRecord(player, { slides: [ONE] }));
    await resumed;
    await settle();

    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
    expect(lastSaved().progress).toMatchObject({
      auProgress: 100,
      auPassed: true,
    });
  });
});

describe('when the first read finds no record after the learner worked', () => {
  const noRecord = { response: { status: 404 } };

  it('keeps a passed unit, saves it and reports it once', async () => {
    const first = pendingRead();
    scriptReads(first.read);
    const resumed = player.resume();
    for (const index of [ONE, TWO]) {
      player.setProgress(index);
      player.readSlide(index);
    }
    void player.submitQuiz(QUIZ_A, 100);
    void player.submitQuiz(QUIZ_B, 100);
    player.openSlide(QUIZ_B, { current: false });
    await settle();
    expect(player.progress().progress.auPassed).toBe(true);

    first.fail(noRecord);
    await resumed;
    await settle();

    expect(lastSaved().progress).toMatchObject({
      auProgress: 100,
      auPassed: true,
      slideStatus: { 'quiz-b.md': { viewed: true, passed: true } },
      activityStatus: {
        [quizKey(QUIZ_A)]: { passed: true, score: { raw: 100 } },
        [quizKey(QUIZ_B)]: { passed: true, score: { raw: 100 } },
      },
    });
    expect(lastSaved().progress).toEqual(player.progress().progress);
    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
    expect(player.activeTab()).toBe(QUIZ_B);
  });

  it('credits the open slide that the learner already read', async () => {
    const initialized = { current: false };
    const first = pendingRead();
    scriptReads(first.read);
    const resumed = player.resume(initialized);
    player.openSlide(TWO, initialized);
    player.readSlide(TWO);
    await settle();

    first.fail(noRecord);
    await resumed;
    await settle();

    expect(initialized.current).toBe(true);
    expect(player.activeTab()).toBe(TWO);
    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { viewed: false },
      'two.md': { viewed: true, dwellCompleted: true, passed: true },
    });
    expect(mockCmi5.pass).not.toHaveBeenCalled();
  });

  it('leaves the learner on the exit page and still saves later work', async () => {
    const initialized = { current: false };
    const first = pendingRead();
    scriptReads(first.read);
    const resumed = player.resume(initialized);
    player.openSlide(auJson.slides.length, initialized);
    mockLogger.warn.mockClear();

    first.fail(noRecord);
    await resumed;
    await settle();

    expect(player.activeTab()).toBe(auJson.slides.length);
    expect(mockLogger.warn).not.toHaveBeenCalled();
    player.readSlide(ONE);
    await settle();
    expect(lastSaved().progress.slideStatus['one.md'].dwellCompleted).toBe(
      true,
    );
  });
});

describe('when the progress becomes known while an activity is graded', () => {
  const ATTEMPT = 'the attempt request';
  const ACTIVITY = 'the activity statement';
  const SLIDE = 'the slide statement';

  /** Holds one request of the grading of quiz B until it is released. */
  function holdGrading(step: string): () => void {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    if (step === ATTEMPT) {
      const answerRead = mockClient.getState.getMockImplementation();
      mockClient.getState.mockImplementation(async (request) => {
        if (request.stateId === 'rangeos.quiz.attempt/b') await held;
        return answerRead?.(request);
      });
    } else {
      const verb =
        step === ACTIVITY
          ? player.verbs.ACTIVITY_PASSED
          : player.verbs.SLIDE_PASSING;
      mockClient.sendStatement.mockImplementation(({ statement }) =>
        statement.verb.id === verb ? held : Promise.resolve(),
      );
    }
    return release;
  }

  const noRecord = { response: { status: 404 } };
  const recordOf = (quizA: boolean) =>
    storedRecord(player, {
      slides: [ONE, TWO],
      quizzes: quizA ? { [QUIZ_A]: true } : {},
    });
  const answers: Array<[string, boolean, (read: PendingRead) => void]> = [
    ['a first read finds no record', true, (read) => read.fail(noRecord)],
    ['a later read finds no record', false, (read) => read.fail(noRecord)],
    [
      'a first read finds a record',
      true,
      (read) => read.answer(recordOf(true)),
    ],
    [
      'a later read finds a record',
      false,
      (read) => read.answer(recordOf(true)),
    ],
    [
      'a first read finds an older record',
      true,
      (read) => read.answer(recordOf(false)),
    ],
  ];
  const cases = answers.flatMap(([name, isFirst, answer]) =>
    [ATTEMPT, ACTIVITY, SLIDE].map(
      (step) => [name, step, isFirst, answer] as const,
    ),
  );

  it.each(cases)(
    '%s during %s: the unit is reported once, by scoring',
    async (_name, step, isFirst, answer) => {
      const initialized = { current: false };
      const read = pendingRead();
      let isAnswering = isFirst;
      scriptReads(() => (isAnswering ? read.read() : unavailable()));
      const resumed = player.resume(initialized);
      if (!isFirst) await resumed;
      for (const index of [ONE, TWO]) {
        player.setProgress(index);
        player.readSlide(index);
      }
      void player.submitQuiz(QUIZ_A, 100);
      player.openSlide(QUIZ_B, initialized);
      await settle();
      mockClient.sendStatement.mockClear();

      // A passed quiz calls these two in this order, in the same tick.
      isAnswering = true;
      const release = holdGrading(step);
      player.setProgress(QUIZ_B);
      void player.submitQuiz(QUIZ_B, 100);
      await settle();
      answer(read);
      await resumed;
      await settle();

      expect(initialized.current).toBe(true);
      expect(player.progress().progress).toMatchObject({
        auPassed: false,
        slideStatus: {
          'one.md': { passed: true },
          'quiz-a.md': { passed: true },
          'quiz-b.md': { viewed: true, completed: false, passed: false },
        },
        activityStatus: { [quizKey(QUIZ_B)]: { passed: true } },
      });
      expect(mockCmi5.pass).not.toHaveBeenCalled();
      expect(player.unitResult()).toBeNull();

      release();
      await settle();

      expect(
        statementVerbs().filter((verb) =>
          [
            player.verbs.ACTIVITY_PASSED,
            player.verbs.SLIDE_COMPLETED,
            player.verbs.SLIDE_PASSING,
            player.verbs.AU_PASSED,
          ].includes(verb),
        ),
      ).toEqual([
        player.verbs.ACTIVITY_PASSED,
        player.verbs.SLIDE_COMPLETED,
        player.verbs.SLIDE_PASSING,
        player.verbs.AU_PASSED,
      ]);
      expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
      expect(player.unitResult()).toMatchObject({ outcome: 'passed' });
      expect(lastSaved().progress).toMatchObject({
        auProgress: 100,
        auPassed: true,
        slideStatus: { 'quiz-b.md': { viewed: true, passed: true } },
      });
    },
  );

  it('only records a view when the learner comes back to the slide', async () => {
    scriptReads(found(recordOf(true)));
    await player.resume();
    const release = holdGrading(ATTEMPT);
    void player.submitQuiz(QUIZ_B, 100);
    player.viewActivitySlide(QUIZ_B);
    await settle();
    expect(lastSaved().progress).toMatchObject({
      auPassed: false,
      slideStatus: { 'quiz-b.md': { viewed: true, passed: false } },
      activityStatus: { [quizKey(QUIZ_B)]: { passed: true } },
    });

    release();
    await settle();

    expect(lastSaved().progress.auPassed).toBe(true);
    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
  });

  it('saves the result of an activity when its grading never ends', async () => {
    scriptReads(unavailable, missing);
    await player.resume();
    player.openSlide(QUIZ_B, { current: false });
    holdGrading(ACTIVITY);
    player.setProgress(QUIZ_B);
    void player.submitQuiz(QUIZ_B, 100);
    await settle();

    expect(lastSaved().progress.activityStatus[quizKey(QUIZ_B)].passed).toBe(
      true,
    );
  });

  it('credits a slide by its view again when the grading has failed', async () => {
    scriptReads(missing);
    await player.resume();
    mockClient.sendStatement.mockImplementation(({ statement }) =>
      statement.verb.id === player.verbs.ACTIVITY_PASSED
        ? unavailable()
        : Promise.resolve(),
    );
    await player.submitQuiz(QUIZ_B, 100);

    player.viewActivitySlide(QUIZ_B);
    await settle();

    expect(lastSaved().progress.slideStatus['quiz-b.md'].passed).toBe(true);
  });
});

describe('slide navigation after a failed first read', () => {
  /** Opens and finishes slides in the way a learner does. */
  async function finish(initialized: { current: boolean }, slides: number[]) {
    for (const index of slides) {
      player.openSlide(index, initialized);
      if (index === QUIZ_A || index === QUIZ_B) {
        player.setProgress(index);
        await player.submitQuiz(index, 100);
      } else {
        player.readSlide(index);
      }
      await settle();
    }
  }

  it.each([
    ['is unavailable', unavailable],
    ['is empty', found('')],
    ['is a missing session', missingWith({ error: 'Session not found' })],
  ])(
    'reports a finished unit once and saves nothing when every read %s',
    async (_name, read) => {
      const initialized = { current: false };
      scriptReads(read);
      await player.resume(initialized);

      await finish(initialized, [ONE, TWO, QUIZ_A, QUIZ_B]);

      expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
      expect(player.progress().progress).toMatchObject({
        auProgress: 100,
        auPassed: true,
      });
      expect(saved()).toEqual([]);
    },
  );

  it.each([
    ['finds the stored record', () => found(storedRecord(player, {}))],
    ['finds no stored record', () => missing],
  ])(
    'reports a finished unit once when a read before the last quiz %s',
    async (_name, later) => {
      const initialized = { current: false };
      let isOnline = false;
      scriptReads(() => (isOnline ? later()() : unavailable()));
      await player.resume(initialized);
      await finish(initialized, [ONE, TWO, QUIZ_A]);
      expect(saved()).toEqual([]);
      expect(mockCmi5.pass).not.toHaveBeenCalled();

      isOnline = true;
      await finish(initialized, [QUIZ_B]);

      expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
      expect(lastSaved().progress).toMatchObject({
        auProgress: 100,
        auPassed: true,
        slideStatus: {
          'one.md': { viewed: true, passed: true },
          'two.md': { viewed: true, passed: true },
          'quiz-a.md': { passed: true },
          'quiz-b.md': { passed: true },
        },
      });
    },
  );

  it.each([
    ['finds the stored record', () => found(storedRecord(player, {}))],
    ['finds no stored record', () => missing],
  ])('earns credit before and after a later read %s', async (_name, later) => {
    const initialized = { current: false };
    let isOnline = false;
    scriptReads(() => (isOnline ? later()() : unavailable()));
    await player.resume(initialized);
    expect(initialized.current).toBe(true);
    await finish(initialized, [ONE]);
    expect(player.progress().progress.slideStatus['one.md'].passed).toBe(true);
    expect(saved()).toEqual([]);

    isOnline = true;
    await finish(initialized, [QUIZ_A, TWO]);

    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { viewed: true, completed: true, passed: true },
      'two.md': { viewed: true, completed: true, passed: true },
      'quiz-b.md': { viewed: false, completed: false },
    });
  });

  it('leaves a running grading to report the unit when the read fails', async () => {
    const initialized = { current: false };
    const first = pendingRead();
    let isAnswered = false;
    scriptReads(() => (isAnswered ? unavailable() : first.read()));
    const resumed = player.resume(initialized);
    for (const index of [ONE, TWO]) {
      player.setProgress(index);
      player.readSlide(index);
    }
    void player.submitQuiz(QUIZ_A, 100);
    player.openSlide(QUIZ_B, initialized);
    await settle();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockClient.sendStatement.mockImplementation(({ statement }) =>
      statement.verb.id === player.verbs.ACTIVITY_PASSED
        ? held
        : Promise.resolve(),
    );
    void player.submitQuiz(QUIZ_B, 100);
    await settle();

    isAnswered = true;
    first.fail({ response: { status: 503 } });
    await resumed;
    await settle();
    expect(player.progress().progress.auPassed).toBe(false);
    release();
    await settle();

    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual([]);
  });

  it('records nothing for the exit page', async () => {
    const initialized = { current: false };
    const first = pendingRead();
    scriptReads(first.read, unavailable);
    const resumed = player.resume(initialized);
    player.openSlide(auJson.slides.length, initialized);
    mockLogger.warn.mockClear();

    first.fail({ response: { status: 503 } });
    await resumed;
    await settle();

    expect(initialized.current).toBe(true);
    expect(mockLogger.warn.mock.calls.map(([message]) => message)).toEqual([
      'Could not read CourseAUProgress from LRS',
    ]);
    expect(
      Object.values(player.progress().progress.slideStatus).some(
        ({ viewed }) => viewed,
      ),
    ).toBe(false);
  });

  it('changes nothing when the read of an earlier load recovers late', async () => {
    const late = pendingRead();
    scriptReads(unavailable, late.read);
    await player.resume();
    player.readSlide(ONE);
    await settle();

    await player.loadContent();
    late.fail({ response: { status: 404 } });
    await settle();

    expect(player.progress().progress.slideStatus['one.md'].viewed).toBe(false);
    expect(saved()).toEqual([]);
  });
});

describe('when the stored progress is answered late', () => {
  /** Holds the stored record while the learner can already use the lesson. */
  function resumeSlowly() {
    const record = pendingRead();
    scriptReads(record.read);
    const initialized = { current: false };
    const resumed = player.resume(initialized);
    return { record, initialized, resumed };
  }

  it('opens the first unfinished slide when the learner did nothing', async () => {
    const { record, resumed } = resumeSlowly();

    record.answer(storedRecord(player, { slides: [ONE] }));
    await resumed;

    expect(player.activeTab()).toBe(TWO);
  });

  it.each([
    ['a later slide', QUIZ_B],
    ['a finished slide', ONE],
    ['the exit page', auJson.slides.length],
  ])('stays on %s that the learner opened', async (_name, chosen) => {
    const { record, initialized, resumed } = resumeSlowly();
    player.openSlide(QUIZ_A, initialized);
    player.openSlide(chosen, initialized);

    record.answer(storedRecord(player, { slides: [ONE] }));
    await resumed;
    await settle();

    expect(player.activeTab()).toBe(chosen);
  });

  it('records the view of the slide that the learner opened', async () => {
    const { record, initialized, resumed } = resumeSlowly();
    player.openSlide(QUIZ_B, initialized);

    record.answer(storedRecord(player, { slides: [ONE] }));
    await resumed;
    await settle();

    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { viewed: true, passed: true },
      'two.md': { viewed: false },
      'quiz-b.md': { viewed: true },
    });
  });
});

describe('when the legacy bookmark is answered late', () => {
  const BOOKMARK = { currentSlide: QUIZ_A };

  /** Holds the bookmark, which is read when the first read has failed. */
  async function resumeWithSlowBookmark(
    ...later: Array<() => Promise<unknown>>
  ) {
    scriptReads(unavailable, ...later);
    const answerRead = mockClient.getState.getMockImplementation();
    const bookmark = pendingRead();
    mockClient.getState.mockImplementation((request) =>
      request.stateId.endsWith('courseAUProgress')
        ? answerRead?.(request)
        : bookmark.read(),
    );
    const initialized = { current: false };
    const resumed = player.resume(initialized);
    await settle();
    return { bookmark, initialized, resumed };
  }

  it('still opens the bookmark when nothing happened in the meantime', async () => {
    const { bookmark, resumed } = await resumeWithSlowBookmark(unavailable);

    bookmark.answer(BOOKMARK);
    await resumed;

    expect(player.activeTab()).toBe(QUIZ_A);
  });

  it.each<[string, (bookmark: PendingRead) => void]>([
    ['is found', (bookmark) => bookmark.answer(BOOKMARK)],
    ['is missing', (bookmark) => bookmark.fail({ response: { status: 404 } })],
  ])(
    'stays on the slide that the learner opened when it %s',
    async (_name, end) => {
      const { bookmark, initialized, resumed } =
        await resumeWithSlowBookmark(unavailable);
      player.openSlide(TWO, initialized);

      end(bookmark);
      await resumed;

      expect(player.activeTab()).toBe(TWO);
    },
  );

  it('stays on the first slide when the learner came back to it', async () => {
    const { bookmark, initialized, resumed } =
      await resumeWithSlowBookmark(unavailable);
    player.openSlide(TWO, initialized);
    player.openSlide(ONE, initialized);

    bookmark.answer(BOOKMARK);
    await resumed;

    expect(player.activeTab()).toBe(ONE);
  });

  it('stays on the slide that was opened before the read failed', async () => {
    const first = pendingRead();
    scriptReads(first.read, unavailable);
    const initialized = { current: false };
    const resumed = player.resume(initialized);
    player.openSlide(TWO, initialized);

    first.fail({ response: { status: 503 } });
    await resumed;

    expect(player.activeTab()).toBe(TWO);
  });

  it('does not move the learner when the record was recovered', async () => {
    const stored = storedRecord(player, {});
    const { bookmark, resumed } = await resumeWithSlowBookmark(found(stored));

    bookmark.answer(BOOKMARK);
    await resumed;

    expect(player.activeTab()).toBe(ONE);
  });
});

describe('when the slide statement is rejected', () => {
  it('still saves the record and evaluates the unit', async () => {
    const stored = storedRecord(player, {
      slides: [ONE, TWO],
      quizzes: { [QUIZ_A]: true },
    });
    scriptReads(found(stored));
    await player.resume();
    const failure = {
      response: { status: 503 },
      config: { headers: { Authorization: 'dummy' } },
    };
    mockClient.sendStatement.mockImplementation(({ statement }) =>
      statement.verb.id === player.verbs.SLIDE_PASSING
        ? Promise.reject(failure)
        : Promise.resolve(),
    );

    await player.submitQuiz(QUIZ_B, 100);
    await settle();

    expect(lastSaved().progress).toMatchObject({
      auProgress: 100,
      auPassed: true,
      slideStatus: { 'quiz-b.md': { passed: true } },
    });
    expect(player.unitResult()).toMatchObject({ outcome: 'passed' });
    expect(statementVerbs()).toContain(player.verbs.AU_PASSED);
    expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error sending slidePassing verb',
      { status: 503 },
      'lms',
    );
  });
});

describe('when writes of the progress are slow', () => {
  /** Leaves every write of the progress document without an answer. */
  const answerNoSaves = () =>
    mockClient.createState.mockImplementation(({ stateId }) =>
      stateId === PROGRESS_STATE_ID
        ? new Promise(() => undefined)
        : Promise.resolve(),
    );

  it.each([
    ['no record', () => missing],
    ['a record', () => found(storedRecord(player, {}))],
  ])(
    'requests the save in the call that earns the credit, after a read with %s',
    async (_name, read) => {
      const onePage = { ...auJson, slides: auJson.slides.slice(0, 1) };
      player = await loadPlayer(onePage);
      scriptReads(read());
      answerNoSaves();
      await player.resume();
      player.setProgress(ONE);
      await settle();
      const before = saved().length;
      expect(before).toBeGreaterThan(0);
      expect(lastSaved().progress.auPassed).toBe(false);

      player.readSlide(ONE);

      // Nothing was awaited since the credit, and no save has been answered.
      expect(saved()).toHaveLength(before + 1);
      expect(lastSaved().progress).toMatchObject({
        auPassed: true,
        slideStatus: { 'one.md': { passed: true } },
      });
    },
  );

  it('requests the view and the grade of an activity without an answer', async () => {
    scriptReads(found(storedRecord(player, { slides: [ONE] })));
    await player.resume();
    answerNoSaves();

    player.setProgress(QUIZ_A);
    void player.submitQuiz(QUIZ_A, 100);
    await settle();

    expect(saved()).toHaveLength(2);
    expect(lastSaved().progress).toEqual(player.progress().progress);
    expect(lastSaved().progress.activityStatus[quizKey(QUIZ_A)].passed).toBe(
      true,
    );
  });

  describe('and the last quiz of the unit is graded', () => {
    /** Leaves every save without an answer until the test gives one. */
    function holdSaves() {
      const answers: Array<{
        isOpen: boolean;
        accept: () => void;
        reject: () => void;
      }> = [];
      mockClient.createState.mockImplementation(({ stateId }) =>
        stateId === PROGRESS_STATE_ID
          ? new Promise<void>((resolve, reject) => {
              const save = {
                isOpen: true,
                accept: () => {
                  save.isOpen = false;
                  resolve();
                },
                reject: () => {
                  save.isOpen = false;
                  reject({ response: { status: 503 } });
                },
              };
              answers.push(save);
            })
          : Promise.resolve(),
      );
      return answers;
    }

    const lastQuizLeft = () =>
      storedRecord(player, { slides: [ONE, TWO], quizzes: { [QUIZ_A]: true } });

    function expectUnitNotReported() {
      expect(player.unitResult()).toBeNull();
      expect(mockCmi5.pass).not.toHaveBeenCalled();
    }

    function expectUnitReportedOnce() {
      expect(statementVerbs()).toContain(player.verbs.SLIDE_PASSING);
      expect(player.unitResult()).toMatchObject({ outcome: 'passed' });
      expect(mockCmi5.pass).toHaveBeenCalledTimes(1);
    }

    it.each(['accept', 'reject'] as const)(
      'waits for the save of the grade before it reports the unit: %s',
      async (answer) => {
        scriptReads(found(lastQuizLeft()));
        await player.resume();
        const saves = holdSaves();

        void player.submitQuiz(QUIZ_B, 100);
        await settle();

        // The grade is on its way, and the statement about it is out.
        expect(saves).toHaveLength(1);
        expect(
          lastSaved().progress.activityStatus[quizKey(QUIZ_B)].passed,
        ).toBe(true);
        expect(statementVerbs()).toContain(player.verbs.SLIDE_COMPLETED);
        expect(statementVerbs()).not.toContain(player.verbs.SLIDE_PASSING);
        expectUnitNotReported();

        saves[0][answer]();
        await settle();

        // The last save is requested at once, and nothing waits for it.
        expect(saves).toHaveLength(2);
        expect(lastSaved().progress.auPassed).toBe(true);
        expectUnitReportedOnce();
      },
    );

    it.each([
      ['passes it again', 100],
      ['fails it', 0],
    ])(
      'reports nothing while it waits when the learner %s',
      async (_name, secondScore) => {
        scriptReads(found(lastQuizLeft()));
        await player.resume();
        const saves = holdSaves();
        // A quiz sets the progress before it submits a passing score.
        player.setProgress(QUIZ_B);
        void player.submitQuiz(QUIZ_B, 100);
        await settle();
        expectUnitNotReported();

        if (secondScore) player.setProgress(QUIZ_B);
        void player.submitQuiz(QUIZ_B, secondScore);
        await settle();

        // This is a known limit. Closing the page now loses the unit result for
        // this session, because it goes out after the save of the grade.
        expectUnitNotReported();
        expect(statementVerbs()).not.toContain(player.verbs.AU_PASSED);
        expect(statementVerbs()).not.toContain(player.verbs.SLIDE_PASSING);

        while (saves.some(({ isOpen }) => isOpen)) {
          for (const save of saves) save.accept();
          await settle();
        }

        // A lower second attempt leaves the pass and the score that earned it.
        expectUnitReportedOnce();
        expect(mockCmi5.pass).toHaveBeenCalledWith(
          expect.objectContaining({ raw: 95 }),
        );
        expect(
          statementVerbs().filter((verb) => verb === player.verbs.AU_PASSED),
        ).toHaveLength(1);
      },
    );

    it('requests the other saves at once while it waits', async () => {
      scriptReads(found(lastQuizLeft()));
      await player.resume();
      const saves = holdSaves();
      void player.submitQuiz(QUIZ_B, 100);
      await settle();
      expect(saves).toHaveLength(1);

      player.setProgress(ONE);

      expect(saves).toHaveLength(2);
    });

    it('waits when the record becomes known during the slide statement', async () => {
      let answerStatement: () => void = () => undefined;
      mockClient.sendStatement.mockImplementation(({ statement }) =>
        statement.verb.id === player.verbs.SLIDE_PASSING
          ? new Promise<void>((resolve) => {
              answerStatement = resolve;
            })
          : Promise.resolve(),
      );
      const later = pendingRead();
      scriptReads(unavailable, later.read);
      await player.resume();
      const saves = holdSaves();
      for (const index of [ONE, TWO]) {
        player.setProgress(index);
        player.readSlide(index);
      }
      void player.submitQuiz(QUIZ_A, 100);
      await settle();
      answerStatement();
      await settle();
      void player.submitQuiz(QUIZ_B, 100);
      await settle();
      expect(saves).toHaveLength(0);

      later.answer(lastQuizLeft());
      await settle();
      answerStatement();
      await settle();

      expect(saves).toHaveLength(1);
      expectUnitNotReported();

      saves[0].accept();
      await settle();
      expectUnitReportedOnce();
    });

    it('reports the unit without a save while the record is unknown', async () => {
      scriptReads(unavailable, () => new Promise(() => undefined));
      await player.resume();
      for (const index of [ONE, TWO]) {
        player.setProgress(index);
        player.readSlide(index);
      }
      await player.submitQuiz(QUIZ_A, 100);

      await player.submitQuiz(QUIZ_B, 100);

      expect(saved()).toEqual([]);
      expectUnitReportedOnce();
    });
  });

  it('holds every save while the record is unknown, then sends one', async () => {
    const first = pendingRead();
    scriptReads(first.read);
    const initialized = { current: false };
    const resumed = player.resume(initialized);
    // Without this the view of the open slide would be a save of its own.
    player.openSlide(auJson.slides.length, initialized);
    player.setProgress(ONE);
    player.readSlide(ONE);
    void player.submitQuiz(QUIZ_A, 100);
    await settle();
    expect(saved()).toEqual([]);

    first.fail({ response: { status: 404 } });
    await resumed;
    await settle();

    expect(saved()).toHaveLength(1);
    expect(lastSaved().progress).toEqual(player.progress().progress);
    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { passed: true },
      'quiz-a.md': { passed: true },
    });
  });

  it('confirms the newer slide save when the earlier one fails', async () => {
    scriptReads(found(storedRecord(player, { slides: [ONE] })));
    await player.resume();
    mockClient.createState.mockRejectedValueOnce({ response: { status: 503 } });

    player.setProgress(TWO);
    player.readSlide(TWO);
    await settle();

    expect(saved()).toHaveLength(3);
    expect(saved()[1].progress).toEqual(player.progress().progress);
    expect(lastSaved().progress).toEqual(player.progress().progress);
  });
});

describe('when the only quiz of a unit is taken again', () => {
  const failure = { response: { status: 503 } };

  /** A unit with one quiz that the player itself passes at 70 percent. */
  async function openQuiz(masteryScore?: number, unit: Partial<CourseAU> = {}) {
    jest.spyOn(mockCmi5, 'getLaunchData').mockImplementation(() => ({
      launchMode: 'Normal',
      contextTemplate: { extensions: {}, contextActivities: {} },
      masteryScore,
    }));
    player = await loadPlayer({
      ...auJson,
      moveOn: 'Passed',
      slides: auJson.slides.slice(QUIZ_B),
      ...unit,
    });
    scriptReads(missing);
    await player.resume();
  }

  /** The quiz sets the progress first, but only for a score that passes. */
  function attempt(score: number) {
    if (score >= 70) player.setProgress(0);
    return player.submitQuiz(QUIZ_B, score);
  }

  const passedScores = () =>
    mockCmi5.pass.mock.calls.map(([score]) => score.scaled);

  /** Leaves the first progress statement without an answer until it is given. */
  function holdProgress(): () => void {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    mockCmi5.progress.mockImplementationOnce(() => held);
    return answer;
  }

  afterEach(() => {
    jest.useRealTimers();
    mockCmi5.pass.mockReset();
  });

  it.each([
    [[75, 50, 100], [1]],
    // The player passes the unit at 75 already, but the LMS still needs a pass.
    [[75, 100], [1]],
    [[75], []],
    [[100, 50, 100], [1]],
  ])(
    'settled attempts of %j percent send passed with %j',
    async (scores, sent) => {
      await openQuiz(0.8);

      for (const score of scores) {
        await attempt(score);
        await settle();
      }

      expect(passedScores()).toEqual(sent);
      expect(mockCmi5.fail).not.toHaveBeenCalled();
      expect(mockCmi5.complete).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['completed', 50, 0],
    ['passed', 88, 75],
  ])(
    'a quiz that must be %s keeps its first score of %i while the report waits',
    async (completionRequired, first, second) => {
      const [quiz] = auJson.slides.slice(QUIZ_B);
      await openQuiz(undefined, {
        moveOn: 'CompletedOrPassed',
        slides: [{ ...quiz, content: `quiz:b=${completionRequired}` }],
      });
      const answer = holdProgress();
      void player.submitQuiz(QUIZ_B, first);
      await settle();
      expect(player.unitResult()).toMatchObject({ outcome: 'passed' });

      void attempt(second);
      await settle();
      expect(
        player.progress().progress.activityStatus[quizKey(QUIZ_B)].score?.raw,
      ).toBe(second);
      answer();
      await settle();

      expect(passedScores()).toEqual([first / 100]);
    },
  );

  it.each([
    ['completed', 0, 100],
    ['completed', 50, 100],
    ['completed-and-passed', 75, 100],
  ])(
    'a quiz set to %s and corrected from %i to %i during a slow save reports the new score',
    async (completionRequired, first, second) => {
      const [quiz] = auJson.slides.slice(QUIZ_B);
      await openQuiz(undefined, {
        moveOn: 'CompletedOrPassed',
        slides: [{ ...quiz, content: `quiz:b=${completionRequired}` }],
      });
      await settle();
      let answerSave: (() => void) | undefined;
      mockClient.createState.mockImplementation(({ stateId }) =>
        stateId === PROGRESS_STATE_ID && !answerSave
          ? new Promise<void>((resolve) => {
              answerSave = resolve;
            })
          : Promise.resolve(),
      );

      // With these settings the quiz submits its score without setting progress.
      void player.submitQuiz(QUIZ_B, first);
      await settle();
      expect(
        lastSaved().progress.activityStatus[quizKey(QUIZ_B)].score?.raw,
      ).toBe(first);
      expect(player.unitResult()).toBeNull();
      void player.submitQuiz(QUIZ_B, second);
      await settle();
      answerSave?.();
      await settle();

      expect(passedScores()).toEqual([second / 100]);
      expect(
        mockClient.sendStatement.mock.calls
          .map(([{ statement }]) => statement)
          .filter(({ verb }) => verb.id === player.verbs.AU_PASSED)
          .map(({ result }) => result.score.scaled),
      ).toEqual([second / 100]);
      expect(
        lastSaved().progress.activityStatus[quizKey(QUIZ_B)].score?.raw,
      ).toBe(second);
      expect(player.unitResult()).toMatchObject({ outcome: 'passed' });
    },
  );

  it('stores the passing retry when an earlier quiz save lands last', async () => {
    await openQuiz();
    const late = pendingRead();
    let failingSaves = 0;
    let stored: CourseAUProgress | undefined;
    mockClient.createState.mockImplementation(async ({ stateId, state }) => {
      if (stateId !== PROGRESS_STATE_ID) return;
      if (
        state.progress.activityStatus[quizKey(QUIZ_B)]?.score?.raw === 65 &&
        ++failingSaves > 1
      ) {
        await late.read();
      }
      stored = state;
      return { status: 204 };
    });

    const failed = attempt(65);
    await settle();
    expect(failingSaves).toBeGreaterThan(1);
    const passed = attempt(70);
    await settle();
    expect(stored?.progress.auPassed).toBe(true);
    late.answer(null);
    await Promise.all([failed, passed]);
    await settle();
    expect(stored?.progress.auPassed).toBe(true);
    expect(stored?.progress.activityStatus[quizKey(QUIZ_B)]).toMatchObject({
      passed: true,
      score: { raw: 70 },
    });
  });

  it('reports a better score after the first report that waits', async () => {
    await openQuiz(0.8);
    const answer = holdProgress();
    void player.submitQuiz(QUIZ_B, 75);
    await settle();
    void attempt(100);
    await settle();
    answer();
    await settle();

    // The first report keeps the score of 75, which the mastery score does not
    // allow.
    expect(passedScores()).toEqual([1]);
  });

  it('does not repeat a pass from an earlier session', async () => {
    await openQuiz(0.8);
    const stored = JSON.parse(JSON.stringify(player.progress()));
    Object.assign(stored.progress.activityStatus[quizKey(QUIZ_B)], {
      completed: true,
      passed: true,
      meetsCriteria: true,
      score: { raw: 90, min: 0, max: 100, scaled: 0.9 },
    });
    Object.assign(stored.progress.slideStatus['quiz-b.md'], {
      completed: true,
      passed: true,
    });
    Object.assign(stored.progress, {
      auProgress: 100,
      auCompleted: true,
      auPassed: true,
    });
    player = await loadPlayer({
      ...auJson,
      moveOn: 'Passed',
      slides: auJson.slides.slice(QUIZ_B),
    });
    scriptReads(found(stored));
    await player.resume();

    await attempt(100);
    await settle();

    expect(passedScores()).toEqual([]);
  });

  describe('and a pass has to be sent again', () => {
    /** Lets promises run on without moving the clock to the next attempt. */
    const settleNow = () => jest.advanceTimersByTimeAsync(0);

    it.each([
      ['a better score', 0.8, 100, [0.85, 1]],
      ['a score below the mastery score', 0.8, 75, [0.85]],
    ])('follows %s', async (_name, masteryScore, next, sent) => {
      await openQuiz(masteryScore);
      mockCmi5.pass.mockRejectedValueOnce(failure).mockResolvedValue(undefined);
      jest.useFakeTimers();
      void attempt(85);
      await settleNow();
      expect(passedScores()).toEqual([0.85]);

      void attempt(next);
      await settleNow();
      expect(passedScores()).toEqual([0.85]);
      await jest.advanceTimersByTimeAsync(10000);
      expect(passedScores()).toEqual(sent);

      // A pass after a lower retake reports the unit once more.
      void attempt(50);
      await jest.advanceTimersByTimeAsync(10000);
      void attempt(100);
      await jest.advanceTimersByTimeAsync(10000);
      expect(passedScores()).toEqual([0.85, 1]);
    });

    it('keeps the score of the pass when a lower retake comes first', async () => {
      await openQuiz();
      mockCmi5.pass.mockRejectedValueOnce(failure).mockResolvedValue(undefined);
      jest.useFakeTimers();
      const first = attempt(85);
      await settleNow();
      const lower = attempt(50);
      await settleNow();
      expect(passedScores()).toEqual([0.85]);

      await jest.advanceTimersByTimeAsync(10000);
      await Promise.all([first, lower]);
      expect(passedScores()).toEqual([0.85, 0.85]);

      // The LMS has the pass now, so nothing more is sent.
      const last = attempt(100);
      await jest.advanceTimersByTimeAsync(10000);
      await last;
      expect(passedScores()).toEqual([0.85, 0.85]);
    });

    it('sends the next pass when every send failed', async () => {
      await openQuiz();
      mockCmi5.pass.mockRejectedValue(failure);
      jest.useFakeTimers();
      void attempt(85);
      await jest.advanceTimersByTimeAsync(10000);
      expect(passedScores()).toEqual([0.85, 0.85, 0.85]);

      mockCmi5.pass.mockReset();
      void attempt(90);
      await jest.advanceTimersByTimeAsync(10000);
      expect(passedScores()).toEqual([0.9]);

      void attempt(50);
      await jest.advanceTimersByTimeAsync(10000);
      void attempt(100);
      await jest.advanceTimersByTimeAsync(10000);
      expect(passedScores()).toEqual([0.9, 1]);
    });
  });
});

describe('when the stored record decides about the unit', () => {
  type Launch = { launchMode: string; masteryScore?: number };
  const failure = { response: { status: 503 } };

  function launchWith(launch: Launch) {
    jest.spyOn(mockCmi5, 'getLaunchData').mockImplementation(() => ({
      contextTemplate: { extensions: {}, contextActivities: {} },
      ...launch,
    }));
  }

  const bothQuizzesPassed = { [QUIZ_A]: true, [QUIZ_B]: true };
  const unitVerbs = () => [
    ...mockCmi5.pass.mock.calls.map(() => 'pass'),
    ...mockCmi5.complete.mock.calls.map(() => 'complete'),
    ...mockCmi5.fail.mock.calls.map(() => 'fail'),
  ];
  const unitStatements = () =>
    statementVerbs().filter((verb) =>
      [player.verbs.AU_PASSED, player.verbs.AU_COMPLETED].includes(verb),
    );

  function expectNothingReported() {
    expect(unitStatements()).toEqual([]);
    expect(unitVerbs()).toEqual([]);
  }

  /** Works while no read succeeds. Later reads find the stored record. */
  async function workOffline(stored: unknown, work: () => unknown) {
    let isOnline = false;
    scriptReads(() => (isOnline ? found(stored)() : unavailable()));
    await work();
    await settle();
    expectNothingReported();
    isOnline = true;
  }

  const passLastQuizOffline = () =>
    workOffline(
      storedRecord(player, {
        slides: [ONE, TWO],
        quizzes: { [QUIZ_A]: true },
      }),
      () => player.submitQuiz(QUIZ_B, 100),
    );

  const readFirstSlideOffline = () =>
    workOffline(
      storedRecord(player, { slides: [TWO], quizzes: bothQuizzesPassed }),
      () => player.readSlide(ONE),
    );

  /** Finishes the first slide while the read of the record is still open. */
  async function finishFirstSlideEarly(
    hasRestore: boolean,
    storedSlides: number[],
  ) {
    const first = pendingRead();
    scriptReads(first.read);
    const resumed = hasRestore ? player.resume() : Promise.resolve();
    player.readSlide(ONE);
    await settle();
    expectNothingReported();
    first.answer(
      storedRecord(player, {
        slides: storedSlides,
        quizzes: bothQuizzesPassed,
      }),
    );
    await resumed;
    await settle();
  }

  /** Each path finishes the unit with an average score of at least 0.9. */
  const paths: Array<[string, () => Promise<void>]> = [
    [
      'a restore that finds the unit finished',
      async () => {
        await passLastQuizOffline();
        await player.resume();
      },
    ],
    [
      'a recovery that finds the unit finished',
      async () => {
        await passLastQuizOffline();
        player.setProgress(ONE);
      },
    ],
    [
      'an early slide that is still open at the restore',
      async () => {
        await readFirstSlideOffline();
        await player.resume();
      },
    ],
    [
      'an early slide that was left before the restore',
      async () => {
        await readFirstSlideOffline();
        player.openSlide(QUIZ_A, { current: false });
        await player.resume();
      },
    ],
    [
      'an early slide when the restore and a save share the read',
      () => finishFirstSlideEarly(true, [TWO]),
    ],
    [
      'an early slide that the recovery credits',
      () => finishFirstSlideEarly(false, [TWO]),
    ],
    [
      'a view that is recorded together with the dwell time',
      async () => {
        // The manager has not restored yet, so it records no navigation.
        await finishFirstSlideEarly(false, []);
        expectNothingReported();
        player.openSlide(TWO, { current: false });
        player.readSlide(TWO);
      },
    ],
  ];

  afterEach(() => {
    jest.useRealTimers();
    mockCmi5.pass.mockReset();
  });

  describe.each(paths)('by %s', (_name, finishUnit) => {
    it.each<[string, string, Launch, string[]]>([
      [
        'passed in a Normal launch',
        'CompletedOrPassed',
        { launchMode: 'Normal' },
        ['pass'],
      ],
      [
        'passed for a score that meets the mastery score',
        'CompletedOrPassed',
        { launchMode: 'Normal', masteryScore: 0.9 },
        ['pass'],
      ],
      [
        'completed instead of a pass below the mastery score',
        'CompletedOrPassed',
        { launchMode: 'Normal', masteryScore: 0.99 },
        ['complete'],
      ],
      [
        'nothing below the mastery score when only a pass counts',
        'Passed',
        { launchMode: 'Normal', masteryScore: 0.99 },
        [],
      ],
      [
        'nothing in a Browse launch',
        'CompletedOrPassed',
        { launchMode: 'Browse' },
        [],
      ],
      [
        'nothing in a Browse launch that asks for both',
        'CompletedAndPassed',
        { launchMode: 'Browse' },
        [],
      ],
    ])('tells the LMS %s', async (_result, moveOn, launch, sent) => {
      launchWith(launch);
      player = await loadPlayer({ ...auJson, moveOn } as CourseAU);

      await finishUnit();
      await settle();

      expect(unitVerbs()).toEqual(sent);
      // The own verbs of the player do not depend on the rules of the launch.
      expect(unitStatements()).toEqual(
        moveOn === 'CompletedAndPassed'
          ? [player.verbs.AU_COMPLETED, player.verbs.AU_PASSED]
          : [player.verbs.AU_PASSED],
      );
      expect(lastSaved().progress).toMatchObject({
        auProgress: 100,
        auCompleted: true,
        auPassed: true,
      });
    });

    it('sends a rejected pass again', async () => {
      launchWith({ launchMode: 'Normal' });
      mockCmi5.pass.mockRejectedValueOnce(failure).mockResolvedValue(undefined);
      // The clock also moves by itself, because the path waits for timers.
      jest.useFakeTimers({ advanceTimers: true });

      await finishUnit();
      await settle();
      expect(unitVerbs()).toEqual(['pass']);
      await jest.advanceTimersByTimeAsync(10000);

      expect(unitVerbs()).toEqual(['pass', 'pass']);
    });

    it('sends no second pass when the last quiz is failed and passed again', async () => {
      launchWith({ launchMode: 'Normal' });
      await finishUnit();
      await settle();

      await player.submitQuiz(QUIZ_B, 10);
      await settle();
      expect(player.progress().progress.auPassed).toBe(true);
      expect(unitVerbs()).toEqual(['pass']);
      await player.submitQuiz(QUIZ_B, 100);
      await settle();

      expect(player.progress().progress.auPassed).toBe(true);
      expect(unitVerbs()).toEqual(['pass']);
    });
  });
});

describe('when the player is mounted again', () => {
  it.each(savePaths)(
    '%s does not write the new blank record when the second read fails',
    async (_name, act) => {
      scriptReads(found(storedRecord(player, { slides: [ONE] })), unavailable);
      await player.resume();

      await player.loadContent();
      await player.resume();
      await act(player);
      await settle();

      expect(saved()).toEqual([]);
    },
  );

  it('does not trust the second load after a recovery in the first', async () => {
    const stored = storedRecord(player, { slides: [ONE] });
    scriptReads(unavailable, found(stored), unavailable);
    await player.resume();
    player.readSlide(TWO);
    await settle();
    mockClient.createState.mockClear();

    await player.loadContent();
    await player.resume();
    player.readSlide(TWO);
    await settle();

    expect(saved()).toEqual([]);
  });

  it('ignores the answer to a read that the first load started', async () => {
    const first = pendingRead();
    const second = pendingRead();
    scriptReads(first.read, second.read);
    const initialized = { current: false };
    const firstResume = player.resume(initialized);
    player.readSlide(TWO);
    await settle();

    await player.loadContent();
    const secondResume = player.resume();
    first.answer(storedRecord(player, { slides: [ONE, TWO] }));
    await firstResume;
    await settle();

    expect(reads()).toHaveLength(2);
    expect(initialized.current).toBe(false);
    expect(player.activeTab()).toBe(0);
    expect(player.progress().progress.slideStatus['one.md'].passed).toBe(false);
    expect(saved()).toEqual([]);

    second.answer(storedRecord(player, { slides: [ONE] }));
    await secondResume;
    expect(player.progress().progress.slideStatus['two.md'].passed).toBe(false);
    player.readSlide(TWO);
    await settle();

    expect(player.activeTab()).toBe(TWO);
    expect(lastSaved().progress.slideStatus).toMatchObject({
      'one.md': { passed: true },
      'two.md': { dwellCompleted: true },
    });
  });

  it.each([
    ['course', 0],
    ['lesson', 1],
  ])(
    'keeps the resumed record when an older request for the %s file ends late',
    async (_name, slowRequest) => {
      const quickFetch = global.fetch;
      let finish: () => void = () => undefined;
      const slow = new Promise<void>((resolve) => {
        finish = resolve;
      });
      let next = 0;
      global.fetch = jest.fn(async (...request: Parameters<typeof fetch>) => {
        if (next++ === slowRequest) await slow;
        return quickFetch(...request);
      });
      scriptReads(found(storedRecord(player, { slides: [ONE] })));

      const older = player.loadContent();
      await settle();
      await player.loadContent();
      await player.resume();
      player.readSlide(TWO);
      await settle();
      const record = player.progress();
      finish();
      await older;
      await settle();

      expect(player.progress()).toBe(record);
      player.setProgress(TWO);
      await settle();
      expect(reads()).toHaveLength(1);
      expect(lastSaved().progress.slideStatus).toMatchObject({
        'one.md': { passed: true },
        'two.md': { dwellCompleted: true, passed: true },
      });
    },
  );

  it('starts no read for a recovery whose load has ended', async () => {
    scriptReads(unavailable);
    await player.resume();
    await settle();
    const before = reads().length;
    player.readSlide(TWO);

    // The recovery is still loading its modules when the new load begins.
    player.helpers.beginCourseAUProgress({ auJson });
    await settle();

    expect(reads()).toHaveLength(before);
  });

  it('passes a slide while the statement of an earlier load is pending', async () => {
    scriptReads(found(storedRecord(player, {})));
    await player.resume();
    mockClient.sendStatement.mockImplementation(({ statement }) =>
      statement.verb.id === player.verbs.SLIDE_PASSING
        ? new Promise(() => undefined)
        : Promise.resolve(),
    );
    void player.submitQuiz(QUIZ_A, 100);
    await settle();

    await player.loadContent();
    await player.resume();
    mockClient.sendStatement.mockReset().mockResolvedValue(undefined);
    await player.submitQuiz(QUIZ_A, 100);
    await settle();

    expect(statementVerbs()).toContain(player.verbs.SLIDE_PASSING);
  });

  it('writes nothing more when a slow write of the first load is answered', async () => {
    scriptReads(found(storedRecord(player, { slides: [ONE] })), unavailable);
    await player.resume();
    let finish: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      finish = resolve;
    });
    mockClient.createState.mockReturnValue(slow);
    player.setProgress(TWO);
    player.readSlide(TWO);
    await settle();
    const count = saved().length;

    await player.loadContent();
    finish();
    await settle();

    expect(saved()).toHaveLength(count);
  });

  it('does not move the learner when the first load fails late', async () => {
    let fail: (error: unknown) => void = () => undefined;
    const first = new Promise((_resolve, reject) => {
      fail = reject;
    });
    const stored = storedRecord(player, { slides: [ONE] });
    scriptReads(() => first, found(stored));
    const firstResume = player.resume();

    await player.loadContent();
    await player.resume();
    fail({ response: { status: 503 } });
    await firstResume;
    await settle();

    expect(player.activeTab()).toBe(TWO);
  });

  it('keeps the record of the second load when a save of the first was waiting', async () => {
    const first = pendingRead();
    scriptReads(
      unavailable,
      first.read,
      found(storedRecord(player, { slides: [ONE] })),
    );
    await player.resume();
    player.readSlide(TWO);
    await settle();

    await player.loadContent();
    await player.resume();
    first.answer(storedRecord(player, {}));
    await settle();

    expect(saved()).toEqual([]);
    expect(player.progress().progress.slideStatus).toMatchObject({
      'one.md': { passed: true },
      'two.md': { dwellCompleted: false },
    });
  });
});
