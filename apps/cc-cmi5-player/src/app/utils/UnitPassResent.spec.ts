import {
  type ActivityScore,
  type CourseAU,
  QuestionGrading,
  QuestionResponse,
  QuizCompletionEnum,
  RC5ActivityTypeEnum,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import type Cmi5 from '@xapi/cmi5';

import { refreshLoggingConfig } from '../debug';
import { notSavedYetNoticeMs } from '../delivery/policy';
import { saveLine } from '../delivery/SaveLine';
import { installFakeClock } from '../delivery/testSupport/fakeClock';
import {
  createFakeStore,
  createStoreClient,
} from '../delivery/testSupport/fakeStore';
import { setCourseAUProgress } from '../redux/auReducer';
import { setActiveTab, startNavigation } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { PlayerCmi5 } from '../session/PlayerCmi5';
import { getActivityStatusKey } from './ActivityStatusKey';
import { resumeAU } from './AuUtils';
import { beginCourseAUProgress } from './CourseAUProgressHelpers';
import {
  handleActivityScoring,
  handleSlideEngaged,
  handleSlideViewed,
  sendTerminatedVerb,
} from './LmsStatementManager';
import { sendUnitPassed } from './UnitStatements';

// The package entry loads every editor plugin, which Jest cannot parse. The store
// needs only the reducers.
jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

type MoveOn = NonNullable<CourseAU['moveOn']>;
type Verb = 'passed' | 'completed';
/**
 * What happens to one attempt to send a result. A lost one reaches the LMS, but
 * its answer does not come back.
 */
type Step = 'refuse' | 'lose' | 'page' | 'hang';
interface Held {
  id: string;
  verb: { id: string };
  result?: { score?: { scaled?: number } };
}
type Question = (found: Held | undefined) => Response | Promise<Response>;

const { Passed, NotApplicable } = QuizCompletionEnum;
const activityId = 'https://example.com/course';
const registration = '11111111-2222-4333-8444-555555555555';
const nextRegistration = '66666666-7777-4888-9999-000000000000';
const refusals: Step[] = ['refuse', 'refuse', 'refuse'];

const minuteMs = 60_000;

const respond = (status: number, text: string) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    url: 'https://lms.example.com/xapi/statements',
    text: async () => text,
  }) as Response;
const json = (status: number, body: unknown) =>
  respond(status, JSON.stringify(body));
const page = respond(200, '<!doctype html>');
const empty = { statements: [], more: '' };
const nameOf = ({ verb }: Held) => verb.id.split('/').pop() ?? '';
const labelOf = (statement: Held) => {
  const scaled = statement.result?.score?.scaled;
  const name = nameOf(statement);
  return scaled === undefined ? name : `${name} ${Math.round(scaled * 100)}`;
};

/** An LMS that finds a statement by its id, also one of an earlier session. */
const inList: Question = (found) =>
  found ? json(200, { statements: [found], more: '' }) : json(404, empty);
const alone: Question = (found) => (found ? json(200, found) : json(404, ''));

/**
 * One learner and one LMS that keeps each statement id once and answers a
 * repeated one with 400 or 409. An activity that has to be passed needs 70%. A test launch
 * never signs in, so it has no launch data and no client for the LMS.
 */
