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
/** What the author asks for in each quiz, by the name of the quiz. */
type Requirements = Record<string, QuizCompletionEnum>;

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
function beginLesson(
  lesson: Lesson,
  moveOn: MoveOn,
  requirementOf: (id: string) => string,
) {
  const blank = beginCourseAUProgress({ auJson: auJson(lesson, moveOn) });
  Object.entries(lesson).forEach(([name, quizzes], slideIndex) => {
    const slideGuid = `${name}.md`;
    for (const id of quizzes) {
      const type = SlideActivityType.QUIZ;
      blank.slideActivitiesMeta[slideGuid][id] = {
        type,
        completionRequired: requirementOf(id),
        passingScore: 80,
      };
      blank.progress.activityStatus[getActivityStatusKey(slideGuid, id)] = {
        type,
        slideIndex,
        slideGuid,
        completed: false,
        passed: false,
      };
      if (requirementOf(id) !== QuizCompletionEnum.NotApplicable) {
        blank.progress.totalProgressSteps++;
      }
    }
  });
  store.dispatch(setCourseAUProgress(blank));
}

const quizContent = (
  cmi5QuizId: string,
  completionRequired: QuizCompletionEnum,
): QuizContent => ({
  cmi5QuizId,
  title: 'Water',
  passingScore: 80,
  completionRequired,
  questions: [
    {
      question: 'At how many degrees Celsius does water freeze?',
      type: QuestionResponse.Number,
      cmi5QuestionId: 'q1',
      typeAttributes: {
        correctAnswer: 0,
        grading: QuestionGrading.Exact,
      },
    },
  ],
});

type StoredProgress = ReturnType<typeof record>['progress'];

function isStoredRecord(data: unknown): data is { progress: StoredProgress } {
  return (
    typeof data === 'object' &&
    data !== null &&
    'progress' in data &&
    typeof data.progress === 'object' &&
    data.progress !== null &&
    'slideStatus' in data.progress &&
    'activityStatus' in data.progress
  );
}

