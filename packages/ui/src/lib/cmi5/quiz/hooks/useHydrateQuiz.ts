import { useEffect, useRef } from 'react';
import {
  QuestionResponse,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import type {
  AnswerType,
  GetActivityCacheHandler,
  QuizQuestion,
  QuizState,
} from '@rapid-cmi5/cmi5-build-common';
import type { MutableRefObject } from 'react';
import { debugLogError } from '../../../utility/logger';

type UseHydrateQuizOptions = {
  readyToHydrate: boolean;
  getActivityCache?: GetActivityCacheHandler | null;
  quizId: string;
  activeTab?: number;
  setAllAnswers: (answers: AnswerType[]) => void;
  setCurrentQuestion: (question: number) => void;
  readyToPersist: MutableRefObject<boolean>;
  setIsLoading: (loading: boolean) => void;
  questions: QuizQuestion[];
};

/** After this time the learner can go on, also when nothing was read yet. */
const longestWaitMs = 10_000;

const isIndex = (value: unknown, count: number) =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) < count;

/** Choices are stored by their place in the course, also when they are shuffled. */
function fitsQuestion(
  { type, typeAttributes }: QuizQuestion,
  answer: AnswerType,
): boolean {
  if (answer === null) return true;
  const optionCount = typeAttributes?.options?.length ?? 0;
  const pairs = typeAttributes?.matching ?? [];
  switch (type) {
    case QuestionResponse.MultipleChoice:
      return isIndex(answer, optionCount);
    case QuestionResponse.SelectAll:
      return (
        Array.isArray(answer) &&
        answer.every((choice) => isIndex(choice, optionCount))
      );
    case QuestionResponse.Matching:
      return (
        Array.isArray(answer) &&
        answer.length === pairs.length &&
        answer.every(
          (choice) =>
            choice === '' || pairs.some(({ response }) => response === choice),
        )
      );
    case QuestionResponse.TrueFalse:
      return answer === 'true' || answer === 'false';
    case QuestionResponse.Number:
      return typeof answer === 'number' || typeof answer === 'string';
    default:
      return typeof answer === 'string';
  }
}

/**
 * Finds the question to open with the stored answers, or null when it is not sure
 * that they belong to these questions. Without a question number each answer has to
 * fit the question at its place.
 */
function findPlace(
  { answers, currentQuestion }: QuizState,
  questions: QuizQuestion[],
): number | null {
  if (answers?.length !== questions.length) return null;
  if (
    currentQuestion !== undefined &&
    isIndex(currentQuestion, questions.length)
  ) {
    return currentQuestion;
  }
  return questions.every((question, index) =>
    fitsQuestion(question, answers[index]),
  )
    ? 0
    : null;
}

export function useHydrateQuiz({
  readyToHydrate,
  getActivityCache,
  quizId,
  activeTab,
  setAllAnswers,
  setCurrentQuestion,
  readyToPersist,
  setIsLoading,
  questions,
}: UseHydrateQuizOptions): void {
  const hasStore = Boolean(getActivityCache);
  useEffect(() => {
    if (!hasStore || !readyToHydrate || activeTab === undefined) return;
    const timer = setTimeout(() => setIsLoading(false), longestWaitMs);
    return () => clearTimeout(timer);
  }, [activeTab, hasStore, quizId, readyToHydrate, setIsLoading]);

  const openRead = useRef<Pick<
    UseHydrateQuizOptions,
    'activeTab' | 'questions' | 'quizId'
  > | null>(null);
  useEffect(
    () => () => {
      openRead.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!getActivityCache) {
      readyToPersist.current = true;
      setIsLoading(false);
      return;
    }
    if (!readyToHydrate || activeTab === undefined) return;

    // The lesson passes a new handler whenever it is drawn. The open read goes on,
    // because a slow one would never end if each drawing started it again.
    const open = openRead.current;
    if (
      open?.activeTab === activeTab &&
      open.questions === questions &&
      open.quizId === quizId
    ) {
      return;
    }

    const thisRead = { activeTab, questions, quizId };
    openRead.current = thisRead;
    const isCancelled = () => openRead.current !== thisRead;
    readyToPersist.current = false;

    const hydrate = async () => {
      try {
        const progress = (await getActivityCache(RC5ActivityTypeEnum.quiz, {
          quizId,
          slideNumber: activeTab,
        })) as QuizState | null;
        if (isCancelled()) return;

        const answers = progress?.answers ?? [];
        const place = progress && findPlace(progress, questions);
        if (place !== null) {
          setAllAnswers(answers);
          setCurrentQuestion(place);
        }
        // A new place would make answers that were not shown look like valid ones.
        readyToPersist.current = place !== null || answers.length === 0;
      } catch (error) {
        if (!isCancelled()) debugLogError(`Could not get quiz state: ${error}`);
      } finally {
        if (!isCancelled()) {
          openRead.current = null;
          setIsLoading(false);
        }
      }
    };

    void hydrate();
  }, [
    activeTab,
    getActivityCache,
    questions,
    quizId,
    readyToHydrate,
    readyToPersist,
    setAllAnswers,
    setCurrentQuestion,
    setIsLoading,
  ]);
}