function startLearner({
  moveOn = 'CompletedOrPassed',
  masteryScore,
  isRunner = false,
  kind = SlideActivityType.QUIZ,
  isTest = false,
}: {
  moveOn?: MoveOn;
  masteryScore?: number;
  isRunner?: boolean;
  kind?:
    | SlideActivityType.QUIZ
    | SlideActivityType.CTF
    | SlideActivityType.SCENARIO
    | SlideActivityType.CONSOLES;
  isTest?: boolean;
} = {}) {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();
  const clock = installFakeClock();
  const lms = createFakeStore();
  const realFetch = globalThis.fetch;
  const held = new Map<string, Held>();
  const log: string[] = [];
  const plans: Record<Verb, Step[]> = { passed: [], completed: [] };
  const hanging = new Set<() => void>();
  let answerQuestion = inList;
  let repeatedStatus = 400;
  let questions = 0;

  const hang = () =>
    new Promise<Response>((_resolve, reject) => {
      hanging.add(() => reject(new TypeError('Failed to fetch')));
    });

  globalThis.fetch = async (url, init) => {
    const id = new URL(String(url)).searchParams.get('statementId');
    if (id) {
      questions++;
      return answerQuestion(held.get(id));
    }
    const body = JSON.parse(String(init?.body ?? '{}'));
    const name = body.verb ? nameOf(body) : '';
    const isResult =
      body.object?.id === activityId &&
      (name === 'passed' || name === 'completed');
    if (!isResult) {
      if (name === 'terminated') log.push(name);
      return lms.fetch(url, init);
    }
    log.push(labelOf(body));
    const step = plans[name as Verb].shift();
    if (step === 'refuse') return json(503, '');
    if (step === 'page') return page;
    if (step === 'hang') return hang();
    if (held.has(body.id)) {
      return json(repeatedStatus, 'This statement exists already');
    }
    held.set(body.id, body);
    if (step === 'lose') throw new TypeError('Failed to fetch');
    return json(200, [body.id]);
  };

  const xapi = createStoreClient();
  const launchData = {
    launchMode: 'Normal',
    contextTemplate: { extensions: {}, contextActivities: {} },
    masteryScore,
  };
  const launchParameters = {
    fetch: isTest ? 'test' : 'https://lms.example.com/launch',
    actor: {
      objectType: 'Agent',
      mbox: 'mailto:learner@example.com',
    } as { objectType: string; mbox?: string; openid?: string },
    activityId,
    registration,
  };
  let progressGate: Promise<void> | undefined;
  Object.assign(cmi5Instance, {
    xapi: isTest ? null : xapi,
    launchData: isTest ? undefined : launchData,
    launchParameters,
    initializedDate: new Date(),
    getLaunchData: () => (isTest ? undefined : launchData),
    getLaunchParameters: () => launchParameters,
    progress: () => progressGate ?? Promise.resolve(),
    complete: PlayerCmi5.prototype.complete,
    pass: PlayerCmi5.prototype.pass,
    sendXapiStatement: (
      statement: Parameters<Cmi5['sendXapiStatement']>[0],
      options?: Parameters<Cmi5['sendXapiStatement']>[1],
    ) =>
      xapi.sendStatement({
        statement: options?.transform?.(statement) ?? statement,
      }),
  });

  const lakeNeeds = isRunner ? NotApplicable : Passed;
  let quizzes = ['lake'];
  /** The slides after the quizzes, which only have to be read. */
  let texts: string[] = [];
  const pathOf = (name: string) => `course/${name}.md`;
  const readUnit = (): CourseAU => ({
    auName: 'Test unit',
    dirPath: 'course',
    moveOn,
    slides: [...quizzes, ...texts].map((name) => ({
      slideTitle: name,
      filepath: pathOf(name),
    })),
  });
  const type = isRunner ? SlideActivityType.CODE_RUNNER : kind;
  const isScenario =
    type === SlideActivityType.SCENARIO || type === SlideActivityType.CONSOLES;

  const learner = {
    lms,
    /** The results that were tried since the last call, with their scores. */
    tries: () => log.splice(0),
    /** The results that the LMS has. */
    inLms: () => [...held.values()].map(labelOf),
    ids: () => [...held.keys()],
    /** Another window with the same player tells the LMS this result. */
    copyToLms: (statement: Held) => held.set(statement.id, statement),
    takeFromLms: () => {
      const all = [...held.values()];
      held.clear();
      return all;
    },
    plan: (verb: Verb, steps: Step[]) => {
      plans[verb] = [...steps];
    },
    answerQuestions: (answer: Question) => (answerQuestion = answer),
    answerRepeatedIds: (status: number) => (repeatedStatus = status),
    countQuestions: () => {
      const count = questions;
      questions = 0;
      return count;
    },
    hang,
    /** Ends the requests that hang. */
    disconnect: () => {
      hanging.forEach((end) => end());
      hanging.clear();
    },
    /** The names of what is known beside the progress, without the enrolment. */
    facts: () =>
      Object.entries(lms.storedProgress() ?? {})
        .filter(([name, value]) => name.startsWith('accepted/') && value)
        .map(([name]) => name.split('/').pop())
        .sort(),
    /** Leaves the progress statements without an answer until it is called. */
    holdProgress: () => {
      let answer = (): void => undefined;
      progressGate = new Promise((resolve) => (answer = resolve));
      return () => {
        progressGate = undefined;
        answer();
      };
    },
    /** Reads the note about the pass from the stored record. */
    note: () => lms.storedProgress()?.[`owed/${registration}/passed`],
    /** Puts the notes of this moment back into a later record. */
    keepNotes: () => {
      const record = Object.entries(lms.storedProgress() ?? {});
      const notes = record.filter(([name]) => name.startsWith('owed/'));
      return () =>
        lms.seedProgress(activityId, {
          ...lms.storedProgress(),
          ...Object.fromEntries(notes),
        });
    },
    /** What an older player leaves, which knows no notes. */
    dropNotes: () => {
      const record = Object.entries(lms.storedProgress() ?? {});
      const kept = record.filter(([name]) => !name.startsWith('owed/'));
      lms.seedProgress(activityId, Object.fromEntries(kept));
    },
    launch: (change: {
      mode?: string;
      registration?: string;
      learner?: string;
      openid?: string;
    }) => {
      if (change.mode) launchData.launchMode = change.mode;
      if (change.registration) {
        launchParameters.registration = change.registration;
      }
      if (change.learner) {
        launchParameters.actor.mbox = `mailto:${change.learner}@example.com`;
      }
      if (change.openid) {
        const { objectType } = launchParameters.actor;
        launchParameters.actor = { objectType, openid: change.openid };
      }
    },
    /** The next opening has a lesson with these quizzes. */
    publish: (...names: string[]) => (quizzes = names),
    addText: (name: string) => (texts = [name]),
    read: async (slideName: string, makeProgress = true) => {
      const slide = {
        slideGuid: pathOf(slideName),
        slideName,
        slideNumber: quizzes.length,
        makeProgress,
      };
      const { dispatch, getState } = store;
      const isRead = Promise.all([
        handleSlideViewed(
          { ...slide, eventType: 'navigation' },
          dispatch,
          getState,
        ),
        handleSlideEngaged(
          { ...slide, eventType: 'dwell_complete' },
          dispatch,
          getState,
        ),
      ]);
      await Promise.all([clock.advance(minuteMs), isRead]);
    },
    pass: (ms: number) => clock.advance(ms),
    /** Opens the unit without letting time pass. */
    open: async () => {
      store.dispatch(setActiveTab(0));
      store.dispatch(startNavigation());
      const unit = readUnit();
      const blank = beginCourseAUProgress({ auJson: unit });
      quizzes.forEach((name, slideIndex) => {
        const slideGuid = pathOf(name);
        blank.slideActivitiesMeta[slideGuid][name] = {
          type,
          completionRequired: lakeNeeds,
          passingScore: 70,
        };
        blank.progress.activityStatus[getActivityStatusKey(slideGuid, name)] = {
          type,
          slideIndex,
          slideGuid,
          completed: false,
          passed: false,
        };
        blank.progress.totalProgressSteps++;
      });
      store.dispatch(setCourseAUProgress(blank));
      await resumeAU(store.dispatch, { current: false }, unit);
      await clock.settle();
    },
    start: async () => {
      await learner.open();
      await clock.advance(minuteMs);
    },
    /** Submits an attempt with this many of the four questions right. */
    answer: async (right: number, waitMs = minuteMs, name = 'lake') => {
      const content = isScenario
        ? { uuid: name }
        : { cmi5QuizId: name, title: 'Water' };
      const activityData = {
        activityType: RC5ActivityTypeEnum[type],
        activityContent:
          isRunner || isScenario
            ? content
            : {
                ...content,
                passingScore: 70,
                completionRequired: lakeNeeds,
                questions: [0, 1, 2, 3].map((number) => ({
                  question: `How many rivers feed lake ${number}?`,
                  type: QuestionResponse.Number,
                  cmi5QuestionId: `q${number}`,
                  typeAttributes: {
                    correctAnswer: 1,
                    grading: QuestionGrading.Exact,
                  },
                })),
              },
        scoreData: isScenario
          ? { completedTasks: right, totalTasks: 4 }
          : isRunner
            ? { isSuccess: right === 4 }
            : { allAnswers: [0, 1, 2, 3].map((n) => (n < right ? 1 : 5)) },
      } as ActivityScore;
      const graded = handleActivityScoring(
        {
          activityData,
          slideGuid: pathOf(name),
          slideIndex: quizzes.indexOf(name),
        },
        store.dispatch,
        store.getState,
      );
      // A test that lets less time pass goes on while the report is open.
      await Promise.all([clock.advance(waitMs), waitMs >= minuteMs && graded]);
    },
    end: async () => {
      learner.disconnect();
      lms.disconnectAll();
      await clock.settle();
      await clock.advance(minuteMs);
      globalThis.fetch = realFetch;
      clock.restore();
    },
  };
  return learner;
}

