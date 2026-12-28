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
import type { QuizChanges } from './usePersistQuiz';

type UseHydrateQuizOptions = {
  readyToHydrate: boolean;
  getActivityCache?: GetActivityCacheHandler | null;
  quizId: string;
  activeTab?: number;
  setAllAnswers: (answers: AnswerType[]) => void;
  setCurrentQuestion: (question: number) => void;
  readyToPersist: MutableRefObject<boolean>;
  changes: MutableRefObject<QuizChanges>;
  setIsLoading: (loading: boolean) => void;
  questions: QuizQuestion[];
};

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
      // An empty text would count as the number zero.
      return (
        (typeof answer === 'string' || typeof answer === 'number') &&
        String(answer).trim() !== '' &&
        Number.isFinite(Number(answer))
      );
    default:
      return typeof answer === 'string';
  }
}

/**
 * Leaves out what a question with a list of choices or matches cannot show. A question
 * number can stand beside answers that belong to other questions.
 */
function usableAnswer(
  { type, typeAttributes }: QuizQuestion,
  answer: AnswerType,
): AnswerType {
  if (type === QuestionResponse.Matching) {
    return Array.isArray(answer) ? answer : null;
  }
  if (type !== QuestionResponse.SelectAll) return answer;
  if (!Array.isArray(answer)) return null;
  const optionCount = typeAttributes?.options?.length ?? 0;
  return answer.filter((choice): choice is number =>
    isIndex(choice, optionCount),
  );
}

/**
 * Finds the question to open with the stored answers, or null when it is not sure
 * that they belong to these questions. Without a question number each answer has to
 * fit the question at its place. The learner can also have moved without an answer.
 */
function findPlace(
  { answers, currentQuestion }: QuizState,
  questions: QuizQuestion[],
): number | null {
  const place =
    currentQuestion !== undefined && isIndex(currentQuestion, questions.length)
      ? currentQuestion
      : null;
  if (!answers?.length) return place ?? 0;
  if (answers.length !== questions.length) return null;
  if (place !== null) return place;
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
  changes,
  setIsLoading,
  questions,
}: UseHydrateQuizOptions): void {
  // The lesson passes a new handler whenever it is drawn. The open read goes on,
  // because a slow one would never end if each drawing started it again.
  const latestGetter = useRef(getActivityCache);
  latestGetter.current = getActivityCache;
  const hasCache = Boolean(getActivityCache);

  useEffect(() => {
    if (!hasCache) {
      readyToPersist.current = true;
      setIsLoading(false);
      return;
    }
    if (!readyToHydrate || activeTab === undefined) return;

    let cancelled = false;
    readyToPersist.current = false;

    const hydrate = async () => {
      try {
        const progress = (await latestGetter.current?.(
          RC5ActivityTypeEnum.quiz,
          { quizId, slideNumber: activeTab },
        )) as QuizState | null;
        if (cancelled) return;

        const place = progress ? findPlace(progress, questions) : 0;
        if (place !== null) {
          // Unsaved answers count as changed, so the quiz saves them like new ones.
          if (progress?.isUnsaved) {
            changes.current.answers = new Set(questions.keys());
          }
          if (progress?.answers?.length) {
            setAllAnswers(
              progress.answers.map((answer, index) =>
                usableAnswer(questions[index], answer),
              ),
            );
          }
          setCurrentQuestion(place);
        }
        // A new place would make answers that were not shown look like valid ones.
        readyToPersist.current = place !== null;
      } catch (error) {
        if (!cancelled) debugLogError(`Could not get quiz state: ${error}`);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    changes,
    hasCache,
    questions,
    quizId,
    readyToHydrate,
    readyToPersist,
    setAllAnswers,
    setCurrentQuestion,
    setIsLoading,
  ]);
}
