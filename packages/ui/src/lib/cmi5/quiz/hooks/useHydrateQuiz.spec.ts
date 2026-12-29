import { renderHook, waitFor } from '@testing-library/react';
import {
  QuestionGrading,
  QuestionResponse,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import type { AnswerType, QuizQuestion } from '@rapid-cmi5/cmi5-build-common';
import { debugLogError } from '../../../utility/logger';
import { useHydrateQuiz } from './useHydrateQuiz';

jest.mock('../../../utility/logger', () => ({ debugLogError: jest.fn() }));

const mockDebugLogError = debugLogError as jest.Mock;

const question = (
  type = QuestionResponse.FreeResponse,
  attributes: Partial<QuizQuestion['typeAttributes']> = {},
): QuizQuestion => ({
  question: 'Lake?',
  cmi5QuestionId: 'lake',
  type,
  typeAttributes: {
    correctAnswer: 'Como',
    grading: QuestionGrading.Exact,
    ...attributes,
  },
});

function baseOptions() {
  return {
    readyToHydrate: true,
    getActivityCache: jest.fn(),
    quizId: 'quiz-id',
    activeTab: 2,
    setAllAnswers: jest.fn(),
    setCurrentQuestion: jest.fn(),
    readyToPersist: { current: false },
    isReading: { current: false },
    answeredOn: { current: undefined },
    setIsLoading: jest.fn(),
    setKeepsStored: jest.fn(),
    questions: [question(), question()],
  };
}

describe('useHydrateQuiz', () => {
  beforeEach(() => jest.clearAllMocks());

  it('opens the quiz without saving it when no cache handler exists', () => {
    const options = { ...baseOptions(), getActivityCache: null };

    renderHook(() => useHydrateQuiz(options));

    expect(options.readyToPersist.current).toBe(false);
    expect(options.setIsLoading).toHaveBeenCalledWith(false);
  });

  it('waits until hydration is ready and has an active slide', () => {
    const options = { ...baseOptions(), readyToHydrate: false };

    renderHook(() => useHydrateQuiz(options));

    expect(options.getActivityCache).not.toHaveBeenCalled();
    expect(options.setIsLoading).not.toHaveBeenCalled();
  });

  it('hydrates valid cached progress', async () => {
    const options = baseOptions();
    options.getActivityCache.mockResolvedValue({
      quizId: 'quiz-id',
      slideNumber: 2,
      currentQuestion: 1,
      answers: ['one', 'two'],
    });

    renderHook(() => useHydrateQuiz(options));

    await waitFor(() => {
      expect(options.setAllAnswers).toHaveBeenCalledWith(['one', 'two']);
    });
    expect(options.setCurrentQuestion).toHaveBeenCalledWith(1);
    expect(options.getActivityCache).toHaveBeenCalledWith(
      RC5ActivityTypeEnum.quiz,
      { quizId: 'quiz-id', slideNumber: 2 },
    );
    expect(options.readyToPersist.current).toBe(true);
    expect(options.setIsLoading).toHaveBeenCalledWith(false);
  });

  it('does not show answers of another number of questions, and keeps them stored', async () => {
    const options = baseOptions();
    options.getActivityCache.mockResolvedValue({
      quizId: 'quiz-id',
      slideNumber: 2,
      currentQuestion: 0,
      answers: ['wrong-length'],
    });

    renderHook(() => useHydrateQuiz(options));

    await waitFor(() =>
      expect(options.setIsLoading).toHaveBeenCalledWith(false),
    );
    expect(options.setAllAnswers).not.toHaveBeenCalled();
    expect(options.setCurrentQuestion).not.toHaveBeenCalled();
    expect(options.readyToPersist.current).toBe(false);
  });

  it('reports cache errors and ends the loading', async () => {
    const options = baseOptions();
    options.getActivityCache.mockRejectedValue(new Error('offline'));

    renderHook(() => useHydrateQuiz(options));

    await waitFor(() => expect(mockDebugLogError).toHaveBeenCalled());
    expect(options.readyToPersist.current).toBe(false);
    expect(options.setIsLoading).toHaveBeenCalledWith(false);
  });

  it('says that stored answers are kept, until the next slide is read', async () => {
    const options = baseOptions();
    options.getActivityCache.mockRejectedValueOnce(new Error('offline'));
    const { rerender } = renderHook(
      ({ activeTab }) => useHydrateQuiz({ ...options, activeTab }),
      { initialProps: { activeTab: 2 } },
    );
    await waitFor(() =>
      expect(options.setKeepsStored).toHaveBeenLastCalledWith(true),
    );

    options.getActivityCache.mockReturnValue(new Promise(() => undefined));
    rerender({ activeTab: 3 });
    expect(options.setKeepsStored).toHaveBeenLastCalledWith(false);
  });

  it('does not update state after unmount', async () => {
    let resolveCache: (value: unknown) => void = () => undefined;
    const options = baseOptions();
    options.getActivityCache.mockReturnValue(
      new Promise((resolve) => {
        resolveCache = resolve;
      }),
    );
    const { unmount } = renderHook(() => useHydrateQuiz(options));

    expect(options.getActivityCache).toHaveBeenCalled();
    unmount();
    resolveCache({ currentQuestion: 0, answers: ['one', 'two'] });
    await Promise.resolve();

    expect(options.setAllAnswers).not.toHaveBeenCalled();
    expect(options.setIsLoading).not.toHaveBeenCalled();
    expect(options.readyToPersist.current).toBe(false);
  });

  it('goes on loading for as long as the read takes', () => {
    jest.useFakeTimers();
    try {
      const options = baseOptions();
      options.getActivityCache.mockReturnValue(new Promise(() => undefined));
      renderHook(() => useHydrateQuiz(options));
      jest.advanceTimersByTime(60_000);
      expect(options.setIsLoading).not.toHaveBeenCalled();
      expect(options.readyToPersist.current).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens the question where the learner was when no answer is stored', async () => {
    const options = baseOptions();
    options.getActivityCache.mockResolvedValue({
      quizId: 'quiz-id',
      slideNumber: 2,
      currentQuestion: 1,
      answers: [],
    });

    renderHook(() => useHydrateQuiz(options));

    await waitFor(() =>
      expect(options.setCurrentQuestion).toHaveBeenCalledWith(1),
    );
    expect(options.setAllAnswers).not.toHaveBeenCalled();
    expect(options.readyToPersist.current).toBe(true);
  });
});

describe('stored answers', () => {
  const options = [
    { text: 'Como', correct: true },
    { text: 'Garda', correct: false },
  ];
  const matching = [
    { option: 'Italy', response: 'Garda' },
    { option: 'Hungary', response: 'Balaton' },
  ];
  const choice = question(QuestionResponse.MultipleChoice, { options });
  const shuffled = question(QuestionResponse.MultipleChoice, {
    options,
    shuffleAnswers: true,
  });
  const several = question(QuestionResponse.SelectAll, { options });
  const pairs = question(QuestionResponse.Matching, { matching });
  const trueFalse = question(QuestionResponse.TrueFalse);
  const number = question(QuestionResponse.Number);

  const restore = async (
    questions: QuizQuestion[],
    answers: unknown[],
    currentQuestion?: number,
  ) => {
    const props = { ...baseOptions(), questions };
    props.getActivityCache.mockResolvedValue({
      quizId: 'quiz-id',
      slideNumber: 2,
      answers,
      currentQuestion,
    });
    renderHook(() => useHydrateQuiz(props));
    await waitFor(() => expect(props.setIsLoading).toHaveBeenCalled());
    return props;
  };

  it.each<[string, QuizQuestion, AnswerType]>([
    ['a text', question(), 'Como'],
    ['a typed number', number, '0'],
    ['a number', number, 0],
    ['the first choice', choice, 0],
    ['a choice of a shuffled question', shuffled, 1],
    ['several choices', several, [1, 0]],
    ['no choice any more', several, []],
    ['a partial match', pairs, ['', 'Balaton']],
    ['true', trueFalse, 'true'],
  ])(
    'without a question number are shown at the first question with %s',
    async (_name, item, answer) => {
      const props = await restore([question(), item], [null, answer]);
      expect(props.setAllAnswers).toHaveBeenCalledWith([null, answer]);
      expect(props.setCurrentQuestion).toHaveBeenCalledWith(0);
      expect(props.readyToPersist.current).toBe(true);
    },
  );

  const notUnderstood: [string, QuizQuestion, unknown, AnswerType][] = [
    ['a choice for a text', question(), 1, null],
    ['a list for a number', number, [1], null],
    ['a text for a number', number, 'Garda', null],
    ['an empty number', number, '', null],
    ['spaces for a number', number, ' ', null],
    ['a half typed number', number, '1e', null],
    ['an endless number', number, 'Infinity', null],
    ['true for a number', number, true, null],
    ['a choice that is not there', choice, 2, null],
    ['a text for a choice', choice, 'Como', null],
    ['one of the choices that is not there', several, [0, 2], [0]],
    ['one choice where several are possible', several, 0, null],
    ['choices for a match', pairs, [0, 1], null],
    ['a match with a gap', pairs, [null, 'Balaton'], ['', 'Balaton']],
    ['a match without its last row', pairs, ['Garda'], ['Garda', '']],
    ['a match with a row too many', pairs, ['Garda', '', ''], ['Garda', '']],
    ['a lake that is not there', pairs, ['Como', 'Balaton'], ['', 'Balaton']],
    ['only lakes that are not there', pairs, ['Como', 'Orta'], null],
    ['an empty match', pairs, ['', ''], null],
    ['a text for true or false', trueFalse, 'Como', null],
  ];

  it.each(
    [undefined, 1].flatMap((place) =>
      notUnderstood.map((row) => [...row, place] as const),
    ),
  )(
    'keep the others with %s',
    async (_name, item, answer, understood, place) => {
      const props = await restore([question(), item], ['Como', answer], place);
      expect(props.setAllAnswers).toHaveBeenCalledWith(['Como', understood]);
      expect(props.setCurrentQuestion).toHaveBeenCalledWith(place ?? 0);
      expect(props.readyToPersist.current).toBe(true);
    },
  );

  it('are shown at the first question when the course has no such question number', async () => {
    const props = await restore([question(), question()], ['Como', null], 5);
    expect(props.setAllAnswers).toHaveBeenCalledWith(['Como', null]);
    expect(props.setCurrentQuestion).toHaveBeenCalledWith(0);
  });
});
