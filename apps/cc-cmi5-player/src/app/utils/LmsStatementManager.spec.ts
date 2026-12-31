import { logger } from '../debug';
import { cmi5Instance } from '../session/cmi5';
import { checkForDevMode } from './DevMode';
import { updateActivityStatus } from './ActivityStatusHelpers';
import {
  calculateProgressPercentage,
  getSlideChangedStatus,
  isAUCompletedCheck,
  isAUPassed,
  rememberFinishedSlide,
  saveCourseAUProgressToLRS,
  trackProgressLoad,
  updateSlideStatus,
} from './CourseAUProgressHelpers';
import { getActivityStatusKey } from './ActivityStatusKey';
import {
  calculateQuizScore,
  nextQuizAttempt,
  sendDetailedInteractionStatements,
} from './Cmi5Helpers';
import { gradeActivity } from './gradeActivity';
import {
  QuestionGrading,
  QuestionResponse,
  RC5ActivityTypeEnum,
  getActivityTypeFromDisplayName,
} from '@rapid-cmi5/cmi5-build-common';
import {
  CMI5_VERBS,
  RANGEOS_VERBS,
  XAPI_VERBS,
  handleActivityScoring,
  handleSlideEngaged,
  handleSlideViewed,
  reportResumedCompletion,
  sendActivityCompletedVerb,
  sendActivityFailedVerb,
  sendActivityPassedVerb,
  sendAuPassedVerb,
  sendClassEventVerb,
  sendInitializedVerb,
  sendRangeosAuthVerb,
  sendScenarioEventVerb,
  sendSlideCompletedVerb,
  sendSlideEventVerb,
  sendTerminatedVerb,
} from './LmsStatementManager';

jest.mock('../session/cmi5', () => ({
  cmi5Instance: {
    xapi: {
      getState: jest.fn(),
      createState: jest.fn(),
      sendStatement: jest.fn().mockResolvedValue(undefined),
    },
    getLaunchParameters: jest.fn(() => ({
      actor: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
      registration: 'registration-id',
    })),
    getLaunchData: jest.fn(() => ({
      launchMode: 'Normal',
      contextTemplate: {
        extensions: { 'https://example.com/context': true },
        contextActivities: {},
      },
    })),
    // The cmi5 library builds interaction statements from these.
    launchParameters: {
      actor: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
      registration: 'registration-id',
    },
    launchData: {
      contextTemplate: {
        extensions: { 'https://example.com/context': true },
        contextActivities: {},
      },
    },
    interactionChoice: jest.fn(),
    interactionFillIn: jest.fn(),
    sendXapiStatement: jest.fn(),
    getAuthToken: jest.fn(() => 'token'),
    progress: jest.fn().mockResolvedValue(undefined),
    pass: jest.fn(),
    complete: jest.fn(),
    fail: jest.fn(),
  },
}));

jest.mock('../debug', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('./DevMode', () => ({
  checkForDevMode: jest.fn(() => false),
}));

// Without a record in the store, another attempt keeps the score it had.
jest.mock('../redux/store', () => ({
  store: { getState: () => ({ au: { courseAUProgress: null } }) },
}));

jest.mock('../redux/auReducer', () => ({
  setAuProgress: jest.fn((payload) => ({ type: 'setAuProgress', payload })),
  setCourseAUProgress: jest.fn((payload) => ({
    type: 'setCourseAUProgress',
    payload,
  })),
}));

let mockIsStoredProgressKnown = true;
jest.mock('./CourseAUProgressHelpers', () => ({
  beginGrading: () => () => undefined,
  isProgressUnreported: () => false,
  isSlideBeingGraded: () => false,
  isStoredProgressKnown: () => mockIsStoredProgressKnown,
  markProgressReported: () => undefined,
  rememberFinishedSlide: jest.fn(),
  calculateProgressPercentage: jest.fn(),
  getSlideChangedStatus: jest.fn(),
  isAUCompletedCheck: jest.fn(),
  isAUPassed: jest.fn(),
  saveCourseAUProgressToLRS: jest.fn().mockResolvedValue(undefined),
  // Every report belongs to a new load, so that no test sees an earlier one.
  trackProgressLoad: jest.fn(() => () => false),
  updateSlideStatus: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('./ActivityStatusHelpers', () => ({
  updateActivityStatus: jest.fn(),
}));

jest.mock('./Cmi5Helpers', () => ({
  calculateQuizScore: jest.fn(),
  nextQuizAttempt: jest.fn().mockResolvedValue(1),
  sendDetailedInteractionStatements: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('./gradeActivity', () => ({
  // createSlideActivityScore is pure - keep the real shape so assertions on the
  // score handed to gradeActivity are meaningful.
  createSlideActivityScore: jest.fn((raw, min = 0, max = 100) => ({
    raw,
    min,
    max,
    scaled: raw / max,
  })),
  gradeActivity: jest.fn().mockResolvedValue({ completed: true, passed: true }),
}));

jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  getActivityTypeFromDisplayName: jest.fn(),
}));

jest.mock('@rapid-cmi5/ui', () => ({
  config: { AUTH_URL: 'https://example.com/auth' },
}));

jest.mock('uuid', () => ({ v4: () => 'statement-id' }));

const mockSendStatement = cmi5Instance.xapi?.sendStatement as jest.Mock;
const mockCheckForDevMode = checkForDevMode as jest.Mock;
const mockGradeActivity = gradeActivity as jest.Mock;
const mockCalculateQuizScore = calculateQuizScore as jest.Mock;
const mockActivityTypeFromDisplayName =
  getActivityTypeFromDisplayName as jest.Mock;

const sentStatement = () => mockSendStatement.mock.calls[0][0].statement;
const sentStatements = () =>
  mockSendStatement.mock.calls.map(([request]) => request.statement);
const sentVerbIds = () =>
  sentStatements().map((statement) => statement.verb.id);
const statementForVerb = (verbId: string) =>
  sentStatements().find((statement) => statement.verb.id === verbId);

/** Resolve every pending microtask so fire-and-forget sends settle. */
const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

type ProgressOverrides = {
  moveOn?: string;
  activityStatus?: Record<string, any>;
  slideActivitiesMeta?: Record<string, any>;
  slides?: any[];
  slideStatus?: Record<string, any>;
};

/**
 * A single-slide AU carrying one quiz activity, which is the shape every
 * handleActivityScoring test starts from.
 */
function makeCourseAUProgress(overrides: ProgressOverrides = {}): any {
  return {
    courseStructure: {
      auId: 'course',
      auTitle: 'Course',
      totalSlides: 1,
      moveOn: overrides.moveOn,
      slides: overrides.slides ?? [
        { slideIndex: 0, slideGuid: 'slide.md', slideTitle: 'Slide' },
      ],
    },
    slideActivitiesMeta: overrides.slideActivitiesMeta ?? {
      'slide.md': { 'quiz-1': { completionRequired: 'passed' } },
    },
    progress: {
      auProgress: 0,
      auCompleted: false,
      auPassed: false,
      totalProgressSteps: 1,
      slideStatus: overrides.slideStatus ?? {
        'slide.md': {
          viewed: false,
          completed: false,
          passed: false,
          failed: false,
        },
      },
      activityStatus: overrides.activityStatus ?? {},
    },
    lastUpdated: '2026-01-01T00:00:00.000Z',
    version: '1.0.0',
  };
}

/** Drive handleActivityScoring against a fixture and return what it dispatched. */
async function runActivityScoring({
  activityContent = { cmi5QuizId: 'quiz-1', passingScore: 70 },
  scoreData = {},
  activityType = 'Quiz',
  resolvedType = 'quiz',
  slideGuid = null,
  slideIndex = 0,
  progress = makeCourseAUProgress(),
}: Record<string, any> = {}) {
  mockActivityTypeFromDisplayName.mockReturnValue(resolvedType);
  const dispatch = jest.fn();

  await handleActivityScoring(
    {
      activityData: { activityContent, scoreData, activityType } as any,
      slideGuid,
      slideIndex,
    },
    dispatch,
    () =>
      ({
        au: { courseAUProgress: progress },
        navigation: { activeTab: slideIndex },
      }) as any,
  );

  return { dispatch };
}

describe('LmsStatementManager statement builders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
  });

  it('builds slide statements with the shared launch context', async () => {
    await sendSlideCompletedVerb(2, 'Results');

    expect(sentStatement()).toMatchObject({
      id: 'statement-id',
      actor: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      verb: {
        id: RANGEOS_VERBS.SLIDE_COMPLETED,
        display: { 'en-US': 'slideCompleted' },
      },
      object: {
        objectType: 'Activity',
        id: 'https://example.com/course/slide-2',
      },
      context: { registration: 'registration-id' },
      result: {
        extensions: {
          'https://rangeos/extensions/slideCompleted/slideNumber': 2,
          'https://rangeos/extensions/slideCompleted/slideName': 'Results',
        },
      },
    });
  });

  it('preserves activity scores and metadata in activity statements', async () => {
    await sendActivityPassedVerb('quiz-1', 'quiz' as any, 80, {
      attempt: 1,
    });

    expect(sentStatement()).toMatchObject({
      verb: { id: RANGEOS_VERBS.ACTIVITY_PASSED },
      object: { id: 'https://example.com/course/activity/quiz-1' },
      result: {
        score: { scaled: 0.8, raw: 80, min: 0, max: 100 },
        extensions: {
          'https://rangeos/extensions/activityPassed/type': 'quiz',
          'https://rangeos/extensions/activityPassed/metadata': { attempt: 1 },
        },
      },
    });
  });

  it('uses the classEvent verb instead of a cmi5 lifecycle verb', async () => {
    await sendClassEventVerb('class-1');

    expect(sentStatement().verb.id).toBe(RANGEOS_VERBS.CLASS_EVENT);
  });

  it('does not access launch data or send statements in dev mode', async () => {
    mockCheckForDevMode.mockReturnValue(true);

    await sendInitializedVerb();

    expect(mockSendStatement).not.toHaveBeenCalled();
    expect(cmi5Instance.getLaunchParameters).not.toHaveBeenCalled();
  });

  it('emits each slide transition statement once when viewing completes a slide', async () => {
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: true,
      isNowPassed: true,
    });
    (calculateProgressPercentage as jest.Mock).mockReturnValue(100);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(true);
    (isAUPassed as jest.Mock).mockReturnValue(true);

    const courseAUProgress = {
      courseStructure: {
        auId: 'course',
        auTitle: 'Course',
        totalSlides: 1,
        slides: [{ slideIndex: 0, slideGuid: 'slide.md', slideTitle: 'Slide' }],
      },
      slideActivitiesMeta: { 'slide.md': {} },
      progress: {
        auProgress: 0,
        auCompleted: false,
        auPassed: false,
        totalProgressSteps: 1,
        slideStatus: {
          'slide.md': {
            viewed: false,
            completed: false,
            passed: false,
            failed: false,
          },
        },
        activityStatus: {},
      },
      lastUpdated: '2026-01-01T00:00:00.000Z',
      version: '1.0.0',
    };

    await handleSlideViewed(
      {
        slideGuid: 'slide.md',
        slideName: 'Slide',
        slideNumber: 0,
        eventType: 'navigation',
        makeProgress: false,
      },
      jest.fn(),
      () => ({ au: { courseAUProgress } }) as any,
    );

    const verbIds = mockSendStatement.mock.calls.map(
      ([request]) => request.statement.verb.id,
    );
    expect(verbIds).toEqual([
      RANGEOS_VERBS.SLIDE_VIEWED,
      RANGEOS_VERBS.SLIDE_EVENT,
      RANGEOS_VERBS.SLIDE_COMPLETED,
      RANGEOS_VERBS.SLIDE_PASSING,
    ]);
  });
});

