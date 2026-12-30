import {
  type ActivityScore,
  type CourseAU,
  QuestionGrading,
  QuestionResponse,
  QuizCompletionEnum,
  type QuizContent,
  RC5ActivityTypeEnum,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import Cmi5 from '@xapi/cmi5';

import { refreshLoggingConfig } from '../debug';
import { installFakeClock } from '../delivery/testSupport/fakeClock';
import {
  createFakeStore,
  createStoreClient,
} from '../delivery/testSupport/fakeStore';
import v0280Early from '../delivery/testSupport/releasedRecords/v0280-early.json';
import v0280Passed from '../delivery/testSupport/releasedRecords/v0280-passed.json';
import v0280Withheld from '../delivery/testSupport/releasedRecords/v0280-withheld.json';
import { setCourseAUProgress } from '../redux/auReducer';
import { setActiveTab, startNavigation } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { getActivityStatusKey } from './ActivityStatusKey';
import { progressAU, recordSlideEngagement, resumeAU } from './AuUtils';
import {
  beginCourseAUProgress,
  isStoredProgressKnown,
} from './CourseAUProgressHelpers';
import { handleActivityScoring } from './LmsStatementManager';

// The package entry loads every editor plugin, which Jest cannot parse. The store
// needs only the reducers.
jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

/** The files of a lesson in its folder. A slide without a file has no path. */
interface Lesson {
  folder: string;
  files: Array<string | undefined>;
  moveOn?: CourseAU['moveOn'];
}

const activityId = 'https://example.com/course';
const longTimeMs = 60_000;

/** The slides with these file names hold a quiz with this id, in every folder. */
const quizIds: Record<string, string> = {
  'quiz.md': 'depth :: 50% ä',
  'lake.md': 'lake',
  'tip.md': 'tip',
  'puzzle.md': 'puzzle',
};
const quizOf = (slideGuid: string) =>
  quizIds[slideGuid.split('#')[0].split('/').pop() ?? ''];

const auJson = ({ folder, files, moveOn = 'Completed' }: Lesson): CourseAU => ({
  auName: 'Test unit',
  dirPath: folder,
  moveOn,
  slides: files.map((file, index) => ({
    slideTitle: `Slide ${index + 1}`,
    filepath: file ? `${folder}/${file}` : '',
  })),
});

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const record = () => {
  const { courseAUProgress } = store.getState().au;
  if (!courseAUProgress) throw new Error('The unit is not loaded');
  return courseAUProgress;
};

/** Gives the slides their quizzes, because the test setup reads no Markdown. */
function beginLesson(lesson: Lesson, unreadable: number[] = []) {
  const blank = beginCourseAUProgress({
    auJson: auJson(lesson),
    unreadableSlides: new Set(unreadable),
  });
  blank.courseStructure.slides.forEach(({ slideGuid, slideIndex }) => {
    const id = quizOf(slideGuid);
    if (!id || unreadable.includes(slideIndex)) return;
    const type = SlideActivityType.QUIZ;
    blank.slideActivitiesMeta[slideGuid][id] = {
      type,
      completionRequired: 'passed',
      passingScore: 80,
    };
    blank.progress.activityStatus[getActivityStatusKey(slideGuid, id)] = {
      type,
      slideIndex,
      slideGuid,
      completed: false,
      passed: false,
    };
    blank.progress.totalProgressSteps++;
  });
  store.dispatch(setCourseAUProgress(blank));
}

const quizContent = (cmi5QuizId: string): QuizContent => ({
  cmi5QuizId,
  title: 'Water',
  passingScore: 80,
  completionRequired: QuizCompletionEnum.Passed,
  questions: [
    {
      question: 'At how many degrees Celsius does water freeze?',
      type: QuestionResponse.Number,
      cmi5QuestionId: 'q1',
      typeAttributes: { correctAnswer: 0, grading: QuestionGrading.Exact },
    },
  ],
});

/** One learner and one LMS. Each launch loads the lesson as it is at that time. */
function startLearner() {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();
  const clock = installFakeClock();
  const lms = createFakeStore();
  const realFetch = globalThis.fetch;
  const sent: string[] = [];
  globalThis.fetch = (url, init) => {
    const { object, verb } = JSON.parse(String(init?.body ?? '{}'));
    const name = String(verb?.id).split('/').pop() ?? '';
    const isResult = ['completed', 'passed'].includes(name);
    if (isResult && object?.id === activityId) sent.push(name);
    return lms.fetch(url, init);
  };
  const xapi = createStoreClient();
  const launchData = {
    launchMode: 'Normal',
    contextTemplate: { extensions: {}, contextActivities: {} },
  };
  const launchParameters = {
    fetch: 'https://lms.example.com/launch',
    actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
    activityId,
    registration: '11111111-2222-4333-8444-555555555555',
  };
  Object.assign(cmi5Instance, {
    xapi,
    launchData,
    launchParameters,
    initializedDate: new Date(),
    getLaunchData: () => launchData,
    getLaunchParameters: () => launchParameters,
    progress: async () => undefined,
    complete: Cmi5.prototype.complete,
    pass: Cmi5.prototype.pass,
    sendXapiStatement: (statement: Parameters<Cmi5['sendXapiStatement']>[0]) =>
      xapi.sendStatement({ statement }),
  });
  let lesson: Lesson;

  return {
    lms,
    settle: clock.settle,
    /** The results of the unit that were sent since the last call. */
    results: () => sent.splice(0),
    /** Loads the lesson. A window that is still open brings its own progress. */
    open: async (
      next: Lesson,
      {
        unreadable,
        own,
      }: { unreadable?: number[]; own?: ReturnType<typeof record> } = {},
    ) => {
      lesson = next;
      store.dispatch(setActiveTab(0));
      store.dispatch(startNavigation());
      beginLesson(lesson, unreadable);
      if (own) store.dispatch(setCourseAUProgress(own));
      const resumed = resumeAU(
        store.dispatch,
        { current: false },
        auJson(lesson),
      );
      await clock.settle();
      return resumed;
    },
    /** Opens a slide and stays there until it counts as read. */
    read: async (index: number) => {
      const unit = auJson(lesson);
      store.dispatch(setActiveTab(index));
      await progressAU(index, true, unit, store.dispatch, store.getState);
      await clock.settle();
      recordSlideEngagement(
        index,
        'dwell_complete',
        unit,
        store.dispatch,
        store.getState,
      );
      await clock.settle();
    },
    answer: async (index: number, isRight: boolean) => {
      const { slideGuid } = record().courseStructure.slides[index];
      const activityData: ActivityScore = {
        activityType: RC5ActivityTypeEnum.quiz,
        activityContent: quizContent(quizOf(slideGuid)),
        scoreData: { allAnswers: [isRight ? 0 : 5] },
      };
      await Promise.all([
        handleActivityScoring(
          { activityData, slideGuid, slideIndex: index },
          store.dispatch,
          store.getState,
        ),
        clock.advance(longTimeMs),
      ]);
    },
    end: async () => {
      lms.disconnectAll();
      await clock.settle();
      globalThis.fetch = realFetch;
      clock.restore();
    },
  };
}

const percent = () => record().progress.auProgress;
/** The slides that count, by their position. */
const finishedSlides = () => {
  const { courseStructure, progress } = record();
  return courseStructure.slides.flatMap(({ slideGuid, slideIndex }) =>
    progress.slideStatus[slideGuid].completed ? [slideIndex] : [],
  );
};
const quizResults = () =>
  Object.entries(record().progress.activityStatus).map(
    ([key, { slideGuid, passed, completed, score }]) => ({
      isNamedBySlide: key.startsWith(getActivityStatusKey(slideGuid, '')),
      slideGuid,
      passed,
      completed,
      score: score && typeof score === 'object' ? score.raw : score,
    }),
  );
const storedText = () => JSON.stringify(learner.lms.storedProgress());

let learner: ReturnType<typeof startLearner>;
beforeEach(() => {
  learner = startLearner();
});
afterEach(() => learner.end());

const before: Lesson = {
  folder: 'net/intro',
  files: ['one.md', 'quiz.md', 'part/two.md'],
};
const renames: Array<[string, string, string]> = [
  ['the lesson', 'net/intro', 'net/start'],
  ['the course', 'net/intro', 'web/intro'],
  ['the course and the lesson', 'net/intro', 'web/start'],
  ['a lesson without a course folder', 'intro', 'start'],
  ['a lesson with a longer name that starts the same', 'net/a', 'net/a-b'],
  ['a lesson with other letters', 'net/été 1', 'net/50% ::'],
];

describe.each(renames)('after a rename of %s', (_name, from, to) => {
  const old = { ...before, folder: from };
  const renamed = { ...before, folder: to };

  it('slides, quiz and percentage come back without a save', async () => {
    await learner.open(old);
    await learner.read(0);
    await learner.answer(1, true);
    expect(percent()).toBe(75);
    const stored = storedText();
    const saves = learner.lms.countSaves();

    await learner.open(renamed);
    expect(percent()).toBe(75);
    expect(finishedSlides()).toEqual([0, 1]);
    expect(quizResults()).toEqual([
      {
        isNamedBySlide: true,
        slideGuid: `${to}/quiz.md`,
        passed: true,
        completed: true,
        score: 100,
      },
    ]);
    // The learner goes on at the first slide that is not finished.
    expect(store.getState().navigation.activeTab).toBe(2);
    expect(learner.lms.countSaves()).toBe(saves);
    expect(storedText()).toBe(stored);
    expect(learner.results()).toEqual([]);
  });

  it('the next save names only slides of the opened lesson', async () => {
    await learner.open(old);
    await learner.read(0);
    await learner.answer(1, true);
    await learner.open(renamed);
    await learner.read(2);
    expect(percent()).toBe(100);
    expect(learner.results()).toEqual(['completed']);

    // Older players look up the same names, so they can read this record too.
    const { progress } = record();
    expect(learner.lms.storedProgress()).toMatchObject({ progress });
    expect(Object.keys(progress.slideStatus)).toEqual(
      before.files.map((file) => `${to}/${file}`),
    );
    expect(Object.keys(progress.activityStatus)).toEqual([
      getActivityStatusKey(`${to}/quiz.md`, quizIds['quiz.md']),
    ]);
    await learner.open(renamed);
    expect(percent()).toBe(100);
    expect(learner.results()).toEqual([]);
  });
});

const renamed: Lesson = { ...before, folder: 'net/start' };

/** Stores the work of an earlier visit to the lesson before its rename. */
async function visitBefore(lesson: Lesson, ...slides: number[]) {
  await learner.open(lesson);
  for (const index of slides) {
    const { slideGuid } = record().courseStructure.slides[index];
    if (quizOf(slideGuid)) await learner.answer(index, true);
    else await learner.read(index);
  }
  learner.results();
}

type Fields = Record<string, unknown>;
/** The parts of a stored record that name its slides and activities. */
interface StoredMaps {
  slideStatus: Record<string, Fields>;
  activityStatus: Record<string, Fields>;
}
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isStatusMap = (value: unknown): value is Record<string, Fields> =>
  isFields(value) && Object.values(value).every(isFields);

/** Edits a copy of the stored record, which then takes its place. */
function changeStored(edit: (maps: StoredMaps) => void) {
  const stored = learner.lms.storedProgress();
  if (!isFields(stored?.progress)) throw new Error('No progress is stored');
  const progress = copy(stored.progress);
  const { slideStatus, activityStatus } = progress;
  if (!isStatusMap(slideStatus) || !isStatusMap(activityStatus)) {
    throw new Error('The stored progress has no slides and activities');
  }
  edit({ slideStatus, activityStatus });
  learner.lms.seedProgress(activityId, { ...stored, progress });
}

describe('in a renamed lesson', () => {
  it('a failed quiz stays failed and can be passed', async () => {
    await learner.open(before);
    await learner.answer(1, false);
    const { failed } = record().progress.slideStatus['net/intro/quiz.md'];
    expect(failed).toBe(true);
    const old = percent();

    await learner.open(renamed);
    expect(percent()).toBe(old);
    expect(record().progress.slideStatus['net/start/quiz.md']).toMatchObject({
      failed: true,
      passed: false,
    });
    expect(quizResults()).toMatchObject([{ completed: true, passed: false }]);
    await learner.answer(1, true);
    expect(finishedSlides()).toEqual([1]);
  });

  it('two quizzes with one id keep their own results', async () => {
    const files = ['a/quiz.md', 'b/quiz.md', 'c.md'];
    await visitBefore({ ...before, files }, 1);
    await learner.open({ ...renamed, files });
    expect(finishedSlides()).toEqual([1]);
    expect(quizResults()).toMatchObject([
      { slideGuid: 'net/start/a/quiz.md', passed: false },
      { slideGuid: 'net/start/b/quiz.md', passed: true },
    ]);
  });

  it('a slide without a path and a file that is used twice come back', async () => {
    const files = ['one.md', 'one.md', 'two.md', undefined];
    await visitBefore({ ...before, files }, 1, 3);
    await learner.open({ ...renamed, files });
    expect(finishedSlides()).toEqual([1, 3]);
    expect(percent()).toBe(50);
  });

  it('a slide with only a name does not keep the others from coming back', async () => {
    await visitBefore(before, 0);
    changeStored(({ slideStatus }) => {
      slideStatus['top.md'] = slideStatus['net/intro/one.md'];
    });
    await learner.open(renamed);
    expect(finishedSlides()).toEqual([0]);
  });

  it('the result of a quiz that cannot be read now is kept', async () => {
    await visitBefore(before, 1);
    await learner.open(renamed, { unreadable: [1] });
    expect(quizResults()).toMatchObject([
      { isNamedBySlide: true, slideGuid: 'net/start/quiz.md', passed: true },
    ]);
    expect(finishedSlides()).toEqual([1]);
    await learner.read(0);
    await learner.open(renamed);
    expect(finishedSlides()).toEqual([0, 1]);
  });

  it('a result that the LMS accepted stays with the slides when one is added', async () => {
    await visitBefore(before, 0, 1, 2);
    const facts = () =>
      Object.entries(learner.lms.storedProgress() ?? {}).filter(([name]) =>
        name.startsWith('accepted/'),
      );
    const accepted = facts();
    expect(accepted).toHaveLength(1);

    await learner.open({ ...renamed, files: [...before.files, 'more.md'] });
    expect(percent()).toBe(100);
    expect(finishedSlides()).toEqual([0, 1, 2]);
    await learner.read(3);
    expect(finishedSlides()).toEqual([0, 1, 2, 3]);
    expect(facts()).toEqual(accepted);
    expect(learner.results()).toEqual([]);
  });

  it('progress comes back when the first read fails', async () => {
    await visitBefore(before, 0);
    learner.lms.answerAll('read', 500);
    await learner.open(renamed);
    expect(isStoredProgressKnown()).toBe(false);
    expect(percent()).toBe(0);

    learner.lms.acceptAgain('read');
    await learner.answer(1, true);
    expect(isStoredProgressKnown()).toBe(true);
    expect(finishedSlides()).toEqual([0, 1]);
    expect(learner.lms.storedProgress()).toMatchObject({
      progress: record().progress,
    });
    expect(storedText()).not.toContain('net/intro');
  });

  it('a late answer for an earlier load changes nothing', async () => {
    await visitBefore(before, 0);
    const lateRead = learner.lms.hold('read');
    const earlier = learner.open(renamed);
    await learner.settle();
    expect(lateRead.hasArrived()).toBe(true);
    await learner.open({ ...before, folder: 'web/begin' });
    const loaded = copy(record());
    expect(finishedSlides()).toEqual([0]);

    lateRead.accept();
    await earlier;
    await learner.settle();
    expect(copy(record())).toEqual(loaded);
    await learner.read(2);
    expect(finishedSlides()).toEqual([0, 2]);
    expect(storedText()).not.toMatch(/net\/(intro|start)/);
  });
});

describe('a record of v0.28.0', () => {
  const lakes = (folder: string, files: string[]): Lesson => ({
    folder,
    files,
    moveOn: 'Completed',
  });
  it('keeps both passes and the other grade when one score is a list', async () => {
    const stored = copy(v0280Early);
    const first = 'course%2Flakes%2Ftip.md::tip';
    const second = 'course%2Flakes%2Fpuzzle.md::puzzle';
    Object.assign(stored.progress.activityStatus[first], { score: [] });
    learner.lms.seedProgress(activityId, stored);
    await learner.open(
      lakes('course/lakes', ['intro.md', 'tip.md', 'puzzle.md', 'lake.md']),
    );
    const { activityStatus } = record().progress;
    expect(activityStatus[first].passed).toBe(true);
    expect(activityStatus[first].score).toBeUndefined();
    expect(activityStatus[second]).toEqual(
      v0280Early.progress.activityStatus[second],
    );
    expect(learner.lms.countSaves()).toBe(0);
  });

  const passed = ['intro.md', 'lake.md', 'end.md'];

  it.each<NonNullable<CourseAU['moveOn']>>([
    'Completed',
    'Passed',
    'CompletedOrPassed',
    'CompletedAndPassed',
  ])(
    'keeps a renamed lesson finished and sends no second result with the rule %s',
    async (moveOn) => {
      learner.lms.seedProgress(activityId, v0280Passed);
      const lesson = { ...lakes('course/water', passed), moveOn };
      for (let round = 0; round < 2; round++) {
        await learner.open(lesson);
        expect(percent()).toBe(100);
        expect(record().progress).toMatchObject({
          auCompleted: true,
          auPassed: moveOn !== 'Completed',
        });
        for (const index of [0, 2]) await learner.read(index);
        await learner.answer(1, true);
        expect(percent()).toBe(100);
      }
      expect(learner.results()).toEqual([]);
    },
  );

  it.each<[string, Record<string, unknown>, string[]]>([
    [
      'with an open quiz',
      v0280Early,
      ['intro.md', 'tip.md', 'puzzle.md', 'lake.md'],
    ],
    ['with a failed quiz', v0280Withheld, ['intro.md', 'tip.md', 'lake.md']],
    ['with a new slide', v0280Passed, [...passed, 'more.md']],
    ['with a slide less', v0280Early, ['intro.md', 'tip.md', 'lake.md']],
  ])('counts as without a rename: %s', async (_name, stored, files) => {
    const read = async (folder: string) => {
      learner.lms.seedProgress(activityId, stored);
      await learner.open(lakes(folder, files));
      const { slideStatus, activityStatus, ...unit } = record().progress;
      return copy([
        unit,
        finishedSlides(),
        Object.values(slideStatus),
        Object.values(activityStatus).map((status) => ({
          ...status,
          slideGuid: status.slideGuid.replace(folder, ''),
        })),
      ]);
    };
    const asBefore = await read('course/lakes');
    expect(asBefore[1]).not.toEqual([]);
    expect(await read('course/water')).toEqual(asBefore);
  });
});

describe('a record that does not fit together gives no slide credit', () => {
  const key = getActivityStatusKey('net/intro/quiz.md', quizIds['quiz.md']);
  const other = getActivityStatusKey('a/bcdef/quiz.md', quizIds['quiz.md']);

  /** Changes the record of a visit that finished the text and the quiz. */
  async function change(edit: (maps: StoredMaps) => void) {
    await visitBefore(before, 0, 1);
    changeStored(edit);
  }

  // The pass of the quiz is found by its id, unless the result names no slide.
  it.each<[string, (maps: StoredMaps) => void, number[]]>([
    [
      'a quiz name that cannot be decoded',
      ({ activityStatus }) => {
        activityStatus['%ZZ::q'] = activityStatus[key];
      },
      [1],
    ],
    [
      'a quiz name whose end cannot be decoded',
      ({ activityStatus }) => {
        activityStatus['net%2Fintro%2Fquiz.md::%ZZ'] = activityStatus[key];
      },
      [1],
    ],
    [
      'a quiz name whose end is not encoded',
      ({ activityStatus }) => {
        activityStatus['net%2Fintro%2Fquiz.md::a b'] = activityStatus[key];
      },
      [1],
    ],
    [
      'a result of a slide that is not stored',
      ({ slideStatus, activityStatus }) => {
        activityStatus[other] = {
          ...activityStatus[key],
          slideGuid: 'a/bcdef/quiz.md',
        };
        delete activityStatus[key];
        delete slideStatus['net/intro/quiz.md'];
      },
      [1],
    ],
    [
      'a result with the name of another slide',
      ({ activityStatus }) => {
        activityStatus[key].slideGuid = 'net/intro/one.md';
      },
      [1],
    ],
    [
      'a result without a slide',
      ({ activityStatus }) => {
        delete activityStatus[key].slideGuid;
      },
      [],
    ],
    [
      'a slide name with half a character',
      ({ slideStatus, activityStatus }) => {
        const slideGuid = 'net/intro/\ud800.md';
        slideStatus[slideGuid] = slideStatus['net/intro/one.md'];
        activityStatus['net%2Fintro%2F::q'] = {
          ...activityStatus[key],
          slideGuid,
        };
      },
      [1],
    ],
    [
      'slides in two folders',
      ({ slideStatus }) => {
        slideStatus['web/intro/one.md'] = slideStatus['net/intro/one.md'];
      },
      [1],
    ],
    [
      'a slide of the opened lesson',
      ({ slideStatus }) => {
        slideStatus['net/start/part/two.md'] =
          slideStatus['net/intro/part/two.md'];
      },
      [1],
    ],
  ])('%s', async (_name, edit, passed) => {
    await change(edit);
    await learner.open(renamed);
    // The record was read, so the learner can go on and save.
    expect(isStoredProgressKnown()).toBe(true);
    expect(finishedSlides()).toEqual(passed);
    expect(quizResults()).toMatchObject([{ passed: passed.length > 0 }]);
    expect(learner.results()).toEqual([]);
    await learner.read(0);
    expect(learner.lms.storedProgress()).toMatchObject({
      progress: record().progress,
    });
    expect(finishedSlides()).toEqual([0, ...passed]);
  });

  it('results that an older player stored without a slide name are left out', async () => {
    await change(({ activityStatus }) => {
      activityStatus['depth'] = activityStatus[key];
      delete activityStatus[key];
    });
    await learner.open(renamed);
    expect(finishedSlides()).toEqual([0]);
    expect(quizResults()).toMatchObject([{ passed: false }]);
  });
});

describe('a store that merges every level', () => {
  it('brings progress back after the first rename only', async () => {
    learner.lms.mergeEveryLevel();
    await visitBefore(before, 0);
    await learner.open(renamed);
    expect(finishedSlides()).toEqual([0]);
    await learner.read(2);

    // The record now holds both folders, so it no longer tells which one is
    // the newest, and the slides are looked up by their full names.
    const again: Lesson = { ...before, folder: 'net/begin' };
    await learner.open(again);
    expect(isStoredProgressKnown()).toBe(true);
    expect(finishedSlides()).toEqual([]);
    expect(percent()).toBe(0);

    // New work is saved, and what each earlier name had is still there.
    await learner.read(2);
    await learner.open(again);
    expect(finishedSlides()).toEqual([2]);
    await learner.open(renamed);
    expect(finishedSlides()).toEqual([0, 2]);
    await learner.open(before);
    expect(finishedSlides()).toEqual([0]);
  });
});

describe('two open windows', () => {
  /**
   * Both windows read the record in turn and save when they hold more than it.
   * Each one first finishes the slides that are given for it, without a save.
   */
  async function countWrites(
    lessons: [Lesson, Lesson],
    ownSlides: [string[], string[]] = [[], []],
  ) {
    await visitBefore(before, 0);
    const windows: Array<ReturnType<typeof record>> = [];
    for (const [index, lesson] of lessons.entries()) {
      await learner.open(lesson);
      const own = copy(record());
      for (const file of ownSlides[index]) {
        Object.assign(own.progress.slideStatus[`${lesson.folder}/${file}`], {
          viewed: true,
          dwellCompleted: true,
          completed: true,
          passed: true,
        });
      }
      windows.push(own);
    }
    const saves = learner.lms.countSaves();
    for (let turn = 0; turn < 40; turn++) {
      const index = turn % 2;
      await learner.open(lessons[index], { own: windows[index] });
      windows[index] = record();
    }
    return learner.lms.countSaves() - saves;
  }

  it('of a lesson before and after its rename save nothing', async () => {
    expect(await countWrites([before, renamed])).toBe(0);
    expect(finishedSlides()).toEqual([0]);
  });

  it('with new work in one of them save it once', async () => {
    const own: [string[], string[]] = [[], ['part/two.md']];
    expect(await countWrites([before, renamed], own)).toBe(1);
    expect(finishedSlides()).toEqual([0, 2]);
  });

  it('that differ in more than the name save as often as without a rename', async () => {
    const files = [...before.files, 'more.md'];
    const own: [string[], string[]] = [[], ['more.md']];
    const asBefore = await countWrites([before, { ...before, files }], own);
    await learner.end();
    learner = startLearner();
    expect(await countWrites([before, { ...renamed, files }], own)).toBe(
      asBefore,
    );
  });
});
