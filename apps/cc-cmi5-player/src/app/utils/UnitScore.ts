import type { SlideActivityScore } from '@rapid-cmi5/cmi5-build-common';

import type { CourseAUProgress } from '../types/CourseAUProgress';

/** Averages the scores of the activities that count for the unit. */
export function calculateAverageScores({
  addedContent,
  progress,
}: Pick<
  CourseAUProgress,
  'addedContent' | 'progress'
>): SlideActivityScore | null {
  // A pass that does not need an added activity takes no score from it, until
  // the learner does what the activity asks for.
  const unscored = addedContent?.unscored ?? [];
  const scores = Object.entries(progress.activityStatus)
    .filter(
      ([key, status]) =>
        status.completed &&
        status.score &&
        (status.meetsCriteria || !unscored.includes(key)),
    )
    .map(([, status]) => status.score as SlideActivityScore);

  if (!scores.length) return null;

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