let learner: ReturnType<typeof startLearner>;
afterEach(() => learner.end());

describe('saving a submitted attempt', () => {
  it.each([300, 1500])(
    'confirms the final save after a failed quiz with a %i ms grade save',
    async (delay) => {
      learner = startLearner();
      await learner.start();
      const before = learner.lms.countSaves();
      const first = learner.lms.hold('save');
      await learner.answer(0, delay);
      const started = learner.lms.countSaves() - before;
      first.accept();
      await learner.pass(0);

      expect(saveLine.getState()).toBe('saved');
      expect(started).toBe(1);
      expect(learner.lms.countSaves() - before).toBe(2);
      expect(learner.lms.storedProgress()?.progress).toMatchObject({
        slideStatus: { 'course/lake.md': { failed: true } },
      });
    },
  );

  it('saves and reports a repeat pass after the grade save reaches the limit', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    const before = learner.lms.countSaves();
    learner.lms.hold('save');
    await learner.answer(4, notSavedYetNoticeMs - 1);
    expect(learner.lms.countSaves() - before).toBe(1);
    expect(learner.inLms()).toEqual([]);

    await learner.pass(1);
    expect(learner.lms.hasOpenSave()).toBe(true);
    // The grade, the final progress and the accepted result each have a save.
    expect(learner.lms.countSaves() - before).toBe(3);
    expect(learner.inLms()).toEqual(['passed 100']);
  });

  it('reports a lesson pass as soon as the grade save answers', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.start();
    const first = learner.lms.hold('save');
    await learner.answer(4, 20);
    expect(learner.inLms()).toEqual([]);
    first.accept();
    await learner.pass(0);
    expect(learner.inLms()).toEqual(['passed 100']);
  });
});

