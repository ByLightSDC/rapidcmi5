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
  isMissingCorrectOption,
  NO_CORRECT_ANSWER_ERROR,
  NO_CORRECT_OPTION_ERROR,
  readTrueFalse,
  StoredQuestion,
} from './quizQuestionRules';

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
    return isMissingCorrectOption(
      value?.type,
      value?.typeAttributes?.grading,
      value?.typeAttributes?.options,
    )
      ? context.createError({
          path: `${context.path ? `${context.path}.` : ''}typeAttributes.options`,
          message: NO_CORRECT_OPTION_ERROR,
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
