import {
  readPassedScore,
  type SlideActivityStatus,
  type CourseAUProgress,
} from '@rapid-cmi5/cmi5-build-common';
export {
  countedActivities,
  readScaledScore,
  readStoredScore,
  readPassedScore,
} from '@rapid-cmi5/cmi5-build-common';

/**
 * Tells if the pass of an activity stands although its latest attempt failed.
 * This does not depend on whether the score of the pass can be read.
 */
export function isLowerRetake(status?: SlideActivityStatus): boolean {
  return status?.passedScore !== undefined;
}

/**
 * Tells if the unit still waits for a pass after a lower retake. The first pass
 * that the LMS accepts is final, so a repeated report waits for the last one.
 */
export function waitsForPass(unit: CourseAUProgress): boolean {
  return (
    unit.courseStructure.moveOn !== 'NotApplicable' &&
    Object.values(unit.progress.activityStatus).some((status) =>
      isLowerRetake(status),
    )
  );
}

/**
 * Prepares a stored result for the opened lesson. When the score of the pass is
 * missing or unreadable, the latest score takes its place, so that the next pass
 * still counts as one after a lower retake. An activity that no longer has to be
 * passed counts with its latest score and waits for nothing.
 */
export function restorePassedScore(
  status: SlideActivityStatus,
  needsPass: boolean,
): SlideActivityStatus {
  const { passedScore, ...latest } = status;
  const { passedAt, completedAt } = latest;
  const isLower =
    isLowerRetake(status) ||
    (!!passedAt && !!completedAt && completedAt > passedAt);
  return isLower && needsPass
    ? { ...latest, passedScore: readPassedScore(status) ?? latest.score }
    : latest;
}
