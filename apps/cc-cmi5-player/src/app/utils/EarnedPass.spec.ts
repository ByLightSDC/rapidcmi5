import {
  type ActivityScore,
  type CourseAU,
  type CourseAUProgress,
  type CTFContent,
  CTFContentSchema,
  QuestionGrading,
  QuestionResponse,
  QuizCompletionEnum,
  RC5ActivityTypeEnum,
  SlideActivityType,
  getActivityStatusKey,
} from '@rapid-cmi5/cmi5-build-common';
import Cmi5 from '@xapi/cmi5';

import { refreshLoggingConfig } from '../debug';
import { installFakeClock } from '../delivery/testSupport/fakeClock';
import {
  createFakeStore,
  createStoreClient,
} from '../delivery/testSupport/fakeStore';
import { setCourseAUProgress } from '../redux/auReducer';
import { dismissResult } from '@rapid-cmi5/ui/results';
import { setActiveTab, startNavigation } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { progressAU, recordSlideEngagement, resumeAU } from './AuUtils';
import {
  beginCourseAUProgress,
  mergeRestoredProgress,
} from './CourseAUProgressHelpers';
import { handleActivityScoring } from './LmsStatementManager';

// The package entry loads every editor plugin, which Jest cannot parse. The store
// needs only the reducers.
jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

// Jest replaces the Markdown parser. Supply the schema-checked flags at its boundary.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  getValidDirectiveMap: (content: string) => ({
    quiz: [],
    ctf: JSON.parse(content),
    codeRunner: [],
    consoles: [],
    scenario: [],
  }),
}));

type MoveOn = NonNullable<CourseAU['moveOn']>;
type Kind = 'quiz' | 'ctf' | 'codeRunner';
interface Activity {
  id: string;
  kind: Kind;
  needs: QuizCompletionEnum;
  flag?: CTFContent;
}
/** The activities of each slide by the name of the slide. */
type Lesson = Record<string, Activity[]>;

const { Passed, Attempted, NotApplicable } = QuizCompletionEnum;
const activityId = 'https://example.com/course';
const registration = '11111111-2222-4333-8444-555555555555';
const nextRegistration = '66666666-7777-4888-9999-000000000000';
const longTimeMs = 60_000;
const slideTypes = {
  quiz: SlideActivityType.QUIZ,
  ctf: SlideActivityType.CTF,
  codeRunner: SlideActivityType.CODE_RUNNER,
};
const labels = {
  quiz: RC5ActivityTypeEnum.quiz,
  ctf: RC5ActivityTypeEnum.ctf,
  codeRunner: RC5ActivityTypeEnum.codeRunner,
};

const activity = (id: string, kind: Kind = 'quiz', needs = Passed) => ({
  id,
  kind,
  needs,
});
const lake = activity('lake');
const river = activity('river');
const pathOf = (name: string) => `course/${name}.md`;

type StoredDocument = Record<string, unknown>;

/**
 * The store holds no course structure. The player still reads such a document as
 * a whole record after it has found the progress in it, and so does this check.
 */
const isProgressRecord = (
  record: StoredDocument | undefined,
): record is StoredDocument & CourseAUProgress =>
  typeof record?.progress === 'object';