describe('score serialization on activity statements', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
  });

  it('reports a raw score of 0 rather than omitting it', async () => {
    await sendActivityFailedVerb('runner-1', 'codeRunner' as any, 0);

    expect(sentStatement().result.score).toEqual({
      scaled: 0,
      raw: 0,
      min: 0,
      max: 100,
    });
  });

  it('omits the score object entirely when no score is supplied', async () => {
    await sendActivityFailedVerb('runner-1', 'codeRunner' as any, undefined);

    expect(sentStatement().result.score).toBeUndefined();
  });

  it('scales a full score to 1', async () => {
    await sendActivityPassedVerb('quiz-1', 'quiz' as any, 100);

    expect(sentStatement().result.score).toEqual({
      scaled: 1,
      raw: 100,
      min: 0,
      max: 100,
    });
  });

  it('scales a partial score against a 0-100 range', async () => {
    await sendActivityPassedVerb('quiz-1', 'quiz' as any, 45);

    expect(sentStatement().result.score).toMatchObject({
      scaled: 0.45,
      raw: 45,
    });
  });
});

describe('verb builders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
  });

  it('targets the launch activity when no object id is given', async () => {
    await sendInitializedVerb();

    expect(sentStatement()).toMatchObject({
      verb: { id: CMI5_VERBS.INITIALIZED, display: { 'en-US': 'initialized' } },
      object: { objectType: 'Activity', id: 'https://example.com/course' },
    });
  });

  it('sends the cmi5 terminated verb', async () => {
    await sendTerminatedVerb();

    expect(sentStatement().verb.id).toBe(CMI5_VERBS.TERMINATED);
  });

  it('hashes the auth token into the rangeos auth verb id', async () => {
    await sendRangeosAuthVerb();

    const statement = sentStatement();
    expect(statement.verb.display).toEqual({
      'en-US': RANGEOS_VERBS.RANGEOS_OK,
    });
    expect(statement.verb.id).toMatch(
      /^https:\/\/example\.com\/auth\/[a-f0-9]{64}$/,
    );
    // The raw token must never reach the LRS.
    expect(statement.verb.id).not.toContain('token');
  });

  it('scopes slide verbs to a slide-specific activity id', async () => {
    await sendSlideEventVerb(3, 'audio_complete', 'Audio Slide');

    expect(sentStatement()).toMatchObject({
      object: { id: 'https://example.com/course/slide-3' },
      result: {
        extensions: {
          'https://rangeos/extensions/slideEvent/type': 'audio_complete',
          'https://rangeos/extensions/slideEvent/slideNumber': 3,
          'https://rangeos/extensions/slideEvent/slideName': 'Audio Slide',
        },
      },
    });
  });

  it('omits the slide name extension when no name is given', async () => {
    await sendSlideEventVerb(3, 'navigation');

    const extensions = sentStatement().result.extensions;
    expect(extensions).not.toHaveProperty(
      'https://rangeos/extensions/slideEvent/slideName',
    );
    expect(extensions).toHaveProperty(
      'https://rangeos/extensions/slideEvent/slideNumber',
      3,
    );
  });

  it('omits the metadata extension when no metadata is given', async () => {
    await sendActivityCompletedVerb('quiz-1', 'quiz' as any);

    expect(sentStatement().result.extensions).not.toHaveProperty(
      'https://rangeos/extensions/activityCompleted/metadata',
    );
  });

  it('scopes activity verbs to an activity-specific object id', async () => {
    await sendActivityCompletedVerb('ctf-9', 'ctf' as any, { attempts: 2 });

    expect(sentStatement().object.id).toBe(
      'https://example.com/course/activity/ctf-9',
    );
  });

  it('links a console open to the authored outcome while keeping its deployed ID', async () => {
    await sendActivityCompletedVerb('lab/?#%2F', 'scenario' as any);
    await sendScenarioEventVerb(
      'runtime-id',
      'console_open',
      { title: 'VM' },
      'lab/?#%2F',
    );
    const [outcome, event] = sentStatements();
    expect(event.object.id).toBe('https://example.com/course');
    expect(event.result.extensions).toEqual({
      'https://rangeos/extensions/activityId': 'lab/?#%2F',
      'https://rangeos/extensions/scenarioEvent/scenarioId': 'runtime-id',
      'https://rangeos/extensions/scenarioEvent/eventType': 'console_open',
      'https://rangeos/extensions/scenarioEvent/eventData': { title: 'VM' },
    });
    expect(outcome.object.id).toBe(
      `${event.object.id}/activity/lab%2F%3F%23%252F`,
    );
  });

  it('leaves scenario events on the launch activity id', async () => {
    // The scenario id travels as an extension, not in the object - asserting
    // current behavior so a future change to object scoping is deliberate.
    await sendScenarioEventVerb('scenario-1', 'started', { step: 1 });

    expect(sentStatement()).toMatchObject({
      object: { id: 'https://example.com/course' },
      result: {
        extensions: {
          'https://rangeos/extensions/scenarioEvent/scenarioId': 'scenario-1',
          'https://rangeos/extensions/scenarioEvent/eventType': 'started',
          'https://rangeos/extensions/scenarioEvent/eventData': { step: 1 },
        },
      },
    });
  });

  it('marks completion and success on a scored auPassed statement', async () => {
    await sendAuPassedVerb({ raw: 88, min: 0, max: 100, scaled: 0.88 });

    expect(sentStatement().result).toEqual({
      completion: true,
      success: true,
      score: { raw: 88, min: 0, max: 100, scaled: 0.88 },
    });
  });

  it('sends auPassed with no result when there are no scores', async () => {
    await sendAuPassedVerb(undefined);

    expect(sentStatement().result).toBeUndefined();
  });

  it('gives every statement a fresh id, actor and context', async () => {
    await sendInitializedVerb();

    expect(sentStatement()).toMatchObject({
      id: 'statement-id',
      actor: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      context: {
        registration: 'registration-id',
        extensions: { 'https://example.com/context': true },
      },
    });
    expect(sentStatement().timestamp).toEqual(expect.any(String));
  });

  it.each([
    ['sendInitializedVerb', () => sendInitializedVerb()],
    ['sendTerminatedVerb', () => sendTerminatedVerb()],
    ['sendRangeosAuthVerb', () => sendRangeosAuthVerb()],
    ['sendClassEventVerb', () => sendClassEventVerb('class-1')],
    ['sendSlideEventVerb', () => sendSlideEventVerb(1, 'navigation')],
    [
      'sendActivityPassedVerb',
      () => sendActivityPassedVerb('a', 'quiz' as any, 1),
    ],
  ])('%s sends nothing in dev mode', async (_name, send) => {
    mockCheckForDevMode.mockReturnValue(true);

    await send();

    expect(mockSendStatement).not.toHaveBeenCalled();
  });
});

