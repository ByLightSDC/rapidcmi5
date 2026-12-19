import {
  QuestionGrading,
  QuestionResponse,
  RC5ActivityTypeEnum,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import type {
  ActivityScore,
  CTFContent,
  CTFState,
  QuizContent,
  QuizScore,
  QuizState,
} from '@rapid-cmi5/cmi5-build-common';
import { logger } from '../debug';
import { cmi5Instance } from '../session/cmi5';
import { checkForDevMode } from './DevMode';
import {
  calculateQuizScore,
  getAutoGradersProgress,
  getCTFProgress,
  getQuizProgress,
  getSlideState,
  nextQuizAttempt,
  sendDetailedInteractionStatements,
  setAutoGradersProgress,
  setCTFProgress,
  setQuizProgress,
  submitCmi5CtfLRS,
  submitCmi5QuizLRS,
  submitCmi5ScoreLegacy,
} from './Cmi5Helpers';
import { sendActivityCompletedVerb } from './LmsStatementManager';

jest.mock('@xapi/xapi', () => ({
  __esModule: true,
  default: { Verbs: { ANSWERED: { id: 'answered' } } },
}));

jest.mock('uuid', () => ({ v4: () => 'statement-id' }));

jest.mock('../session/cmi5', () => ({
  cmi5Instance: {
    xapi: {
      getState: jest.fn(),
      createState: jest.fn(),
      sendStatement: jest.fn(),
    },
    getLaunchParameters: jest.fn(() => ({
      actor: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
      registration: 'registration-id',
    })),
    getLaunchData: jest.fn(() => ({
      contextTemplate: {
        extensions: { 'https://example.com/context': true },
        contextActivities: {},
      },
    })),
    sendXapiStatement: jest.fn().mockResolvedValue(undefined),
    launchParameters: { activityId: 'https://example.com/course' },
    launchData: { contextTemplate: {} },
    interactionMatching: jest.fn(),
    interactionChoice: jest.fn(),
    interactionFillIn: jest.fn(),
  },
}));

jest.mock('./DevMode', () => ({ checkForDevMode: jest.fn() }));

jest.mock('./LmsStatementManager', () => ({
  sendActivityCompletedVerb: jest.fn(),
}));

jest.mock('../debug', () => ({
  logger: {
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const xapi = cmi5Instance.xapi as NonNullable<typeof cmi5Instance.xapi>;
const mockGetState = xapi.getState as jest.Mock;
const mockCreateState = xapi.createState as jest.Mock;
const mockSendStatement = xapi.sendStatement as jest.Mock;
const sdk = jest.requireActual('@xapi/cmi5').prototype;
const mockSendXapi = cmi5Instance.sendXapiStatement as jest.Mock;
const mockInteractionMatching = cmi5Instance.interactionMatching as jest.Mock;
const mockInteractionChoice = cmi5Instance.interactionChoice as jest.Mock;
const mockInteractionFillIn = cmi5Instance.interactionFillIn as jest.Mock;
const mockCheckForDevMode = checkForDevMode as jest.Mock;
const mockSendCompleted = sendActivityCompletedVerb as jest.Mock;
const mockLogger = logger as jest.Mocked<typeof logger>;

function question(
  type: QuestionResponse,
  correctAnswer: string | number,
  options?: Array<{ text: string; correct: boolean }>,
  grading = QuestionGrading.Exact,
) {
  return {
    question: `${type} question`,
    type,
    typeAttributes: { correctAnswer, grading, options },
    cmi5QuestionId: `${type}-id`,
  };
}

const choiceOptions = [
  { text: 'Wrong', correct: false },
  { text: 'Correct one', correct: true },
  { text: 'Correct two', correct: true },
];

function quiz(questions: ReturnType<typeof question>[]): QuizContent {
  return {
    title: 'Quiz',
    cmi5QuizId: 'quiz-id',
    passingScore: 70,
    questions,
  } as QuizContent;
}

beforeEach(() => {
  jest.clearAllMocks();
  cmi5Instance.xapi = xapi;
  mockCheckForDevMode.mockReturnValue(false);
  mockCreateState.mockResolvedValue(undefined);
  mockSendStatement.mockResolvedValue(undefined);
  mockInteractionChoice.mockResolvedValue(undefined);
  mockInteractionFillIn.mockResolvedValue(undefined);
  mockSendCompleted.mockResolvedValue(undefined);
});

describe('calculateQuizScore', () => {
  it('returns zero for missing quiz data', () => {
    expect(calculateQuizScore(undefined, undefined)).toEqual({
      raw: 0,
      min: 0,
      max: 100,
    });
  });

  it('grades supported question types and rounds the percentage', () => {
    const content = quiz([
      question(QuestionResponse.MultipleChoice, '', choiceOptions),
      question(QuestionResponse.SelectAll, '', choiceOptions),
      question(QuestionResponse.TrueFalse, 'true'),
      question(QuestionResponse.Number, 12),
      question(QuestionResponse.FreeResponse, 'exact'),
    ]);

    expect(
      calculateQuizScore(content, {
        allAnswers: [1, [1, 2], 'TRUE', '12', 'wrong'],
      }),
    ).toEqual({ raw: 80, min: 0, max: 100 });
  });

  it('requires select-all answers to contain every and only correct option', () => {
    const content = quiz([
      question(QuestionResponse.SelectAll, '', choiceOptions),
      question(QuestionResponse.SelectAll, '', choiceOptions),
    ]);

    expect(
      calculateQuizScore(content, { allAnswers: [[1], [0, 1, 2]] }),
    ).toMatchObject({ raw: 0 });
  });

  it('excludes ungraded questions from the score denominator', () => {
    const content = quiz([
      question(QuestionResponse.FreeResponse, 'correct'),
      question(
        QuestionResponse.FreeResponse,
        'ignored',
        undefined,
        QuestionGrading.None,
      ),
    ]);

    expect(
      calculateQuizScore(content, { allAnswers: ['correct', 'wrong'] }),
    ).toMatchObject({ raw: 100 });
  });

  it('gives full credit when a quiz has no graded questions', () => {
    const content = quiz([
      question(
        QuestionResponse.FreeResponse,
        'ignored',
        undefined,
        QuestionGrading.None,
      ),
    ]);

    expect(
      calculateQuizScore(content, { allAnswers: ['anything'] }),
    ).toMatchObject({ raw: 100 });
  });
});

describe('quiz attempts', () => {
  it('starts at one only for a missing registration-scoped state document', async () => {
    mockGetState.mockRejectedValueOnce({ response: { status: 404 } });
    await expect(nextQuizAttempt('quiz/id')).resolves.toBe(1);
    expect(mockCreateState).toHaveBeenCalledWith({
      agent: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
      registration: 'registration-id',
      stateId: 'rangeos.quiz.attempt/quiz%2Fid',
      state: { attempt: 1 },
      matchHeader: 'If-None-Match',
      etag: '*',
    });
    expect(mockGetState).toHaveBeenCalledWith(
      expect.objectContaining({
        registration: 'registration-id',
        stateId: 'rangeos.quiz.attempt/quiz%2Fid',
      }),
    );
  });

  it('increments the persisted count after a new session', async () => {
    mockGetState.mockResolvedValueOnce({
      data: { attempt: 2 },
      headers: { etag: '"v2"' },
    });
    await expect(nextQuizAttempt('quiz-id')).resolves.toBe(3);
    expect(mockCreateState).toHaveBeenCalledWith(
      expect.objectContaining({
        state: { attempt: 3 },
        matchHeader: 'If-Match',
        etag: '"v2"',
      }),
    );
  });

  it('re-reads the winning attempt after a conditional write conflict', async () => {
    let count = 2;
    mockGetState.mockImplementation(() =>
      Promise.resolve({
        data: { attempt: count },
        headers: { etag: `"v${count}"` },
      }),
    );
    mockCreateState.mockImplementation(({ etag, state }) => {
      if (etag !== `"v${count}"`)
        return Promise.reject({ response: { status: 412 } });
      count = state.attempt;
      return Promise.resolve();
    });

    const attempts = await Promise.all([
      nextQuizAttempt('q'),
      nextQuizAttempt('q'),
    ]);
    expect(attempts).toEqual([3, 4]);
    expect(count).toBe(4);
    expect(mockCreateState).toHaveBeenCalledTimes(3);
    mockGetState.mockReset();
  });

  it('still counts the attempt, unconditionally, when the server exposes no ETag', async () => {
    mockGetState.mockResolvedValueOnce({ data: { attempt: 2 }, headers: {} });
    await expect(nextQuizAttempt('q')).resolves.toBe(3);
    const call =
      mockCreateState.mock.calls[mockCreateState.mock.calls.length - 1][0];
    expect(call.state).toEqual({ attempt: 3 });
    expect(call).not.toHaveProperty('etag');
    expect(call).not.toHaveProperty('matchHeader');
  });

  it('does not retry a conflict on an unconditional write', async () => {
    mockGetState.mockResolvedValueOnce({ data: { attempt: 2 }, headers: {} });
    mockCreateState.mockRejectedValueOnce({ response: { status: 409 } });

    await expect(nextQuizAttempt('q')).resolves.toBeUndefined();
    expect(mockGetState).toHaveBeenCalledTimes(1);
    expect(mockCreateState).toHaveBeenCalledTimes(1);
  });

  it('counts a submission once when the write commits but its response is lost', async () => {
    let count = 2;
    mockGetState.mockImplementation(() =>
      Promise.resolve({ data: { attempt: count }, headers: { etag: '"v2"' } }),
    );
    mockCreateState.mockImplementationOnce(({ state }) => {
      count = state.attempt;
      return Promise.reject(new Error('Network Error'));
    });

    await expect(nextQuizAttempt('q')).resolves.toBe(3);
    expect(count).toBe(3);
    expect(mockGetState).toHaveBeenCalledTimes(2);
    expect(mockCreateState).toHaveBeenCalledTimes(1);
    mockGetState.mockReset();
  });

  it('does not retry a write that never arrived', async () => {
    mockGetState
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockRejectedValueOnce({ response: { status: 404 } });
    mockCreateState.mockRejectedValueOnce(new Error('Network Error'));
    await expect(nextQuizAttempt('q')).resolves.toBeUndefined();
    expect(mockGetState).toHaveBeenCalledTimes(2);
    expect(mockCreateState).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite a competing writer after a lost response', async () => {
    mockGetState
      .mockResolvedValueOnce({
        data: { attempt: 2 },
        headers: { etag: '"v2"' },
      })
      .mockResolvedValueOnce({
        data: { attempt: 4 },
        headers: { etag: '"v4"' },
      });
    mockCreateState.mockRejectedValueOnce(new Error('Network Error'));

    await expect(nextQuizAttempt('q')).resolves.toBeUndefined();
    expect(mockGetState).toHaveBeenCalledTimes(2);
    expect(mockCreateState).toHaveBeenCalledTimes(1);
  });

  it('confirms an ambiguous write without an ETag even after two conflicts', async () => {
    mockGetState
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({
        data: { attempt: 1 },
        headers: { etag: '"v1"' },
      })
      .mockResolvedValueOnce({ data: { attempt: 2 }, headers: {} })
      .mockResolvedValueOnce({ data: { attempt: 3 }, headers: {} });
    mockCreateState
      .mockRejectedValueOnce({ response: { status: 409 } })
      .mockRejectedValueOnce({ response: { status: 412 } })
      .mockRejectedValueOnce(new Error('Network Error'));

    await expect(nextQuizAttempt('q')).resolves.toBe(3);
    expect(mockCreateState).toHaveBeenCalledTimes(3);
  });

  it('does not write when a read finishes after the deadline', async () => {
    jest.useFakeTimers();
    try {
      mockGetState.mockImplementationOnce(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ data: { attempt: 2 } }), 5000),
          ),
      );
      const attempt = nextQuizAttempt('q');
      await jest.advanceTimersByTimeAsync(4000);
      await expect(attempt).resolves.toBeUndefined();
      await jest.advanceTimersByTimeAsync(1000);
      expect(mockCreateState).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('logs only a fixed message and status on failed reads and writes', async () => {
    const failure = {
      config: { headers: { Authorization: 'dummy' } },
      message: 'sensitive request data',
      response: { status: 403 },
    };
    mockGetState.mockRejectedValueOnce(failure);
    await nextQuizAttempt('private-id');
    mockGetState.mockRejectedValueOnce({ response: { status: 404 } });
    mockCreateState.mockRejectedValueOnce(failure);
    await nextQuizAttempt('private-id');
    expect(mockLogger.error.mock.calls).toEqual([
      ['Could not read quiz attempt', { status: 403 }, 'lms'],
      ['Could not persist quiz attempt', { status: 403 }, 'lms'],
    ]);
  });

  it('does not invent an attempt when state cannot be read or saved', async () => {
    mockGetState.mockRejectedValueOnce(new Error('offline'));
    await expect(nextQuizAttempt('quiz-id')).resolves.toBeUndefined();
    expect(mockCreateState).not.toHaveBeenCalled();
    mockGetState.mockResolvedValueOnce({
      data: { attempt: 2 },
      headers: { etag: '"v2"' },
    });
    mockGetState.mockResolvedValueOnce({
      data: { attempt: 2 },
      headers: { etag: '"v2"' },
    });
    mockCreateState.mockRejectedValueOnce(new Error('offline'));
    await expect(nextQuizAttempt('quiz-id')).resolves.toBeUndefined();
    expect(mockCreateState).toHaveBeenCalledTimes(1);
  });
});

describe('interaction statements', () => {
  it('encodes each SDK path segment once and uses the same quiz key in state', async () => {
    mockGetState.mockRejectedValueOnce({ response: { status: 404 } });
    mockInteractionChoice.mockImplementationOnce(sdk.interactionChoice);
    mockInteractionFillIn.mockImplementationOnce(sdk.interactionFillIn);
    const content = quiz([
      question(QuestionResponse.TrueFalse, 'true'),
      question(QuestionResponse.FreeResponse, 'Abc'),
    ]);
    content.cmi5QuizId = 'quiz/?#%2F';
    content.questions[0].cmi5QuestionId = 'choice/?#';
    content.questions[1].cmi5QuestionId = 'text/?#';
    await submitCmi5QuizLRS(content, { allAnswers: ['true', ' abc '] });

    expect(mockCreateState).toHaveBeenCalledWith(
      expect.objectContaining({
        stateId: 'rangeos.quiz.attempt/quiz%2F%3F%23%252F',
      }),
    );
    expect(
      mockSendXapi.mock.calls.map(([statement]) => statement.object.id),
    ).toEqual([
      'https://example.com/course/test/quiz%2F%3F%23%252F/question/choice%2F%3F%23',
      'https://example.com/course/test/quiz%2F%3F%23%252F/question/text%2F%3F%23',
    ]);
    expect(mockSendXapi.mock.calls[1][0].result).toEqual({
      response: ' abc ',
      success: true,
      extensions: { 'https://rangeos/extensions/answered/attempt': 1 },
    });
  });

  it('omits success for ungraded answers and grades blank numbers as incorrect', async () => {
    mockInteractionFillIn
      .mockImplementationOnce(sdk.interactionFillIn)
      .mockImplementationOnce(sdk.interactionFillIn);
    const content = quiz([
      question(
        QuestionResponse.FreeResponse,
        'ignored',
        undefined,
        QuestionGrading.None,
      ),
      question(QuestionResponse.Number, 0),
    ]);
    const score = { allAnswers: ['anything', ' '] };
    await sendDetailedInteractionStatements(content, score, 2);
    expect(mockSendXapi.mock.calls[0][0].result).not.toHaveProperty('success');
    expect(mockSendXapi.mock.calls[1][0].result.success).toBe(false);
    expect(calculateQuizScore(content, score).raw).toBe(0);
  });

  it('sends matching pairs with the same grade as the quiz', async () => {
    mockInteractionMatching.mockImplementationOnce(sdk.interactionMatching);
    const content = quiz([question(QuestionResponse.Matching, '')]);
    content.questions[0].typeAttributes.matching = [
      { option: 'A', response: 'One' },
      { option: 'B', response: 'Two' },
    ];
    const score = { allAnswers: [['One', 'Two']] };
    await sendDetailedInteractionStatements(content, score, 3);
    expect(calculateQuizScore(content, score).raw).toBe(100);
    expect(mockSendXapi.mock.calls[0][0]).toMatchObject({
      object: { definition: { interactionType: 'matching' } },
      result: {
        success: true,
        response: 's-0[.]t-0[,]s-1[.]t-1',
        extensions: { 'https://rangeos/extensions/answered/attempt': 3 },
      },
    });
  });

  it('gives CTF flags a separate path, exact grading and no attempt', async () => {
    mockInteractionFillIn.mockImplementationOnce(sdk.interactionFillIn);
    const content = quiz([question(QuestionResponse.FreeResponse, 'Flag')]);
    content.cmi5QuizId = 'quiz/id';
    const score = { allAnswers: ['flag'] };
    await submitCmi5CtfLRS(content as unknown as CTFContent, score);
    expect(mockSendXapi.mock.calls[0][0].object.id).toBe(
      'https://example.com/course/ctf/quiz%2Fid/question/freeResponse-id',
    );
    expect(mockSendXapi.mock.calls[0][0].result).toEqual({
      success: false,
      response: 'flag',
    });
    expect(calculateQuizScore(content, score, SlideActivityType.CTF).raw).toBe(
      0,
    );
    expect(mockGetState).not.toHaveBeenCalled();
  });

  it('encodes selected and correct choice IDs using original option indexes', async () => {
    const content = quiz([
      question(QuestionResponse.SelectAll, '', choiceOptions),
    ]);

    await sendDetailedInteractionStatements(content, {
      allAnswers: [[1, 2]],
    });

    expect(mockInteractionChoice).toHaveBeenCalledWith(
      'quiz-id',
      'selectAll-id',
      ['q-1', 'q-2'],
      ['q-1', 'q-2'],
      [
        { id: 'q-0', description: { 'en-US': 'Wrong' } },
        { id: 'q-1', description: { 'en-US': 'Correct one' } },
        { id: 'q-2', description: { 'en-US': 'Correct two' } },
      ],
      { 'en-US': 'selectAll question' },
      { 'en-US': 'selectAll question' },
      true,
    );
  });

  it('submits true/false as a complete choice interaction', async () => {
    const content = quiz([question(QuestionResponse.TrueFalse, 'true')]);

    await sendDetailedInteractionStatements(content, { allAnswers: ['TRUE'] });

    expect(mockInteractionChoice).toHaveBeenCalledWith(
      'quiz-id',
      'trueFalse-id',
      ['q-true'],
      ['q-true'],
      [
        { id: 'q-true', description: { 'en-US': 'true' } },
        { id: 'q-false', description: { 'en-US': 'false' } },
      ],
      expect.any(Object),
      expect.any(Object),
      true,
    );
  });

  it('submits numeric responses as fill-in interactions', async () => {
    const content = quiz([question(QuestionResponse.Number, 12)]);

    await sendDetailedInteractionStatements(content, { allAnswers: ['12'] });

    expect(mockInteractionFillIn).toHaveBeenCalledWith(
      'quiz-id',
      'number-id',
      ['12'],
      ['12'],
      expect.any(Object),
      expect.any(Object),
      true,
    );
  });

  it.each([QuestionResponse.TrueFalse, QuestionResponse.Number])(
    'adds the attempt to %s without changing existing statement fields',
    async (type) => {
      const statement = {
        id: 'existing-id',
        object: { id: 'question-id' },
        result: {
          success: false,
          response: 'answer',
          extensions: { existing: true },
        },
      };
      const method =
        type === QuestionResponse.TrueFalse
          ? mockInteractionChoice
          : mockInteractionFillIn;
      method.mockImplementationOnce(function (this: typeof cmi5Instance) {
        return this.sendXapiStatement(statement as any);
      });

      await sendDetailedInteractionStatements(
        quiz([question(type, 'true')]),
        { allAnswers: ['answer'] },
        3,
      );

      expect(cmi5Instance.sendXapiStatement).toHaveBeenCalledWith({
        ...statement,
        result: {
          ...statement.result,
          extensions: {
            existing: true,
            'https://rangeos/extensions/answered/attempt': 3,
          },
        },
      });
      expect(statement.result.extensions).toEqual({ existing: true });
    },
  );

  it('logs rejected interaction statements without rejecting the batch', async () => {
    const error = {
      response: { status: 401 },
      config: { headers: { Authorization: 'dummy' } },
    };
    mockInteractionFillIn.mockRejectedValueOnce(error);
    const content = quiz([question(QuestionResponse.FreeResponse, 'answer')]);

    await expect(
      sendDetailedInteractionStatements(content, { allAnswers: ['answer'] }),
    ).resolves.toBeUndefined();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error sending interaction statement',
      { status: 401 },
      'auManager',
    );
  });

  it('does not submit quiz interactions in development mode', async () => {
    mockCheckForDevMode.mockReturnValue(true);

    await submitCmi5QuizLRS(
      quiz([question(QuestionResponse.FreeResponse, 'answer')]),
      { allAnswers: ['answer'] } as QuizScore,
    );

    expect(mockInteractionFillIn).not.toHaveBeenCalled();
  });
});

describe('legacy score submission', () => {
  it('awaits the completion and quiz interaction statements', async () => {
    const content = quiz([question(QuestionResponse.FreeResponse, 'answer')]);
    const data = {
      activityType: RC5ActivityTypeEnum.quiz,
      activityContent: content,
      scoreData: { allAnswers: ['answer'] },
    } as ActivityScore;

    await submitCmi5ScoreLegacy(data);

    expect(mockSendCompleted).toHaveBeenCalledWith(
      'quiz-id',
      'quiz',
      undefined,
    );
    expect(mockInteractionFillIn).toHaveBeenCalledTimes(1);
  });

  it('shares one attempt between legacy quiz completion and interactions', async () => {
    mockGetState.mockResolvedValueOnce({
      data: { attempt: 2 },
      headers: { etag: '"v2"' },
    });
    const content = quiz([question(QuestionResponse.Number, 12)]);
    mockInteractionFillIn.mockImplementationOnce(function (
      this: typeof cmi5Instance,
    ) {
      return this.sendXapiStatement({ result: { response: '12' } } as any);
    });
    await submitCmi5ScoreLegacy({
      activityType: RC5ActivityTypeEnum.quiz,
      activityContent: content,
      scoreData: { allAnswers: ['12'] },
    } as ActivityScore);
    expect(mockCreateState).toHaveBeenCalledTimes(1);
    expect(mockSendCompleted).toHaveBeenCalledWith('quiz-id', 'quiz', {
      attempt: 3,
    });
    expect(cmi5Instance.sendXapiStatement).toHaveBeenCalledWith({
      result: {
        response: '12',
        extensions: { 'https://rangeos/extensions/answered/attempt': 3 },
      },
    });
  });

  it('continues quiz submission if the completion statement fails', async () => {
    mockSendCompleted.mockRejectedValueOnce(new Error('completion failed'));
    const content = quiz([question(QuestionResponse.FreeResponse, 'answer')]);

    await submitCmi5ScoreLegacy({
      activityType: RC5ActivityTypeEnum.quiz,
      activityContent: content,
      scoreData: { allAnswers: ['answer'] },
    } as ActivityScore);

    expect(mockInteractionFillIn).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it('uses the correct shared activity type for non-quiz activities', async () => {
    await submitCmi5ScoreLegacy({
      activityType: RC5ActivityTypeEnum.codeRunner,
      activityContent: {
        cmi5QuizId: 'runner-id',
        title: 'Runner',
        description: 'Run code',
        evaluator: '',
        student: '',
        programmingLanguage: 'javascript',
        languageVersion: 'node18',
      },
      scoreData: { isSuccess: true, message: 'ok' },
    });

    expect(mockSendCompleted).toHaveBeenCalledWith(
      'runner-id',
      'codeRunner',
      undefined,
    );
    expect(mockInteractionFillIn).not.toHaveBeenCalled();
  });
});

describe('AutoGrader state', () => {
  it('rejects when XAPI is unavailable', async () => {
    cmi5Instance.xapi = null;

    await expect(getAutoGradersProgress()).rejects.toThrow('without XAPI');
  });

  it('loads completed AutoGrader IDs', async () => {
    mockGetState.mockResolvedValue({ data: { autoGraders: ['a', 'b'] } });

    await expect(getAutoGradersProgress()).resolves.toEqual(
      new Set(['a', 'b']),
    );
  });

  it('does not persist or send a statement for an existing ID', async () => {
    mockGetState.mockResolvedValue({ data: { autoGraders: ['existing'] } });

    await setAutoGradersProgress('existing');

    expect(mockCreateState).not.toHaveBeenCalled();
    expect(mockSendStatement).not.toHaveBeenCalled();
  });

  it('leaves stored progress alone when the initial read fails', async () => {
    const error = { response: { status: 503 } };
    mockGetState.mockRejectedValue(error);
    await expect(getAutoGradersProgress()).rejects.toBe(error);
    await expect(setAutoGradersProgress('new')).rejects.toBe(error);
    expect(mockCreateState).not.toHaveBeenCalled();
  });

  it('merges a concurrent completion after a conditional write conflict', async () => {
    mockGetState
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({
        data: { autoGraders: ['other'] },
        headers: { etag: '"v1"' },
      });
    mockCreateState.mockRejectedValueOnce({ response: { status: 412 } });
    await setAutoGradersProgress('new');
    expect(mockCreateState).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        matchHeader: 'If-None-Match',
        etag: '*',
      }),
    );
    expect(mockCreateState).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        matchHeader: 'If-Match',
        etag: '"v1"',
        state: { autoGraders: ['other', 'new'] },
      }),
    );
    expect(mockSendStatement).toHaveBeenCalledTimes(1);
  });

  it('retains the fallback name when the checkpoint name is unknown', async () => {
    mockGetState.mockResolvedValueOnce({
      data: { autoGraders: [] },
      headers: { etag: '"v1"' },
    });
    await setAutoGradersProgress('unnamed');
    expect(mockSendStatement).toHaveBeenCalledWith({
      statement: expect.objectContaining({
        object: expect.objectContaining({
          definition: expect.objectContaining({
            name: { 'en-US': 'AutoGrader Task Completed' },
          }),
        }),
        result: { success: true },
      }),
    });
  });

  it('creates state and an answered statement for a new ID', async () => {
    mockGetState.mockRejectedValue({ response: { status: 404 } });

    await setAutoGradersProgress('new-id', 'Checkpoint One', 'lab/?#%2F');

    expect(mockCreateState).toHaveBeenCalledWith(
      expect.objectContaining({
        stateId: 'rangeos.autograder.completed',
        state: { autoGraders: ['new-id'] },
      }),
    );
    expect(mockSendStatement).toHaveBeenCalledWith({
      statement: expect.objectContaining({
        id: 'statement-id',
        verb: { id: 'answered' },
        result: {
          success: true,
          extensions: {
            'https://rangeos/extensions/activityId': 'lab/?#%2F',
          },
        },
        object: expect.objectContaining({
          id: 'https://example.com/course/autograder/new-id',
          definition: expect.objectContaining({
            name: { 'en-US': 'Checkpoint One' },
            type: 'http://adlnet.gov/expapi/activities/assessment',
          }),
        }),
      }),
    });
  });
});