/** One learner and one LMS. An activity that has to be passed needs 70%. */
function startLearner(
  lesson: Lesson,
  {
    moveOn = 'CompletedOrPassed',
    masteryScore,
    isTest = false,
  }: { moveOn?: MoveOn; masteryScore?: number; isTest?: boolean } = {},
) {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();
  const clock = installFakeClock();
  const lms = createFakeStore();
  const realFetch = globalThis.fetch;
  const sent: string[] = [];
  let refusals = 0;
  globalThis.fetch = async (url, init) => {
    const { object, verb, result } = JSON.parse(String(init?.body ?? '{}'));
    const name = String(verb?.id).split('/').pop() ?? '';
    const isUnit = object?.id === activityId;
    if (isUnit && name === 'passed' && refusals > 0) {
      refusals--;
      return new Response('', { status: 503 });
    }
    const response = await lms.fetch(url, init);
    if (verb && !/interacted|answered/.test(name)) {
      const scaled = result?.score?.scaled;
      const score = scaled === undefined ? '' : ` ${Math.round(scaled * 100)}`;
      sent.push(`${isUnit ? 'unit ' : ''}${name}${score}`);
    }
    return response;
  };
  const xapi = createStoreClient();
  const launchData = {
    launchMode: 'Normal',
    contextTemplate: { extensions: {}, contextActivities: {} },
    masteryScore,
  };
  const launchParameters = {
    fetch: isTest ? 'test' : 'https://lms.example.com/launch',
    actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
    activityId,
    registration,
  };
  Object.assign(cmi5Instance, {
    xapi,
    launchData,
    launchParameters,
    initializedDate: new Date(),
    getLaunchData: () => launchData,
    getLaunchParameters: () => launchParameters,
    progress: async (percent: number) => sent.push(`progress ${percent}`),
    complete: Cmi5.prototype.complete,
    pass: Cmi5.prototype.pass,
    sendXapiStatement: (statement: Parameters<Cmi5['sendXapiStatement']>[0]) =>
      xapi.sendStatement({ statement }),
  });
  let slides: string[] = [];
  let unit: CourseAU;
  const publish = (next: Lesson) => {
    lesson = next;
    slides = Object.keys(next);
    unit = {
      auName: 'Test unit',
      dirPath: 'course',
      moveOn,
      slides: slides.map((name) => ({
        slideTitle: name,
        filepath: pathOf(name),
        content: JSON.stringify(next[name].flatMap(({ flag }) => flag ?? [])),
      })),
    };
  };
  publish(lesson);
  const find = (id: string) => {
    const slide = slides.find((name) => lesson[name].some((a) => a.id === id));
    const found = slide && lesson[slide].find((a) => a.id === id);
    if (!slide || !found) throw new Error(`The lesson has no ${id}`);
    return { ...found, slideGuid: pathOf(slide), index: slides.indexOf(slide) };
  };
  const inMemory = () => {
    const { courseAUProgress } = store.getState().au;
    if (!courseAUProgress) throw new Error('The unit is not loaded');
    return courseAUProgress.progress;
  };
  const savedRecord = () => {
    const record = lms.storedProgress();
    if (!isProgressRecord(record)) throw new Error('Nothing is saved');
    return record;
  };
  const describeRecord = (
    { activityStatus, slideStatus, auProgress }: ReturnType<typeof inMemory>,
    id: string,
  ) => {
    const { slideGuid } = find(id);
    const status = activityStatus[getActivityStatusKey(slideGuid, id)];
    return {
      activity: status.passed,
      slide: slideStatus[slideGuid].passed,
      slideFailed: !!slideStatus[slideGuid].failed,
      percent: auProgress,
      score: status.score?.raw,
    };
  };

  const learner = {
    lms,
    /** What was sent since the last call, without what names no result. */
    sent: () => sent.splice(0),
    /** The results of the unit since the last call. */
    results: () => sent.splice(0).filter((name) => /^unit (p|c)/.test(name)),
    refusePasses: (count: number) => (refusals = count),
    /** The next launch opens this version of the lesson. */
    publish,
    /** The next launch belongs to this enrolment. */
    enrol: (next: string) => (launchParameters.registration = next),
    open: async () => {
      store.dispatch(setActiveTab(0));
      store.dispatch(startNavigation());
      const blank = beginCourseAUProgress({ auJson: unit });
      slides.forEach((name, slideIndex) => {
        const slideGuid = pathOf(name);
        for (const { id, kind, needs, flag } of lesson[name]) {
          if (flag) continue;
          const type = slideTypes[kind];
          blank.slideActivitiesMeta[slideGuid][id] = {
            type,
            completionRequired: needs,
            passingScore: 70,
          };
          blank.progress.activityStatus[getActivityStatusKey(slideGuid, id)] = {
            type,
            slideIndex,
            slideGuid,
            completed: false,
            passed: false,
          };
          blank.progress.totalProgressSteps++;
        }
      });
      store.dispatch(setCourseAUProgress(blank));
      await resumeAU(store.dispatch, { current: false }, unit);
      await clock.settle();
    },
    read: async (name: string) => {
      const index = slides.indexOf(name);
      store.dispatch(setActiveTab(index));
      progressAU(index, true, unit, store.dispatch, store.getState);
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
    /** Flags receive the same typed text for every prompt. Other activities use the requested number right. */
    answer: async (id: string, right: number) => {
      const { kind, needs, slideGuid, index, flag } = find(id);
      const content = { cmi5QuizId: id, title: 'Water' };
      const activityData = {
        activityType: labels[kind],
        activityContent:
          flag ??
          (kind === 'codeRunner'
            ? content
            : {
                ...content,
                passingScore: 70,
                completionRequired: needs,
                questions: [0, 1, 2, 3].map((number) => ({
                  question: `How many rivers feed lake ${number}?`,
                  type: QuestionResponse.Number,
                  cmi5QuestionId: `q${number}`,
                  typeAttributes: {
                    correctAnswer: 1,
                    grading: QuestionGrading.Exact,
                  },
                })),
              }),
        scoreData: flag
          ? { allAnswers: flag.questions.map(() => 'Nile') }
          : kind === 'codeRunner'
            ? { isSuccess: right === 4 }
            : { allAnswers: [0, 1, 2, 3].map((n) => (n < right ? 1 : 5)) },
      } as ActivityScore;
      await Promise.all([
        handleActivityScoring(
          { activityData, slideGuid, slideIndex: index },
          store.dispatch,
          store.getState,
        ),
        clock.advance(longTimeMs),
      ]);
    },
    memory: (id: string) => describeRecord(inMemory(), id),
    saved: (id: string) => describeRecord(savedRecord().progress, id),
    savedRecord,
    /** Changes the stored entry of an activity, as another player can do. */
    changeStored: (id: string, change: Record<string, unknown>) => {
      const record = savedRecord();
      const key = getActivityStatusKey(find(id).slideGuid, id);
      const { activityStatus } = record.progress;
      lms.seedProgress(activityId, {
        ...record,
        progress: {
          ...record.progress,
          activityStatus: {
            ...activityStatus,
            [key]: { ...activityStatus[key], ...change },
          },
        },
      });
    },
    toast: () => {
      const { toastQueue } = store.getState().progressNotification;
      return toastQueue[toastQueue.length - 1]?.toast.message;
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

describe('flag credit with a blank answer key', () => {
  function flags(keys: string, passingScore = 70, needs = Passed): Activity {
    const flag = CTFContentSchema.parse({
      cmi5QuizId: 'flags',
      passingScore,
      completionRequired: needs,
      questions: Array.from(keys, (key, index) => ({
        cmi5QuestionId: `question-${index}`,
        question: 'Name a river',
        type: 'freeResponse',
        typeAttributes: {
          correctAnswer: key === '+' ? 'Nile' : '',
          grading: key === '?' ? 'none' : 'exact',
        },
      })),
    });
    return { ...activity('flags', 'ctf', needs), flag };
  }

  const passes = (sent: string[]) =>
    sent.filter((verb) =>
      /^(slidePassing|unit auPassed|unit passed)/.test(verb),
    );

  // Each plus is a reachable key. A minus is blank and a question mark is ungraded.
  it.each([
    ['nine of ten', flags('+++++++++-'), 90, false],
    ['attempted', flags('-', 70, Attempted), 0, false],
    ['completed', flags('-', 70, QuizCompletionEnum.Completed), 0, false],
    ['ungraded blank', flags('+?', 100), 100, false],
    ['exactly at the threshold', flags('+++++++---'), 70, false],
    ['one below the threshold', flags('+++++++---', 71), 70, true],
    ['all blank', flags('--'), 0, true],
    ['no graded questions', flags('??', 100), 100, false],
    ['rounded to the threshold', flags('++-', 67), 67, false],
    ['a zero threshold', flags('-', 0), 0, false],
    [
      'both completion and pass required',
      flags('+-', 50, QuizCompletionEnum.CompletedAndPassed),
      50,
      false,
    ],
  ] as const)(
    'checks viewing and submission for %s',
    async (_, flag, score, omitted) => {
      learner = startLearner({ lake: [flag] });
      await learner.open();
      await learner.read('lake');
      const viewing = passes(learner.sent());
      await learner.answer('flags', 0);
      const submission = passes(learner.sent());
      expect(learner.saved('flags').score).toBe(score);
      expect({ viewing, submission }).toEqual({
        viewing: omitted
          ? ['slidePassing', 'unit auPassed', 'unit passed']
          : [],
        submission: omitted
          ? []
          : ['slidePassing', `unit auPassed ${score}`, `unit passed ${score}`],
      });
    },
  );
  it('does not let an omitted attempt dilute a quiz pass', async () => {
    learner = startLearner({ lake: [flags('-'), lake] }, { masteryScore: 0.8 });
    await learner.open();
    await learner.read('lake');
    await learner.answer('flags', 0);
    await learner.answer('lake', 4);
    expect(store.getState().progressNotification.unitResult).toMatchObject({
      gradePercent: 100,
      scoredActivityCount: 1,
    });
    expect(passes(learner.sent())).toEqual([
      'slidePassing',
      'unit auPassed 100',
      'unit passed 100',
    ]);
  });

  it('reports no made-up score for an omitted flag alone with mastery', async () => {
    learner = startLearner({ lake: [flags('-')] }, { masteryScore: 0.8 });
    await learner.open();
    await learner.read('lake');
    const viewing = learner
      .sent()
      .filter((verb) => !/^(SlideViewed|slideEvent)$/.test(verb));
    await learner.answer('flags', 0);
    const submission = learner.sent();
    expect({ viewing, submission }).toEqual({
      viewing: [
        'progress 100',
        'slideCompleted',
        'slidePassing',
        'unit auPassed',
        'unit completed',
      ],
      submission: ['activityCompleted', 'activityFailed 0'],
    });
  });

  it('keeps an earlier pass in the average when a flag is now omitted', async () => {
    learner = startLearner(
      { lake: [flags('+++-'), lake] },
      { masteryScore: 0.8 },
    );
    await learner.open();
    await learner.answer('flags', 0);
    learner.publish({ lake: [flags('----'), lake] });
    await learner.open();
    await learner.read('lake');
    await learner.answer('lake', 4);
    expect(learner.results()).toEqual(['unit passed 88']);
  });
});

describe('an activity that has to be passed in an unfinished unit', () => {
  const kinds: Array<[string, Kind, number, number]> = [
    ['quiz', 'quiz', 3, 2],
    ['capture the flag', 'ctf', 4, 1],
    ['code runner', 'codeRunner', 4, 0],
  ];

  describe.each(kinds)('a %s', (_name, kind, pass, lower) => {
    const kept = {
      activity: true,
      slide: true,
      slideFailed: false,
      percent: 67,
      score: lower * 25,
    };

    beforeEach(async () => {
      learner = startLearner({ lake: [activity('lake', kind)], shore: [] });
      await learner.open();
      await learner.answer('lake', pass);
      learner.sent();
    });

    it('keeps the pass and shows the score of a lower retake', async () => {
      await learner.answer('lake', lower);

      expect(learner.memory('lake')).toEqual(kept);
      expect(learner.saved('lake')).toEqual(kept);
      expect(learner.sent()).toContain(`activityFailed ${lower * 25}`);
    });

    it('keeps the pass when the unit is opened again', async () => {
      await learner.answer('lake', lower);
      learner.sent();
      await learner.open();

      expect(learner.memory('lake')).toEqual(kept);
      expect(
        learner.sent().filter((name) => /progress|unit/.test(name)),
      ).toEqual([]);
    });

    it('keeps the pass when the lower retake is in a later visit', async () => {
      await learner.open();
      learner.sent();
      await learner.answer('lake', lower);
      await learner.open();

      expect(learner.memory('lake')).toEqual(kept);
      expect(learner.sent()).not.toContain('progress 0');
    });

    it('reports the slide only for the first pass', async () => {
      await learner.answer('lake', lower);
      await learner.answer('lake', 4);

      expect(learner.memory('lake')).toEqual({ ...kept, score: 100 });
      const sent = learner.sent();
      expect(sent).toContain('activityPassed 100');
      expect(sent).not.toContain('slidePassing');
      expect(sent).not.toContain('slideCompleted');
    });
  });

  it.each([3, 4])(
    'keeps the pass after a retake with %s right',
    async (next) => {
      learner = startLearner({ lake: [lake], shore: [] });
      await learner.open();
      await learner.answer('lake', 3);
      await learner.answer('lake', next);

      expect(learner.memory('lake')).toMatchObject({
        activity: true,
        slide: true,
        score: next * 25,
      });
    },
  );

  it('gives no pass for attempts that all failed', async () => {
    learner = startLearner({ lake: [lake], shore: [] });
    await learner.open();
    for (const right of [2, 1]) await learner.answer('lake', right);
    await learner.open();
    await learner.answer('lake', 2);

    const failed = { activity: false, slide: false, percent: 0, score: 50 };
    expect(learner.memory('lake')).toMatchObject(failed);
    expect(learner.saved('lake')).toMatchObject(failed);
    expect(learner.sent()).not.toContain('slidePassing');
  });

  it('keeps the pass in test mode', async () => {
    learner = startLearner({ lake: [lake], shore: [] }, { isTest: true });
    await learner.open();
    await learner.answer('lake', 3);
    await learner.answer('lake', 1);

    expect(learner.memory('lake')).toMatchObject({
      activity: true,
      slide: true,
      score: 25,
    });
    expect(learner.results()).toEqual([]);
  });

  it('saves a late grade without showing it on the next slide', async () => {
    learner = startLearner({ lake: [lake], shore: [] });
    await learner.open();
    const before = store.getState().progressNotification.toastQueue.length;
    const grading = learner.answer('lake', 4);
    store.dispatch(setActiveTab(1));
    await grading;
    expect(learner.saved('lake')).toMatchObject({ activity: true, score: 100 });
    expect(store.getState().progressNotification.toastQueue).toHaveLength(
      before,
    );
  });

  it('does not show a late result after the learner starts again', async () => {
    learner = startLearner({ lake: [lake], shore: [] });
    await learner.open();
    const grading = learner.answer('lake', 4);
    const key = getActivityStatusKey(pathOf('lake'), 'lake');
    store.dispatch(dismissResult(key));
    await grading;
    expect(learner.saved('lake')).toMatchObject({ activity: true, score: 100 });
    expect(
      store
        .getState()
        .progressNotification.toastQueue.some(
          ({ toast }) => toast.activityKey === key,
        ),
    ).toBe(false);
  });

  it('keeps a pending result when another activity starts again', async () => {
    learner = startLearner({ lake: [lake, river] });
    await learner.open();
    const before = store.getState().progressNotification.nextToastId;
    const grading = learner.answer('lake', 4);
    store.dispatch(
      dismissResult(getActivityStatusKey(pathOf('lake'), 'river')),
    );
    await grading;
    expect(store.getState().progressNotification.toastQueue).toContainEqual(
      expect.objectContaining({
        id: before,
        toast: expect.objectContaining({
          message: expect.stringContaining('Quiz passed'),
        }),
      }),
    );
  });

  it('tells the learner that the earlier pass still counts', async () => {
    learner = startLearner({ lake: [lake], shore: [] });
    await learner.open();
    await learner.answer('lake', 1);
    expect(learner.toast()).toContain('Not passed yet');
    await learner.answer('lake', 3);
    await learner.answer('lake', 2);

    expect(learner.toast()).toContain('Your earlier pass still counts');
    expect(learner.toast()).toContain('50%');
  });
});

it('keeps the credit of an attempted activity as before', async () => {
  learner = startLearner({
    lake: [activity('lake', 'ctf', Attempted)],
    shore: [],
  });
  await learner.open();
  await learner.answer('lake', 4);
  await learner.answer('lake', 1);
  await learner.open();

  expect(learner.memory('lake')).toMatchObject({
    activity: false,
    slide: true,
    percent: 67,
    score: 25,
  });
});

it('keeps the time of the first pass', async () => {
  learner = startLearner({ lake: [lake], shore: [] });
  await learner.open();
  await learner.answer('lake', 3);
  const passedAt = () => {
    const { activityStatus } = learner.savedRecord().progress;
    return Object.values(activityStatus)[0].passedAt;
  };
  const first = passedAt();
  expect(first).toBeDefined();
  await learner.answer('lake', 1);

  expect(passedAt()).toBe(first);
});

it('keeps the score of the pass while its slide cannot be read', async () => {
  learner = startLearner({ lake: [lake] });
  await learner.open();
  await learner.answer('lake', 4);
  await learner.answer('lake', 1);
  const stored = learner.savedRecord();
  const slides = [{ slideTitle: 'lake', filepath: pathOf('lake') }];
  const blank = beginCourseAUProgress({
    auJson: { auName: 'Test unit', dirPath: 'course', slides },
    unreadableSlides: new Set([0]),
  });

  const merged = mergeRestoredProgress(blank, stored);
  const mergedAgain = mergeRestoredProgress(merged, stored);

  for (const { progress } of [merged, mergedAgain]) {
    expect(Object.values(progress.activityStatus)).toMatchObject([
      { passed: true, score: { raw: 25 }, passedScore: { raw: 100 } },
    ]);
  }
});

it('takes no score of a pass from an entry without a pass', async () => {
  learner = startLearner({ lake: [lake] });
  await learner.open();
  await learner.answer('lake', 1);
  learner.changeStored('lake', { passedScore: { raw: 100, min: 0, max: 100 } });
  await learner.open();

  const { activityStatus } =
    store.getState().au.courseAUProgress?.progress ?? {};
  expect(Object.values(activityStatus ?? {})).toMatchObject([
    { passed: false, score: { raw: 25 }, passedScore: { raw: 25 } },
  ]);
});

describe('a slide with two activities', () => {
  beforeEach(async () => {
    learner = startLearner({ lake: [lake, activity('dam', 'ctf')], shore: [] });
    await learner.open();
    await learner.answer('lake', 3);
  });

  it('is passed by the second one after a lower retake of the first', async () => {
    await learner.answer('lake', 1);
    expect(learner.memory('dam')).toMatchObject({ slide: false });
    learner.sent();
    await learner.answer('dam', 4);

    expect(learner.saved('lake')).toMatchObject({
      activity: true,
      slide: true,
    });
    expect(learner.sent()).toContain('slidePassing');
  });

  it('stays passed after a lower retake of the first', async () => {
    await learner.answer('dam', 4);
    await learner.answer('lake', 1);
    await learner.open();

    expect(learner.memory('lake')).toMatchObject({
      slide: true,
      slideFailed: false,
      percent: 75,
    });
  });
});

describe('the result of the unit', () => {
  const one: Lesson = { lake: [lake] };
  const two: Lesson = { lake: [lake], river: [river] };

  it.each<[string, unknown]>([
    ['text', '100'],
    ['text in the raw score', { raw: '100', min: 0, max: 100 }],
    ['a score below zero', { raw: -10, min: 0, max: 100 }],
    ['a score above the maximum', { raw: 125, min: 0, max: 100 }],
    ['a list', [100, 0, 100]],
    ['no range', { raw: 0, min: 0, max: 0 }],
    ['a negative range', { raw: -5, min: -10, max: 100 }],
  ])(
    'keeps a pass with %s and grades only the other quiz',
    async (_name, score) => {
      learner = startLearner(two, { moveOn: 'Passed' });
      await learner.open();
      await learner.answer('lake', 3);
      learner.changeStored('lake', { score });
      const saves = learner.lms.countSaves();
      await learner.open();
      expect(learner.lms.countSaves()).toBe(saves);
      expect(learner.memory('lake')).toMatchObject({
        activity: true,
        slide: true,
      });
      await learner.answer('river', 4);
      expect(learner.results()).toEqual(['unit passed 100']);
      expect(store.getState().progressNotification.unitResult).toMatchObject({
        scoredActivityCount: 1,
        activities: [{ scoreLabel: 'Passed' }, { scoreLabel: '100%' }],
      });
    },
  );

  it('keeps the raw grade when its scale is a list', async () => {
    learner = startLearner(two, { moveOn: 'Passed' });
    await learner.open();
    await learner.answer('lake', 3);
    const grade = { raw: 75, min: 0, max: 100 };
    learner.changeStored('lake', { score: { ...grade, scaled: [] } });
    await learner.open();
    const key = getActivityStatusKey(pathOf('lake'), 'lake');
    const unit = store.getState().au.courseAUProgress;
    expect(unit?.progress.activityStatus[key].score).toEqual(grade);
    await learner.answer('river', 4);
    expect(learner.results()).toEqual(['unit passed 88']);
  });

  it('keeps the score of the pass when the latest score is missing', async () => {
    learner = startLearner(two, { moveOn: 'Passed' });
    await learner.open();
    await learner.answer('lake', 4);
    await learner.answer('lake', 1);
    learner.changeStored('lake', { score: null });
    await learner.open();
    await learner.answer('river', 3);
    expect(learner.results()).toEqual(['unit passed 88']);
    expect(store.getState().progressNotification.unitResult).toMatchObject({
      scoredActivityCount: 2,
      activities: [{ scoreLabel: '100%' }, { scoreLabel: '75%' }],
    });
  });

  it('uses only scores in range to reach the mastery score', async () => {
    learner = startLearner(two, { moveOn: 'Passed', masteryScore: 0.9 });
    await learner.open();
    await learner.answer('lake', 3);
    learner.changeStored('lake', { score: { raw: 125, min: 0, max: 100 } });
    await learner.open();
    await learner.answer('river', 3);
    expect(learner.results()).toEqual([]);
    expect(learner.memory('lake')).toMatchObject({
      activity: true,
      slide: true,
    });
  });

  it('counts the score that earned the pass', async () => {
    learner = startLearner(two, { moveOn: 'Passed' });
    await learner.open();
    for (const right of [4, 2, 1]) await learner.answer('lake', right);
    await learner.open();
    await learner.answer('river', 4);

    expect(learner.results()).toEqual(['unit passed 100']);
    expect(store.getState().progressNotification.unitResult).toMatchObject({
      gradePercent: 100,
      activities: [{ scoreLabel: '100%' }, { scoreLabel: '100%' }],
    });
  });

  it('counts the latest score again once that is a pass', async () => {
    learner = startLearner(two, { moveOn: 'Passed' });
    await learner.open();
    for (const right of [4, 2, 1, 3]) await learner.answer('lake', right);
    await learner.answer('river', 3);

    expect(learner.results()).toEqual(['unit passed 75']);
  });

  it.each([
    ['is missing', undefined],
    ['is a text', '100'],
    ['is a list', []],
    ['is empty', null],
    ['has a text for a number', { raw: '100', min: 0, max: 100 }],
    ['has no highest score', { raw: 100, min: 0 }],
  ])(
    'counts the stored score when the score of the pass %s',
    async (_name, passedScore) => {
      learner = startLearner(two, { moveOn: 'Passed' });
      await learner.open();
      await learner.answer('lake', 4);
      await learner.answer('lake', 2);
      learner.changeStored('lake', { passedScore });
      await learner.open();
      expect(learner.memory('lake')).toMatchObject({ slide: true, score: 50 });
      await learner.answer('river', 4);

      expect(learner.results()).toEqual(['unit passed 75']);
    },
  );

  it('counts the stored score of an activity without a pass', async () => {
    const optional = [activity('lake', 'quiz', Attempted)];
    learner = startLearner({ ...two, lake: optional }, { moveOn: 'Passed' });
    await learner.open();
    await learner.answer('lake', 0);
    learner.changeStored('lake', {
      passedScore: { raw: 100, min: 0, max: 100 },
    });
    await learner.open();
    await learner.answer('river', 4);

    expect(learner.results()).toEqual(['unit passed 50']);
  });

  it.each([false, true])(
    'is sent when a retake reaches the mastery score, reopened: %s',
    async (isReopened) => {
      learner = startLearner(one, { moveOn: 'Passed', masteryScore: 0.8 });
      await learner.open();
      await learner.answer('lake', 3);
      if (isReopened) await learner.open();
      await learner.answer('lake', 2);
      expect(learner.results()).toEqual([]);
      await learner.answer('lake', 4);

      expect(learner.results()).toEqual(['unit passed 100']);
    },
  );

  it('is sent after a retake when every earlier send was refused', async () => {
    learner = startLearner(one, { moveOn: 'Passed' });
    await learner.open();
    learner.refusePasses(3);
    await learner.answer('lake', 3);
    await learner.answer('lake', 2);
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 4);

    expect(learner.results()).toEqual(['unit passed 100']);
  });

  it('waits for a pass before it is reported after refused sends', async () => {
    learner = startLearner(one, { moveOn: 'Passed' });
    await learner.open();
    learner.refusePasses(3);
    for (const right of [3, 2, 1]) await learner.answer('lake', right);
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 3);

    expect(learner.results()).toEqual(['unit passed 75']);
  });

  it.each<MoveOn>(['Completed', 'NotApplicable'])(
    'is not reported again when only its completion counts, rule %s',
    async (moveOn) => {
      learner = startLearner(one, { moveOn });
      await learner.open();
      await learner.answer('lake', 3);
      expect(learner.results()).toEqual(['unit completed']);
      learner.sent();
      for (const right of [1, 4]) await learner.answer('lake', right);

      const sent = learner.sent();
      expect(sent).toContain('activityPassed 100');
      expect(sent.filter((name) => /unit|progress/.test(name))).toEqual([]);
    },
  );

  it.each([false, true])(
    'is not reported again once the LMS has it, reopened: %s',
    async (isReopened) => {
      learner = startLearner(one, { moveOn: 'Passed' });
      await learner.open();
      await learner.answer('lake', 3);
      expect(learner.results()).toEqual(['unit passed 75']);
      if (isReopened) await learner.open();
      learner.sent();
      await learner.answer('lake', 1);
      await learner.answer('lake', 4);

      const sent = learner.sent();
      expect(sent).toContain('activityPassed 100');
      expect(sent.filter((name) => /unit|progress/.test(name))).toEqual([]);
    },
  );
});

describe('the result of a unit with two quizzes', () => {
  const two: Lesson = { lake: [lake], river: [river] };
  const answerAll = async (right: number) => {
    await learner.answer('lake', right);
    await learner.answer('river', right);
  };

  it.each([
    ['the mastery score held it back', 0.8, 0],
    ['every send was refused', undefined, 3],
  ])(
    'waits for the last lower retake after %s',
    async (_name, masteryScore, refusals) => {
      learner = startLearner(two, { moveOn: 'Passed', masteryScore });
      await learner.open();
      learner.refusePasses(refusals);
      await answerAll(3);
      await answerAll(2);
      await learner.answer('lake', 4);
      expect(learner.results()).toEqual([]);
      await learner.answer('river', 4);
      expect(learner.results()).toEqual(['unit passed 100']);

      await answerAll(2);
      await answerAll(4);
      await learner.open();
      expect(learner.results()).toEqual([]);
    },
  );

  it('waits for the last lower retake after the lesson is reopened', async () => {
    learner = startLearner(two, { moveOn: 'Passed', masteryScore: 0.8 });
    await learner.open();
    await answerAll(3);
    await answerAll(2);
    await learner.open();
    await learner.answer('river', 4);
    await learner.open();
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 4);

    expect(learner.results()).toEqual(['unit passed 100']);
  });

  it('is sent when another activity finishes the unit first', async () => {
    const lesson = { ...two, dam: [activity('dam', 'ctf')] };
    learner = startLearner(lesson, { moveOn: 'Passed' });
    await learner.open();
    await answerAll(3);
    await answerAll(2);
    expect(learner.results()).toEqual([]);
    await learner.answer('dam', 4);

    expect(learner.results()).toEqual(['unit passed 83']);
  });

  it('does not wait for a quiz that no longer has to be passed', async () => {
    learner = startLearner(two, { moveOn: 'Passed', masteryScore: 0.7 });
    await learner.open();
    learner.refusePasses(3);
    await answerAll(3);
    await answerAll(2);
    learner.publish({ ...two, river: [activity('river', 'quiz', Attempted)] });
    await learner.open();
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 4);

    // The other quiz counts with its latest score, as each attempted one does.
    expect(learner.results()).toEqual(['unit passed 75']);
  });

  it.each([
    ['is above the highest score', { raw: 125, min: 0, max: 100 }],
    ['is below the lowest score', { raw: -25, min: 0, max: 100 }],
    ['has the highest score below zero', { raw: -100, min: -100, max: -50 }],
    ['has the bounds in the wrong order', { raw: 100, min: 200, max: 100 }],
    ['has no range', { raw: 100, min: 100, max: 100 }],
  ])(
    'counts the stored score when the score of the pass %s',
    async (_name, passedScore) => {
      learner = startLearner(two, { moveOn: 'Passed', masteryScore: 0.6 });
      await learner.open();
      await learner.answer('lake', 3);
      await learner.answer('lake', 2);
      learner.changeStored('lake', { passedScore });
      await learner.open();
      await learner.answer('river', 3);

      // The grade is the average of 50 and 75.
      expect(learner.results()).toEqual(['unit passed 63']);
      expect(store.getState().progressNotification.unitResult).toMatchObject({
        activities: [{ scoreLabel: '50%' }, { scoreLabel: '75%' }],
      });
    },
  );

  it('counts the score of the pass when the clock was set back', async () => {
    learner = startLearner(two, { moveOn: 'Passed' });
    await learner.open();
    await learner.answer('lake', 4);
    await learner.answer('lake', 2);
    learner.changeStored('lake', { completedAt: '2000-01-01T00:00:00.000Z' });
    await learner.open();
    await learner.answer('river', 4);

    expect(learner.results()).toEqual(['unit passed 100']);
  });

  it('does not reach the mastery score with an impossible score', async () => {
    learner = startLearner(two, { moveOn: 'Passed', masteryScore: 0.95 });
    await learner.open();
    await learner.answer('lake', 3);
    await learner.answer('lake', 2);
    learner.changeStored('lake', {
      passedScore: { raw: 125, min: 0, max: 100 },
    });
    await learner.open();
    await learner.answer('river', 3);

    expect(learner.results()).toEqual([]);
    expect(learner.memory('lake')).toMatchObject({ slide: true, score: 50 });
  });
});