describe('AU pass/complete reporting by moveOn', () => {
  const scoredActivity = {
    'quiz-1': {
      completed: true,
      passed: true,
      score: { raw: 90, min: 0, max: 100, scaled: 0.9 },
    },
  };

  /**
   * Grade one activity and report the AU, with the post-grading AU flags forced
   * to the given values. Returns which AU verbs went out.
   */
  async function reportAu({
    moveOn,
    auPassed,
    auCompleted,
    auProgress = 100,
    activityStatus = scoredActivity,
  }: Record<string, any>) {
    (calculateProgressPercentage as jest.Mock).mockReturnValue(auProgress);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(auCompleted);
    (isAUPassed as jest.Mock).mockReturnValue(auPassed);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: true,
      isNowPassed: auPassed,
    });
    mockCalculateQuizScore.mockReturnValue({ raw: 90, min: 0, max: 100 });

    await runActivityScoring({
      progress: makeCourseAUProgress({ moveOn, activityStatus }),
    });

    return sentVerbIds().filter(
      (id) =>
        id === RANGEOS_VERBS.AU_PASSED || id === RANGEOS_VERBS.AU_COMPLETED,
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
  });

  it('does not report a pass when the AU was completed but not passed', async () => {
    // Regression: this used to key off "are there any scores?" and reported a
    // pass for a learner who failed.
    const verbs = await reportAu({
      moveOn: 'CompletedOrPassed',
      auPassed: false,
      auCompleted: true,
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_COMPLETED]);
    expect(cmi5Instance.pass).not.toHaveBeenCalled();
    expect(cmi5Instance.complete).toHaveBeenCalled();
  });

  it('reports completion gained on resume only once', async () => {
    const saved = makeCourseAUProgress();
    const merged = makeCourseAUProgress();
    Object.assign(merged.progress, {
      auProgress: 100,
      auCompleted: true,
      auPassed: true,
    });
    reportResumedCompletion(saved, merged, saved);
    reportResumedCompletion(merged, merged, saved);
    reportResumedCompletion(saved, merged, merged);
    await flushPromises();

    expect(saveCourseAUProgressToLRS).toHaveBeenCalledTimes(1);
    expect(saveCourseAUProgressToLRS).toHaveBeenCalledWith(merged);
    expect(cmi5Instance.progress).toHaveBeenCalledTimes(1);
    expect(cmi5Instance.progress).toHaveBeenCalledWith(100);
    expect(cmi5Instance.pass).toHaveBeenCalledTimes(1);
  });

  it('reports a pass when the AU actually passed', async () => {
    const verbs = await reportAu({
      moveOn: 'CompletedOrPassed',
      auPassed: true,
      auCompleted: true,
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_PASSED]);
    expect(cmi5Instance.pass).toHaveBeenCalledWith({
      raw: 90,
      min: 0,
      max: 100,
      scaled: 0.9,
    });
  });

  it('treats a missing moveOn as CompletedOrPassed', async () => {
    const verbs = await reportAu({
      moveOn: undefined,
      auPassed: false,
      auCompleted: true,
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_COMPLETED]);
  });

  it('under moveOn Passed, sends nothing when the AU only completed', async () => {
    // Regression: previously sent auPassed unconditionally.
    const verbs = await reportAu({
      moveOn: 'Passed',
      auPassed: false,
      auCompleted: true,
    });

    expect(verbs).toEqual([]);
    expect(cmi5Instance.pass).not.toHaveBeenCalled();
    expect(cmi5Instance.complete).not.toHaveBeenCalled();
  });

  it('under moveOn Passed, sends the pass when the AU passed', async () => {
    const verbs = await reportAu({
      moveOn: 'Passed',
      auPassed: true,
      auCompleted: true,
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_PASSED]);
  });

  it('under moveOn Completed, never reports a pass', async () => {
    const verbs = await reportAu({
      moveOn: 'Completed',
      auPassed: false,
      auCompleted: true,
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_COMPLETED]);
    expect(cmi5Instance.pass).not.toHaveBeenCalled();
  });

  it('under moveOn NotApplicable, reports completion', async () => {
    const verbs = await reportAu({
      moveOn: 'NotApplicable',
      auPassed: true,
      auCompleted: true,
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_COMPLETED]);
  });

  it('under moveOn CompletedAndPassed, sends only completed when not passed', async () => {
    // Regression: previously sent both regardless of auPassed.
    const verbs = await reportAu({
      moveOn: 'CompletedAndPassed',
      auPassed: false,
      auCompleted: true,
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_COMPLETED]);
  });

  it('under moveOn CompletedAndPassed, sends both when both are true', async () => {
    const verbs = await reportAu({
      moveOn: 'CompletedAndPassed',
      auPassed: true,
      auCompleted: true,
    });

    expect(verbs).toEqual([
      RANGEOS_VERBS.AU_COMPLETED,
      RANGEOS_VERBS.AU_PASSED,
    ]);
  });

  it('reports progress but no AU verbs when neither flag is set', async () => {
    const verbs = await reportAu({
      moveOn: 'CompletedOrPassed',
      auPassed: false,
      auCompleted: false,
      auProgress: 50,
    });

    expect(verbs).toEqual([]);
    expect(cmi5Instance.progress).toHaveBeenCalledWith(50);
  });

  it('passes with no score when no activity carries one', async () => {
    const verbs = await reportAu({
      moveOn: 'CompletedOrPassed',
      auPassed: true,
      auCompleted: true,
      activityStatus: { 'quiz-1': { completed: true } },
    });

    expect(verbs).toEqual([RANGEOS_VERBS.AU_PASSED]);
    expect(statementForVerb(RANGEOS_VERBS.AU_PASSED).result).toBeUndefined();
    expect(cmi5Instance.pass).toHaveBeenCalledWith();
  });

  it('does not touch the LMS at all in dev mode', async () => {
    mockCheckForDevMode.mockReturnValue(true);

    await reportAu({
      moveOn: 'CompletedOrPassed',
      auPassed: true,
      auCompleted: true,
    });

    expect(cmi5Instance.progress).not.toHaveBeenCalled();
    expect(cmi5Instance.pass).not.toHaveBeenCalled();
  });

  describe('under the rules of the launch', () => {
    const score = (raw: number) => ({
      raw,
      min: 0,
      max: 100,
      scaled: raw / 100,
    });
    const withScore = (raw: number) => ({
      'quiz-1': { completed: true, passed: true, score: score(raw) },
    });
    const withoutScore = { 'quiz-1': { completed: true } };
    const unavailable = () => Promise.reject({ response: { status: 503 } });

    function launchWith(rules: Record<string, unknown>) {
      (cmi5Instance.getLaunchData as jest.Mock).mockReturnValue({
        launchMode: 'Normal',
        contextTemplate: { extensions: {}, contextActivities: {} },
        ...rules,
      });
    }

    /** The cmi5 verbs that were handed to the client, in order. */
    function sentCmi5Verbs() {
      return (['pass', 'fail', 'complete'] as const)
        .flatMap((verb) =>
          (cmi5Instance[verb] as jest.Mock).mock.invocationCallOrder.map(
            (order) => ({ verb, order }),
          ),
        )
        .sort((a, b) => a.order - b.order)
        .map(({ verb }) => verb);
    }

    const finished = {
      moveOn: 'CompletedOrPassed',
      auPassed: true,
      auCompleted: true,
    };

    beforeEach(() => {
      launchWith({});
      (trackProgressLoad as jest.Mock).mockReturnValue(() => false);
    });

    afterEach(() => {
      jest.useRealTimers();
      for (const verb of ['pass', 'fail', 'complete'] as const) {
        (cmi5Instance[verb] as jest.Mock).mockReset();
      }
    });

    it.each(['pass', 'complete'] as const)(
      'sends %s again after a failure',
      async (verb) => {
        jest.useFakeTimers();
        const send = cmi5Instance[verb] as jest.Mock;
        send.mockImplementationOnce(unavailable).mockResolvedValue(undefined);

        const report = reportAu({ ...finished, auPassed: verb === 'pass' });
        await jest.advanceTimersByTimeAsync(999);
        expect(send).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(10000);
        await report;

        expect(send).toHaveBeenCalledTimes(2);
        expect(logger.error).not.toHaveBeenCalled();
      },
    );

    it('stops after two more attempts and logs only the status', async () => {
      jest.useFakeTimers();
      (cmi5Instance.complete as jest.Mock).mockImplementation(unavailable);

      const report = reportAu({ ...finished, auPassed: false });
      await jest.advanceTimersByTimeAsync(60000);
      await report;

      expect(cmi5Instance.complete).toHaveBeenCalledTimes(3);
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(
        'Failed to send the completed statement',
        { status: 503, attempt: 3 },
        'lms',
      );
    });

    it('does not repeat a statement that the client refuses', async () => {
      (cmi5Instance.pass as jest.Mock).mockImplementation(() => {
        throw new Error('refused');
      });

      await reportAu(finished);

      expect(sentCmi5Verbs()).toEqual(['pass', 'complete']);
    });

    it('sends completed when the LMS never accepts passed', async () => {
      jest.useFakeTimers();
      (cmi5Instance.pass as jest.Mock).mockImplementation(unavailable);

      const report = reportAu(finished);
      await jest.advanceTimersByTimeAsync(60000);
      await report;

      expect(sentCmi5Verbs()).toEqual(['pass', 'pass', 'pass', 'complete']);
    });

    it('does not hold passed back while completed has no answer', async () => {
      (cmi5Instance.complete as jest.Mock).mockReturnValue(
        new Promise(() => undefined),
      );

      void reportAu({ ...finished, moveOn: 'CompletedAndPassed' });
      await flushPromises();

      expect(sentCmi5Verbs()).toEqual(['complete', 'pass']);
    });

    it.each(['Browse', 'Review', undefined])(
      'sends no cmi5 verb when the launch mode is %s',
      async (launchMode) => {
        launchWith({ launchMode });

        for (const moveOn of ['CompletedAndPassed', 'CompletedOrPassed']) {
          await reportAu({ ...finished, moveOn });
        }

        expect(sentCmi5Verbs()).toEqual([]);
        expect(logger.info).toHaveBeenCalled();
        expect(logger.error).not.toHaveBeenCalled();
        expect(sentVerbIds()).toContain(RANGEOS_VERBS.AU_PASSED);
      },
    );

    it.each([
      ['CompletedOrPassed', 80, ['pass']],
      ['CompletedOrPassed', 60, ['complete']],
      ['CompletedAndPassed', 60, ['complete']],
      ['CompletedAndPassed', 80, ['complete', 'pass']],
      ['Passed', 60, []],
      ['Completed', 60, ['complete']],
    ])(
      'under %s with a mastery score of 0.8, a score of %i sends %j',
      async (moveOn, raw, verbs) => {
        launchWith({ masteryScore: 0.8 });

        await reportAu({
          ...finished,
          moveOn,
          activityStatus: withScore(raw as number),
        });

        expect(sentCmi5Verbs()).toEqual(verbs);
        // An expected outcome is not an error, so it is only explained.
        expect(logger.error).not.toHaveBeenCalled();
        if (moveOn !== 'Completed') {
          expect((logger.info as jest.Mock).mock.calls.flat()).toEqual(
            raw === 60
              ? expect.arrayContaining([
                  'Passed is not sent because the score is below the mastery score',
                ])
              : [],
          );
        }
      },
    );

    it('still sends completed when a mastery score has no score to judge', async () => {
      launchWith({ masteryScore: 0.8 });

      const verbs = await reportAu({
        ...finished,
        activityStatus: withoutScore,
      });

      expect(sentCmi5Verbs()).toEqual(['complete']);
      expect(verbs).toEqual([RANGEOS_VERBS.AU_PASSED]);
    });

    it('sends a pass that an earlier score did not allow, and only once', async () => {
      (trackProgressLoad as jest.Mock).mockReturnValue(() => true);
      launchWith({ masteryScore: 0.8 });
      const unit = { ...finished, moveOn: 'CompletedAndPassed' };

      await reportAu({ ...unit, activityStatus: withScore(60) });
      expect(sentCmi5Verbs()).toEqual(['complete']);
      await reportAu({ ...unit, activityStatus: withScore(90) });
      await reportAu({ ...unit, activityStatus: withScore(95) });

      expect(sentCmi5Verbs()).toEqual(['complete', 'pass']);
      expect(cmi5Instance.pass).toHaveBeenCalledWith(score(90));
    });
  });
});

