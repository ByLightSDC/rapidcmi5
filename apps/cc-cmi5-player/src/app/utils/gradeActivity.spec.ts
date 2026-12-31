import {
  evaluateAttempt,
  SlideActivityType,
  calculateScorePercentage,
  doesScorePass,
} from '@rapid-cmi5/cmi5-build-common';
import { logger } from '../debug';
import { updateActivityStatus } from './ActivityStatusHelpers';
import { nextQuizAttempt } from './Cmi5Helpers';
import { createSlideActivityScore, gradeActivity } from './gradeActivity';
import {
  sendActivityCompletedVerb,
  sendActivityFailedVerb,
  sendActivityPassedVerb,
} from './LmsStatementManager';

jest.mock('./ActivityStatusHelpers', () => ({
  updateActivityStatus: jest.fn(),
}));

jest.mock('./Cmi5Helpers', () => ({ nextQuizAttempt: jest.fn() }));

jest.mock('./LmsStatementManager', () => ({
  sendActivityCompletedVerb: jest.fn(),
  sendActivityPassedVerb: jest.fn(),
  sendActivityFailedVerb: jest.fn(),
}));

jest.mock('../debug', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const mockUpdateActivityStatus = updateActivityStatus as jest.Mock;
const mockSendCompleted = sendActivityCompletedVerb as jest.Mock;
const mockSendPassed = sendActivityPassedVerb as jest.Mock;
const mockSendFailed = sendActivityFailedVerb as jest.Mock;
const mockLogger = logger as jest.Mocked<typeof logger>;

const score = createSlideActivityScore(80);

function progress(
  completionRequired?: string,
  ksats: Array<Record<string, unknown>> = [],
) {
  return {
    slideActivitiesMeta: {
      'slide-1': {
        'activity-1': {
          type: SlideActivityType.QUIZ,
          completionRequired,
          ksats,
        },
      },
    },
  } as Parameters<typeof gradeActivity>[7];
}

async function grade(
  activityType = SlideActivityType.QUIZ,
  completionRequired?: string,
  activityScore = score,
  passingScore: number | undefined = 70,
  metadata?: Record<string, unknown>,
) {
  return gradeActivity(
    'activity-1',
    2,
    'slide-1',
    activityType,
    activityScore,
    passingScore,
    metadata,
    progress(completionRequired),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdateActivityStatus.mockResolvedValue(undefined);
  mockSendCompleted.mockResolvedValue(undefined);
  mockSendPassed.mockResolvedValue(undefined);
  mockSendFailed.mockResolvedValue(undefined);
});

describe('score helpers', () => {
  it('creates a normalized activity score', () => {
    expect(createSlideActivityScore(45, 0, 60)).toEqual({
      raw: 45,
      min: 0,
      max: 60,
      scaled: 0.75,
    });
  });

  it('calculates score percentages', () => {
    expect(calculateScorePercentage({ raw: 18, min: 0, max: 24 })).toBe(75);
  });

  it('treats the passing threshold as inclusive', () => {
    const thresholdScore = { raw: 42, min: 0, max: 60 };

    expect(doesScorePass(thresholdScore, 70)).toBe(true);
    expect(doesScorePass(thresholdScore, 71)).toBe(false);
  });
});

describe('gradeActivity', () => {
  it.each([80, 20])(
    'numbers quiz outcomes after dispatching the grade with score %s',
    async (raw) => {
      const counter = jest.mocked(nextQuizAttempt);
      counter.mockResolvedValueOnce(3);
      const metadata = {
        originalData: { allAnswers: [] },
        calculatedScore: { raw },
      };
      const result = await grade(
        SlideActivityType.QUIZ,
        'completed-and-passed',
        createSlideActivityScore(raw),
        70,
        metadata,
      );
      expect(mockUpdateActivityStatus.mock.invocationCallOrder[0]).toBeLessThan(
        counter.mock.invocationCallOrder[0],
      );
      expect(result.attempt).toBe(3);
      expect(mockSendCompleted).toHaveBeenCalledWith('activity-1', 'quiz', {
        ...metadata,
        attempt: 3,
      });
      expect(raw >= 70 ? mockSendPassed : mockSendFailed).toHaveBeenCalledWith(
        'activity-1',
        'quiz',
        raw,
        { ...metadata, attempt: 3 },
      );
    },
  );

  it('persists the calculated pass result before sending statements', async () => {
    const result = await grade();

    expect(result).toEqual({ completed: true, passed: true, score });
    expect(mockUpdateActivityStatus).toHaveBeenCalledWith(
      {
        activityId: 'activity-1',
        slideIndex: 2,
        slideGuid: 'slide-1',
        type: SlideActivityType.QUIZ,
        score,
        metadata: undefined,
        meetsCriteria: true,
      },
      true,
    );
    expect(mockUpdateActivityStatus.mock.invocationCallOrder[0]).toBeLessThan(
      mockSendCompleted.mock.invocationCallOrder[0],
    );
  });

  it('requires a perfect score when no passing score is supplied', async () => {
    const result = await gradeActivity(
      'activity-1',
      2,
      'slide-1',
      SlideActivityType.CODE_RUNNER,
      score,
      undefined,
      undefined,
      progress(),
    );

    expect(result.passed).toBe(false);
    expect(mockSendFailed).toHaveBeenCalledWith(
      'activity-1',
      SlideActivityType.CODE_RUNNER,
      80,
      {},
    );
  });

  it('credits a completed Code Runner submission while reporting its failed score', async () => {
    const result = await grade(
      SlideActivityType.CODE_RUNNER,
      'completed',
      createSlideActivityScore(0),
    );
    expect(result.passed).toBe(false);
    expect(mockUpdateActivityStatus).toHaveBeenCalledWith(
      expect.objectContaining({ meetsCriteria: true }),
      false,
    );
    expect(mockSendCompleted).toHaveBeenCalledTimes(1);
    expect(mockSendFailed).toHaveBeenCalledTimes(1);
  });

  it('marks an unscored activity as failed', async () => {
    const result = await gradeActivity(
      'activity-1',
      2,
      'slide-1',
      SlideActivityType.AUTOGRADER,
      undefined,
      70,
      undefined,
      progress(),
    );

    expect(result.passed).toBe(false);
    expect(mockSendFailed).toHaveBeenCalledWith(
      'activity-1',
      SlideActivityType.AUTOGRADER,
      undefined,
      {},
    );
  });

  it.each(['attempted', 'completed', 'not-applicable'])(
    'treats %s quizzes as complete without grading statements',
    async (completionRequired) => {
      const result = await grade(
        SlideActivityType.QUIZ,
        completionRequired,
        createSlideActivityScore(0),
        70,
        { attempt: 2 },
      );

      expect(result.passed).toBe(false);
      expect(mockUpdateActivityStatus).toHaveBeenCalledWith(
        expect.objectContaining({ meetsCriteria: true }),
        false,
      );
      expect(mockSendCompleted).toHaveBeenCalledTimes(1);
      expect(mockSendCompleted).toHaveBeenCalledWith('activity-1', 'quiz', {
        attempt: 2,
      });
      expect(mockSendPassed).not.toHaveBeenCalled();
      expect(mockSendFailed).not.toHaveBeenCalled();
    },
  );

  it('uses only the passed statement for a pass-required quiz that passes', async () => {
    await grade(SlideActivityType.QUIZ, 'passed');

    expect(mockSendCompleted).not.toHaveBeenCalled();
    expect(mockSendPassed).toHaveBeenCalledWith(
      'activity-1',
      SlideActivityType.QUIZ,
      80,
      {},
    );
    expect(mockSendFailed).not.toHaveBeenCalled();
  });

  it('uses only the failed statement for a pass-required quiz that fails', async () => {
    await grade(SlideActivityType.QUIZ, 'passed', createSlideActivityScore(40));

    expect(mockSendCompleted).not.toHaveBeenCalled();
    expect(mockSendPassed).not.toHaveBeenCalled();
    expect(mockSendFailed).toHaveBeenCalledTimes(1);
    expect(mockUpdateActivityStatus).toHaveBeenCalledWith(
      expect.objectContaining({ meetsCriteria: false }),
      false,
    );
  });

  it('sends completion and grading statements when both are required', async () => {
    await grade(SlideActivityType.CTF, 'completed-and-passed');

    expect(mockSendCompleted).toHaveBeenCalledTimes(1);
    expect(mockSendPassed).toHaveBeenCalledTimes(1);
  });

  it('adds KSAT skills to statement metadata without changing status metadata', async () => {
    const ksats = [{ element_identifier: 'task-1', title: 'Task one' }];
    const metadata = { source: 'test' };

    await gradeActivity(
      'activity-1',
      2,
      'slide-1',
      SlideActivityType.QUIZ,
      score,
      70,
      metadata,
      progress('completed-and-passed', ksats),
    );

    expect(mockUpdateActivityStatus).toHaveBeenCalledWith(
      expect.objectContaining({ metadata }),
      true,
    );
    expect(mockSendCompleted).toHaveBeenCalledWith(
      'activity-1',
      SlideActivityType.QUIZ,
      { source: 'test', skills: ksats },
    );
    expect(mockSendPassed).toHaveBeenCalledWith(
      'activity-1',
      SlideActivityType.QUIZ,
      80,
      { source: 'test', skills: ksats },
    );
    expect(metadata).toEqual({ source: 'test' });
  });

  it('uses the team outcome ID for both verbs while retaining the progress ID', async () => {
    await gradeActivity(
      'activity-1',
      2,
      'slide-1',
      SlideActivityType.CONSOLES,
      score,
      70,
      {},
      progress(),
      'lab/?#%2F',
    );

    expect(mockUpdateActivityStatus.mock.calls[0][0].activityId).toBe(
      'activity-1',
    );
    expect(mockSendCompleted.mock.calls[0][0]).toBe('lab/?#%2F');
    expect(mockSendPassed.mock.calls[0][0]).toBe('lab/?#%2F');
  });

  it('warns and applies the default policy when course progress is absent', async () => {
    await gradeActivity(
      'activity-1',
      2,
      'slide-1',
      SlideActivityType.QUIZ,
      score,
      70,
    );

    expect(mockLogger.warn).toHaveBeenCalled();
    expect(mockSendCompleted).toHaveBeenCalledTimes(1);
    expect(mockSendPassed).toHaveBeenCalledTimes(1);
  });

  it.each([
    { raw: 80, passed: true, status: 503 },
    { raw: 20, passed: false, status: undefined },
  ])(
    'keeps the grade when the grading statement rejects for score $raw',
    async ({ raw, passed, status }) => {
      const send = passed ? mockSendPassed : mockSendFailed;
      send.mockRejectedValueOnce(
        status ? { response: { status } } : new Error('Request timed out'),
      );

      await expect(
        grade(SlideActivityType.QUIZ, 'passed', createSlideActivityScore(raw)),
      ).resolves.toMatchObject({ completed: true, passed });
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Error sending activity grading statement',
        { status },
        'lms',
      );
    },
  );

  it('does not send statements when persisting activity status fails', async () => {
    const error = new Error('status update failed');
    mockUpdateActivityStatus.mockRejectedValueOnce(error);

    await expect(grade()).rejects.toThrow(error);
    expect(mockSendCompleted).not.toHaveBeenCalled();
    expect(mockSendPassed).not.toHaveBeenCalled();
    expect(mockSendFailed).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error in gradeActivity',
      { status: undefined },
      'lms',
    );
  });
});