describe.each([
  ['is missing', undefined],
  ['is empty', null],
  ['is a text', '75'],
  ['is impossible', { raw: 125, min: 0, max: 100 }],
])('when the stored score of the pass %s', (_name, passedScore) => {
  it('sends the unit result after the next pass', async () => {
    learner = startLearner(
      { lake: [lake] },
      { moveOn: 'Passed', masteryScore: 0.9 },
    );
    await learner.open();
    await learner.answer('lake', 3);
    await learner.answer('lake', 2);
    learner.changeStored('lake', { passedScore });
    await learner.open();
    await learner.open();
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 4);
    expect(learner.results()).toEqual(['unit passed 100']);

    await learner.answer('lake', 2);
    await learner.answer('lake', 4);
    expect(learner.results()).toEqual([]);
  });

  it('waits for this quiz before it sends the unit result', async () => {
    learner = startLearner(
      { lake: [lake], river: [river] },
      { moveOn: 'Passed', masteryScore: 0.8 },
    );
    await learner.open();
    for (const right of [3, 2]) {
      await learner.answer('lake', right);
      await learner.answer('river', right);
    }
    learner.changeStored('lake', { passedScore });
    await learner.open();
    await learner.answer('river', 4);
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 4);

    expect(learner.results()).toEqual(['unit passed 100']);
  });
});