describe('activity score calculation by activity type', () => {
  /** Arguments handed to gradeActivity: [id, slideIndex, guid, type, score, passingScore]. */
  const gradeCall = () => {
    const [
      activityId,
      slideIndex,
      slideGuid,
      activityType,
      score,
      passingScore,
    ] = mockGradeActivity.mock.calls[0];
    return {
      activityId,
      slideIndex,
      slideGuid,
      activityType,
      score,
      passingScore,
    };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
    (calculateProgressPercentage as jest.Mock).mockReturnValue(0);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(false);
    (isAUPassed as jest.Mock).mockReturnValue(false);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: false,
      isNowPassed: false,
    });
  });

  it('scores a successful codeRunner as 100 and demands a perfect pass', async () => {
    await runActivityScoring({
      resolvedType: 'codeRunner',
      scoreData: { isSuccess: true },
    });

    expect(gradeCall().score).toMatchObject({ raw: 100, max: 100 });
    expect(gradeCall().passingScore).toBe(100);
  });

  it('scores a failed codeRunner as 0', async () => {
    await runActivityScoring({
      resolvedType: 'codeRunner',
      scoreData: { isSuccess: false },
    });

    expect(gradeCall().score).toMatchObject({ raw: 0, scaled: 0 });
  });

  it('scores a codeRunner with no score data as 0', async () => {
    await runActivityScoring({
      resolvedType: 'codeRunner',
      scoreData: undefined,
    });

    expect(gradeCall().score).toMatchObject({ raw: 0 });
  });

  it.each(['scenario', 'consoles'])(
    'announces a ready %s lab without changing its full marks',
    async (resolvedType) => {
      const { dispatch } = await runActivityScoring({
        resolvedType,
        activityType: 'Scenario',
        activityContent: { uuid: 'quiz-1', name: 'Practice' },
        scoreData: {
          completedTasks: 0,
          totalTasks: 0,
          allCompleted: true,
          autoGraderResults: [],
        },
      });

      expect(gradeCall().score).toMatchObject({ raw: 100, scaled: 1 });
      expect(dispatch).toHaveBeenCalledWith({
        type: 'progressNotification/queueProgressToast',
        payload: expect.objectContaining({ message: 'Lab ready\nPractice' }),
      });
    },
  );

  it('scores a scenario as the fraction of completed tasks', async () => {
    await runActivityScoring({
      resolvedType: 'scenario',
      scoreData: { completedTasks: 2, totalTasks: 4 },
    });

    expect(gradeCall().score).toMatchObject({ raw: 50 });
    expect(gradeCall().passingScore).toBe(100);
  });

  it('treats a scenario with no autograders but allCompleted as full marks', async () => {
    await runActivityScoring({
      resolvedType: 'scenario',
      scoreData: {
        autoGraderResults: [],
        allCompleted: true,
        completedTasks: 0,
        totalTasks: 5,
      },
    });

    expect(gradeCall().score).toMatchObject({ raw: 100 });
  });

  it('does not award full marks when autograders ran but allCompleted is set', async () => {
    await runActivityScoring({
      resolvedType: 'scenario',
      scoreData: {
        autoGraderResults: [{ passed: false }],
        allCompleted: true,
        completedTasks: 1,
        totalTasks: 4,
      },
    });

    expect(gradeCall().score).toMatchObject({ raw: 25 });
  });

  it('scores an empty scenario payload as 0', async () => {
    await runActivityScoring({ resolvedType: 'scenario', scoreData: {} });

    expect(gradeCall().score).toMatchObject({ raw: 0 });
  });

  it('keeps team progress keyed by UUID and sends the authored outcome ID', async () => {
    await runActivityScoring({
      resolvedType: 'consoles',
      activityContent: { uuid: 'quiz-1', cmi5QuizId: 'lab/?#%2F' },
      scoreData: { completedTasks: 1, totalTasks: 1 },
    });

    expect(gradeCall().activityId).toBe('quiz-1');
    expect(mockGradeActivity.mock.calls[0][8]).toBe('lab/?#%2F');
  });

  it('scores consoles exactly like a scenario', async () => {
    await runActivityScoring({
      resolvedType: 'consoles',
      scoreData: { completedTasks: 3, totalTasks: 4 },
    });

    expect(gradeCall().score).toMatchObject({ raw: 75 });
    expect(gradeCall().passingScore).toBe(100);
  });

  it('scores a scenario with no tasks as 0 rather than overflowing', async () => {
    await runActivityScoring({
      resolvedType: 'scenario',
      scoreData: { completedTasks: 3, totalTasks: 0 },
    });

    expect(gradeCall().score).toMatchObject({ raw: 0, max: 100 });
  });

  it('scores a task-less scenario as 0', async () => {
    await runActivityScoring({
      resolvedType: 'scenario',
      scoreData: { completedTasks: 0, totalTasks: 0 },
    });

    expect(gradeCall().score).toMatchObject({ raw: 0 });
  });

  it('clamps a scenario reporting more completed tasks than it has', async () => {
    await runActivityScoring({
      resolvedType: 'scenario',
      scoreData: { completedTasks: 6, totalTasks: 4 },
    });

    expect(gradeCall().score).toMatchObject({ raw: 100, scaled: 1 });
  });

  it('scores a quiz through calculateQuizScore and honors its passing score', async () => {
    mockCalculateQuizScore.mockReturnValue({ raw: 85, min: 0, max: 100 });

    await runActivityScoring({
      resolvedType: 'quiz',
      activityContent: { cmi5QuizId: 'quiz-1', passingScore: 60 },
      scoreData: { allAnswers: [] },
    });

    expect(mockCalculateQuizScore).toHaveBeenCalledWith(
      { cmi5QuizId: 'quiz-1', passingScore: 60 },
      { allAnswers: [] },
      'quiz',
    );
    expect(gradeCall().score).toMatchObject({ raw: 85 });
    expect(gradeCall().passingScore).toBe(60);
  });

  it('shares the persisted quiz attempt between outcomes and questions', async () => {
    mockGradeActivity.mockImplementationOnce(
      jest.requireActual('./gradeActivity').gradeActivity,
    );
    (nextQuizAttempt as jest.Mock).mockResolvedValueOnce(3);
    mockCalculateQuizScore.mockReturnValue({ raw: 90, min: 0, max: 100 });
    const content = { cmi5QuizId: 'quiz-1' };
    const scoreData = { allAnswers: [] };

    await runActivityScoring({
      resolvedType: 'quiz',
      activityContent: content,
      scoreData,
    });

    expect(nextQuizAttempt).toHaveBeenCalledWith('quiz-1');
    const outcome = statementForVerb(RANGEOS_VERBS.ACTIVITY_PASSED);
    expect(
      outcome.result.extensions[
        'https://rangeos/extensions/activityPassed/metadata'
      ],
    ).toMatchObject({
      attempt: 3,
      originalData: expect.objectContaining({
        activityContent: content,
        scoreData,
      }),
      calculatedScore: expect.objectContaining({ raw: 90 }),
    });
    expect(sendDetailedInteractionStatements).toHaveBeenCalledWith(
      content,
      scoreData,
      3,
      'quiz',
    );
  });

  it('dispatches immediately and sends unnumbered statements after four seconds total', async () => {
    jest.useFakeTimers();
    try {
      mockGradeActivity.mockImplementationOnce(
        jest.requireActual('./gradeActivity').gradeActivity,
      );
      jest
        .mocked(nextQuizAttempt)
        .mockImplementationOnce(
          jest.requireActual('./Cmi5Helpers').nextQuizAttempt,
        );
      const xapi = cmi5Instance.xapi!;
      (xapi.getState as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ data: { attempt: 2 } }), 3000),
          ),
      );
      (xapi.createState as jest.Mock).mockReturnValueOnce(
        new Promise(() => {
          // This promise never settles, so the state write stays pending.
        }),
      );
      mockCalculateQuizScore.mockReturnValue({ raw: 90, min: 0, max: 100 });
      const content = { cmi5QuizId: 'quiz-1' };
      const scoreData = { allAnswers: ['answer'] };
      const scoring = runActivityScoring({
        activityContent: content,
        scoreData,
      });

      expect(updateActivityStatus).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(3999);
      expect(xapi.createState).toHaveBeenCalledTimes(1);
      expect(sendDetailedInteractionStatements).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await scoring;

      const outcome = statementForVerb(RANGEOS_VERBS.ACTIVITY_PASSED);
      expect(
        outcome.result.extensions[
          'https://rangeos/extensions/activityPassed/metadata'
        ],
      ).not.toHaveProperty('attempt');
      expect(sendDetailedInteractionStatements).toHaveBeenCalledWith(
        content,
        scoreData,
        undefined,
        'quiz',
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('identifies CTF interactions without allocating a quiz attempt', async () => {
    mockGradeActivity.mockImplementationOnce(
      jest.requireActual('./gradeActivity').gradeActivity,
    );
    mockCalculateQuizScore.mockReturnValue({ raw: 0, min: 0, max: 100 });
    const content = { cmi5QuizId: 'quiz-1' };
    const scoreData = { allAnswers: ['flag'] };
    await runActivityScoring({
      resolvedType: 'ctf',
      activityContent: content,
      scoreData,
    });
    expect(nextQuizAttempt).not.toHaveBeenCalled();
    expect(sendDetailedInteractionStatements).toHaveBeenCalledWith(
      content,
      scoreData,
      undefined,
      'ctf',
    );
    expect(mockGradeActivity.mock.calls[0][6]).not.toHaveProperty('attempt');
  });

  it('falls back to a passing score of 70 when the quiz omits one', async () => {
    mockCalculateQuizScore.mockReturnValue({ raw: 85, min: 0, max: 100 });

    await runActivityScoring({
      resolvedType: 'quiz',
      activityContent: { cmi5QuizId: 'quiz-1' },
    });

    expect(gradeCall().passingScore).toBe(70);
  });

  it.each([
    { resolvedType: 'quiz', passingScore: 0, raw: 0, passed: true },
    { resolvedType: 'quiz', passingScore: 0, raw: 40, passed: true },
    { resolvedType: 'ctf', passingScore: 0, raw: 40, passed: true },
    { resolvedType: 'quiz', passingScore: undefined, raw: 69, passed: false },
    { resolvedType: 'quiz', passingScore: undefined, raw: 70, passed: true },
    { resolvedType: 'quiz', passingScore: 60, raw: 59, passed: false },
    { resolvedType: 'quiz', passingScore: 60, raw: 60, passed: true },
  ])(
    'saves and sends passed: $passed for a $resolvedType with $raw% and the passing score $passingScore',
    async ({ resolvedType, passingScore, raw, passed }) => {
      mockGradeActivity.mockImplementationOnce(
        jest.requireActual('./gradeActivity').gradeActivity,
      );
      mockCalculateQuizScore.mockReturnValue({ raw, min: 0, max: 100 });

      await runActivityScoring({
        resolvedType,
        activityContent: { cmi5QuizId: 'quiz-1', passingScore },
      });

      expect(updateActivityStatus).toHaveBeenCalledWith(
        expect.objectContaining({ activityId: 'quiz-1' }),
        passed,
      );
      const { ACTIVITY_PASSED, ACTIVITY_FAILED } = RANGEOS_VERBS;
      const results = sentStatements().filter(({ verb }) =>
        [ACTIVITY_PASSED, ACTIVITY_FAILED].includes(verb.id),
      );
      expect(results).toEqual([
        expect.objectContaining({
          verb: expect.objectContaining({
            id: passed ? ACTIVITY_PASSED : ACTIVITY_FAILED,
          }),
          result: expect.objectContaining({
            score: expect.objectContaining({ raw }),
          }),
        }),
      ]);
    },
  );

  it('routes a download activity through the quiz path, where it scores 0', async () => {
    // EDGE CASE: download has no branch of its own, so it inherits quiz
    // scoring and can never pass the default 70. Latent today - nothing
    // submits a score for downloads - but it would surface the moment one did.
    mockCalculateQuizScore.mockReturnValue({ raw: 0, min: 0, max: 100 });

    await runActivityScoring({
      resolvedType: 'download',
      activityContent: { uuid: 'download-1' },
    });

    expect(gradeCall().score).toMatchObject({ raw: 0 });
    expect(gradeCall().passingScore).toBe(70);
  });

  it('skips detailed interaction statements for codeRunner and scenario', async () => {
    await runActivityScoring({
      resolvedType: 'codeRunner',
      scoreData: { isSuccess: true },
    });
    expect(sendDetailedInteractionStatements).not.toHaveBeenCalled();

    jest.clearAllMocks();
    (getSlideChangedStatus as jest.Mock).mockReturnValue({});
    await runActivityScoring({ resolvedType: 'scenario', scoreData: {} });
    expect(sendDetailedInteractionStatements).not.toHaveBeenCalled();
  });

  it('still sends interaction statements for consoles, unlike scenario', async () => {
    // EDGE CASE: the exclusion list in sendActivityInteractions omits
    // 'consoles' even though scoring treats it identically to 'scenario'.
    // Harmless today because the helper no-ops without `questions`.
    await runActivityScoring({ resolvedType: 'consoles', scoreData: {} });

    expect(sendDetailedInteractionStatements).toHaveBeenCalled();
  });

  it('does not fail the activity when interaction statements throw', async () => {
    mockCalculateQuizScore.mockReturnValue({ raw: 85, min: 0, max: 100 });
    (sendDetailedInteractionStatements as jest.Mock).mockRejectedValueOnce(
      new Error('lrs down'),
    );

    await expect(
      runActivityScoring({ resolvedType: 'quiz' }),
    ).resolves.toBeDefined();
    expect(mockGradeActivity).toHaveBeenCalled();
  });
});

