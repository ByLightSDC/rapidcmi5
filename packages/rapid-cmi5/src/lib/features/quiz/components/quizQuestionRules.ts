import {
  BasicResponse,
  QuestionGrading,
  QuestionResponse,
  QuizOption,
  QuizQuestion,
} from '@rapid-cmi5/cmi5-build-common';

export const NO_CORRECT_OPTION_ERROR = 'Mark at least one option as correct';
export const MANY_CORRECT_OPTIONS_ERROR = 'Mark only one option as correct';
export const NO_CORRECT_ANSWER_ERROR = 'Choose the correct answer';
export const DEFAULT_MATCHING_QUESTION = 'Match the following:';

export type StoredOption = { text?: string | null; correct?: boolean | null };
export type StoredPair = { option?: string | null; response?: string | null };

/**
 * A question as a slide can hold it. The JSON can be edited by hand, so any
 * part of it can be missing or empty.
 */
export type StoredQuestion = Partial<Omit<QuizQuestion, 'typeAttributes'>> & {
  typeAttributes?: Partial<Omit<BasicResponse, 'options' | 'matching'>> & {
    options?: (StoredOption | null)[];
    matching?: (StoredPair | null)[];
  };
};

/** Returns whether a stored value is an object with fields. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Returns the fields of a stored value for an edit of one of them. A value
 * without fields, such as a list, has none to keep.
 */
export const fieldsOf = <T extends object>(
  value: T | null | undefined,
): Partial<T> => (isRecord(value) ? value : {});

/** Returns the entries of a stored list. A single entry counts as a list. */
export const listOf = <T>(list: T[] | T | null | undefined): T[] => {
  if (Array.isArray(list)) return list;
  return isRecord(list) ? [list] : [];
};

const hasText = (value: unknown): boolean =>
  typeof value === 'string' && value.trim() !== '';

/**
 * Returns whether a graded question with options cannot be answered correctly
 * because none of its options is marked as correct.
 * An option without text is reported first, on its own field, because an error
 * on the whole list would replace the error on that field.
 * The options can come from JSON that was edited by hand, so anything that is
 * not a list counts as no options and empty entries are skipped.
 */
export const isMissingCorrectOption = (
  type?: unknown,
  grading?: unknown,
  options?: unknown,
): boolean =>
  (type === QuestionResponse.MultipleChoice ||
    type === QuestionResponse.SelectAll) &&
  grading === QuestionGrading.Exact &&
  !(Array.isArray(options) ? options : []).some(
    (option: Partial<QuizOption> | null | undefined) =>
      option && (!option.text || option.correct === true),
  );

/**
 * Returns whether a graded multiple-choice question accepts more than one
 * answer. An option without text is reported first here too.
 */
export const hasManyCorrectOptions = (
  type?: unknown,
  grading?: unknown,
  options?: unknown,
): boolean => {
  if (
    type !== QuestionResponse.MultipleChoice ||
    grading !== QuestionGrading.Exact ||
    !Array.isArray(options)
  ) {
    return false;
  }
  const entries: Partial<QuizOption>[] = options.filter(Boolean);
  return (
    entries.every(({ text }) => text) &&
    entries.filter(({ correct }) => correct === true).length > 1
  );
};

/**
 * Returns the stored answer of a true or false question as the player reads
 * it, or nothing when no learner could match it.
 */
export const readTrueFalse = (
  answer: unknown,
): 'True' | 'False' | undefined => {
  const text = String(answer).trim().toLowerCase();
  if (text === 'true') return 'True';
  return text === 'false' ? 'False' : undefined;
};

/** Returns whether a question can be reused from the quiz bank. */
export const isCompleteQuestion = (
  stored: StoredQuestion,
): stored is QuizQuestion => {
  const { question, type, typeAttributes } = stored;
  if (!hasText(question) || !type) return false;
  switch (type) {
    case QuestionResponse.MultipleChoice:
    case QuestionResponse.SelectAll: {
      const options = listOf(typeAttributes?.options);
      return (
        options.length > 0 &&
        options.every((option) => hasText(option?.text)) &&
        options.some((option) => option?.correct)
      );
    }
    case QuestionResponse.TrueFalse:
      return readTrueFalse(typeAttributes?.correctAnswer) !== undefined;
    case QuestionResponse.Matching: {
      const pairs = listOf(typeAttributes?.matching);
      return (
        pairs.length > 0 &&
        pairs.every((pair) => hasText(pair?.option) && hasText(pair?.response))
      );
    }
    default:
      return Boolean(typeAttributes?.correctAnswer?.toString().trim());
  }
};

/**
 * Fills the empty entries of a list. An entry that is a text or a number has
 * no fields to keep, so it starts without any, as in older versions. An entry
 * that is a list itself stays as it is.
 */
const fillEntries = <T extends object>(
  list: (T | null)[] | undefined,
  empty: T,
): (Partial<T> | null)[] => {
  const entries = listOf(list);
  return entries.length > 0
    ? entries.map((entry) =>
        isRecord(entry) || Array.isArray(entry)
          ? entry
          : entry == null
            ? empty
            : {},
      )
    : list || [];
};

/**
 * Fills in what a question of its type needs, in the order in which older
 * versions of the form wrote it. It runs only when the author edits this
 * question, so that looking at a question never changes how it is graded.
 */
export const completeQuestion = (question: StoredQuestion): StoredQuestion => {
  const { type } = question;
  const typeAttributes = fieldsOf(question.typeAttributes);
  // A list in place of the attributes has no fields to fill in, so it stays.
  const isList = Array.isArray(question.typeAttributes);
  if (isList && type !== QuestionResponse.Matching) return question;
  switch (type) {
    case QuestionResponse.MultipleChoice:
    case QuestionResponse.SelectAll:
      return {
        ...question,
        typeAttributes: {
          ...typeAttributes,
          shuffleAnswers: typeAttributes.shuffleAnswers,
          options: fillEntries(typeAttributes.options, {
            text: null,
            correct: null,
          }),
        },
      };
    case QuestionResponse.Matching:
      return {
        ...question,
        question:
          question.question === ''
            ? DEFAULT_MATCHING_QUESTION
            : question.question,
        typeAttributes: isList
          ? question.typeAttributes
          : {
              ...typeAttributes,
              matching: fillEntries(typeAttributes.matching, {
                option: null,
                response: null,
              }),
            },
      };
    case QuestionResponse.TrueFalse: {
      const correctAnswer = readTrueFalse(typeAttributes.correctAnswer);
      return {
        ...question,
        typeAttributes: correctAnswer
          ? { ...typeAttributes, correctAnswer }
          : typeAttributes,
      };
    }
    default:
      return { ...question, typeAttributes };
  }
};
