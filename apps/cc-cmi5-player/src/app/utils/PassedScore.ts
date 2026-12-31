import type {
  SlideActivityScore,
  SlideActivityStatus,
} from '@rapid-cmi5/cmi5-build-common';

import type { CourseAUProgress } from '../types/CourseAUProgress';

import { readActivityId } from './ActivityStatusKey';

// The omission belongs only to the metadata parsed for this visit.
export const omittedActivities = new WeakMap<
  CourseAUProgress['slideActivitiesMeta'][string],
  Set<string>
>();

// Omitted activities can still be handed in. Keep their attempts in the record,
// but only a pass belongs in the lesson score and its breakdown.
export function countedActivities(unit: CourseAUProgress) {
  return Object.entries(unit.progress.activityStatus).filter(
    ([key, status]) => {
      if (!status.completed) return false;
      if (status.passed) return true;
      const activities = unit.slideActivitiesMeta[status.slideGuid];
      const skipped = omittedActivities.get(activities);
      if (!skipped) return true;
      const id = readActivityId(key, status.slideGuid);
      return (
        id === undefined ||
        !skipped.has(id) ||
        Object.prototype.hasOwnProperty.call(activities, id)
      );
    },
  );
}

function isFiniteNumber(value: unknown): value is number {
  return Number.isFinite(value);
}

function isScore(value: unknown): value is SlideActivityScore {
  if (typeof value !== 'object' || value === null) return false;
  const { raw, min, max } = value as Record<string, unknown>;
  return (
    isFiniteNumber(raw) &&
    isFiniteNumber(min) &&
    isFiniteNumber(max) &&
    min >= 0 &&
    min < max &&
    min <= raw &&
    raw <= max
  );
}

export function readScaledScore(value: unknown): number | undefined {
  return isFiniteNumber(value) && value >= 0 && value <= 1 ? value : undefined;
}

/** A stored grade needs its raw score and bounds. The scale is optional. */
export function readStoredScore(
  value: unknown,
): SlideActivityScore | undefined {
  if (!isScore(value)) return undefined;
  const { raw, min, max, scaled } = value;
  return readScaledScore(scaled) === scaled ? value : { raw, min, max };
}

/**
 * Reads the score that earned the pass of an activity. It is stored only while
 * the latest attempt is a lower one, and any other value counts as missing.
 */
export function readPassedScore(
  status?: SlideActivityStatus,
): SlideActivityScore | undefined {
  return status?.passed ? readStoredScore(status.passedScore) : undefined;
}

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