describe('statements of a scored activity at the LRS', () => {
  // These cases run the real grading, attempt and interaction code with the
  // real statement builders of the cmi5 library, so that each assertion reads
  // the statements that the LRS client receives.
  const actualHelpers = jest.requireActual('./Cmi5Helpers');
  const actualCommon = jest.requireActual('@rapid-cmi5/cmi5-build-common');
  const sdk = jest.requireActual('@xapi/cmi5').prototype;
  const mockGetState = cmi5Instance.xapi?.getState as jest.Mock;
  const mockCreateState = cmi5Instance.xapi?.createState as jest.Mock;
  const replaced: Array<{
    mock: jest.Mock;
    original: ReturnType<jest.Mock['getMockImplementation']>;
  }> = [];

  /** Gives a mock an implementation until the end of the case. */
  function use(mock: jest.Mock, implementation: (...args: never[]) => unknown) {
    replaced.push({ mock, original: mock.getMockImplementation() });
    mock.mockImplementation(implementation);
  }

  const answered = () =>
    sentStatements().filter(
      (statement) => statement.verb.id === XAPI_VERBS.ANSWERED,
    );

  function question(
    type: QuestionResponse,
    correctAnswer: string | number,
    cmi5QuestionId: string,
  ) {
    return {
      question: `${type} question`,
      type,
      cmi5QuestionId,
      typeAttributes: { correctAnswer, grading: QuestionGrading.Exact },
    };
  }

  /** Submits one activity the way the player reports a learner's answer. */
  async function submit(
    activityType: RC5ActivityTypeEnum,
    activityContent: { cmi5QuizId: string; questions?: unknown[] },
    scoreData: unknown,
    completionRequired = 'completed-and-passed',
  ) {
    mockActivityTypeFromDisplayName.mockImplementationOnce(
      actualCommon.getActivityTypeFromDisplayName,
    );
    await runActivityScoring({
      activityType,
      activityContent,
      scoreData,
      progress: makeCourseAUProgress({
        slideActivitiesMeta: {
          'slide.md': { [activityContent.cmi5QuizId]: { completionRequired } },
        },
      }),
    });
    // The completion statement is sent without waiting for its answer.
    await flushPromises();
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
    (calculateProgressPercentage as jest.Mock).mockReturnValue(0);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(false);
    (isAUPassed as jest.Mock).mockReturnValue(false);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({});
    use(mockGradeActivity, jest.requireActual('./gradeActivity').gradeActivity);
    use(mockCalculateQuizScore, actualHelpers.calculateQuizScore);
    use(nextQuizAttempt as jest.Mock, actualHelpers.nextQuizAttempt);
    use(
      sendDetailedInteractionStatements as jest.Mock,
      actualHelpers.sendDetailedInteractionStatements,
    );
    use(cmi5Instance.interactionChoice as jest.Mock, sdk.interactionChoice);
    use(cmi5Instance.interactionFillIn as jest.Mock, sdk.interactionFillIn);
    // Like the cmi5 library, the instance hands each statement to its client.
    use(cmi5Instance.sendXapiStatement as jest.Mock, (statement: unknown) =>
      mockSendStatement({ statement }),
    );
    use(mockGetState, () => Promise.reject({ response: { status: 404 } }));
    use(mockCreateState, () => Promise.resolve());
  });

  afterEach(() => {
    for (const { mock, original } of replaced.splice(0).reverse()) {
      mock.mockImplementation(original);
    }
  });

  it('encodes each SDK path segment once and uses the same quiz key in state', async () => {
    await submit(
      RC5ActivityTypeEnum.quiz,
      {
        cmi5QuizId: 'quiz/?#%2F',
        questions: [
          question(QuestionResponse.TrueFalse, 'true', 'choice/?#'),
          question(QuestionResponse.FreeResponse, 'Abc', 'text/?#'),
        ],
      },
      { allAnswers: ['true', ' abc '] },
    );

    expect(mockCreateState).toHaveBeenCalledWith(
      expect.objectContaining({
        stateId: 'rangeos.quiz.attempt/quiz%2F%3F%23%252F',
      }),
    );
    expect(answered().map((statement) => statement.object.id)).toEqual([
      'https://example.com/course/test/quiz%2F%3F%23%252F/question/choice%2F%3F%23',
      'https://example.com/course/test/quiz%2F%3F%23%252F/question/text%2F%3F%23',
    ]);
    expect(answered()[1].result).toEqual({
      response: ' abc ',
      success: true,
      extensions: { 'https://rangeos/extensions/answered/attempt': 1 },
    });
  });

  it('gives CTF flags a separate path, exact grading and no attempt', async () => {
    await submit(
      RC5ActivityTypeEnum.ctf,
      {
        cmi5QuizId: 'quiz/id',
        questions: [
          question(QuestionResponse.FreeResponse, 'Flag', 'freeResponse-id'),
        ],
      },
      { allAnswers: ['flag'] },
    );

    expect(answered()).toHaveLength(1);
    expect(answered()[0].object.id).toBe(
      'https://example.com/course/ctf/quiz%2Fid/question/freeResponse-id',
    );
    expect(answered()[0].result).toEqual({ success: false, response: 'flag' });
    expect(
      statementForVerb(RANGEOS_VERBS.ACTIVITY_FAILED).result.score.raw,
    ).toBe(0);
    expect(mockGetState).not.toHaveBeenCalled();
  });

  it('does not submit quiz interactions in development mode', async () => {
    mockCheckForDevMode.mockReturnValue(true);

    await submit(
      RC5ActivityTypeEnum.quiz,
      {
        cmi5QuizId: 'quiz-1',
        questions: [question(QuestionResponse.FreeResponse, 'answer', 'q-1')],
      },
      { allAnswers: ['answer'] },
    );

    expect(mockSendStatement).not.toHaveBeenCalled();
  });

  it('shares one attempt between quiz completion and interactions', async () => {
    use(mockGetState, () =>
      Promise.resolve({ data: { attempt: 2 }, headers: { etag: '"v2"' } }),
    );

    await submit(
      RC5ActivityTypeEnum.quiz,
      {
        cmi5QuizId: 'quiz-1',
        questions: [question(QuestionResponse.Number, 12, 'number-id')],
      },
      { allAnswers: ['12'] },
    );

    expect(mockCreateState).toHaveBeenCalledTimes(1);
    expect(mockCreateState.mock.calls[0][0].state).toEqual({ attempt: 3 });
    for (const verb of ['activityCompleted', 'activityPassed'] as const) {
      const statement = statementForVerb(`https://rangeos/verbs/${verb}`);
      expect(
        statement.result.extensions[
          `https://rangeos/extensions/${verb}/metadata`
        ],
      ).toMatchObject({ attempt: 3 });
    }
    expect(answered().map((statement) => statement.result)).toEqual([
      {
        response: '12',
        success: true,
        extensions: { 'https://rangeos/extensions/answered/attempt': 3 },
      },
    ]);
  });

  it('completes an unnumbered quiz and sends its answer without an attempt', async () => {
    use(mockGetState, () => Promise.reject({ response: { status: 503 } }));
    const content = {
      cmi5QuizId: 'quiz-1',
      questions: [question(QuestionResponse.FreeResponse, 'answer', 'q-1')],
    };
    const scoreData = { allAnswers: ['answer'] };

    await submit(RC5ActivityTypeEnum.quiz, content, scoreData);

    const completed = statementForVerb(RANGEOS_VERBS.ACTIVITY_COMPLETED);
    expect(completed.object.id).toBe(
      'https://example.com/course/activity/quiz-1',
    );
    const extensions = completed.result.extensions;
    expect(
      extensions['https://rangeos/extensions/activityCompleted/type'],
    ).toBe('quiz');
    const metadata =
      extensions['https://rangeos/extensions/activityCompleted/metadata'];
    expect(metadata).toMatchObject({
      originalData: { activityContent: content, scoreData },
      calculatedScore: { raw: 100 },
    });
    expect(metadata).not.toHaveProperty('attempt');
    expect(answered().map((statement) => statement.result)).toEqual([
      { response: 'answer', success: true },
    ]);
  });

  it('continues quiz submission if the completion statement fails', async () => {
    use(
      mockSendStatement,
      ({ statement }: { statement: { verb: { id: string } } }) =>
        statement.verb.id === RANGEOS_VERBS.ACTIVITY_COMPLETED
          ? Promise.reject({ response: { status: 503 } })
          : Promise.resolve(),
    );

    await submit(
      RC5ActivityTypeEnum.quiz,
      {
        cmi5QuizId: 'quiz-1',
        questions: [question(QuestionResponse.FreeResponse, 'answer', 'q-1')],
      },
      { allAnswers: ['answer'] },
    );

    expect(answered()).toHaveLength(1);
    expect(logger.error).toHaveBeenCalledWith(
      'Error sending activityCompleted verb',
      { status: 503 },
      'lms',
    );
  });

  it('uses the correct shared activity type for non-quiz activities', async () => {
    await submit(
      RC5ActivityTypeEnum.codeRunner,
      { cmi5QuizId: 'runner-id' },
      { isSuccess: true, message: 'ok' },
      'completed',
    );

    const completed = statementForVerb(RANGEOS_VERBS.ACTIVITY_COMPLETED);
    expect(completed.object.id).toBe(
      'https://example.com/course/activity/runner-id',
    );
    expect(
      completed.result.extensions[
        'https://rangeos/extensions/activityCompleted/type'
      ],
    ).toBe('codeRunner');
    expect(answered()).toEqual([]);
  });
});

