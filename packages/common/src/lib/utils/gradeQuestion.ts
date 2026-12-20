import { QuestionResponse } from '../types/activities/quiz';
import type { AnswerType, QuizQuestion } from '../types/activities/quiz';

export function optionIsCorrect(
  question: QuizQuestion,
  index: number,
): boolean {
  return question.typeAttributes.options?.[index]?.correct === true;
}

function gradeChoice(
  question: QuizQuestion,
  answer: AnswerType | undefined,
): boolean {
  if (answer === null || answer === undefined || Array.isArray(answer)) {
    return false;
  }

  const index = Number(answer);
  return Number.isInteger(index) && optionIsCorrect(question, index);
}

function gradeSelectAll(
  question: QuizQuestion,
  answer: AnswerType | undefined,
): boolean {
  if (!Array.isArray(answer) || !question.typeAttributes.options) return false;

  const selected = new Set(answer.map(Number));
  const correct = new Set(
    question.typeAttributes.options.flatMap((option, index) =>
      option.correct ? [index] : [],
    ),
  );

  return (
    selected.size === correct.size &&
    [...selected].every((index) => correct.has(index))
  );
}

function gradeNumber(
  question: QuizQuestion,
  answer: AnswerType | undefined,
): boolean {
  if (answer === null || answer === undefined || Array.isArray(answer)) {
    return false;
  }

  const answerText = String(answer).trim();
  const correctText = String(question.typeAttributes.correctAnswer).trim();
  if (!answerText || !correctText) return false;

  const answerNumber = Number(answerText);
  const correctNumber = Number(correctText);
  return (
    Number.isFinite(answerNumber) &&
    Number.isFinite(correctNumber) &&
    answerNumber === correctNumber
  );
}

function gradeText(
  question: QuizQuestion,
  answer: AnswerType | undefined,
): boolean {
  if (answer === null || answer === undefined || Array.isArray(answer)) {
    return false;
  }

  return (
    String(answer).trim().toLowerCase() ===
    String(question.typeAttributes.correctAnswer).trim().toLowerCase()
  );
}

function gradeMatching(
  question: QuizQuestion,
  answer: AnswerType | undefined,
): boolean {
  if (!Array.isArray(answer)) return false;

  const pairs = question.typeAttributes.matching ?? [];
  return (
    pairs.length > 0 &&
    answer.length === pairs.length &&
    pairs.every((pair, index) => answer[index] === pair.response)
  );
}

export function gradeQuestion(
  question: QuizQuestion,
  answer: AnswerType | undefined,
): boolean {
  switch (question.type) {
    case QuestionResponse.MultipleChoice:
      return gradeChoice(question, answer);
    case QuestionResponse.SelectAll:
      return gradeSelectAll(question, answer);
    case QuestionResponse.Number:
      return gradeNumber(question, answer);
    case QuestionResponse.FreeResponse:
    case QuestionResponse.TrueFalse:
      return gradeText(question, answer);
    case QuestionResponse.Matching:
      return gradeMatching(question, answer);
    default:
      return false;
  }
}
