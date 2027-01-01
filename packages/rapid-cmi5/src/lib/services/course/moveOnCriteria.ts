import {
  moveOnValues,
  MoveOnCriteriaEnum,
} from '@rapid-cmi5/cmi5-build-common';

/** The rule of a lesson that stores none. The export writes it out. */
export const defaultMoveOn = 'completed-or-passed';

export type LessonRule = MoveOnCriteriaEnum | typeof defaultMoveOn;

const names: [LessonRule, string][] = [
  [defaultMoveOn, 'Completed or passed'],
  [MoveOnCriteriaEnum.Completed, 'Completed'],
  [MoveOnCriteriaEnum.Passed, 'Passed'],
  [MoveOnCriteriaEnum.CompletedAndPassed, 'Completed and passed'],
  [MoveOnCriteriaEnum.NotApplicable, 'Not applicable'],
];

/** Names the rule of a lesson in words. A value of another kind stays as it is. */
export const moveOnName = (rule: unknown = defaultMoveOn) =>
  names.find(([value]) => value === rule)?.[1] ?? String(rule);

/** Every rule that a lesson can have, with its name. */
export const lessonMoveOnOptions = names.map(([rule, label]) => ({
  rule,
  value: moveOnValues[rule],
  label,
}));
