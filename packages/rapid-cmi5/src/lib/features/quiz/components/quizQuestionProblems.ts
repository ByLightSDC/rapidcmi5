import {
  QuestionGrading,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';
import { ENUM_GROUP, REQUIRED_ENTRY } from '@rapid-cmi5/ui';
import * as yup from 'yup';
import {
  hasManyCorrectOptions,
  isMissingCorrectOption,
  MANY_CORRECT_OPTIONS_ERROR,
  NO_CORRECT_ANSWER_ERROR,
  NO_CORRECT_OPTION_ERROR,
  readTrueFalse,
  StoredQuestion,
} from './quizQuestionRules';

export const NO_QUESTIONS = 'Add a question';
const NO_OPTIONS = 'Add an option';

const NUMBER_ERROR = 'Enter a number as the correct answer';
const ANSWER_ERRORS = [
  NUMBER_ERROR,
  NO_CORRECT_OPTION_ERROR,
  MANY_CORRECT_OPTIONS_ERROR,
  NO_CORRECT_ANSWER_ERROR,
];

/** The checks of one question, whose messages the author sees. */
export const questionSchema = yup
  .object()
  .shape({
    question: REQUIRED_ENTRY,
    type: ENUM_GROUP(QuestionResponse, true),
    typeAttributes: yup.object().shape({
      correctAnswer: yup.mixed(), // string or number
      grading: ENUM_GROUP(QuestionGrading, true),
      options: yup
        .array()
        .of(
          yup.object().shape({
            text: REQUIRED_ENTRY,
          }),
        )
        .typeError(NO_OPTIONS)
        .min(1, NO_OPTIONS),
    }),
  })
  .test('has-correct-option', (value, context) => {
    const question = [
      value?.type,
      value?.typeAttributes?.grading,
      value?.typeAttributes?.options,
    ] as const;
    const message = isMissingCorrectOption(...question)
      ? NO_CORRECT_OPTION_ERROR
      : hasManyCorrectOptions(...question) && MANY_CORRECT_OPTIONS_ERROR;
    return message
      ? context.createError({
          path: `${context.path ? `${context.path}.` : ''}typeAttributes.options`,
          message,
        })
      : true;
  });

/**
 * Returns the messages of a question by the path of their field. The first
 * message of a field counts, as in the form itself.
 */
export const getQuestionProblems = (
  question: StoredQuestion,
): Record<string, string> => {
  const problems: Record<string, string> = {};
  try {
    questionSchema.validateSync(question, { abortEarly: false });
  } catch (error) {
    if (!(error instanceof yup.ValidationError)) throw error;
    for (const { path = '', message } of error.inner) {
      problems[path] ??= message;
    }
  }
  if (
    question.type === QuestionResponse.Number &&
    question.typeAttributes?.grading !== QuestionGrading.None
  ) {
    const answer = String(question.typeAttributes?.correctAnswer ?? '').trim();
    if (!answer || !Number.isFinite(Number(answer))) {
      problems['typeAttributes.correctAnswer'] = NUMBER_ERROR;
    }
  }
  if (
    question.type === QuestionResponse.TrueFalse &&
    !readTrueFalse(question.typeAttributes?.correctAnswer)
  ) {
    problems['typeAttributes.correctAnswer'] = NO_CORRECT_ANSWER_ERROR;
  }
  if (
    (question.type === QuestionResponse.MultipleChoice ||
      question.type === QuestionResponse.SelectAll) &&
    !question.typeAttributes?.options?.length
  ) {
    problems['typeAttributes.options'] = NO_OPTIONS;
  }
  return problems;
};

/** Course checks also cover fields the author has not visited yet. */
export const getAnswerProblems = (
  question: StoredQuestion,
  isCtf = false,
): string[] => {
  const problems = getQuestionProblems(question);
  const messages: string[] = [];
  if (problems['question']) messages.push('Enter the question');
  const answer = question.typeAttributes?.correctAnswer;
  if (
    isCtf &&
    question.type === QuestionResponse.FreeResponse &&
    (answer == null || (typeof answer === 'string' && !answer.trim()))
  ) {
    messages.push('Enter an accepted flag');
  }
  const options = question.typeAttributes?.options;
  const choice =
    question.type === QuestionResponse.MultipleChoice ||
    question.type === QuestionResponse.SelectAll;
  if (choice && problems['typeAttributes.options'] === NO_OPTIONS) {
    messages.push(NO_OPTIONS);
  } else if (choice && Array.isArray(options)) {
    options.forEach((option, index) => {
      if (
        !option?.text ||
        typeof option.text !== 'string' ||
        !option.text.trim()
      ) {
        messages.push(`Enter text for option ${index + 1}`);
      }
    });
  }
  if (question.typeAttributes?.grading !== QuestionGrading.None) {
    messages.push(
      ...Object.values(problems).filter((message) =>
        ANSWER_ERRORS.includes(message),
      ),
    );
  }
  return messages;
};