describe('a new version of the lesson after a lower retake', () => {
  const both: Lesson = { shore: [lake, river] };
  const withoutLake: Lesson = { shore: [river] };
  const attempted: Lesson = { lake: [activity('lake', 'quiz', Attempted)] };
  const rulesWithPass: MoveOn[] = [
    'Passed',
    'CompletedOrPassed',
    'CompletedAndPassed',
  ];
  const passes = (names: string[]) =>
    names.filter((name) => name.startsWith('unit passed'));

  const lowerOneOfBoth = async () => {
    learner = startLearner(both, { moveOn: 'Passed', masteryScore: 0.95 });
    await learner.open();
    await learner.answer('river', 4);
    await learner.answer('lake', 3);
    await learner.answer('lake', 2);
  };

  it('sends the result when the quiz is removed', async () => {
    await lowerOneOfBoth();
    await learner.open();
    expect(learner.results()).toEqual([]);
    learner.publish(withoutLake);
    await learner.open();
    expect(learner.results()).toEqual(['unit passed 100']);

    await learner.open();
    await learner.answer('river', 2);
    await learner.answer('river', 4);
    expect(learner.results()).toEqual([]);
  });

  it('sends nothing while the other scores are below the mastery score', async () => {
    learner = startLearner(both, { moveOn: 'Passed', masteryScore: 0.95 });
    await learner.open();
    await learner.answer('river', 3);
    await learner.answer('lake', 3);
    await learner.answer('lake', 2);
    learner.publish(withoutLake);
    await learner.open();
    await learner.open();

    expect(learner.results()).toEqual([]);
  });

  it('sends the kept pass when an unfinished quiz is removed', async () => {
    learner = startLearner(both, { moveOn: 'Passed' });
    await learner.open();
    await learner.answer('river', 3);
    await learner.answer('river', 2);
    learner.publish(withoutLake);
    await learner.open();
    expect(learner.results()).toEqual(['unit passed 75']);

    await learner.open();
    learner.enrol(nextRegistration);
    await learner.open();
    expect(learner.results()).toEqual([]);
  });

  it('waits while another quiz still has a lower retake', async () => {
    await lowerOneOfBoth();
    await learner.answer('river', 2);
    learner.publish(withoutLake);
    await learner.open();
    expect(learner.results()).toEqual([]);
    await learner.answer('river', 4);

    expect(learner.results()).toEqual(['unit passed 100']);
  });

  it.each(rulesWithPass)(
    'sends the refused pass when an attempt is enough, rule %s',
    async (moveOn) => {
      learner = startLearner({ lake: [lake] }, { moveOn });
      await learner.open();
      learner.refusePasses(3);
      await learner.answer('lake', 3);
      await learner.answer('lake', 2);
      await learner.open();
      expect(passes(learner.results())).toEqual([]);
      learner.publish(attempted);
      await learner.open();
      // An attempted quiz counts with its latest score.
      expect(passes(learner.results())).toEqual(['unit passed 50']);

      await learner.open();
      await learner.answer('lake', 4);
      expect(learner.results()).toEqual([]);
    },
  );

  it.each<[string, Lesson, Lesson]>([
    ['is removed', both, withoutLake],
    ['only has to be attempted', { lake: [lake] }, attempted],
  ])(
    'is reported once and not when opened again, the quiz %s',
    async (_name, before, after) => {
      learner = startLearner(before, { moveOn: 'Passed' });
      await learner.open();
      learner.refusePasses(6);
      if (before === both) await learner.answer('river', 4);
      await learner.answer('lake', 3);
      await learner.answer('lake', 2);
      learner.publish(after);
      await learner.open();
      learner.sent();
      learner.refusePasses(0);
      await learner.open();
      learner.enrol(nextRegistration);
      await learner.open();

      expect(
        learner.sent().filter((name) => /unit|auPassed/.test(name)),
      ).toEqual([after === attempted ? 'unit passed 50' : 'unit passed 100']);
    },
  );

  it.each<[string, Lesson]>([
    ['one quiz', { lake: [lake] }],
    ['two quizzes', both],
  ])(
    'is needed before another enrolment gets the result of %s',
    async (_name, lesson) => {
      learner = startLearner(lesson, { moveOn: 'Passed' });
      await learner.open();
      if (lesson === both) await learner.answer('river', 4);
      await learner.answer('lake', 3);
      await learner.answer('lake', 2);
      expect(learner.results()).toHaveLength(1);
      learner.enrol(nextRegistration);
      await learner.open();
      await learner.open();

      expect(learner.results()).toEqual([]);
    },
  );
});