// These are the results of the player before the same rules were exposed to Preview.
const gradingCases = [
  { requirement: 'attempted', anyQuiz: true, complete: true, report: false },
  { requirement: 'completed', anyQuiz: true, complete: true, report: false },
  {
    requirement: 'not-applicable',
    anyQuiz: true,
    complete: true,
    report: false,
  },
  { requirement: 'passed', anyQuiz: false, complete: false, report: true },
  {
    requirement: 'completed-and-passed',
    anyQuiz: false,
    complete: true,
    report: true,
  },
  { requirement: undefined, anyQuiz: false, complete: true, report: true },
];

describe.each([
  SlideActivityType.QUIZ,
  SlideActivityType.CTF,
  SlideActivityType.CODE_RUNNER,
  SlideActivityType.SCENARIO,
  SlideActivityType.CONSOLES,
])('the grading and reporting rules for %s', (kind) => {
  const questions =
    kind === SlideActivityType.CTF || kind === SlideActivityType.QUIZ;
  it.each(gradingCases)(
    'keep the same results for $requirement',
    async ({ requirement, anyQuiz, complete, report }) => {
      for (const raw of [0, 69, 70, 71, 100]) {
        jest.clearAllMocks();
        const points = createSlideActivityScore(raw);
        const passed = raw >= 70;
        const expected = {
          passed,
          meetsCriteria:
            passed || (questions ? anyQuiz : requirement === 'completed'),
          sendCompletedVerb: !questions || complete,
          sendGradingVerb: !questions || report,
        };
        const result = await grade(kind, requirement, points);
        expect(evaluateAttempt(kind, requirement, points, 70)).toEqual(
          expected,
        );
        expect(result.score).toEqual(points);
        expect(result.passed).toBe(passed);
        expect(mockUpdateActivityStatus).toHaveBeenCalledWith(
          expect.objectContaining({
            meetsCriteria: expected.meetsCriteria,
            score: points,
          }),
          passed,
        );
        expect(mockSendCompleted).toHaveBeenCalledTimes(
          Number(expected.sendCompletedVerb),
        );
        expect(mockSendPassed).toHaveBeenCalledTimes(
          Number(passed && expected.sendGradingVerb),
        );
        expect(mockSendFailed).toHaveBeenCalledTimes(
          Number(!passed && expected.sendGradingVerb),
        );
      }
    },
  );
});
