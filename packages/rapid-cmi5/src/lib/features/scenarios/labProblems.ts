import { CourseAU, getStoredActivities } from '@rapid-cmi5/cmi5-build-common';

export const NO_CLASS_ID_ERROR = 'Enter a class ID';
export const MANY_LABS_ERROR =
  'This lesson has more than one lab. Keep one lab in each lesson.';
export const MIXED_LABS_ERROR =
  'Individual and team labs cannot run in the same lesson. Move one of them to another lesson.';
export const LESSON_BLOCKED_ERROR =
  'Learners cannot complete this lesson until you do.';

/** How many labs of each kind there are. A class lab counts as individual. */
export type LabCount = { individual: number; team: number };

export const countLabNames = (names: string[]): LabCount => ({
  individual: names.filter((name) => name === 'scenario').length,
  team: names.filter((name) => name === 'consoles').length,
});

/** Counts the labs in the text of a slide, which can also be missing. */
export const countLabs = (content: unknown): LabCount => {
  // Most slides have no lab, so their text is not parsed.
  if (
    typeof content !== 'string' ||
    !/:::(?:scenario|consoles)/.test(content)
  ) {
    return { individual: 0, team: 0 };
  }
  try {
    return countLabNames(getStoredActivities(content).map(({ name }) => name));
  } catch {
    return { individual: 0, team: 0 };
  }
};

export const addLabs = (counts: LabCount[]): LabCount => ({
  individual: counts.reduce((sum, { individual }) => sum + individual, 0),
  team: counts.reduce((sum, { team }) => sum + team, 0),
});

/**
 * Returns whether learners have to finish the slides of a lesson, as the
 * player decides it.
 */
export const isLessonRuleOn = (
  lesson?: Pick<CourseAU, 'moveOn' | 'moveOnCriteria'>,
): boolean =>
  lesson?.moveOnCriteria
    ? lesson.moveOnCriteria !== 'not-applicable'
    : lesson?.moveOn !== 'NotApplicable';

/** Returns what is wrong with the labs of a lesson together. */
export const getLabProblem = (
  { individual, team }: LabCount,
  isBlocking: boolean,
): string | undefined => {
  if (individual && team) {
    // The team lab does not start then, so its slide is never finished.
    return isBlocking
      ? `${MIXED_LABS_ERROR} ${LESSON_BLOCKED_ERROR}`
      : MIXED_LABS_ERROR;
  }
  return individual + team > 1 ? MANY_LABS_ERROR : undefined;
};

/** Returns whether a class lab, as it is stored, has no class to start with. */
export const isMissingClassId = (lab: Record<string, unknown>): boolean =>
  lab.promptClass === true && !String(lab.defaultClassId ?? '').trim();
