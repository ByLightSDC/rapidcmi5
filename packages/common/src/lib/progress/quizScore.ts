import {
  QuestionGrading,
  SlideActivityType,
  type AnswerType,
  type CTFQuestion,
  type QuizQuestion,
  type SlideActivityScore,
} from '../types/activities';
import { gradeQuestion } from '../utils/gradeQuestion';

export type ActivityQuestion = QuizQuestion | CTFQuestion;
type InteractionContent = {
  cmi5QuizId: string;
  questions: ActivityQuestion[];
};
type InteractionScoreData = { allAnswers: AnswerType[] };
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function getInteractionData(
  activityContent: unknown,
  scoreData: unknown,
): { content: InteractionContent; score: InteractionScoreData } | null {
  if (!isRecord(activityContent) || !isRecord(scoreData)) return null;
  if (
    typeof activityContent['cmi5QuizId'] !== 'string' ||
    !Array.isArray(activityContent['questions']) ||
    !Array.isArray(scoreData['allAnswers'])
  ) {
    return null;
  }

  return {
    content: activityContent as InteractionContent,
    score: scoreData as InteractionScoreData,
  };
}

export function answerSuccess(
  question: ActivityQuestion,
  answer: AnswerType | undefined,
  activityType: SlideActivityType,
): boolean | undefined {
  if (!isGradedQuestion(question)) return undefined;
  if (activityType === SlideActivityType.CTF) {
    return answer === question.typeAttributes.correctAnswer;
  }
  return gradeQuestion(question as QuizQuestion, answer);
}

function isGradedQuestion(question: ActivityQuestion): boolean {
  return question.typeAttributes.grading !== QuestionGrading.None;
}

/** Says whether no answer can be wrong. A pass mark means nothing then. */
export const acceptsEveryAnswer = (questions: unknown[]) =>
  questions.length > 0 &&
  questions.every(
    (question) =>
      isRecord(question) &&
      isRecord(question['typeAttributes']) &&
      question['typeAttributes']['grading'] === QuestionGrading.None,
  );

export function scoreAnswers(
  activityContent: unknown,
  scoreData: unknown,
  activityType = SlideActivityType.QUIZ,
  onError?: (reason: unknown) => void,
): SlideActivityScore {
  const data = getInteractionData(activityContent, scoreData);
  if (!data) return { raw: 0, min: 0, max: 100 };

  try {
    const gradedQuestions = data.content.questions.filter(isGradedQuestion);
    if (gradedQuestions.length === 0) {
      return { raw: 100, min: 0, max: 100 };
    }

    const correctAnswers = data.content.questions.reduce(
      (total, question, index) =>
        answerSuccess(question, data.score.allAnswers[index], activityType)
          ? total + 1
          : total,
      0,
    );

    return {
      raw: Math.round((correctAnswers / gradedQuestions.length) * 100),
      min: 0,
      max: 100,
    };
  } catch (error) {
    onError?.(error);
    return { raw: 0, min: 0, max: 100 };
  }
}
