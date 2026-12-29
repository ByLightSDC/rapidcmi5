import {
  QuestionGrading,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';
import {
  ENUM_GROUP,
  REQUIRED_ENTRY,
  SPECIFY_AT_LEAST_ONE_ERROR,
} from '@rapid-cmi5/ui';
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

const ANSWER_ERRORS = [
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
        .typeError(SPECIFY_AT_LEAST_ONE_ERROR)
        .min(1, SPECIFY_AT_LEAST_ONE_ERROR),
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
    question.type === QuestionResponse.TrueFalse &&
    !readTrueFalse(question.typeAttributes?.correctAnswer)
  ) {
    problems['typeAttributes.correctAnswer'] = NO_CORRECT_ANSWER_ERROR;
  }
  return problems;
};

/**
 * Returns the messages of a graded question about its right answer, for a list
 * of problems outside the form.
 */
export const getAnswerProblems = (question: StoredQuestion): string[] =>
  question.typeAttributes?.grading === QuestionGrading.None
    ? []
    : Object.values(getQuestionProblems(question)).filter((message) =>
        ANSWER_ERRORS.includes(message),
      );