describe('a visit that ends while grading requests are in flight', () => {
  const lake = getActivityStatusKey('course/lake.md', 'lake');

  /** Only the progress document can reach the LMS before the page closes. */
  async function closeOnSubmit(right: number) {
    const request = globalThis.fetch;
    const before = learner.lms.countSaves();
    globalThis.fetch = (url, init) =>
      new URL(String(url)).searchParams
        .get('stateId')
        ?.endsWith('/states/courseAUProgress')
        ? request(url, init)
        : learner.hang();
    try {
      await learner.answer(right, 0);
    } finally {
      globalThis.fetch = request;
    }
    const record = learner.lms.storedProgress();
    expect(learner.lms.countSaves() - before).toBe(1);
    if (!record) throw new Error('The submitted grade was not stored');
    await learner.end();
    return record;
  }

  it.each([
    { kind: SlideActivityType.QUIZ },
    { kind: SlideActivityType.CTF },
    { kind: SlideActivityType.SCENARIO },
    { kind: SlideActivityType.CONSOLES },
    { isRunner: true },
  ] as const)(
    'restores half of a two-activity unit for %j',
    async (options) => {
      learner = startLearner(options);
      learner.publish('lake', 'river');
      await learner.start();
      const record = await closeOnSubmit(4);
      learner = startLearner(options);
      learner.publish('lake', 'river');
      learner.lms.seedProgress(activityId, record);
      await learner.start();
      expect(store.getState().au.courseAUProgress?.progress).toMatchObject({
        auProgress: 50,
        activityStatus: { [lake]: { passed: true, score: { raw: 100 } } },
        slideStatus: { 'course/lake.md': { completed: true, passed: true } },
      });
      expect(learner.tries()).toEqual([]);
    },
  );

  it.each<[MoveOn, string[]]>([
    ['Passed', ['passed 100']],
    ['Completed', ['completed']],
    ['CompletedAndPassed', ['completed', 'passed 100']],
  ])('reports the restored unit once for %s', async (moveOn, results) => {
    learner = startLearner({ moveOn });
    await learner.start();
    const record = await closeOnSubmit(4);
    learner = startLearner({ moveOn });
    learner.lms.seedProgress(activityId, record);
    await learner.start();
    expect(store.getState().au.courseAUProgress?.progress).toMatchObject({
      auProgress: 100,
      auCompleted: true,
      auPassed: moveOn !== 'Completed',
      slideStatus: { 'course/lake.md': { completed: true, passed: true } },
    });
    expect(learner.tries()).toEqual(results);
    await learner.start();
    expect(learner.tries()).toEqual([]);
  });

  describe('a withdrawn pass after a refused result', () => {
    const options = { moveOn: 'Passed' } as const;

    beforeEach(async () => {
      await earnRefusedPass(options);
      await learner.answer(0);
      expect(learner.note()).toMatch(/^withdrawn\//);
      expect(learner.tries()).toEqual([]);
    });

    it('resends the new pass when its first save lands last', async () => {
      const before = learner.lms.countSaves();
      const first = learner.lms.hold('save');
      learner.plan('passed', refusals);
      await learner.answer(4);
      expect(learner.tries()).toContain('passed 100');
      expect(learner.inLms()).not.toContain('passed 100');
      expect(learner.lms.countSaves() - before).toBeGreaterThan(1);
      first.accept();
      await learner.start();
      expect(learner.tries()).toEqual(['passed 100']);
    });

    it('resends the new pass after a close at submit', async () => {
      const record = await closeOnSubmit(4);
      learner = startLearner(options);
      learner.lms.seedProgress(activityId, record);
      await learner.start();
      expect(learner.tries()).toEqual(['passed 100']);
    });

    it('keeps the pass withdrawn after another lower retake', async () => {
      const record = await closeOnSubmit(2);
      learner = startLearner(options);
      learner.lms.seedProgress(activityId, record);
      await learner.start();
      expect(learner.note()).toMatch(/^withdrawn\//);
      expect(learner.tries()).toEqual([]);
    });
  });

  it('restores the lower retake and waits for another pass to resend', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    const record = await closeOnSubmit(0);
    learner = startLearner({ moveOn: 'Passed' });
    learner.lms.seedProgress(activityId, record);
    await learner.start();
    expect(store.getState().au.courseAUProgress?.progress).toMatchObject({
      auProgress: 100,
      slideStatus: { 'course/lake.md': { passed: true } },
      activityStatus: {
        [lake]: { passed: true, score: { raw: 0 }, passedScore: { raw: 100 } },
      },
    });
    expect(learner.tries()).toEqual([]);
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
    await learner.start();
    expect(learner.tries()).toEqual([]);
  });
});

/** The learner earns 100% and the LMS refuses every attempt to say so. */
async function earnRefusedPass(options?: Parameters<typeof startLearner>[0]) {
  learner = startLearner(options);
  await learner.open();
  learner.plan('passed', refusals);
  await learner.answer(4);
  expect(learner.inLms()).not.toContain('passed 100');
  expect(learner.facts()).not.toContain('passed');
  learner.tries();
  learner.countQuestions();
}

const rulesWithPass: MoveOn[] = [
  'CompletedOrPassed',
  'Passed',
  'CompletedAndPassed',
];

describe.each(rulesWithPass)('a pass of a unit with the rule %s', (moveOn) => {
  it('is sent at the next start when it was refused, and only once', async () => {
    await earnRefusedPass({ moveOn });

    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
    expect(learner.facts()).toContain('passed');

    await learner.start();
    await learner.answer(4);
    expect(learner.tries()).toEqual([]);
    expect(learner.countQuestions()).toBe(1);
  });

  it('is held once by the LMS when each answer is lost', async () => {
    learner = startLearner({ moveOn });
    await learner.open();
    learner.plan('passed', ['lose', 'lose', 'lose']);
    await learner.answer(4);
    await learner.start();

    expect(learner.tries().filter((name) => name !== 'completed')).toEqual([
      'passed 100',
    ]);
    expect(learner.inLms()).toContain('passed 100');
    expect(learner.facts()).toContain('passed');
  });

  it('is sent when a later attempt reaches the mastery score', async () => {
    learner = startLearner({ moveOn, masteryScore: 0.8 });
    await learner.open();
    await learner.answer(3);
    expect(learner.tries()).not.toContain('passed 75');
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
    await learner.answer(2);
    await learner.answer(4);
    await learner.start();
    expect(learner.tries()).toEqual([]);
  });

  it('is sent when it reaches the mastery score in a later visit', async () => {
    learner = startLearner({ moveOn, masteryScore: 0.8 });
    await learner.open();
    await learner.answer(3);
    learner.tries();
    await learner.start();
    expect(learner.tries()).toEqual([]);
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
  });
});

describe('a repeat at the start that the LMS does not confirm', () => {
  const later = (moveOn: MoveOn, step: Step) => [moveOn, step] as const;

  it.each(
    rulesWithPass.flatMap((rule) => [later(rule, 'page'), later(rule, 'hang')]),
  )(
    'leaves a new pass its turn, with the rule %s and a %s',
    async (moveOn, step) => {
      await earnRefusedPass({ moveOn });
      learner.plan('passed', [step]);
      await learner.start();
      learner.plan('passed', []);
      learner.tries();

      await learner.answer(2, 20_000);
      expect(learner.inLms()).not.toContain('passed 50');
      await learner.answer(4, 20_000);
      expect(learner.inLms()).toContain('passed 100');
      learner.tries();

      learner.disconnect();
      await learner.pass(minuteMs);
      expect(learner.tries()).toEqual([]);
    },
  );
});

describe('a repeat at the start that waits for another attempt', () => {
  /** The first attempt is refused, and the question before the next one hangs. */
  async function openWithWaitingRepeat(moveOn: MoveOn) {
    await earnRefusedPass({ moveOn });
    learner.plan('passed', refusals);
    await learner.open();
    learner.answerQuestions(() => learner.hang());
    expect(learner.tries()).toEqual(['passed 100']);
  }

  it.each(rulesWithPass)(
    'ends with the visit and leaves the note, with the rule %s',
    async (moveOn) => {
      await openWithWaitingRepeat(moveOn);
      await sendTerminatedVerb();
      await learner.pass(minuteMs);
      expect(learner.tries()).toEqual(['terminated']);

      learner.answerQuestions(inList);
      learner.plan('passed', []);
      await learner.start();
      expect(learner.inLms()).toContain('passed 100');
    },
  );

  it('sends no completion instead after the end of the visit', async () => {
    learner = startLearner();
    await learner.open();
    learner.plan('passed', refusals);
    learner.plan('completed', refusals);
    await learner.answer(4);
    learner.plan('passed', refusals);
    await learner.open();
    learner.tries();
    await sendTerminatedVerb();
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['terminated']);
  });

  it('stops for a new pass, also when that one is refused', async () => {
    learner = startLearner();
    await learner.open();
    learner.plan('passed', refusals);
    learner.plan('completed', refusals);
    await learner.answer(4);
    learner.plan('passed', ['refuse', 'hang']);
    await learner.open();
    await learner.answer(2, 0);
    learner.tries();
    await learner.answer(4, 0);
    expect(learner.tries()).toEqual(['passed 100']);
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual([]);
  });

  it('stops when the lesson is opened again', async () => {
    await openWithWaitingRepeat('Passed');
    learner.plan('passed', []);
    await learner.open();
    await learner.pass(4900);
    expect(learner.tries()).toEqual([]);
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('sends nothing after the pass of another attempt', async () => {
    await openWithWaitingRepeat('Passed');
    learner.plan('passed', []);
    await learner.answer(2, 0);
    await learner.answer(4, 0);
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['passed 100']);
  });
});

describe('a refused pass that is sent again after another attempt', () => {
  const troubles: Step[] = ['page', 'hang'];

  /** Another 100% stays without an answer. Then the LMS recovers. */
  async function repeatWithoutAnswer(step: Step) {
    learner.plan('passed', [step]);
    await learner.answer(4, 20_000);
    learner.plan('passed', []);
    learner.tries();
  }

  it.each(
    rulesWithPass.flatMap((rule) =>
      troubles.map((step) => [rule, step] as const),
    ),
  )(
    'leaves a new pass its turn, with the rule %s and a %s',
    async (moveOn, step) => {
      await earnRefusedPass({ moveOn });
      await repeatWithoutAnswer(step);

      await learner.answer(2, 20_000);
      expect(learner.tries()).toEqual([]);
      await learner.answer(4, 20_000);
      expect(learner.tries()).toEqual(['passed 100']);
      expect(learner.inLms()).toContain('passed 100');
      expect(learner.facts()).toContain('passed');
    },
  );

  it.each(troubles)(
    'leaves a new pass its turn after a score below the mastery score and a %s',
    async (step) => {
      learner = startLearner({ moveOn: 'Passed', masteryScore: 0.8 });
      await learner.open();
      await learner.answer(3);
      await repeatWithoutAnswer(step);

      await learner.answer(2, 20_000);
      await learner.answer(4, 20_000);
      expect(learner.tries()).toEqual(['passed 100']);
      expect(learner.inLms()).toEqual(['passed 100']);
    },
  );

  it.each(rulesWithPass)(
    'makes no further attempt after the end of the visit, with the rule %s',
    async (moveOn) => {
      await earnRefusedPass({ moveOn });
      learner.plan('passed', ['refuse']);
      await learner.answer(4, 200);
      learner.tries();
      await sendTerminatedVerb();
      await learner.pass(minuteMs);
      expect(learner.tries()).toEqual(['terminated']);
    },
  );

  it('is not sent when the learner leaves before the percentage has an answer', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    const answerProgress = learner.holdProgress();
    await learner.answer(4, 200);
    await sendTerminatedVerb();
    answerProgress();
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['terminated']);
  });

  it('is sent at the next start when the visit ended before it arrived', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.plan('passed', ['refuse']);
    await learner.answer(4, 200);
    await sendTerminatedVerb();
    await learner.pass(minuteMs);
    learner.tries();

    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });
});