describe('activity and slide identity resolution', () => {
  const gradedActivityId = () => mockGradeActivity.mock.calls[0][0];
  const gradedSlideGuid = () => mockGradeActivity.mock.calls[0][2];

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
    mockCalculateQuizScore.mockReturnValue({ raw: 80, min: 0, max: 100 });
    (calculateProgressPercentage as jest.Mock).mockReturnValue(0);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(false);
    (isAUPassed as jest.Mock).mockReturnValue(false);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({});
  });

  it.each([
    ['cmi5QuizId', { cmi5QuizId: 'a', uuid: 'b', name: 'c' }, 'a'],
    ['uuid', { uuid: 'b', scenarioUUID: 'c', name: 'd' }, 'b'],
    ['scenarioUUID', { scenarioUUID: 'c', name: 'd' }, 'c'],
    ['name', { name: 'd', scenarioName: 'e' }, 'd'],
    ['scenarioName', { scenarioName: 'e' }, 'e'],
  ])(
    'prefers %s when resolving the activity id',
    async (_field, content, expected) => {
      await runActivityScoring({
        activityContent: content,
        progress: makeCourseAUProgress({
          slideActivitiesMeta: { 'slide.md': { [expected]: {} } },
        }),
      });

      expect(gradedActivityId()).toBe(expected);
    },
  );

  it('falls back to "unknown" when the content carries no identifier', async () => {
    await runActivityScoring({
      activityContent: {},
      progress: makeCourseAUProgress({
        slideActivitiesMeta: { 'slide.md': { unknown: {} } },
      }),
    });

    expect(gradedActivityId()).toBe('unknown');
  });

  it('uses a supplied slide guid verbatim', async () => {
    await runActivityScoring({ slideGuid: 'explicit.md' });

    expect(gradedSlideGuid()).toBe('explicit.md');
  });

  it('finds the slide by activity id when only one slide hosts it', async () => {
    await runActivityScoring({
      slideIndex: 7,
      progress: makeCourseAUProgress({
        slideActivitiesMeta: { 'a.md': {}, 'b.md': { 'quiz-1': {} } },
      }),
    });

    expect(gradedSlideGuid()).toBe('b.md');
  });

  it('disambiguates a repeated activity by slide index', async () => {
    await runActivityScoring({
      slideIndex: 1,
      progress: makeCourseAUProgress({
        slides: [
          { slideIndex: 0, slideGuid: 'a.md' },
          { slideIndex: 1, slideGuid: 'b.md' },
        ],
        slideActivitiesMeta: {
          'a.md': { 'quiz-1': {} },
          'b.md': { 'quiz-1': {} },
        },
      }),
    });

    expect(gradedSlideGuid()).toBe('b.md');
  });

  it('falls back to the first match when the indexed slide does not host the activity', async () => {
    await runActivityScoring({
      slideIndex: 0,
      progress: makeCourseAUProgress({
        slides: [
          { slideIndex: 0, slideGuid: 'a.md' },
          { slideIndex: 1, slideGuid: 'b.md' },
        ],
        slideActivitiesMeta: {
          'b.md': { 'quiz-1': {} },
          'c.md': { 'quiz-1': {} },
        },
      }),
    });

    expect(gradedSlideGuid()).toBe('b.md');
  });

  it('synthesizes a slide guid from the index when nothing matches', async () => {
    // EDGE CASE: the activity is graded under the synthesized guid - which
    // means gradeActivity has already emitted activityCompleted/passed/failed
    // to the LRS - but the metadata check then discards the progress update,
    // so the store never learns the activity happened.
    const { dispatch } = await runActivityScoring({
      slideIndex: 4,
      progress: makeCourseAUProgress({ slides: [], slideActivitiesMeta: {} }),
    });

    expect(gradedSlideGuid()).toBe('slide-4');
    expect(mockGradeActivity).toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('handleActivityScoring failure handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
    mockCalculateQuizScore.mockReturnValue({ raw: 80, min: 0, max: 100 });
    (calculateProgressPercentage as jest.Mock).mockReturnValue(0);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(false);
    (isAUPassed as jest.Mock).mockReturnValue(false);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({});
  });

  it('logs and returns when there is no course progress at all', async () => {
    mockActivityTypeFromDisplayName.mockReturnValue('quiz');
    const dispatch = jest.fn();

    await handleActivityScoring(
      { activityData: {} as any, slideGuid: null, slideIndex: 0 },
      dispatch,
      () => ({ au: { courseAUProgress: null } }) as any,
    );

    expect(mockGradeActivity).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not reject when activityContent is missing', async () => {
    // Regression: getActivityId dereferences activityContent, and this used to
    // run outside the try block, producing an unhandled rejection at the
    // un-awaited AuManager call site.
    mockActivityTypeFromDisplayName.mockReturnValue('quiz');

    await expect(
      handleActivityScoring(
        {
          activityData: { activityContent: null, activityType: 'Quiz' } as any,
          slideGuid: null,
          slideIndex: 0,
        },
        jest.fn(),
        () => ({ au: { courseAUProgress: makeCourseAUProgress() } }) as any,
      ),
    ).resolves.toBeUndefined();
  });

  it('does not reject when slideActivitiesMeta is missing', async () => {
    // Regression: resolveSlideGuid calls Object.entries on it. gradeActivity
    // itself warns about this case, so it is known to happen in the wild.
    const progress = makeCourseAUProgress();
    delete progress.slideActivitiesMeta;
    mockActivityTypeFromDisplayName.mockReturnValue('quiz');

    await expect(
      handleActivityScoring(
        {
          activityData: {
            activityContent: { cmi5QuizId: 'quiz-1' },
            activityType: 'Quiz',
          } as any,
          slideGuid: null,
          slideIndex: 0,
        },
        jest.fn(),
        () => ({ au: { courseAUProgress: progress } }) as any,
      ),
    ).resolves.toBeUndefined();
  });

  it('does not reject when grading throws', async () => {
    mockGradeActivity.mockRejectedValueOnce(new Error('grading exploded'));

    const { dispatch } = await runActivityScoring();

    expect(dispatch).not.toHaveBeenCalled();
  });

  it('bails without dispatching when activity metadata is absent after grading', async () => {
    const { dispatch } = await runActivityScoring({
      progress: makeCourseAUProgress({
        slideActivitiesMeta: { 'slide.md': { 'other-activity': {} } },
      }),
      slideGuid: 'slide.md',
    });

    expect(mockGradeActivity).toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('dispatches progress on the happy path', async () => {
    (calculateProgressPercentage as jest.Mock).mockReturnValue(42);

    const { dispatch } = await runActivityScoring();

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'setCourseAUProgress' }),
    );
    expect(dispatch).toHaveBeenCalledWith({
      type: 'setAuProgress',
      payload: 42,
    });
  });

  it('keeps newer slide and activity credit when a quiz save returns late', async () => {
    const helpers = jest.requireActual<
      typeof import('./CourseAUProgressHelpers')
    >('./CourseAUProgressHelpers');
    const quiz = getActivityStatusKey('slide.md', 'quiz-1');
    const passed = { completed: true, passed: true, meetsCriteria: true };
    const progress = makeCourseAUProgress({
      activityStatus: { [quiz]: passed },
    });
    progress.courseStructure.slides.push({
      slideIndex: 1,
      slideGuid: 'read.md',
    });
    progress.courseStructure.totalSlides = 2;
    progress.progress.slideStatus['read.md'] = { viewed: false, passed: false };
    jest
      .mocked(getSlideChangedStatus)
      .mockImplementationOnce(helpers.getSlideChangedStatus)
      .mockImplementationOnce(helpers.getSlideChangedStatus);
    jest
      .mocked(calculateProgressPercentage)
      .mockImplementationOnce(helpers.calculateProgressPercentage);
    jest
      .mocked(isAUCompletedCheck)
      .mockImplementationOnce(helpers.isAUCompletedCheck);
    jest.mocked(isAUPassed).mockImplementationOnce(helpers.isAUPassed);
    let finishSave!: () => void;
    jest.mocked(updateSlideStatus).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishSave = resolve;
      }),
    );
    const scoring = runActivityScoring({ progress });
    await flushPromises();
    expect(updateSlideStatus).toHaveBeenCalledTimes(1);

    const reading = {
      viewed: true,
      dwellCompleted: true,
      completed: true,
      passed: true,
    };
    progress.progress.slideStatus['read.md'] = reading;
    progress.progress.activityStatus.other = passed;
    progress.progress.auProgress = 67;
    finishSave();
    const { dispatch } = await scoring;

    const saved = jest.mocked(saveCourseAUProgressToLRS).mock.calls[0][0];
    expect(saved.progress).toMatchObject({
      auProgress: 100,
      auCompleted: true,
      auPassed: true,
      slideStatus: { 'slide.md': { passed: true }, 'read.md': reading },
      activityStatus: { [quiz]: passed, other: passed },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'setCourseAUProgress',
      payload: saved,
    });
  });

  it('does not mutate the store snapshot it was handed', async () => {
    const progress = makeCourseAUProgress();
    (calculateProgressPercentage as jest.Mock).mockReturnValue(99);

    await runActivityScoring({ progress });

    expect(progress.progress.auProgress).toBe(0);
    expect(progress.lastUpdated).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('handleSlideViewed', () => {
  const baseParams = {
    slideGuid: 'slide.md',
    slideName: 'Slide',
    slideNumber: 0,
    eventType: 'navigation' as const,
  };

  const view = (params: any = {}, progress: any = makeCourseAUProgress()) => {
    const dispatch = jest.fn();
    return handleSlideViewed(
      { ...baseParams, ...params },
      dispatch,
      () => ({ au: { courseAUProgress: progress } }) as any,
    ).then(() => ({ dispatch, progress }));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
    (calculateProgressPercentage as jest.Mock).mockReturnValue(0);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(false);
    (isAUPassed as jest.Mock).mockReturnValue(false);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: false,
      isNowPassed: false,
    });
  });

  it('sends nothing when there is no course progress', async () => {
    const dispatch = jest.fn();

    await handleSlideViewed(
      baseParams,
      dispatch,
      () => ({ au: { courseAUProgress: null } }) as any,
    );

    expect(mockSendStatement).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('sends nothing when the slide guid is unknown', async () => {
    const { dispatch } = await view({ slideGuid: 'missing.md' });

    expect(mockSendStatement).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('emits the viewed pair the first time a slide is seen', async () => {
    await view();

    expect(sentVerbIds()).toEqual([
      RANGEOS_VERBS.SLIDE_VIEWED,
      RANGEOS_VERBS.SLIDE_EVENT,
    ]);
  });

  it('does not re-emit the viewed pair on a second view', async () => {
    const progress = makeCourseAUProgress({
      slideStatus: {
        'slide.md': {
          viewed: true,
          completed: false,
          passed: false,
          failed: false,
        },
      },
    });

    await view({}, progress);

    expect(sentVerbIds()).toEqual([]);
  });

  it('still reports transitions on a re-view of an already-viewed slide', async () => {
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: true,
      isNowPassed: false,
    });
    const progress = makeCourseAUProgress({
      slideStatus: {
        'slide.md': {
          viewed: true,
          completed: false,
          passed: false,
          failed: false,
        },
      },
    });

    await view({}, progress);

    expect(sentVerbIds()).toEqual([RANGEOS_VERBS.SLIDE_COMPLETED]);
  });

  it('does not repeat a transition that had already happened', async () => {
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: true,
      wasPassed: true,
      isNowCompleted: true,
      isNowPassed: true,
    });

    await view();

    expect(sentVerbIds()).toEqual([
      RANGEOS_VERBS.SLIDE_VIEWED,
      RANGEOS_VERBS.SLIDE_EVENT,
    ]);
  });

  it('carries the event type through to the slideEvent statement', async () => {
    await view({ eventType: 'video_progress_75', slideNumber: 5 });

    expect(statementForVerb(RANGEOS_VERBS.SLIDE_EVENT)).toMatchObject({
      object: { id: 'https://example.com/course/slide-5' },
      result: {
        extensions: {
          'https://rangeos/extensions/slideEvent/type': 'video_progress_75',
        },
      },
    });
  });

  it('does not mutate the store snapshot', async () => {
    (calculateProgressPercentage as jest.Mock).mockReturnValue(75);
    const progress = makeCourseAUProgress();

    await view({}, progress);

    expect(progress.progress.slideStatus['slide.md'].viewed).toBe(false);
    expect(progress.progress.auProgress).toBe(0);
    expect(progress.lastUpdated).toBe('2026-01-01T00:00:00.000Z');
  });

  it('recomputes AU status when making progress', async () => {
    (calculateProgressPercentage as jest.Mock).mockReturnValue(60);

    const { dispatch } = await view({ makeProgress: true });

    expect(dispatch).toHaveBeenCalledWith({
      type: 'setAuProgress',
      payload: 60,
    });
  });

  it('leaves AU progress untouched for a passive re-view of a completed slide', async () => {
    // makeProgress false on an already-completed slide must not recompute.
    const progress = makeCourseAUProgress({
      slideStatus: {
        'slide.md': {
          viewed: true,
          completed: true,
          passed: false,
          failed: false,
        },
      },
    });
    (calculateProgressPercentage as jest.Mock).mockReturnValue(99);

    const { dispatch } = await view({ makeProgress: false }, progress);

    expect(calculateProgressPercentage).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({
      type: 'setAuProgress',
      payload: 0,
    });
  });

  it('skips the LRS save when nothing changed and progress is off', async () => {
    const progress = makeCourseAUProgress({
      slideStatus: {
        'slide.md': {
          viewed: true,
          completed: true,
          passed: false,
          failed: false,
        },
      },
    });

    await view({ makeProgress: false }, progress);

    expect(saveCourseAUProgressToLRS).not.toHaveBeenCalled();
  });

  it('saves to the LRS when a transition occurred even with progress off', async () => {
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: true,
      isNowPassed: false,
    });
    const progress = makeCourseAUProgress({
      slideStatus: {
        'slide.md': {
          viewed: true,
          completed: true,
          passed: false,
          failed: false,
        },
      },
    });

    await view({ makeProgress: false }, progress);

    expect(saveCourseAUProgressToLRS).toHaveBeenCalled();
  });

  it('swallows helper failures rather than rejecting', async () => {
    (getSlideChangedStatus as jest.Mock).mockImplementation(() => {
      throw new Error('helper exploded');
    });

    await expect(view()).resolves.toBeDefined();
  });

  it('reports AU progress to the LMS once the AU flags change', async () => {
    (calculateProgressPercentage as jest.Mock).mockReturnValue(100);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(true);
    (isAUPassed as jest.Mock).mockReturnValue(true);

    await view({ makeProgress: true });
    await flushPromises();

    expect(cmi5Instance.progress).toHaveBeenCalledWith(100);
  });

  it('does not report AU progress when nothing about the AU changed', async () => {
    await view({ makeProgress: true });
    await flushPromises();

    expect(cmi5Instance.progress).not.toHaveBeenCalled();
  });
});

