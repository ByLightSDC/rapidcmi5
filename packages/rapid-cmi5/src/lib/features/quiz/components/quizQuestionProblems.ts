import {
  QuestionGrading,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';
import { ENUM_GROUP, REQUIRED_ENTRY } from '@rapid-cmi5/ui';
import * as yup from 'yup';
import {
  hasManyCorrectOptions,
  isMissingCorrectOption,
  listOf,
  MANY_CORRECT_OPTIONS_ERROR,
  NO_CORRECT_ANSWER_ERROR,
  NO_CORRECT_OPTION_ERROR,
  readTrueFalse,
  StoredQuestion,
} from './quizQuestionRules';

export const NO_QUESTIONS = 'Add a question';
const NO_OPTIONS = 'Add an option';

const NUMBER_ERROR = 'Enter a number as the correct answer';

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
  isCtf = false,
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
  const { type, typeAttributes } = question;
  if (typeAttributes?.grading !== QuestionGrading.None) {
    const answer = typeAttributes?.correctAnswer;
    if (
      type === QuestionResponse.FreeResponse &&
      !String(answer ?? '').trim()
    ) {
      problems['typeAttributes.correctAnswer'] = isCtf
        ? 'Enter an accepted flag'
        : 'Enter the correct answer';
    }
    if (type === QuestionResponse.Number) {
      const text = String(answer ?? '').trim();
      if (!text || !Number.isFinite(Number(text))) {
        problems['typeAttributes.correctAnswer'] = NUMBER_ERROR;
      }
    }
    if (type === QuestionResponse.TrueFalse && !readTrueFalse(answer)) {
      problems['typeAttributes.correctAnswer'] = NO_CORRECT_ANSWER_ERROR;
    }
    if (type === QuestionResponse.Matching) {
      const pairs = listOf(typeAttributes?.matching);
      const incomplete = pairs.findIndex(
        (pair) =>
          !String(pair?.option ?? '').trim() ||
          !String(pair?.response ?? '').trim(),
      );
      if (!pairs.length) problems['typeAttributes.matching'] = 'Add a pair';
      else if (incomplete >= 0)
        problems['typeAttributes.matching'] = `Complete pair ${incomplete + 1}`;
    }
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
  const problems = getQuestionProblems(question, isCtf);
  const messages: string[] = [];
  if (problems['question']) messages.push('Enter the question');
  const answer = problems['typeAttributes.correctAnswer'];
  if (answer) messages.push(answer);
  const matching = problems['typeAttributes.matching'];
  if (matching) messages.push(matching);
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
  const optionError = problems['typeAttributes.options'];
  if (
    optionError === NO_CORRECT_OPTION_ERROR ||
    optionError === MANY_CORRECT_OPTIONS_ERROR
  ) {
    messages.push(optionError);
  }
  return messages;
};