/** One learner and one LMS. Each launch loads the lesson as it is at that time. */
function startLearner(
  moveOn: MoveOn = 'CompletedOrPassed',
  requirement = 'passed',
) {
  const requirements: Requirements = {
    [freeQuiz]: QuizCompletionEnum.NotApplicable,
  };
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
  let announced = 0;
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
    /** Quizzes that ask for something else than the others in the lesson. */
    requirements,
    scores,
    settle: clock.settle,
    wait: clock.advance,
    /** The unit results that the LMS got since the last call. */
    results: () => sent.splice(0),
    /** How often the player noted a pass in its own words since the last call. */
    announcements: () => {
      const all = lms.log.filter((entry) => entry.endsWith(' auPassed')).length;
      const added = all - announced;
      announced = all;
      return added;
    },
    open: async (next: Lesson, nextMoveOn = moveOn) => {
      lesson = next;
      moveOn = nextMoveOn;
      store.dispatch(setActiveTab(0));
      beginLesson(lesson, moveOn, (id) => requirements[id] ?? requirement);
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
    submit: (name: string, id: string, isRight: boolean) => {
      const content = quizContent(
        id,
        requirements[id] ?? QuizCompletionEnum.Passed,
      );
      const activityData: ActivityScore = {
        activityType: RC5ActivityTypeEnum.quiz,
        activityContent: content,
        scoreData: { allAnswers: [isRight ? 0 : 5] },
      };
      return handleActivityScoring(
        { activityData, slideGuid: `${name}.md`, slideIndex: indexOf(name) },
        store.dispatch,
        store.getState,
      );
    },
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
      const data = lms.storedProgress();
      if (!isStoredRecord(data)) throw new Error('The LMS holds no record');
      return data.progress;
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

describe.each<[MoveOn, string[], string[]]>([
  ['CompletedOrPassed', ['completed'], ['passed']],
  ['Passed', [], ['passed']],
  // This rule reports both results each time that the unit is finished again.
  ['CompletedAndPassed', ['completed'], ['completed', 'passed']],
])(
  'a pass below the mastery score in a lesson that moves on with %s',
  (moveOn, sentAtFirst, sentAfterRetake) => {
    const before: Lesson = { intro: [], shore: ['tide'], lake: ['lake'] };
    const after: Lesson = { ...before, news: ['river'] };

    beforeEach(async () => {
      learner = startLearner(moveOn);
      learner.launch.masteryScore = 0.6;
      learner.requirements.tide = QuizCompletionEnum.Completed;
      await learner.open(before);
      await learner.read('intro');
      await learner.answer('shore', 'tide', false);
      await learner.answer('lake', 'lake', true);
      // The average is 50%, so the LMS did not get the pass.
      expect(learner.storedUnit()).toEqual(credited);
      expect(learner.results()).toEqual(sentAtFirst);
      learner.announcements();
      await learner.open(after);
      expect(learner.unit()).toEqual(credited);
    });

    it('is sent when the retakes raise the average', async () => {
      await learner.answer('lake', 'lake', false);
      await learner.answer('news', 'river', true);
      expect(learner.results()).toEqual([]);
      await learner.answer('lake', 'lake', true);
      expect(learner.storedUnit()).toEqual(credited);
      expect(learner.results()).toEqual(sentAfterRetake);
      expect(learner.scores).toEqual([0.67]);
    });

    it('is sent once when the added quiz raises the average', async () => {
      await learner.answer('news', 'river', false);
      await learner.open(after);
      await learner.read('intro');
      expect(learner.results()).toEqual([]);
      await learner.answer('news', 'river', true);
      expect(learner.results()).toEqual(['passed']);
      expect(learner.scores).toEqual([0.67]);

      await learner.read('intro');
      await learner.answer('news', 'river', true);
      await learner.open(after);
      await learner.answer('shore', 'tide', true);
      expect(learner.storedUnit()).toEqual(credited);
      expect(learner.results()).toEqual([]);
    });

    it('is sent when an earlier quiz alone raises the average', async () => {
      await learner.answer('news', 'river', false);
      await learner.answer('shore', 'tide', true);
      expect(learner.results()).toEqual(['passed']);
      expect(learner.scores).toEqual([1]);
      await learner.open(after);
      await learner.answer('news', 'river', true);
      expect(learner.results()).toEqual([]);
    });

    it('is sent when a failed quiz was added to a finished slide', async () => {
      learner.launch.masteryScore = 0.8;
      const extended: Lesson = { ...before, lake: ['lake', 'river'] };
      await learner.open(extended);
      await learner.answer('lake', 'river', false);
      expect(learner.results()).toEqual([]);
      await learner.answer('shore', 'tide', true);
      expect(learner.results()).toEqual(['passed']);
      await learner.open(extended);
      await learner.answer('lake', 'river', true);
      expect(learner.storedUnit()).toEqual(credited);
      expect(learner.results()).toEqual([]);
    });

    it('is sent from the next slide when a quiz that is not asked for raises the average', async () => {
      const shown: Lesson = { ...after, tip: [] };
      await learner.open(shown);
      await learner.answer('tip', 'cave', true);
      expect(learner.results()).toEqual([]);
      // A slide with a quiz makes no progress by being opened.
      await learner.read('lake');
      expect(learner.results()).toEqual([]);
      await learner.read('intro');
      expect(learner.results()).toEqual(['passed']);
      expect(learner.scores).toEqual([0.67]);
      await learner.read('intro');
      expect(learner.announcements()).toBe(1);
      expect(learner.results()).toEqual([]);
    });

    it('is not sent while the average stays too low', async () => {
      learner.launch.masteryScore = 0.9;
      await learner.open(after);
      await learner.answer('news', 'river', true);
      await learner.read('intro');
      expect(learner.storedUnit()).toEqual(credited);
      expect(learner.results()).toEqual([]);
      expect(learner.announcements()).toBe(0);
    });

    it('is not sent while an earlier quiz is failed', async () => {
      await learner.answer('lake', 'lake', false);
      await learner.answer('shore', 'tide', true);
      await learner.answer('news', 'river', true);
      // The average is 67% now, but the unit is not passed.
      expect(learner.unit().isDone).toBe(false);
      expect(learner.results()).toEqual([]);
      expect(learner.announcements()).toBe(0);
      await learner.answer('lake', 'lake', true);
      expect(learner.results()).toEqual(sentAfterRetake);
    });
  },
);

describe('a pass with a mastery score', () => {
  it('is not sent again when the LMS already has it', async () => {
    learner = startLearner();
    learner.launch.masteryScore = 0.6;
    await learner.passFirstLesson();
    for (const isRight of [false, false, true, true]) {
      await learner.open(withQuizSlide);
      await learner.read('intro');
      await learner.answer('news', 'river', isRight);
      expect(learner.storedUnit()).toEqual(credited);
    }
    expect(learner.results()).toEqual([]);
  });

  it('is sent when a quiz that lowered the average is asked for and passed', async () => {
    const unasked: Lesson = { intro: [], tip: [], lake: ['lake'] };
    const asked: Lesson = { ...unasked, tip: ['tide'] };
    learner = startLearner('Passed');
    learner.launch.masteryScore = 0.6;
    await learner.open(unasked);
    await learner.read('intro');
    await learner.answer('tip', 'tide', false);
    await learner.read('tip');
    await learner.answer('lake', 'lake', true);
    expect(learner.storedUnit()).toEqual(credited);

    await learner.open(asked);
    await learner.read('intro');
    await learner.answer('tip', 'tide', false);
    expect(learner.results()).toEqual([]);
    await learner.answer('tip', 'tide', true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual(['passed']);
    expect(learner.scores).toEqual([1]);
  });
});

describe.each<MoveOn>([
  'CompletedOrPassed',
  'Passed',
  'Completed',
  'CompletedAndPassed',
])('changed requirements in a lesson that moves on with %s', (moveOn) => {
  const unasked: Lesson = { intro: [], tip: [], lake: ['lake'] };
  const asked: Lesson = { ...unasked, tip: ['tide'] };

  it('keep the credit when one quiz is asked for and another no longer is', async () => {
    learner = startLearner(moveOn);
    await learner.open(unasked);
    await learner.read('intro');
    await learner.answer('tip', 'tide', false);
    await learner.read('tip');
    await learner.answer('lake', 'lake', true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results().length).toBeGreaterThan(0);

    learner.requirements.lake = QuizCompletionEnum.NotApplicable;
    for (const isRight of [false, true, true]) {
      await learner.open(asked);
      expect(learner.unit()).toEqual(credited);
      await learner.read('intro');
      await learner.answer('tip', 'tide', isRight);
      expect(learner.storedUnit()).toEqual(credited);
    }
    expect(learner.hasCheckMark('tip')).toBe(true);
    expect(learner.results()).toEqual([]);
  });

  it.each([
    ['only had to be answered', QuizCompletionEnum.Completed],
    ['was optional', QuizCompletionEnum.NotApplicable],
  ])(
    'keep the credit when a quiz that %s has to be passed',
    async (_before, requirement) => {
      learner = startLearner(moveOn);
      learner.requirements.tide = requirement;
      await learner.open(asked);
      await learner.read('intro');
      await learner.answer('tip', 'tide', false);
      await learner.answer('lake', 'lake', true);
      expect(learner.storedUnit()).toEqual(credited);
      expect(learner.results().length).toBeGreaterThan(0);

      delete learner.requirements.tide;
      for (const isRight of [false, true, true]) {
        await learner.open(asked);
        expect(learner.unit()).toEqual(credited);
        await learner.answer('tip', 'tide', isRight);
        expect(learner.storedUnit()).toEqual(credited);
      }
      expect(learner.results()).toEqual([]);
    },
  );
});

describe('a passed lesson with an optional quiz', () => {
  beforeEach(async () => {
    learner = startLearner();
    await learner.finish({ ...first, tip: [] });
    await learner.open(withFreeQuiz);
    await learner.read('intro');
    expect(learner.storedUnit()).toEqual(credited);
    learner.results();
  });

  const askForFreeQuiz = async () => {
    learner.requirements[freeQuiz] = QuizCompletionEnum.Passed;
    await learner.open(withFreeQuiz);
    expect(learner.unit()).toEqual(credited);
    expect(learner.hasCheckMark('tip')).toBe(false);
    await learner.answer('tip', freeQuiz, true);
    expect(learner.storedUnit()).toEqual(credited);
    expect(learner.results()).toEqual([]);
  };

  it('stays passed when the quiz was never answered and is asked for', () =>
    askForFreeQuiz());

  it('stays passed when an old failed grade in the quiz has no credit', async () => {
    await learner.answer('tip', freeQuiz, false);
    const { activityStatus, ...progress } = learner.stored();
    const tipId = getActivityStatusKey('tip.md', freeQuiz);
    const tip = { ...activityStatus[tipId], meetsCriteria: undefined };
    learner.lms.seedProgress(activityId, {
      progress: {
        ...progress,
        activityStatus: { ...activityStatus, [tipId]: tip },
      },
    });
    await askForFreeQuiz();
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
  /**
   * This requirement is made up, and no author can choose it. A wrong answer
   * completes such a quiz without passing it, which is the only way to reach a
   * unit that is completed and not passed under this move-on rule.
   */
  const syntheticRequirement = 'completed-or-passed';

  it.each([
    ['a slide is added', withSlide],
    ['a slide and a second quiz are added', { ...withSecondQuiz, news: [] }],
  ])('stays completed when %s', async (_change, lesson) => {
    learner = startLearner('CompletedOrPassed', syntheticRequirement);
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

  it.each<[string, Lesson, Lesson, Lesson]>([
    ['a slide is added', first, first, withSlide],
    ['nothing changes', withFreeQuiz, withFreeQuiz, withFreeQuiz],
    [
      'an optional quiz stays unanswered',
      { ...first, tip: [] },
      withFreeQuiz,
      withFreeQuiz,
    ],
  ])(
    'gives nothing for a quiz that failed while it was graded and %s',
    async (_change, finished, before, after) => {
      learner = startLearner();
      await learner.finish(finished);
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

  it.each([
    ['answered wrong', false],
    ['answered right', true],
  ])(
    'gives nothing for a failed quiz when an optional one that was %s is asked for',
    async (_name, isRight) => {
      learner = startLearner();
      await learner.finish({ ...first, tip: [] });
      await learner.open(withFreeQuiz);
      await learner.read('intro');
      await learner.answer('tip', freeQuiz, isRight);
      expect(learner.storedUnit()).toEqual(credited);
      learner.lms.hold('other');
      const grading = learner.submit('lake', 'lake', false);
      await learner.settle();
      await learner.read('end');
      expect(learner.storedUnit()).toEqual(credited);
      expect(learner.quiz('lake', 'lake').passed).toBe(false);

      learner.requirements[freeQuiz] = QuizCompletionEnum.Passed;
      await learner.open(withFreeQuiz);
      expect(learner.unit().isDone).toBe(false);
      learner.lms.disconnectAll();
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