describe('average score aggregation', () => {
  const passAu = async (activityStatus: Record<string, any>) => {
    (calculateProgressPercentage as jest.Mock).mockReturnValue(100);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(true);
    (isAUPassed as jest.Mock).mockReturnValue(true);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({});
    mockCalculateQuizScore.mockReturnValue({ raw: 90, min: 0, max: 100 });

    await runActivityScoring({
      progress: makeCourseAUProgress({ moveOn: 'Passed', activityStatus }),
    });

    return statementForVerb(RANGEOS_VERBS.AU_PASSED)?.result?.score;
  };

  const scored = (raw: number) => ({
    completed: true,
    passed: true,
    score: { raw, min: 0, max: 100, scaled: raw / 100 },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
  });

  it('reports a single score unchanged', async () => {
    expect(await passAu({ a: scored(80) })).toEqual({
      raw: 80,
      min: 0,
      max: 100,
      scaled: 0.8,
    });
  });

  it('averages several scores', async () => {
    expect(await passAu({ a: scored(80), b: scored(100) })).toMatchObject({
      raw: 90,
      scaled: 0.9,
    });
  });

  it('rounds the averaged raw score to a whole number', async () => {
    expect(
      (await passAu({ a: scored(80), b: scored(90), c: scored(95) })).raw,
    ).toBe(88);
  });

  it('excludes completed activities that carry no score', async () => {
    expect(
      await passAu({ a: scored(60), b: { completed: true, passed: false } }),
    ).toMatchObject({ raw: 60 });
  });

  it('excludes activities that were scored but never completed', async () => {
    expect(
      await passAu({
        a: scored(60),
        b: {
          completed: false,
          score: { raw: 100, min: 0, max: 100, scaled: 1 },
        },
      }),
    ).toMatchObject({ raw: 60 });
  });

  it('includes failed activities in the average', async () => {
    // The AU-level score is a course average, so a failed-but-scored activity
    // drags it down rather than being skipped.
    expect(
      await passAu({
        a: scored(100),
        b: {
          completed: true,
          passed: false,
          score: { raw: 0, min: 0, max: 100, scaled: 0 },
        },
      }),
    ).toMatchObject({ raw: 50 });
  });

  it('keeps scaled consistent with raw and max across mixed score ranges', async () => {
    // Regression: scaled used to be averaged independently of raw, so with
    // differing maxes the emitted ResultScore contradicted itself (0.7 here,
    // against a raw/max of 58/75).
    const score = await passAu({
      a: { completed: true, score: { raw: 25, min: 0, max: 50, scaled: 0.5 } },
      b: { completed: true, score: { raw: 90, min: 0, max: 100, scaled: 0.9 } },
    });

    expect(score.raw).toBe(58);
    expect(score.max).toBe(75);
    expect(score.scaled).toBeCloseTo(58 / 75, 10);
  });

  it('derives scaled from raw for a uniform 0-100 range', async () => {
    const score = await passAu({ a: scored(80), b: scored(85), c: scored(90) });

    expect(score.raw).toBe(85);
    expect(score.scaled).toBe(0.85);
  });
});

