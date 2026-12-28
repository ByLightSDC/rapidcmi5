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

const isIndex = (value: unknown, count: number) =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) < count;

/**
 * Returns the answer, or null when it is none that this question can have. A part that
 * is missing or not understood counts as not answered, and the other parts stay.
 * Choices are stored by their place in the course, also when they are shuffled.
 */
function understoodAnswer(
  { type, typeAttributes }: QuizQuestion,
  answer: AnswerType,
): AnswerType {
  const optionCount = typeAttributes?.options?.length ?? 0;
  switch (type) {
    case QuestionResponse.MultipleChoice:
      return isIndex(answer, optionCount) ? answer : null;
    case QuestionResponse.SelectAll:
      if (!Array.isArray(answer)) return null;
      return answer.filter((choice): choice is number =>
        isIndex(choice, optionCount),
      );
    case QuestionResponse.Matching: {
      if (!Array.isArray(answer)) return null;
      const responses = (typeAttributes?.matching ?? []).map(
        ({ response }) => response,
      );
      const rows = responses.map(
        (_, row) =>
          responses.find((response) => response === answer[row]) ?? '',
      );
      return rows.some(Boolean) ? rows : null;
    }
    case QuestionResponse.TrueFalse:
      return answer === 'true' || answer === 'false' ? answer : null;
    case QuestionResponse.Number:
      // An empty text would count as the number zero.
      return (typeof answer === 'string' || typeof answer === 'number') &&
        String(answer).trim() !== '' &&
        Number.isFinite(Number(answer))
        ? answer
        : null;
    default:
      return typeof answer === 'string' ? answer : null;
  }
}

/** One answer that cannot be understood counts as not answered. The others stay. */
export const understoodAnswers = (
  questions: QuizQuestion[],
  answers: AnswerType[],
): AnswerType[] =>
  questions.map((question, index) =>
    understoodAnswer(question, answers[index] ?? null),
  );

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
  // The lesson passes a new handler whenever it is drawn. The open read goes on,
  // because a slow one would never end if each drawing started it again.
  const latestGetter = useRef(getActivityCache);
  latestGetter.current = getActivityCache;
  const hasCache = Boolean(getActivityCache);

  useEffect(() => {
    if (!hasCache) {
      // The player passes its handlers a moment after the quiz is drawn. Until then
      // it is not known what is stored.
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

        const answers = progress?.answers ?? [];
        // The course got or lost a question, so it is not known which answer belongs
        // to which one. They stay stored until the learner enters something.
        if (answers.length > 0 && answers.length !== questions.length) return;

        if (answers.length > 0) {
          setAllAnswers(understoodAnswers(questions, answers));
        }
        const place = progress?.currentQuestion;
        setCurrentQuestion(
          place !== undefined && isIndex(place, questions.length) ? place : 0,
        );
        readyToPersist.current = true;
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
