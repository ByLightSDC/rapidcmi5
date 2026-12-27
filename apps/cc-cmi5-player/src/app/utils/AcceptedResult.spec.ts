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
import releasePassed from '../delivery/testSupport/releasedRecords/release-passed.json';
import releaseWithheld from '../delivery/testSupport/releasedRecords/release-withheld.json';
import v0280Early from '../delivery/testSupport/releasedRecords/v0280-early.json';
import v0280Passed from '../delivery/testSupport/releasedRecords/v0280-passed.json';
import v0280Withheld from '../delivery/testSupport/releasedRecords/v0280-withheld.json';
import { setCourseAUProgress } from '../redux/auReducer';
import { setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { rememberResult } from './AcceptedResult';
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
/** The slides by name. A slide with a requirement holds a quiz of the same name. */
type Lesson = Record<string, QuizCompletionEnum | undefined>;

const { Passed, Completed, NotApplicable } = QuizCompletionEnum;
const activityId = 'https://example.com/course';
const registration = '11111111-2222-4333-8444-555555555555';
const longTimeMs = 60_000;
const text = undefined;
const allRules: MoveOn[] = [
  'CompletedOrPassed',
  'Passed',
  'Completed',
  'CompletedAndPassed',
];
const rulesWithPass = allRules.filter((rule) => rule !== 'Completed');

const pathOf = (name: string) => `course/lakes/${name}.md`;
const auJson = (lesson: Lesson, moveOn: MoveOn): CourseAU => ({
  auName: 'Test unit',
  dirPath: 'course/lakes',
  moveOn,
  slides: Object.keys(lesson).map((name) => ({
    slideTitle: name,
    filepath: pathOf(name),
  })),
});

const record = () => {
  const { courseAUProgress } = store.getState().au;
  if (!courseAUProgress) throw new Error('The unit is not loaded');
  return courseAUProgress;
};

/** Gives the slides their quizzes, because the test setup reads no Markdown. */
function beginLesson(lesson: Lesson, moveOn: MoveOn) {
  const blank = beginCourseAUProgress({ auJson: auJson(lesson, moveOn) });
  Object.entries(lesson).forEach(([id, completionRequired], slideIndex) => {
    if (!completionRequired) return;
    const type = SlideActivityType.QUIZ;
    const slideGuid = pathOf(id);
    blank.slideActivitiesMeta[slideGuid][id] = {
      type,
      completionRequired,
      passingScore: 80,
    };
    blank.progress.activityStatus[getActivityStatusKey(slideGuid, id)] = {
      type,
      slideIndex,
      slideGuid,
      completed: false,
      passed: false,
    };
    if (completionRequired !== NotApplicable) {
      blank.progress.totalProgressSteps++;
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

const accept = async () => undefined;
const refuse = (status: number) => async () => {
  throw Object.assign(new Error('Refused'), { response: { status } });
};

/** One learner and one LMS. Each launch loads the lesson as it is at that time. */
function startLearner(moveOn: MoveOn, masteryScore?: number) {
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
  const reported: number[] = [];
  const lmsRules = { answerPass: accept, registration };
  let lesson: Lesson = {};
  Object.assign(cmi5Instance, {
    xapi: createStoreClient(),
    progress: async (percent: number) => reported.push(percent),
    complete: async () => sent.push('completed'),
    pass: async (score?: { scaled?: number }) => {
      await lmsRules.answerPass();
      sent.push(`passed ${Math.round((score?.scaled ?? 0) * 100)}%`);
    },
    getLaunchData: () => ({
      launchMode: 'Normal',
      contextTemplate: { extensions: {}, contextActivities: {} },
      masteryScore,
    }),
    getLaunchParameters: () => ({
      fetch: 'https://lms.example.com/launch',
      actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
      activityId,
      registration: lmsRules.registration,
    }),
  });

  const learner = {
    lms,
    lmsRules,
    wait: clock.advance,
    settle: clock.settle,
    /** The unit results that the LMS accepted since the last call. */
    results: () => sent.splice(0),
    /** The percentages that the LMS received since the last call. */
    reports: () => reported.splice(0),
    open: async (next: Lesson, nextMoveOn = moveOn) => {
      lesson = next;
      moveOn = nextMoveOn;
      store.dispatch(setActiveTab(0));
      beginLesson(lesson, moveOn);
      await resumeAU(store.dispatch, { current: false }, auJson(next, moveOn));
      await clock.settle();
    },
    /** Opens a slide and stays there until it counts as read. */
    read: async (name: string) => {
      const unit = auJson(lesson, moveOn);
      const index = Object.keys(lesson).indexOf(name);
      store.dispatch(setActiveTab(index));
      progressAU(index, !lesson[name], unit, store.dispatch, store.getState);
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
    submit: (name: string, isRight: boolean) => {
      const activityData: ActivityScore = {
        activityType: RC5ActivityTypeEnum.quiz,
        activityContent: quizContent(name, lesson[name] ?? Passed),
        scoreData: { allAnswers: [isRight ? 0 : 5] },
      };
      return handleActivityScoring(
        {
          activityData,
          slideGuid: pathOf(name),
          slideIndex: Object.keys(lesson).indexOf(name),
        },
        store.dispatch,
        store.getState,
      );
    },
    answer: async (name: string, isRight: boolean) => {
      await Promise.all([
        learner.submit(name, isRight),
        clock.advance(longTimeMs),
      ]);
    },
    /** Reads every text and answers every quiz right, except the named ones. */
    finish: async (next: Lesson, ...wrong: string[]) => {
      await learner.open(next);
      for (const [name, requirement] of Object.entries(next)) {
        if (requirement) await learner.answer(name, !wrong.includes(name));
        else await learner.read(name);
      }
    },
    percent: () => record().progress.auProgress,
    accepted: () => lms.storedProgress()?.accepted,
    /** Puts the result into the stored record, as another session left it. */
    storeAccepted: (accepted: unknown) =>
      lms.seedProgress(activityId, { ...lms.storedProgress(), accepted }),
    /** Leaves the record as an older player does after a failed retake. */
    lowerRecord: (quizName: string) => {
      const slideGuid = pathOf(quizName);
      const failed = { completed: false, passed: false, failed: true };
      const { progress } = record();
      const { slideStatus, activityStatus } = progress;
      const key = getActivityStatusKey(slideGuid, quizName);
      lms.seedProgress(activityId, {
        ...lms.storedProgress(),
        progress: {
          ...progress,
          auProgress: 33,
          auCompleted: false,
          auPassed: false,
          slideStatus: {
            ...slideStatus,
            [slideGuid]: { ...slideStatus[slideGuid], ...failed },
          },
          activityStatus: {
            ...activityStatus,
            [key]: {
              ...activityStatus[key],
              completed: false,
              passed: false,
              meetsCriteria: false,
              score: 0,
            },
          },
        },
      });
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

let learner: ReturnType<typeof startLearner>;
afterEach(() => learner.end());

/** Opens the lesson again and expects the full bar, now and after one more slide. */
async function expectFinished(lesson: Lesson, moveOn?: MoveOn) {
  await learner.open(lesson, moveOn);
  expect(learner.percent()).toBe(100);
  await learner.read(Object.keys(lesson)[0]);
  expect(learner.percent()).toBe(100);
  expect(learner.lms.storedProgress()).toMatchObject({
    progress: { auProgress: 100 },
  });
}

const firstResults: Record<string, string[]> = {
  CompletedOrPassed: ['passed 100%'],
  Passed: ['passed 100%'],
  Completed: ['completed'],
  CompletedAndPassed: ['completed', 'passed 100%'],
};

describe.each(allRules)('a finished lesson with the rule %s', (rule) => {
  const lesson: Lesson = { intro: text, lake: Passed };

  beforeEach(async () => {
    learner = startLearner(rule);
    await learner.finish(lesson);
    expect(learner.results()).toEqual(firstResults[rule]);
  });

  it('keeps what the LMS accepted in the stored record', () => {
    expect(learner.accepted()).toEqual({
      registration,
      ...(rule !== 'Completed' && { passed: true, score: 1 }),
      ...(rule.startsWith('Completed') &&
        rule !== 'CompletedOrPassed' && { completed: true }),
    });
  });

  it.each<[string, Lesson, string]>([
    ['a slide', { ...lesson, news: text }, 'news'],
    ['a slide with a quiz', { ...lesson, river: Passed }, 'river'],
  ])('stays finished when %s is added', async (_change, longer, added) => {
    await expectFinished(longer);
    await expectFinished(longer);
    if (longer[added]) await learner.answer(added, false);
    await expectFinished(longer);
    if (longer[added]) await learner.answer(added, true);
    else await learner.read(added);
    await expectFinished(longer);
    expect(learner.results()).toEqual([]);
  });

  it('stays finished when a new quiz is passed, failed and passed', async () => {
    const longer = { ...lesson, river: Passed };
    for (const isRight of [true, false, true]) {
      await expectFinished(longer);
      await learner.answer('river', isRight);
      expect(learner.percent()).toBe(100);
    }
    expect(learner.results()).toEqual([]);
  });

  it('stays finished when all slides are replaced', async () => {
    const other: Lesson = { more: text, river: Passed };
    await expectFinished(other);
    await learner.answer('river', true);
    await expectFinished(other);
    expect(learner.results()).toEqual([]);
  });

  it('stays finished when a retake is failed and passed again', async () => {
    await learner.open(lesson);
    await learner.answer('lake', false);
    await expectFinished(lesson);
    await learner.answer('lake', true);
    await expectFinished(lesson);
    expect(learner.results()).toEqual([]);
  });

  it('stays finished when the page closes during a failed retake', async () => {
    await learner.open(lesson);
    // Another slide saves the record while the grading still waits for the LMS.
    const statement = learner.lms.hold('other');
    const grading = learner.submit('lake', false);
    await learner.settle();
    expect(statement.hasArrived()).toBe(true);
    await learner.read('intro');
    statement.disconnect();
    await expectFinished(lesson);
    await Promise.all([grading, learner.wait(longTimeMs)]);
    await learner.answer('lake', true);
    await expectFinished(lesson);
    expect(learner.results()).toEqual([]);
  });

  it('keeps the accepted result in a record that an older player lowered', async () => {
    learner.lowerRecord('lake');
    learner.reports();
    await learner.open(lesson);
    expect(learner.reports()).toEqual([]);
    // Without a pass the stored percentage is all that is known.
    expect(learner.percent()).toBe(rule === 'Completed' ? 33 : 100);
    expect(record().progress).toMatchObject({
      auCompleted: true,
      auPassed: rule !== 'Completed',
    });
    await learner.answer('lake', true);
    await expectFinished(lesson);
    expect(learner.results()).toEqual([]);
  });

  it('stays finished when a wrong quiz counts and another no longer does', async () => {
    const before: Lesson = { intro: text, tip: NotApplicable, lake: Passed };
    const after: Lesson = { intro: text, tip: Passed, lake: NotApplicable };
    await learner.finish(before, 'tip');
    learner.results();
    await expectFinished(after);
    await learner.answer('tip', false);
    await expectFinished(after);
    await learner.answer('tip', true);
    await expectFinished(after);
    expect(learner.results()).toEqual([]);
  });
});

describe.each(rulesWithPass)(
  'a lesson below the mastery score with the rule %s',
  (rule) => {
    const lesson: Lesson = { intro: text, shore: Completed, lake: Passed };
    const changed: Lesson = { ...lesson, shore: Passed };
    const needsPass = rule !== 'CompletedOrPassed';
    const isCompletedSent = rule !== 'Passed';

    beforeEach(async () => {
      learner = startLearner(rule, 0.6);
      await learner.finish(lesson, 'shore');
      // The average is 50%, so the player holds the pass back.
      expect(learner.results()).toEqual(isCompletedSent ? ['completed'] : []);
      expect(learner.accepted()).toEqual({
        registration,
        passed: false,
        ...(isCompletedSent && { completed: true }),
      });
    });

    it('sends the pass after a quiz was added and the retakes', async () => {
      const longer = { ...lesson, river: Passed };
      await learner.open(longer);
      expect(learner.percent() === 100).toBe(!needsPass);
      await learner.answer('lake', false);
      await learner.answer('river', true);
      expect(learner.results()).toEqual([]);
      await learner.answer('lake', true);
      expect(learner.results()).toEqual(['passed 67%']);
      expect(learner.accepted()).toMatchObject({ passed: true, score: 0.67 });
      await expectFinished(longer);
      expect(learner.results()).toEqual([]);
    });

    it('shows an open quiz only when the rule needs the pass', async () => {
      for (let round = 0; round < 2; round++) {
        await learner.open(changed);
        expect(learner.percent() === 100).toBe(!needsPass);
        await learner.read('intro');
        expect(learner.percent() === 100).toBe(!needsPass);
        await learner.answer('lake', true);
      }
      expect(learner.results()).toEqual([]);
    });

    it('sends the pass when the quiz that is now required is passed', async () => {
      await learner.open(changed);
      await learner.answer('shore', false);
      expect(learner.results()).toEqual([]);
      await learner.open(changed);
      await learner.answer('shore', true);
      expect(learner.results()).toEqual(['passed 100%']);
      await expectFinished(changed);
    });
  },
);

describe.each(rulesWithPass)(
  'a lesson above the mastery score with the rule %s',
  (rule) => {
    it('sends no other pass for the added quizzes', async () => {
      learner = startLearner(rule, 0.6);
      await learner.finish({ intro: text, lake: Passed });
      expect(learner.results()).toEqual(firstResults[rule]);
      const longer: Lesson = {
        intro: text,
        lake: Passed,
        shore: Completed,
        river: Passed,
      };
      await expectFinished(longer);
      await learner.answer('shore', false);
      await expectFinished(longer);
      await learner.answer('river', true);
      await expectFinished(longer);
      expect(learner.results()).toEqual([]);
      expect(learner.accepted()).toMatchObject({ passed: true, score: 1 });
    });
  },
);

describe('a pass that was accepted without a completion', () => {
  const lesson: Lesson = { intro: text, lake: Passed };

  beforeEach(async () => {
    learner = startLearner('Passed');
    await learner.finish(lesson);
    expect(learner.results()).toEqual(['passed 100%']);
    learner.lowerRecord('lake');
  });

  it('is no pass of a unit whose rule becomes Completed', async () => {
    await learner.open(lesson, 'Completed');
    expect(record().progress).toMatchObject({
      auCompleted: false,
      auPassed: false,
    });
  });

  it('leaves the completion to do when the rule asks for both', async () => {
    await learner.open(lesson, 'CompletedAndPassed');
    expect(record().progress).toMatchObject({
      auCompleted: false,
      auPassed: true,
    });
    await learner.answer('lake', true);
    expect(learner.results()).toEqual(['completed']);
    expect(learner.accepted()).toEqual({
      registration,
      passed: true,
      score: 1,
      completed: true,
    });
  });
});

describe.each(allRules)(
  'a finished lesson with the rule %s in another enrolment',
  (rule) => {
    const lesson: Lesson = { intro: text, lake: Passed };

    beforeEach(async () => {
      learner = startLearner(rule);
      await learner.finish(lesson);
      expect(learner.results()).toEqual(firstResults[rule]);
    });

    const openTwice = async () => {
      await learner.open(lesson);
      expect(learner.percent()).toBe(100);
      const results = learner.results();
      await learner.open(lesson);
      await learner.read('intro');
      expect(learner.results()).toEqual([]);
      return results;
    };

    it('gets its result once after an added quiz was removed', async () => {
      await learner.open({ ...lesson, river: Passed });
      await learner.read('intro');
      learner.lmsRules.registration = 'second-enrolment';
      expect(await openTwice()).toEqual(firstResults[rule]);
      expect(learner.accepted()).toMatchObject({
        registration: 'second-enrolment',
      });
    });

    it('sends nothing on opening when the lesson did not change', async () => {
      learner.lmsRules.registration = 'second-enrolment';
      expect(await openTwice()).toEqual([]);
    });
  },
);

describe.each<[MoveOn, MoveOn]>([
  ['Passed', 'Completed'],
  ['Passed', 'CompletedAndPassed'],
  ['CompletedOrPassed', 'Completed'],
  ['CompletedOrPassed', 'CompletedAndPassed'],
])('a passed lesson whose rule %s becomes %s', (before, after) => {
  const lesson: Lesson = { intro: text, lake: Passed };

  beforeEach(async () => {
    learner = startLearner(before);
    await learner.finish(lesson);
    expect(learner.results()).toEqual(['passed 100%']);
  });

  it('reports the completion once after an added quiz was removed', async () => {
    await learner.open({ ...lesson, river: Passed });
    await learner.read('intro');
    await learner.open(lesson, after);
    expect(learner.results()).toEqual(['completed']);
    await expectFinished(lesson);
    expect(learner.results()).toEqual([]);
  });

  it('reports the completion once when a failed quiz is optional', async () => {
    await learner.open(lesson);
    await learner.answer('lake', false);
    const optional: Lesson = { intro: text, lake: NotApplicable };
    await learner.open(optional, after);
    expect(learner.results()).toEqual(['completed']);
    await expectFinished(optional);
    expect(learner.results()).toEqual([]);
  });

  it('sends nothing on opening when only the rule changes', async () => {
    await expectFinished(lesson, after);
    await expectFinished(lesson);
    expect(learner.results()).toEqual([]);
  });
});

describe('a lesson without a move-on rule', () => {
  const lesson: Lesson = { intro: text, lake: Passed };

  it('stays at the percentage at which the learner left', async () => {
    learner = startLearner('NotApplicable');
    await learner.open(lesson);
    await learner.read('intro');
    const left = learner.percent();
    expect(left).toBeLessThan(100);
    await learner.open(lesson);
    expect(learner.percent()).toBe(left);
  });

  it('is not reported again when the first enrolment comes back', async () => {
    learner = startLearner('NotApplicable');
    await learner.finish(lesson);
    expect(learner.results()).toEqual(['completed']);
    learner.lmsRules.registration = 'second-enrolment';
    await learner.open(lesson);
    await learner.answer('lake', false);
    expect(learner.results()).toEqual(['completed']);
    learner.lmsRules.registration = registration;
    const optional: Lesson = { intro: text, lake: NotApplicable };
    await learner.open(optional, 'CompletedOrPassed');
    expect(learner.percent()).toBe(100);
    expect(learner.results()).toEqual([]);
  });

  it('sends the first pass when the rule becomes Passed', async () => {
    learner = startLearner('NotApplicable');
    await learner.finish(lesson);
    expect(learner.results()).toEqual(['completed']);
    const longer = { ...lesson, river: Passed };
    await learner.open(longer, 'Passed');
    expect(learner.percent()).toBe(100);
    await learner.answer('river', true);
    expect(learner.results()).toEqual(['passed 100%']);
    await expectFinished(longer);
    expect(learner.results()).toEqual([]);
  });
});

describe('a record of a released player', () => {
  const lesson: Lesson = { intro: text, lake: Passed, end: text };
  const longer = { ...lesson, river: Passed };

  it.each([
    ['v0.28.0', v0280Passed],
    ['the last release', releasePassed],
  ])(
    'of %s shows an added quiz as open on every opening',
    async (_name, stored) => {
      learner = startLearner('CompletedOrPassed');
      learner.lms.seedProgress(activityId, stored);
      await learner.open(lesson);
      expect(learner.percent()).toBe(100);
      for (let round = 0; round < 2; round++) {
        await learner.open(longer);
        expect(learner.percent()).toBe(67);
        await learner.read('intro');
        expect(learner.percent()).toBe(67);
      }
      expect(learner.results()).toEqual([]);
      // The player cannot know that the LMS has the pass, so it sends it as before.
      await learner.answer('river', true);
      expect(learner.results()).toEqual(['passed 100%']);
      expect(learner.accepted()).toEqual({
        registration,
        passed: true,
        score: 1,
      });
      await expectFinished({ ...longer, more: text });
      expect(learner.results()).toEqual([]);
    },
  );

  it.each(allRules)(
    'of v0.28.0 with 100%% and an open quiz is corrected with the rule %s',
    async (rule) => {
      learner = startLearner(rule);
      learner.lms.seedProgress(activityId, v0280Early);
      const early: Lesson = {
        intro: text,
        tip: Completed,
        puzzle: Completed,
        lake: Passed,
      };
      for (let round = 0; round < 2; round++) {
        await learner.open(early);
        expect(learner.percent()).toBe(71);
        await learner.read('intro');
        expect(learner.percent()).toBe(71);
      }
      expect(learner.results()).toEqual([]);
      await learner.answer('lake', true);
      expect(learner.results()).toEqual(firstResults[rule]);
      await expectFinished({ ...early, more: text });
    },
  );

  it.each([
    ['v0.28.0', v0280Withheld],
    ['the last release', releaseWithheld],
  ])('of %s gets a pass that was held back', async (_name, stored) => {
    learner = startLearner('Passed', 0.6);
    learner.lms.seedProgress(activityId, stored);
    const changed: Lesson = { intro: text, tip: Passed, lake: Passed };
    for (let round = 0; round < 2; round++) {
      await learner.open(changed);
      expect(learner.percent()).toBe(80);
      await learner.read('intro');
      expect(learner.percent()).toBe(80);
    }
    expect(learner.results()).toEqual([]);
    await learner.answer('tip', true);
    expect(learner.results()).toEqual(['passed 100%']);
    await expectFinished(changed);
  });

  it('that sent the pass after it was held back is read as before', async () => {
    learner = startLearner('Passed', 0.6);
    // A store that merges leaves the result of the newer player in the record.
    learner.lms.seedProgress(activityId, releasePassed);
    learner.storeAccepted({ registration, passed: false });
    await learner.open(lesson);
    expect(learner.percent()).toBe(100);
    await learner.open(longer);
    expect(learner.percent()).toBeLessThan(100);
    await learner.answer('river', true);
    expect(learner.percent()).toBe(100);
    expect(learner.results()).toEqual(['passed 100%']);
    expect(learner.accepted()).toMatchObject({ passed: true });
  });
});

describe('the stored result', () => {
  const lesson: Lesson = { intro: text, lake: Passed };
  const longer = { ...lesson, river: Passed };

  beforeEach(() => {
    learner = startLearner('CompletedOrPassed');
  });

  it('is left out while nothing is known', async () => {
    await learner.open(lesson);
    await learner.read('intro');
    expect(learner.lms.storedProgress()).not.toHaveProperty('accepted');
  });

  it('is not held back when the LMS refuses the pass', async () => {
    learner.lmsRules.answerPass = refuse(400);
    await learner.finish(lesson);
    expect(learner.results()).toEqual(['completed']);
    expect(learner.accepted()).toEqual({ registration, completed: true });
    learner.lmsRules.answerPass = accept;
    await learner.answer('lake', false);
    await learner.answer('lake', true);
    expect(learner.results()).toEqual(['passed 100%']);
    expect(learner.accepted()).toMatchObject({ passed: true });
  });

  it('says that a repeated pass was held back when the score fell', async () => {
    await learner.end();
    learner = startLearner('Passed', 0.6);
    const graded: Lesson = { lake: Passed, shore: Completed };
    await learner.open(graded);
    await learner.answer('lake', true);
    learner.lmsRules.answerPass = refuse(503);
    const first = learner.submit('shore', true);
    await learner.settle();
    learner.lmsRules.answerPass = accept;
    const second = learner.submit('shore', false);
    await Promise.all([first, second, learner.wait(longTimeMs)]);
    expect(learner.results()).toEqual([]);
    expect(learner.accepted()).toEqual({ registration, passed: false });
  });

  it('is not taken from a statement of an earlier load', async () => {
    let answer = () => undefined as void;
    learner.lmsRules.answerPass = () =>
      new Promise((resolve) => (answer = () => resolve(undefined)));
    await learner.open(lesson);
    await learner.read('intro');
    const grading = learner.submit('lake', true);
    await learner.settle();
    await learner.open(longer);
    answer();
    await Promise.all([grading, learner.wait(longTimeMs)]);
    expect(learner.results()).toEqual(['passed 100%']);
    await learner.read('intro');
    expect(learner.lms.storedProgress()).not.toHaveProperty('accepted');
  });

  it('keeps an accepted pass whatever is reported later', async () => {
    await learner.finish(lesson);
    expect(rememberResult({ passed: false })).toBe(false);
    await learner.read('intro');
    expect(learner.accepted()).toEqual({
      registration,
      passed: true,
      score: 1,
    });
  });

  it('leaves out a score that is not a number', async () => {
    await learner.finish(lesson);
    learner.storeAccepted({ registration, passed: true, score: 'high' });
    await expectFinished(longer);
    expect(learner.accepted()).toEqual({ registration, passed: true });
  });

  it('of another enrolment does not count and is replaced', async () => {
    await learner.finish(lesson);
    learner.results();
    learner.storeAccepted({
      registration: 'another-enrolment',
      passed: true,
      score: 0.9,
      completed: true,
    });
    await learner.open(longer);
    await learner.read('intro');
    expect(learner.accepted()).toMatchObject({
      registration: 'another-enrolment',
    });
    await learner.answer('river', true);
    expect(learner.results()).toEqual(['passed 100%']);
    // A store can merge every level, so the old values are named.
    expect(learner.accepted()).toEqual({
      registration,
      passed: true,
      score: 1,
      completed: null,
    });
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['a text', 'passed'],
    ['a text as its value', { registration, passed: 'false', score: '1' }],
    ['empty', {}],
  ])('that is %s counts as not there', async (_name, stored) => {
    await learner.finish(lesson);
    learner.results();
    learner.storeAccepted(stored);
    for (let round = 0; round < 2; round++) {
      await learner.open(longer);
      expect(learner.percent()).toBeLessThan(100);
      await learner.read('intro');
    }
    await learner.answer('river', true);
    expect(learner.results()).toEqual(['passed 100%']);
    expect(learner.accepted()).toMatchObject({ registration, passed: true });
  });

  it('does not put back older answers when its save lands late', async () => {
    await learner.end();
    learner = startLearner('Passed', 0.6);
    const graded: Lesson = { lake: Completed, shore: Completed };
    await learner.open(graded);
    await learner.answer('lake', false);
    const send = globalThis.fetch;
    let land = () => undefined as void;
    globalThis.fetch = async (url, init) => {
      if (String(init?.body).includes('"accepted"')) {
        globalThis.fetch = send;
        await new Promise((resolve) => (land = () => resolve(undefined)));
      }
      return send(url, init);
    };
    await learner.answer('shore', false);
    await learner.answer('lake', true);
    land();
    await learner.settle();
    const key = getActivityStatusKey(pathOf('lake'), 'lake');
    expect(learner.lms.storedProgress()).toMatchObject({
      progress: { activityStatus: { [key]: { passed: true } } },
      accepted: { passed: false },
    });
  });

  it('survives a save that fails', async () => {
    await learner.open(lesson);
    await learner.read('intro');
    learner.lms.answerAll('save', 503);
    await learner.answer('lake', true);
    expect(learner.results()).toEqual(['passed 100%']);
    learner.lms.acceptAgain('save');
    await learner.read('intro');
    expect(learner.accepted()).toMatchObject({ passed: true });
  });
});
