import { useCallback, useState } from 'react';
import {
  gradeQuestion,
  optionIsCorrect,
  QuestionGrading,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';
import type { AnswerType, QuizQuestion } from '@rapid-cmi5/cmi5-build-common';

export { gradeQuestion };

const CORRECT_CLASS = 'bg-green-800';
const INCORRECT_CLASS = 'bg-red-800';

export type QuizGrade = {
  score: number;
  grades: boolean[];
};

export function calculateQuizGrade(
  questions: QuizQuestion[],
  answers: AnswerType[],
): QuizGrade {
  let correct = 0;
  let gradedCount = 0;

  const grades = questions.map((question, index) => {
    if (question.typeAttributes.grading === QuestionGrading.None) return true;

    gradedCount += 1;
    const isCorrect = gradeQuestion(question, answers[index]);
    if (isCorrect) correct += 1;
    return isCorrect;
  });

  return {
    grades,
    score: gradedCount === 0 ? 100 : Math.round((correct / gradedCount) * 100),
  };
}

export function getReviewIndication(
  question: QuizQuestion,
  answer: AnswerType,
  optionIndex?: number,
): string {
  if (question.typeAttributes.grading === QuestionGrading.None) return '';

  if (
    optionIndex !== undefined &&
    (question.type === QuestionResponse.MultipleChoice ||
      question.type === QuestionResponse.SelectAll)
  ) {
    const selected = Array.isArray(answer)
      ? answer.map(Number)
      : [Number(answer)];
    if (!selected.includes(optionIndex)) return '';
    return optionIsCorrect(question, optionIndex)
      ? CORRECT_CLASS
      : INCORRECT_CLASS;
  }

  return gradeQuestion(question, answer) ? CORRECT_CLASS : INCORRECT_CLASS;
}

export default function useQuizGrader() {
  const [grades, setGrades] = useState<boolean[]>([]);

  const getGrade = useCallback((index: number) => grades[index], [grades]);

  const gradeQuiz = useCallback(
    (questions: QuizQuestion[], answers: AnswerType[]) => {
      const result = calculateQuizGrade(questions, answers);
      setGrades(result.grades);
      return result.score;
    },
    [],
  );

  return { gradeQuiz, getGrade, getReviewIndication };
}
