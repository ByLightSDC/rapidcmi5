import {
  QuestionGrading,
  QuestionResponse,
  QuizOption,
} from '@rapid-cmi5/cmi5-build-common';

export const NO_CORRECT_OPTION_ERROR = 'Mark at least one option as correct';

/**
 * Returns whether a graded multiple-choice question cannot be answered
 * correctly because none of its options is marked as correct.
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
  type === QuestionResponse.MultipleChoice &&
  grading === QuestionGrading.Exact &&
  !(Array.isArray(options) ? options : []).some(
    (option: Partial<QuizOption> | null | undefined) =>
      option && (!option.text || option.correct === true),
  );