describe('a code runner that does not have to be passed', () => {
  const runner = activity('runner', 'codeRunner', NotApplicable);
  const alone: Lesson = { shore: [runner] };
  const statement = (names: string[]) =>
    names.filter((name) => /unit|progress|auPassed/.test(name));

  it('keeps the record and the statements of a wrong first answer', async () => {
    learner = startLearner({ shore: [runner], lake: [lake] });
    await learner.open();
    learner.sent();
    await learner.answer('runner', 0);

    const { activityStatus } = learner.savedRecord().progress;
    const key = getActivityStatusKey(pathOf('shore'), 'runner');
    expect(activityStatus[key]).toEqual({
      type: SlideActivityType.CODE_RUNNER,
      slideIndex: 0,
      slideGuid: pathOf('shore'),
      completed: true,
      passed: false,
      meetsCriteria: false,
      score: { raw: 0, min: 0, max: 100, scaled: 0 },
      metadata: expect.any(Object),
      completedAt: expect.any(String),
    });
    expect(learner.sent()).toEqual([
      'activityCompleted',
      'activityFailed 0',
      'slideCompleted',
      'slidePassing',
      'progress 33',
    ]);
  });

  it('sends nothing to another enrolment after a wrong retake', async () => {
    learner = startLearner(alone, { moveOn: 'Passed' });
    await learner.open();
    await learner.answer('runner', 4);
    expect(learner.results()).toEqual(['unit passed 100']);
    await learner.answer('runner', 0);
    learner.enrol(nextRegistration);
    await learner.open();

    expect(statement(learner.sent())).toEqual([]);
  });

  it('sends nothing when opened again after a refused pass', async () => {
    learner = startLearner(alone, { moveOn: 'Passed' });
    await learner.open();
    learner.refusePasses(3);
    await learner.answer('runner', 4);
    await learner.answer('runner', 0);
    learner.sent();
    await learner.open();

    expect(statement(learner.sent())).toEqual([]);
  });

  it('does not hold back the result after the retake of a quiz', async () => {
    learner = startLearner(
      { shore: [runner], lake: [lake] },
      { moveOn: 'Passed' },
    );
    await learner.open();
    learner.refusePasses(3);
    await learner.answer('runner', 4);
    await learner.answer('lake', 3);
    await learner.answer('runner', 0);
    await learner.answer('lake', 2);
    expect(learner.results()).toEqual([]);
    await learner.answer('lake', 4);
    // The code runner counts with its latest score.
    expect(learner.results()).toEqual(['unit passed 50']);

    await learner.open();
    expect(learner.results()).toEqual([]);
  });
});

describe('a record of an older player', () => {
  beforeEach(async () => {
    learner = startLearner({ lake: [lake], shore: [] });
    await learner.open();
    await learner.answer('lake', 3);
  });

  it('keeps its pass after a lower retake', async () => {
    learner.changeStored('lake', { passedScore: undefined });
    await learner.open();
    await learner.answer('lake', 1);

    expect(learner.saved('lake')).toMatchObject({
      activity: true,
      slide: true,
    });
  });

  it('gets no pass back that is no longer in it', async () => {
    const record = learner.savedRecord();
    const [slideGuid] = Object.keys(record.progress.slideStatus);
    Object.assign(record.progress.slideStatus[slideGuid], {
      completed: false,
      passed: false,
      failed: true,
    });
    learner.lms.seedProgress(activityId, record);
    learner.changeStored('lake', {
      passed: false,
      meetsCriteria: false,
      passedAt: undefined,
    });
    await learner.open();
    expect(learner.memory('lake')).toMatchObject({
      activity: false,
      slide: false,
    });
    await learner.answer('lake', 1);

    expect(learner.saved('lake')).toMatchObject({
      activity: false,
      slide: false,
    });
  });
});
