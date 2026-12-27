import {
  type CourseAU,
  RC5ActivityTypeEnum,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';

import { refreshLoggingConfig } from '../debug';
import { installFakeClock } from '../delivery/testSupport/fakeClock';
import {
  createFakeStore,
  createStoreClient,
} from '../delivery/testSupport/fakeStore';
import { setCourseAUProgress } from '../redux/auReducer';
import { setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { getActivityStatusKey } from './ActivityStatusKey';
import { progressAU, recordSlideEngagement, resumeAU } from './AuUtils';
import { beginCourseAUProgress } from './CourseAUProgressHelpers';
import { handleActivityScoring } from './LmsStatementManager';

// The package entry loads every editor plugin, which Jest cannot parse. The store
// needs only the reducers.
jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

type MoveOn = NonNullable<CourseAU['moveOn']>;
/** The slides of a lesson by name, each with the quizzes that it asks for. */
type Lesson = Record<string, string[]>;

const activityId = 'https://example.com/course';
const longTimeMs = 60_000;
/** The one quiz that a lesson shows and does not ask for. */
const freeQuiz = 'puzzle';

const first: Lesson = { intro: [], lake: ['lake'], end: [] };
const withSlide: Lesson = { ...first, news: [] };
const withQuiz: Lesson = { ...first, end: ['river'] };
const withQuizSlide: Lesson = { ...first, news: ['river'] };
const withNewId: Lesson = { ...first, lake: ['river'] };
const withSecondQuiz: Lesson = { ...first, lake: ['lake', 'river'] };
const withFreeQuiz: Lesson = { ...first, tip: [freeQuiz] };

const auJson = (lesson: Lesson, moveOn: MoveOn): CourseAU => ({
  auName: 'Test unit',
  dirPath: 'test-unit',
  moveOn,
  slides: Object.keys(lesson).map((name) => ({
    slideTitle: name,
    filepath: `${name}.md`,
  })),
});

const record = () => {
  const { courseAUProgress } = store.getState().au;
  if (!courseAUProgress) throw new Error('The unit is not loaded');
  return courseAUProgress;
};

/** Gives the slides their quizzes, because the test setup reads no Markdown. */
function beginLesson(lesson: Lesson, moveOn: MoveOn, requirement: string) {
  const blank = beginCourseAUProgress({ auJson: auJson(lesson, moveOn) });
  Object.entries(lesson).forEach(([name, quizzes], slideIndex) => {
    const slideGuid = `${name}.md`;
    for (const id of quizzes) {
      const type = SlideActivityType.QUIZ;
      blank.slideActivitiesMeta[slideGuid][id] = {
        type,
        completionRequired: id === freeQuiz ? 'not-applicable' : requirement,
        passingScore: 80,
      };
      blank.progress.activityStatus[getActivityStatusKey(slideGuid, id)] = {
        type,
        slideIndex,
        slideGuid,
        completed: false,
        passed: false,
      };
      if (id !== freeQuiz) blank.progress.totalProgressSteps++;
    }
  });
  store.dispatch(setCourseAUProgress(blank));
}

const quizContent = (cmi5QuizId: string) => ({
  cmi5QuizId,
  title: 'Water',
  passingScore: 80,
  completionRequired: 'passed',
  questions: [
    {
      question: 'Is water wet?',
      type: 'trueFalse',
      cmi5QuestionId: 'q1',
      typeAttributes: { correctAnswer: true, grading: 'exact' },
    },
  ],
});

/** One learner and one LMS. Each launch loads the lesson as it is at that time. */
function startLearner(
  moveOn: MoveOn = 'CompletedOrPassed',
  requirement = 'passed',
) {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();
  const clock = installFakeClock();
  const lms = createFakeStore();
  const realFetch = globalThis.fetch;
  globalThis.fetch = lms.fetch;
  const sent: string[] = [];
  const scores: Array<number | undefined> = [];
  const launch: { masteryScore?: number } = {};
  let lesson: Lesson = {};
  Object.assign(cmi5Instance, {
    xapi: createStoreClient(),
    progress: async () => undefined,
    complete: async () => sent.push('completed'),
    pass: async (score?: { scaled?: number }) => {
      sent.push('passed');
      scores.push(score?.scaled);
    },
    getLaunchData: () => ({
      launchMode: 'Normal',
      contextTemplate: { extensions: {}, contextActivities: {} },
      ...launch,
    }),
    getLaunchParameters: () => ({
      fetch: 'https://lms.example.com/launch',
      actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
      activityId,
      registration: 'registration-id',
    }),
  });

  const indexOf = (name: string) => Object.keys(lesson).indexOf(name);
  const learner = {
    lms,
    launch,
    scores,
    settle: clock.settle,
    wait: clock.advance,
    /** The unit results that the LMS got since the last call. */
    results: () => sent.splice(0),
    open: async (next: Lesson, nextMoveOn = moveOn) => {
      lesson = next;
      moveOn = nextMoveOn;
      store.dispatch(setActiveTab(0));
      beginLesson(lesson, moveOn, requirement);
      await resumeAU(store.dispatch, { current: false }, auJson(next, moveOn));
      await clock.settle();
    },
    /** Opens a slide and stays there until it counts as read. */
    read: async (name: string) => {
      const unit = auJson(lesson, moveOn);
      const index = indexOf(name);
      store.dispatch(setActiveTab(index));
      const hasNoQuiz = lesson[name].length === 0;
      progressAU(index, hasNoQuiz, unit, store.dispatch, store.getState);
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
    /** Submits a quiz and does not wait for its grading. */
    submit: (name: string, id: string, isRight: boolean) =>
      handleActivityScoring(
        {
          activityData: {
            activityType: RC5ActivityTypeEnum.quiz,
            activityContent: quizContent(id),
            scoreData: { quizContent: quizContent(id), allAnswers: [isRight] },
          } as unknown as Parameters<
            typeof handleActivityScoring
          >[0]['activityData'],
          slideGuid: `${name}.md`,
          slideIndex: indexOf(name),
        },
        store.dispatch,
        store.getState,
      ),
    answer: async (name: string, id: string, isRight: boolean) => {
      await Promise.all([
        learner.submit(name, id, isRight),
        clock.advance(longTimeMs),
      ]);
    },
    /** Reads every slide and answers every quiz right. */
    finish: async (next: Lesson) => {
      await learner.open(next);
      for (const [name, quizzes] of Object.entries(next)) {
        await learner.read(name);
        for (const id of quizzes) await learner.answer(name, id, true);
      }
    },
    passFirstLesson: async () => {
      await learner.finish(first);
      expect(learner.unit()).toEqual(credited);
      expect(learner.results()).toEqual([
        moveOn === 'Completed' ? 'completed' : 'passed',
      ]);
    },
    /** What the learner sees of the unit, and what the LMS holds. */
    unit: () => {
      const { auProgress, auCompleted, auPassed } = record().progress;
      return {
        percent: auProgress,
        isDone: moveOn === 'Completed' ? auCompleted : auPassed,
      };
    },
    stored: () => {
      const { progress } = lms.storedProgress() as unknown as {
        progress: ReturnType<typeof record>['progress'];
      };
      return progress;
    },
    storedUnit: () => {
      const { auProgress, auCompleted, auPassed } = learner.stored();
      return {
        percent: auProgress,
        isDone: moveOn === 'Completed' ? auCompleted : auPassed,
      };
    },
    hasCheckMark: (name: string) =>
      record().progress.slideStatus[`${name}.md`].completed,
    quiz: (name: string, id: string) => {
      const { completed, passed } =
        record().progress.activityStatus[
          getActivityStatusKey(`${name}.md`, id)
        ];
      return { completed, passed };
    },
    end: async () => {
      lms.disconnectAll();
      await clock.settle();
      globalThis.fetch = realFetch;
      clock.restore();
    },
  };
  return learner;
}

const credited = { percent: 100, isDone: true };
let learner: ReturnType<typeof startLearner>;

afterEach(() => learner.end());

describe.each<MoveOn>([
  'CompletedOrPassed',
  'Passed',
  'Completed',
  'CompletedAndPassed',
])('a finished lesson that moves on with %s', (moveOn) => {
  beforeEach(async () => {
    learner = startLearner(moveOn);
    await learner.open(first);
    await learner.read('intro');
    await learner.read('end');
    await learner.answer('lake', 'lake', true);
    expect(learner.unit()).toEqual(credited);
    expect(learner.results().length).toBeGreaterThan(0);
  });

  it.each<[string, Lesson, string, string | undefined]>([
    ['a slide is added', withSlide, 'news', undefined],
    ['a quiz is added to a slide', withQuiz, 'end', 'river'],
    ['a slide with a quiz is added', withQuizSlide, 'news', 'river'],
    ['a second quiz is added beside a quiz', withSecondQuiz, 'lake', 'river'],
    ['a quiz gets a new id', withNewId, 'lake', 'river'],
  ])('stays finished when %s', async (_change, lesson, slide, quiz) => {
    const saves = learner.lms.countSaves();
    await learner.open(lesson);
    expect(learner.unit()).toEqual(credited);
    expect(learner.hasCheckMark(slide)).toBe(false);
    expect(learner.lms.countSaves()).toBe(saves);

    // The second round starts from what this player saved in the first one.
    for (let round = 0; round < 2; round++) {
      await learner.read('intro');
      if (quiz) {
        await learner.read(slide);
        await learner.answer(slide, quiz, false);
        expect(learner.quiz(slide, quiz)).toEqual({
          completed: true,
          passed: false,
        });
        expect(learner.hasCheckMark(slide)).toBe(false);
      }
      expect(learner.unit()).toEqual(credited);
      expect(learner.storedUnit()).toEqual(credited);
      await learner.open(lesson);
      expect(learner.unit()).toEqual(credited);
    }

    if (quiz) await learner.answer(slide, quiz, true);
    else await learner.read(slide);
    expect(learner.hasCheckMark(slide)).toBe(true);
    expect(learner.storedUnit()).toEqual(credited);
    await learner.open(lesson);
    await learner.read('intro');
    expect(learner.unit()).toEqual(credited);
    expect(learner.results()).toEqual([]);
  });

  it('stays finished when a slide is removed', async () => {
    const shorter: Lesson = { intro: [], lake: ['lake'] };
    await learner.open(shorter);
    await learner.read('intro');
    expect(learner.unit()).toEqual(credited);
    await learner.open(shorter);
    expect(learner.unit()).toEqual(credited);
    expect(learner.results()).toEqual([]);
  });
});

describe('a passed lesson that asks for a quiz it did not ask for', () => {
  const unasked: Lesson = { intro: [], tip: [], end: [] };
  const asked: Lesson = { ...unasked, tip: ['lake'] };

  beforeEach(async () => {
    learner = startLearner();
    await learner.open(unasked);
  });

  it.each([
    ['never answered', undefined],
    ['answered wrong', false],
  ])('stays passed when the quiz was %s before', async (_name, isRight) => {
    await learner.read('intro');
    // The page shows the quiz, but the lesson does not count it.
    if (isRight !== undefined) await learner.answer('tip', 'lake', isRight);
    await learner.read('tip');
    await learner.read('end');
    expect(learner.results()).toEqual(['passed']);

    for (let round = 0; round < 2; round++) {
      await learner.open(asked);
      expect(learner.unit()).toEqual(credited);
      expect(learner.hasCheckMark('tip')).toBe(false);
      await learner.read('intro');
      await learner.answer('tip', 'lake', false);
      expect(learner.storedUnit()).toEqual(credited);
    }
    await learner.answer('tip', 'lake', true);
    expect(learner.hasCheckMark('tip')).toBe(true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual([]);
  });
});

describe('a passed lesson with added content', () => {
  beforeEach(async () => {
    learner = startLearner();
    await learner.passFirstLesson();
  });

  it('keeps the grade of a quiz that is still in the lesson', async () => {
    const before = learner.stored().activityStatus;
    await learner.open(withQuizSlide);
    await learner.read('intro');
    await learner.answer('news', 'river', false);
    expect(learner.stored().activityStatus).toMatchObject(before);
  });

  it('can be passed again by a new grade in an earlier quiz', async () => {
    learner.launch.masteryScore = 0.8;
    await learner.open(withQuizSlide);
    await learner.answer('news', 'river', false);
    await learner.answer('lake', 'lake', false);
    expect(learner.unit().isDone).toBe(false);
    expect(learner.storedUnit().isDone).toBe(false);
    expect(learner.results()).toEqual([]);

    learner.scores.length = 0;
    await learner.answer('lake', 'lake', true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual(['passed']);
    // The added quiz has no part in the score of what the lesson asked for.
    expect(learner.scores).toEqual([1]);
  });

  it('is not passed when an earlier quiz beside the added one is failed', async () => {
    await learner.open(withSecondQuiz);
    await learner.answer('lake', 'lake', false);
    expect(learner.unit().isDone).toBe(false);
    // The failed quiz and its slide are two of the four earlier steps.
    expect(learner.storedUnit().percent).toBe(50);
    await learner.open(withSecondQuiz);
    expect(learner.unit().isDone).toBe(false);
    await learner.answer('lake', 'lake', true);
    // The stored record says that the unit is not passed, so all of it counts.
    expect(learner.unit().isDone).toBe(false);
    await learner.answer('lake', 'river', true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual(['passed']);
  });

  it('stays passed when more content is added later', async () => {
    await learner.open(withSlide);
    await learner.read('intro');
    const later: Lesson = { ...withSlide, news: ['river'], more: [] };
    await learner.open(later);
    await learner.answer('news', 'river', false);
    await learner.open(later);
    expect(learner.unit()).toEqual(credited);
    await learner.read('more');
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual([]);
  });

  it('stays passed after the page of the old lesson has saved once more', async () => {
    await learner.open(withQuizSlide);
    await learner.read('intro');
    await learner.answer('news', 'river', false);
    // The older page knows neither the slide nor the quiz and saves its record.
    await learner.open(first);
    await learner.read('end');
    expect(Object.keys(learner.stored().slideStatus)).toHaveLength(3);

    await learner.open(withQuizSlide);
    expect(learner.unit()).toEqual(credited);
    await learner.answer('news', 'river', true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual([]);
  });

  it('stays passed when an old grade in the record has no credit', async () => {
    const { activityStatus, ...progress } = learner.stored();
    const lakeId = getActivityStatusKey('lake.md', 'lake');
    const lake = { ...activityStatus[lakeId], meetsCriteria: undefined };
    learner.lms.seedProgress(activityId, {
      progress: {
        ...progress,
        auProgress: 75,
        activityStatus: { ...activityStatus, [lakeId]: lake },
      },
    });
    for (let round = 0; round < 2; round++) {
      await learner.open(withQuizSlide);
      expect(learner.unit()).toEqual(credited);
      await learner.read('intro');
      expect(learner.storedUnit()).toEqual(credited);
    }
    expect(learner.results()).toEqual([]);
  });

  it('stays passed when the first read fails and a later one succeeds', async () => {
    learner.lms.answerAll('read', 503);
    await learner.open(withQuizSlide);
    expect(learner.unit().isDone).toBe(false);
    learner.lms.acceptAgain('read');
    await learner.read('end');
    expect(learner.unit()).toEqual(credited);
    expect(learner.storedUnit()).toEqual(credited);
    await learner.answer('news', 'river', true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual([]);
  });
});

describe('a lesson that is completed but not passed', () => {
  it.each([
    ['a slide is added', withSlide],
    ['a slide and a second quiz are added', { ...withSecondQuiz, news: [] }],
  ])('stays completed when %s', async (_change, lesson) => {
    learner = startLearner('CompletedOrPassed', 'completed-or-passed');
    await learner.open(first);
    await learner.read('intro');
    await learner.read('end');
    await learner.answer('lake', 'lake', false);
    expect(learner.stored()).toMatchObject({
      auCompleted: true,
      auPassed: false,
    });
    expect(learner.results()).toEqual(['completed']);

    const { auProgress } = learner.stored();
    for (let round = 0; round < 3; round++) {
      await learner.open(lesson);
      await learner.read('intro');
      expect(learner.stored()).toMatchObject({
        auProgress,
        auCompleted: true,
        auPassed: false,
      });
    }
    expect(learner.hasCheckMark('news')).toBe(false);
    expect(learner.results()).toEqual([]);
  });

  it('is passed only with the added content when a pass is asked for', async () => {
    learner = startLearner('Completed');
    await learner.passFirstLesson();
    await learner.open(withSlide, 'CompletedOrPassed');
    await learner.read('intro');
    expect(learner.stored().auPassed).toBe(false);
    expect(learner.results()).toEqual([]);
    await learner.read('news');
    expect(learner.stored().auPassed).toBe(true);
    expect(learner.results()).toEqual(['passed']);
  });
});

describe('a record that proves no pass', () => {
  it('gives a lesson that is not passed nothing', async () => {
    learner = startLearner();
    await learner.open(first);
    await learner.read('intro');
    await learner.read('end');
    await learner.open(withSlide);
    await learner.answer('lake', 'lake', true);
    expect(learner.unit().isDone).toBe(false);
    expect(learner.results()).toEqual([]);
    await learner.read('news');
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual(['passed']);
  });

  it('gives nothing for a unit that asked for no work before', async () => {
    learner = startLearner();
    await learner.open(first, 'NotApplicable');
    await learner.read('intro');
    expect(learner.stored().auPassed).toBe(true);
    learner.results();

    await learner.open(withSlide, 'CompletedOrPassed');
    expect(learner.unit().isDone).toBe(false);
    await learner.read('end');
    await learner.read('news');
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 'lake', true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual(['passed']);
  });

  it('gives nothing for a failed quiz in a unit without a move-on rule', async () => {
    const lesson: Lesson = { intro: [], tip: [freeQuiz], lake: ['lake'] };
    learner = startLearner('NotApplicable');
    await learner.open(lesson);
    await learner.answer('lake', 'lake', false);
    await learner.read('intro');
    const unfinished = { percent: 25, isDone: true };
    expect(learner.storedUnit()).toEqual(unfinished);
    learner.results();

    await learner.open(lesson);
    expect(learner.unit()).toEqual(unfinished);
    await learner.read('intro');
    expect(learner.storedUnit()).toEqual(unfinished);

    await learner.open(lesson, 'CompletedOrPassed');
    await learner.read('intro');
    expect(learner.storedUnit()).toEqual({ percent: 25, isDone: false });
    expect(learner.results()).toEqual([]);
  });

  it('gives nothing for a record without slides', async () => {
    learner = startLearner();
    learner.lms.seedProgress(activityId, {
      progress: {
        auProgress: 0,
        auCompleted: true,
        auPassed: true,
        totalProgressSteps: 0,
        slideStatus: {},
        activityStatus: {},
      },
    });
    await learner.open(first);
    expect(learner.unit()).toEqual({ percent: 0, isDone: false });
  });

  it('gives nothing when slides that were never opened get a quiz', async () => {
    const before: Lesson = { intro: [], lake: [], end: [] };
    const after: Lesson = { intro: [], lake: ['lake'], end: ['river'] };
    learner = startLearner('NotApplicable');
    await learner.open(before);
    await learner.read('intro');
    expect(learner.storedUnit()).toEqual({ percent: 33, isDone: true });
    learner.results();

    await learner.open(after);
    expect(learner.unit()).toEqual({ percent: 20, isDone: true });
    await learner.read('intro');
    expect(learner.storedUnit()).toEqual({ percent: 20, isDone: true });

    await learner.open(after, 'CompletedOrPassed');
    await learner.read('intro');
    expect(learner.storedUnit()).toEqual({ percent: 20, isDone: false });
    expect(learner.results()).toEqual([]);
  });

  it.each<[string, Lesson, Lesson]>([
    ['a slide is added', first, withSlide],
    ['nothing changes', withFreeQuiz, withFreeQuiz],
  ])(
    'gives nothing for a quiz that failed while it was graded and %s',
    async (_change, before, after) => {
      learner = startLearner();
      await learner.finish(before);
      await learner.open(before);
      await learner.read('intro');
      // Another slide saves the record while the grading still waits for the LMS.
      const statement = learner.lms.hold('other');
      const grading = learner.submit('lake', 'lake', false);
      await learner.settle();
      expect(statement.hasArrived()).toBe(true);
      await learner.read('end');
      expect(learner.quiz('lake', 'lake').passed).toBe(false);
      expect(learner.storedUnit()).toEqual(credited);

      await learner.open(after);
      expect(learner.unit().isDone).toBe(false);
      statement.disconnect();
      await Promise.all([grading, learner.wait(longTimeMs)]);
    },
  );

  it('makes a changed lesson no worse after a failed first read', async () => {
    const before: Lesson = { one: ['one'], end: [], lake: ['lake'] };
    const after: Lesson = { ...before, lake: ['river'] };
    learner = startLearner();
    await learner.open(before);
    await learner.answer('lake', 'lake', true);
    const saves = learner.lms.countSaves();

    learner.lms.answerAll('read', 503);
    await learner.open(after);
    expect(learner.lms.countSaves()).toBe(saves);
    learner.lms.acceptAgain('read');
    await learner.read('end');
    // The slide that was just read counts. The old quiz is no longer asked for.
    expect(learner.storedUnit()).toEqual({ percent: 20, isDone: false });
    expect(learner.hasCheckMark('end')).toBe(true);
    expect(learner.hasCheckMark('lake')).toBe(false);
    expect(learner.results()).toEqual([]);
  });
});