describe('LRS state helpers', () => {
  const quizState: QuizState = {
    quizId: 'quiz-id',
    slideNumber: 2,
  };
  const ctfState: CTFState = {
    ctfId: 'ctf/id',
    slideNumber: 3,
    currentQuestion: 1,
    answers: { 0: 'flag' },
    grades: { 0: 1 },
    score: 50,
    submitted: false,
  };

  it('returns initial slide state when the saved state cannot be loaded', async () => {
    mockGetState.mockRejectedValue(new Error('not found'));

    await expect(getSlideState()).resolves.toEqual({
      currentSlide: 0,
      slides: [],
    });
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it('combines the two quiz progress documents', async () => {
    mockGetState
      .mockResolvedValueOnce({ data: { currentQuestion: 3 } })
      .mockResolvedValueOnce({ data: { answers: ['a', 2] } });

    await expect(getQuizProgress(quizState)).resolves.toEqual({
      ...quizState,
      currentQuestion: 3,
      answers: ['a', 2],
    });
  });

  it('restores legacy matching selections in pair order without changing other answers', async () => {
    mockGetState
      .mockResolvedValueOnce({ data: { currentQuestion: 0 } })
      .mockResolvedValueOnce({
        data: { answers: [{ 1: 'B', 0: 'A', 2: '' }, [1, 2], null, ['C']] },
      });

    const progress = await getQuizProgress(quizState);
    expect(progress.answers).toEqual([['A', 'B', ''], [1, 2], null, ['C']]);
  });

  it('returns empty quiz progress when either document is unavailable', async () => {
    mockGetState.mockRejectedValue(new Error('not found'));

    await expect(getQuizProgress(quizState)).resolves.toEqual({
      ...quizState,
      currentQuestion: 0,
      answers: [],
    });
    expect(mockLogger.warn).toHaveBeenCalled();
  });

  it('saves current question and answers concurrently', async () => {
    await setQuizProgress({
      ...quizState,
      currentQuestion: 2,
      answers: [],
    });

    expect(mockCreateState).toHaveBeenCalledTimes(2);
    expect(mockCreateState).toHaveBeenCalledWith(
      expect.objectContaining({ state: { currentQuestion: 2 } }),
    );
    expect(mockCreateState).toHaveBeenCalledWith(
      expect.objectContaining({ state: { answers: [] } }),
    );
  });

  it('loads CTF progress from its activity and slide-specific state document', async () => {
    mockGetState.mockResolvedValue({ data: ctfState });

    await expect(
      getCTFProgress({ ctfId: 'ctf/id', slideNumber: 3 }),
    ).resolves.toEqual(ctfState);
    expect(mockGetState).toHaveBeenCalledWith(
      expect.objectContaining({
        stateId: 'https://example.com/course/states/ctfProgress/3/ctf%2Fid',
      }),
    );
  });

  it('returns fresh CTF progress when no saved state exists', async () => {
    mockGetState.mockRejectedValue(new Error('not found'));

    await expect(
      getCTFProgress({ ctfId: 'ctf-id', slideNumber: 3 }),
    ).resolves.toEqual({
      ctfId: 'ctf-id',
      slideNumber: 3,
      currentQuestion: 0,
      answers: {},
      grades: {},
      score: 0,
      submitted: false,
    });
    expect(mockLogger.warn).toHaveBeenCalled();
  });

  it('saves complete CTF progress in one state document', async () => {
    await setCTFProgress(ctfState);

    expect(mockCreateState).toHaveBeenCalledWith(
      expect.objectContaining({
        stateId: 'https://example.com/course/states/ctfProgress/3/ctf%2Fid',
        state: ctfState,
      }),
    );
  });
});