describe('statement transport failures', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
  });

  it('rejects when the xapi client is unavailable', async () => {
    const xapi = cmi5Instance.xapi;
    (cmi5Instance as any).xapi = null;

    await expect(sendInitializedVerb()).rejects.toThrow('XAPI is null');

    (cmi5Instance as any).xapi = xapi;
  });

  it('rethrows when the LRS rejects a statement', async () => {
    const failure = {
      response: { status: 418 },
      config: { headers: { Authorization: 'dummy' } },
    };
    mockSendStatement.mockRejectedValueOnce(failure);

    await expect(sendInitializedVerb()).rejects.toBe(failure);
    expect(logger.error).toHaveBeenCalledWith(
      'Error sending LRS statement',
      { status: 418 },
      'lms',
    );
  });
});

describe('handleSlideEngaged', () => {
  const engage = (
    eventType: 'scroll_complete' | 'dwell_complete',
    status: any,
    activeTab = 2,
  ) => {
    const progress = makeCourseAUProgress({
      slideStatus: { 'slide.md': status },
    });
    const dispatch = jest.fn();
    return handleSlideEngaged(
      { slideGuid: 'slide.md', slideName: 'Slide', slideNumber: 2, eventType },
      dispatch,
      () =>
        ({
          au: { courseAUProgress: progress },
          navigation: { activeTab },
        }) as any,
    ).then(() => ({ dispatch }));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckForDevMode.mockReturnValue(false);
    (calculateProgressPercentage as jest.Mock).mockReturnValue(0);
    (isAUCompletedCheck as jest.Mock).mockReturnValue(false);
    (isAUPassed as jest.Mock).mockReturnValue(false);
    (getSlideChangedStatus as jest.Mock).mockReturnValue({
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: true,
      isNowPassed: true,
    });
  });

  it.each([
    ['scroll_complete', 'scrolledToBottom'],
    ['dwell_complete', 'dwellCompleted'],
  ] as const)(
    'records %s and reports the slide transition',
    async (eventType, flag) => {
      const { dispatch } = await engage(eventType, {
        viewed: true,
        completed: false,
        passed: false,
        failed: false,
      });

      expect(statementForVerb(RANGEOS_VERBS.SLIDE_EVENT)).toMatchObject({
        result: {
          extensions: {
            'https://rangeos/extensions/slideEvent/type': eventType,
          },
        },
      });
      expect(sentVerbIds()).toEqual([
        RANGEOS_VERBS.SLIDE_EVENT,
        RANGEOS_VERBS.SLIDE_COMPLETED,
        RANGEOS_VERBS.SLIDE_PASSING,
      ]);
      const saved = (saveCourseAUProgressToLRS as jest.Mock).mock.calls[0][0];
      expect(saved.progress.slideStatus['slide.md'][flag]).toBe(true);
      expect(dispatch).toHaveBeenCalled();
    },
  );

  it.each([
    [
      'together with the first engagement',
      false,
      ['navigation', 'dwell_complete'],
    ],
    ['alone when the engagement is already recorded', true, ['navigation']],
  ])(
    'records the missing view of the open slide %s',
    async (_name, dwellCompleted, events) => {
      await engage('dwell_complete', {
        viewed: false,
        dwellCompleted,
        completed: false,
        passed: false,
        failed: false,
      });

      expect(sentVerbIds()).toEqual([
        RANGEOS_VERBS.SLIDE_VIEWED,
        ...events.map(() => RANGEOS_VERBS.SLIDE_EVENT),
        RANGEOS_VERBS.SLIDE_COMPLETED,
        RANGEOS_VERBS.SLIDE_PASSING,
      ]);
      const saves = (saveCourseAUProgressToLRS as jest.Mock).mock.calls;
      expect(saves).toHaveLength(1);
      expect(saves[0][0].progress.slideStatus['slide.md']).toMatchObject({
        viewed: true,
        dwellCompleted: true,
      });
    },
  );

  it('only remembers the slide while the stored record is unknown', async () => {
    mockIsStoredProgressKnown = false;
    await engage('dwell_complete', { viewed: false, passed: false });
    mockIsStoredProgressKnown = true;

    expect(rememberFinishedSlide).toHaveBeenCalledWith('slide.md');
    expect(sentVerbIds()).not.toContain(RANGEOS_VERBS.SLIDE_VIEWED);
    const saved = (saveCourseAUProgressToLRS as jest.Mock).mock.calls[0][0];
    expect(saved.progress.slideStatus['slide.md']).toMatchObject({
      viewed: false,
      dwellCompleted: true,
    });
  });

  it('records no view for a slide that is not open', async () => {
    await engage('dwell_complete', { viewed: false, passed: false }, 1);

    expect(sentVerbIds()).not.toContain(RANGEOS_VERBS.SLIDE_VIEWED);
    const saved = (saveCourseAUProgressToLRS as jest.Mock).mock.calls[0][0];
    expect(saved.progress.slideStatus['slide.md']).toMatchObject({
      viewed: false,
      dwellCompleted: true,
    });
  });

  it('does nothing when the slide was already engaged that way', async () => {
    const { dispatch } = await engage('scroll_complete', {
      viewed: true,
      scrolledToBottom: true,
      completed: true,
      passed: true,
      failed: false,
    });

    expect(mockSendStatement).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