describe('a new pass that waits for another attempt', () => {
  it('is not sent again when the question at the start finds it', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.plan('passed', ['lose']);
    learner.answerQuestions(() => json(200, empty));
    await learner.answer(4, 0);
    // The visit ends before another attempt.
    const confirm: Array<() => void> = [];
    learner.answerQuestions(
      (found) =>
        new Promise((resolve) => confirm.push(() => resolve(inList(found)))),
    );
    await learner.open();
    learner.tries();
    await learner.answer(2, 0);
    await learner.answer(4, 0);
    confirm.forEach((answer) => answer());
    await learner.pass(50);
    expect(learner.facts()).toContain('passed');
    learner.tries();
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual([]);
  });

  it('does not hold back the end of the grading', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.plan('passed', ['hang']);
    await learner.start();
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('is not sent after the end while an open report was waited for', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.plan('passed', ['hang', 'refuse', 'refuse', 'refuse']);
    await learner.start();
    await learner.answer(4);
    await sendTerminatedVerb();
    learner.tries();
    const sendPercentage = jest.spyOn(cmi5Instance, 'progress');
    learner.disconnect();
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual([]);
    expect(sendPercentage).not.toHaveBeenCalled();
  });
});

describe('a test launch', () => {
  it.each<MoveOn>([...rulesWithPass, 'Completed', 'NotApplicable'])(
    'finishes the unit without launch data, with the rule %s',
    async (moveOn) => {
      learner = startLearner({ isTest: true, moveOn });
      await learner.open();
      await learner.answer(4);

      const { courseAUProgress } = store.getState().au;
      expect(courseAUProgress?.progress).toMatchObject({
        auPassed: moveOn !== 'Completed',
        auCompleted: true,
        auProgress: 100,
      });
      expect(store.getState().progressNotification.toastQueue).not.toEqual([]);
      expect(learner.tries()).toEqual([]);
    },
  );
});

describe('a better score', () => {
  it.each([
    ['at once', [4]],
    ['after a lower attempt', [2, 4]],
  ])(
    'is sent when it comes %s during the last attempt to send',
    async (_name, later) => {
      learner = startLearner();
      await learner.open();
      learner.plan('passed', ['refuse', 'refuse', 'hang']);
      await learner.answer(3, 5000);
      expect(learner.tries()).toEqual(['passed 75', 'passed 75', 'passed 75']);
      for (const right of later) await learner.answer(right, 0);
      expect(learner.tries()).toEqual([]);
      learner.disconnect();
      await learner.pass(minuteMs);

      expect(learner.tries().filter((name) => name !== 'completed')).toEqual([
        'passed 100',
      ]);
      expect(learner.facts()).toContain('passed');
    },
  );

  it('is sent after a report below the mastery score that still waits', async () => {
    learner = startLearner({ masteryScore: 0.8 });
    await learner.open();
    const answerProgress = learner.holdProgress();
    await learner.answer(3, 0);
    await learner.answer(4, 0);
    expect(learner.tries()).toEqual([]);
    answerProgress();
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['completed', 'passed 100']);
  });

  it('is not announced again while the pass is below the mastery score', async () => {
    learner = startLearner({ masteryScore: 0.8 });
    await learner.open();
    await learner.answer(3);
    expect(learner.lms.log).toContain('other POST auPassed');
    learner.lms.log.length = 0;
    learner.tries();
    await learner.answer(3);
    expect(learner.lms.log).not.toContain('other POST auPassed');
    expect(learner.tries()).toEqual([]);
  });

  it.each<[string, boolean, string[]]>([
    ['keeps the pass of a quiz', false, ['passed 100']],
    ['takes back the pass of an optional code runner', true, []],
  ])(
    'followed by a lower one %s before the last refusal',
    async (_name, isRunner, expected) => {
      learner = startLearner({ moveOn: 'Passed', isRunner });
      await learner.open();
      learner.plan('passed', ['refuse', 'refuse', 'hang']);
      await learner.answer(4, 5000);
      for (const right of [0, 4, 0]) await learner.answer(right, 0);
      learner.tries();
      learner.disconnect();
      await learner.pass(minuteMs);
      expect(learner.tries()).toEqual(expected);
      await learner.answer(4);
      await learner.start();
      expect(learner.inLms()).toEqual(['passed 100']);
    },
  );

  it('that joins a failed report is not sent when the unit is no longer passed', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.plan('passed', refusals);
    const score = { raw: 100, min: 0, max: 100, scaled: 1 };
    const reports = Promise.all([
      sendUnitPassed(score, async () => ({ isPassed: true, score })),
      sendUnitPassed(score, async () => ({ isPassed: false, score })),
    ]);
    await learner.pass(minuteMs);
    expect(await reports).toEqual([false, false]);
    expect(learner.tries()).toHaveLength(3);
  });

  it('is sent after a lower pass that was refused', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.plan('passed', refusals);
    await learner.answer(3);
    learner.tries();
    await learner.answer(4);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('is not sent after a pass that the LMS confirmed', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    await learner.answer(3);
    await learner.answer(4);
    await learner.start();
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 75']);
    expect(learner.countQuestions()).toBe(0);
  });

  it('is sent at the next start when it was held back and then refused', async () => {
    learner = startLearner({ moveOn: 'Passed', masteryScore: 0.8 });
    await learner.open();
    await learner.answer(3);
    learner.dropNotes();
    await learner.start();
    learner.plan('passed', refusals);
    await learner.answer(4);
    learner.tries();
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('is sent for a record without a note that was held back', async () => {
    learner = startLearner({ moveOn: 'Passed', masteryScore: 0.8 });
    await learner.open();
    await learner.answer(3);
    learner.dropNotes();
    await learner.start();
    expect(learner.tries()).toEqual([]);
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
  });
});

