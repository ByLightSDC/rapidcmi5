import { META_LABEL_GROUP, REQUIRED_ERROR, requiredUuid } from '@rapid-cmi5/ui';
import * as yup from 'yup';

export const labUuid = requiredUuid('Enter a lab UUID');
export const classId = META_LABEL_GROUP.label('Class ID')
  .transform((value) =>
    typeof value === 'string' && !value.trim() ? '' : value,
  )
  .required('Enter a class ID');

const MIN_PASSING_SCORE = 0;
const MAX_PASSING_SCORE = 100;

export function getPassingScoreRangeError(score: unknown) {
  if (typeof score !== 'number') return undefined;
  if (score < MIN_PASSING_SCORE)
    return `There is a minimum value of ${MIN_PASSING_SCORE}`;
  if (score > MAX_PASSING_SCORE)
    return `There is a maximum value of ${MAX_PASSING_SCORE}`;
  return undefined;
}

export const passingScore = yup
  .number()
  .typeError('Must be an integer')
  .required(REQUIRED_ERROR)
  .integer('Must be an integer')
  .test('score-range', (value, context) => {
    const message = getPassingScoreRangeError(value);
    return message ? context.createError({ message }) : true;
  });

/** Checks read the saved course without mounting an activity form. */
export function storedFieldError(schema: yup.AnySchema, value: unknown) {
  try {
    schema.validateSync(value);
    return undefined;
  } catch (error) {
    if (!(error instanceof yup.ValidationError)) throw error;
    return error.message;
  }
}
