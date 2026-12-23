import { useCallback, useState } from 'react';
import { gradeQuestion, QuestionGrading } from '@rapid-cmi5/cmi5-build-common';
import type { AnswerType, QuizQuestion } from '@rapid-cmi5/cmi5-build-common';

export { gradeQuestion };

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

  return { gradeQuiz, getGrade };
}