describe('a pass that comes with the last slide', () => {
  it.each([
    ['is sent at the next start when it was refused', true, ['passed 100']],
    ['is not sent when reading the slide reports nothing', false, []],
  ])('%s', async (_name, makeProgress, expected) => {
    learner = startLearner({ moveOn: 'Passed' });
    learner.addText('shore');
    await learner.open();
    await learner.answer(4);
    expect(learner.tries()).toEqual([]);
    learner.plan('passed', refusals);
    await learner.read('shore', makeProgress);
    learner.plan('passed', []);
    learner.tries();
    await learner.start();
    expect(learner.tries()).toEqual(expected);
  });
});

describe('a completion', () => {
  it.each<MoveOn>(['Completed', 'CompletedAndPassed', 'NotApplicable'])(
    'is sent at the next start when it was refused, rule %s',
    async (moveOn) => {
      learner = startLearner({ moveOn });
      // A unit without a rule is reported when it opens and after the answer.
      learner.plan('completed', [...refusals, ...refusals]);
      await learner.start();
      await learner.answer(4);
      learner.plan('completed', []);
      expect(learner.inLms()).not.toContain('completed');
      learner.tries();
      learner.lms.log.length = 0;
      await learner.start();
      expect(learner.tries()).toEqual(['completed']);
      expect(learner.lms.log).not.toContain('other POST auCompleted');
      await learner.start();
      expect(learner.tries()).toEqual([]);
    },
  );

  it('is sent again when it stood in for a pass below the mastery score', async () => {
    learner = startLearner({ masteryScore: 0.8 });
    await learner.open();
    learner.plan('completed', refusals);
    await learner.answer(3);
    learner.tries();
    await learner.start();
    expect(learner.tries()).toEqual(['completed']);
  });
});

describe('a completion that was refused', () => {
  it('is sent with the next attempt, also when that one fails', async () => {
    learner = startLearner({ moveOn: 'CompletedAndPassed', isRunner: true });
    await learner.open();
    learner.plan('completed', refusals);
    learner.plan('passed', refusals);
    await learner.answer(4);
    learner.tries();
    await learner.answer(0);
    expect(learner.tries()).toEqual(['completed']);
    await learner.start();
    expect(learner.tries()).toEqual([]);
  });

  it('is not sent while a new version of the lesson is not finished', async () => {
    learner = startLearner({ moveOn: 'Completed' });
    await learner.open();
    learner.plan('completed', refusals);
    await learner.answer(4);
    learner.tries();
    learner.publish('lake', 'river');
    await learner.start();
    expect(learner.tries()).toEqual([]);
  });

  it('is not needed after a pass that the LMS confirmed', async () => {
    learner = startLearner({ masteryScore: 0.8 });
    await learner.open();
    learner.plan('completed', refusals);
    await learner.answer(3);
    await learner.answer(4);
    expect(learner.inLms()).toEqual(['passed 100']);
    learner.tries();
    await learner.start();
    expect(learner.tries()).toEqual([]);
  });

  it('stands in for a pass that is refused at the next start too', async () => {
    learner = startLearner();
    await learner.open();
    learner.plan('passed', [...refusals, ...refusals]);
    learner.plan('completed', refusals);
    await learner.answer(4);
    learner.tries();
    await learner.start();
    expect(learner.tries()).toEqual([
      'passed 100',
      'passed 100',
      'passed 100',
      'completed',
    ]);
  });

  it('is sent without a pass that a lower attempt took back', async () => {
    learner = startLearner({ moveOn: 'CompletedAndPassed', isRunner: true });
    await learner.open();
    learner.plan('completed', refusals);
    learner.plan('passed', refusals);
    await learner.answer(4);
    learner.tries();
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    await learner.answer(0);
    expect(learner.tries()).toEqual(['completed']);
  });
});

