import type {
  SlideActivityScore,
  SlideActivityStatus,
} from '../types/activities';

import type {
  CourseAUProgress,
  SlideActivityMetadata,
} from './CourseAUProgress';

import { acceptsEveryAnswer } from './quizScore';
import { SlideActivityType } from '../types/activities';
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

function isSurvey(meta?: SlideActivityMetadata) {
  return (
    meta?.type === SlideActivityType.QUIZ &&
    acceptsEveryAnswer(meta.questions ?? [])
  );
}

// Older records include full marks for surveys. Keep the record as it was.
export function activityGrade(
  unit: CourseAUProgress,
  key: string,
  status: SlideActivityStatus,
) {
  const id = readActivityId(key, status.slideGuid);
  const meta =
    id === undefined
      ? undefined
      : unit.slideActivitiesMeta[status.slideGuid]?.[id];
  if (isSurvey(meta)) return undefined;
  return readPassedScore(status) ?? status.score;
}

/** The grade of a lesson is the average of the activities that count. */
export function averageScore(
  courseAUProgress: CourseAUProgress,
  masteryScore?: number,
): SlideActivityScore | null {
  const scores = countedActivities(courseAUProgress)
    .map(([key, status]) => activityGrade(courseAUProgress, key, status))
    .filter((score) => score !== undefined);

  if (!scores.length) {
    // With mastery the LMS requires a score even when there is nothing to grade.
    const { moveOn } = courseAUProgress.courseStructure;
    if (
      masteryScore !== undefined &&
      (moveOn === 'Passed' || moveOn === 'CompletedAndPassed') &&
      Object.values(courseAUProgress.slideActivitiesMeta).every((slide) =>
        Object.values(slide).every(isSurvey),
      )
    )
      return { raw: 100, min: 0, max: 100, scaled: 1 };
    return null;
  }

  const total = scores.reduce<{ raw: number; min: number; max: number }>(
    (sum, score) => ({
      raw: sum.raw + score.raw,
      min: sum.min + score.min,
      max: sum.max + score.max,
    }),
    { raw: 0, min: 0, max: 0 },
  );

  const raw = Math.round(total.raw / scores.length);
  const min = Math.round(total.min / scores.length);
  const max = Math.round(total.max / scores.length);

  // scaled is derived rather than averaged separately, so the emitted
  // ResultScore cannot contradict itself.
  return { raw, min, max, scaled: max > 0 ? raw / max : 0 };
}