describe('a window that closes', () => {
  it('leaves a pass without an answer to the next start', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.plan('passed', ['hang']);
    await learner.answer(4, 0);
    expect(learner.tries()).toEqual(['passed 100']);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('leaves a pass that was not sent yet to the next start', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.holdProgress();
    await learner.answer(4, 0);
    expect(learner.tries()).toEqual([]);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('leaves the pass to the next start while the LMS is asked', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    learner.answerQuestions(inList);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });
});

describe('the question at the start', () => {
  it.each<[string, Question]>([
    ['refuses it', () => json(403, '')],
    ['fails', () => json(503, '')],
    ['sends an empty list', () => json(200, empty)],
    ['sends a page', () => page],
    ['sends nothing', () => respond(204, '')],
    ['sends an odd list', () => json(200, { statements: [null, 1, {}] })],
    ['knows no such statement', () => json(404, '')],
    ['never answers', () => learner.hang()],
  ])('counts as not found when the LMS %s', async (_name, answer) => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.answerQuestions(answer);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
    expect(learner.facts()).toContain('passed');
  });

  it.each([
    ['in a list', inList],
    ['alone', alone],
  ])('stores a pass that the LMS shows %s', async (_name, answer) => {
    learner = startLearner({ moveOn: 'Passed' });
    learner.answerQuestions(() => json(403, ''));
    await learner.open();
    learner.plan('passed', ['lose']);
    await learner.answer(4);
    // The LMS answers the same id with 400, which alone proves nothing.
    expect(learner.tries()).toEqual(['passed 100', 'passed 100', 'passed 100']);
    expect(learner.facts()).toEqual([]);

    learner.answerQuestions(answer);
    await learner.start();
    expect(learner.tries()).toEqual([]);
    expect(learner.facts()).toEqual(['passed', 'score']);
    expect(learner.inLms()).toEqual(['passed 100']);
  });

  it('does not take a statement with another id for the pass', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.answerQuestions(() =>
      json(200, {
        id: nextRegistration,
        verb: { id: 'http://adlnet.gov/expapi/verbs/passed' },
      }),
    );
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('does not take a statement with another verb for the pass', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.answerQuestions((found) =>
      json(200, { ...found, verb: { id: 'https://example.com/passed' } }),
    );
    learner.plan('passed', ['lose']);
    await learner.start();
    expect(learner.inLms()).toEqual(['passed 100']);
    expect(learner.facts()).toEqual([]);

    learner.tries();
    await learner.start();
    // The note stays, so every start tries again with the same id.
    expect(learner.tries()).toEqual(['passed 100', 'passed 100', 'passed 100']);
    expect(learner.inLms()).toEqual(['passed 100']);
  });

  it('holds back no opening, save, new pass or end', async () => {
    await earnRefusedPass();
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    const saves = learner.lms.countSaves();
    await learner.answer(4, 0);
    expect(learner.tries()).toEqual(['passed 100']);
    expect(learner.lms.countSaves()).toBeGreaterThan(saves);
    await sendTerminatedVerb();
    expect(learner.tries()).toEqual(['terminated']);
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual([]);
  });

  it('sends nothing after the end of the visit', async () => {
    await earnRefusedPass();
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    await sendTerminatedVerb();
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['terminated']);

    learner.answerQuestions(inList);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('does not hold back the pass when the end was refused', async () => {
    await earnRefusedPass();
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    learner.lms.answerAll('terminated', 503);
    await sendTerminatedVerb().catch(() => undefined);
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['terminated', 'passed 100']);
  });

  it('is not asked about a pass that this visit already reports', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    const read = learner.lms.hold('read');
    const opening = learner.open();
    await learner.pass(0);
    learner.plan('passed', ['hang']);
    await learner.answer(4, 0);
    read.accept();
    await opening;
    expect(learner.tries()).toEqual(['passed 100']);
    expect(learner.countQuestions()).toBe(0);
  });

  it.each([
    ['a quiz', false],
    ['an optional code runner', true],
  ])('sends nothing after a lower attempt of %s', async (_name, isRunner) => {
    await earnRefusedPass({ moveOn: 'Passed', isRunner });
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    await learner.answer(2);
    expect(learner.tries()).toEqual([]);
    learner.answerQuestions(inList);
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('counts only for the latest opening', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    await learner.pass(3000);
    await learner.open();
    await learner.pass(3000);
    expect(learner.tries()).toEqual([]);
    await learner.pass(3000);
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('comes before a better score that waited in the last opening', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.plan('passed', ['refuse', 'refuse', 'hang']);
    await learner.answer(3, 5000);
    await learner.answer(4, 0);
    learner.tries();
    learner.answerQuestions(() => new Promise(() => undefined));
    await learner.open();
    learner.disconnect();
    await learner.pass(1000);
    expect(learner.tries()).toEqual([]);
    await learner.pass(minuteMs);
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('is not asked before the first attempt of a visit', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.start();
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
    expect(learner.countQuestions()).toBe(0);
  });
});

describe('two results that the rule needs together', () => {
  it.each<[Verb, string]>([
    ['completed', 'passed 100'],
    ['passed', 'completed'],
  ])('do not wait for the question about %s', async (stalled, sent) => {
    learner = startLearner({ moveOn: 'CompletedAndPassed' });
    await learner.open();
    learner.plan('completed', refusals);
    learner.plan('passed', refusals);
    await learner.answer(4);
    learner.tries();
    let questions = 0;
    // The question about completed is the first one.
    const stalledQuestion = stalled === 'completed' ? 1 : 2;
    learner.answerQuestions(() =>
      ++questions === stalledQuestion ? learner.hang() : json(200, empty),
    );

    await learner.open();
    await learner.pass(100);
    expect(learner.tries()).toEqual([sent]);
    await learner.pass(minuteMs);
    expect(learner.inLms().sort()).toEqual(['completed', 'passed 100']);
  });
});

describe('the question before another attempt', () => {
  it.each([
    [400, 'has', true],
    [409, 'has', true],
    [400, 'does not show', false],
    [409, 'does not show', false],
  ])(
    'decides about the answer %s for a result that the LMS %s',
    async (status, _name, isShown) => {
      learner = startLearner({ moveOn: 'Passed' });
      await learner.open();
      learner.answerRepeatedIds(status);
      learner.plan('passed', ['lose']);
      let questions = 0;
      learner.answerQuestions((found) =>
        isShown && ++questions > 1 ? inList(found) : json(200, empty),
      );
      await learner.answer(4);
      expect(learner.tries()).toHaveLength(isShown ? 2 : 3);
      expect(learner.facts()).toEqual(isShown ? ['passed', 'score'] : []);
      expect(learner.note()).toEqual(expect.any(String));
    },
  );

  it.each([['high'], [7], [null]])(
    'takes the pass but not a score that says %p',
    async (scaled) => {
      learner = startLearner({ moveOn: 'Passed' });
      await learner.open();
      learner.plan('passed', ['lose']);
      learner.answerQuestions((found) =>
        json(200, { ...found, result: { score: { scaled } } }),
      );
      await learner.answer(4);
      expect(learner.tries()).toEqual(['passed 100']);
      expect(learner.facts()).toEqual(['passed']);
    },
  );

  it('does not hold back the attempt', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    learner.answerQuestions(() => learner.hang());
    await learner.open();
    learner.plan('passed', ['refuse', 'refuse']);
    await learner.answer(4, 1000);
    expect(learner.tries()).toEqual(['passed 100', 'passed 100']);
    await learner.pass(3000);
    expect(learner.tries()).toEqual(['passed 100']);
  });
});

describe('a second window of the lesson', () => {
  it('that knows no note leaves the pass to the next one after a lower attempt', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    const restoreNotes = learner.keepNotes();
    await learner.answer(0);
    restoreNotes();
    await learner.start();
    expect(learner.tries()).toEqual([]);
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('that sent the pass leaves one in the LMS', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    await learner.start();
    const [pass] = learner.takeFromLms();
    learner.tries();

    await learner.end();
    await earnRefusedPass({ moveOn: 'Passed' });
    let isFirst = true;
    learner.answerQuestions((found) => {
      if (!isFirst) return inList(found);
      isFirst = false;
      // The other window sends just after this one was told that there is none.
      learner.copyToLms(pass);
      return json(404, '');
    });
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
    expect(learner.inLms()).toEqual(['passed 100']);
    expect(learner.facts()).toContain('passed');
  });
});

describe('a note about a pass', () => {
  it('sends nothing while a new version of the lesson is not passed', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.publish('lake', 'river');
    await learner.start();
    expect(learner.tries()).toEqual([]);
    expect(learner.facts()).toEqual([]);

    await learner.answer(4, minuteMs, 'river');
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('finds the pass also when a new version is not passed', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    learner.answerQuestions(() => json(403, ''));
    await learner.open();
    learner.plan('passed', ['lose']);
    await learner.answer(4);
    learner.tries();

    learner.answerQuestions(inList);
    learner.publish('lake', 'river');
    await learner.start();
    expect(learner.facts()).toContain('passed');
    await learner.answer(4, minuteMs, 'river');
    expect(learner.tries()).toEqual([]);
  });

  it('counts only for its own enrolment', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.launch({ registration: nextRegistration });
    await learner.start();
    expect(learner.tries()).toEqual([]);
    expect(learner.countQuestions()).toBe(0);

    learner.launch({ registration });
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('counts only for its own learner', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.launch({ learner: 'other' });
    await learner.start();
    expect(learner.tries()).toEqual([]);
    expect(learner.countQuestions()).toBe(0);
  });

  it.each(['Review', 'Browse'])(
    'stays when a lower attempt comes in a launch with the mode %s',
    async (mode) => {
      await earnRefusedPass({ moveOn: 'Passed' });
      const note = learner.note();
      expect(note).toEqual(expect.any(String));
      learner.launch({ mode });
      await learner.start();
      await learner.answer(2);
      expect(learner.note()).toBe(note);
    },
  );

  it.each([
    ['learner', ['passed 100']],
    ['another', []],
  ])(
    'that was taken back counts for the learner %s as %j',
    async (name, sent) => {
      await earnRefusedPass({ moveOn: 'Passed' });
      const passedRecord = learner.lms.storedProgress();
      await learner.answer(2);
      // Another window saves its passed record after the lower attempt.
      learner.lms.seedProgress(activityId, {
        ...passedRecord,
        [`owed/${registration}/passed`]: learner.note(),
      });
      learner.launch({ learner: name });
      await learner.start();
      expect(learner.tries()).toEqual([]);
      await learner.answer(4);
      expect(learner.tries()).toEqual(sent);
    },
  );

  it('counts only for a learner with the same OpenID', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    learner.launch({ openid: 'https://example.com/one' });
    await learner.open();
    learner.plan('passed', refusals);
    await learner.answer(4);
    learner.tries();
    learner.launch({ openid: 'https://example.com/two' });
    await learner.start();
    expect(learner.tries()).toEqual([]);
    learner.launch({ openid: 'https://example.com/one' });
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('waits in a launch that is not normal', async () => {
    await earnRefusedPass({ moveOn: 'Passed' });
    learner.launch({ mode: 'Browse' });
    await learner.start();
    learner.lms.log.length = 0;
    await learner.answer(4);
    expect(learner.tries()).toEqual([]);
    expect(learner.lms.log).not.toContain('other POST auPassed');
    expect(learner.countQuestions()).toBe(0);

    learner.launch({ mode: 'Normal' });
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('is not written in a launch that is not normal', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    learner.launch({ mode: 'Browse' });
    await learner.open();
    await learner.answer(4);
    learner.launch({ mode: 'Normal' });
    await learner.start();
    expect(learner.tries()).toEqual([]);
    expect(learner.countQuestions()).toBe(0);
  });

  it('is not written in the test mode', async () => {
    learner = startLearner({ isTest: true });
    await learner.open();
    await learner.answer(4);
    await learner.start();
    expect(learner.tries()).toEqual([]);
    expect(JSON.stringify(learner.lms.storedProgress() ?? {})).not.toContain(
      'owed/',
    );
  });

  it('does not hold back the pass when it cannot be saved', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.lms.answerAll('save', 503);
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('counts again for a pass that comes before the record', async () => {
    await earnRefusedPass({ moveOn: 'Passed', isRunner: true });
    await learner.answer(0);
    const read = learner.lms.hold('read');
    const opening = learner.open();
    await learner.pass(0);
    learner.plan('passed', refusals);
    await learner.answer(4, 0);
    read.accept();
    await opening;
    await learner.pass(minuteMs);
    learner.tries();
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });

  it('does not send a lower attempt of an optional code runner', async () => {
    await earnRefusedPass({ moveOn: 'Passed', isRunner: true });
    await learner.answer(0);
    await learner.start();
    expect(learner.tries()).toEqual([]);
    await learner.answer(4);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
  });
});

describe('an answer that proves nothing', () => {
  it('is not repeated in the visit but at the next start', async () => {
    learner = startLearner({ moveOn: 'Passed' });
    await learner.open();
    learner.plan('passed', ['page']);
    await learner.answer(4);
    await learner.answer(4);
    expect(learner.tries()).toEqual(['passed 100']);
    await learner.start();
    expect(learner.tries()).toEqual(['passed 100']);
    expect(learner.inLms()).toEqual(['passed 100']);
  });
});

describe('the id of a result', () => {
  it('differs only by verb, enrolment and learner', async () => {
    const readIds = async (launch: Parameters<typeof learner.launch>[0]) => {
      learner = startLearner({ moveOn: 'CompletedAndPassed' });
      learner.launch(launch);
      await learner.open();
      await learner.answer(4);
      const ids = learner.ids();
      await learner.end();
      return ids;
    };
    const first = await readIds({});
    const again = await readIds({});
    const others = [
      ...(await readIds({ registration: nextRegistration })),
      ...(await readIds({ learner: 'other' })),
    ];

    expect(again).toEqual(first);
    expect(new Set([...first, ...others]).size).toBe(6);
    learner = startLearner();
  });
});
