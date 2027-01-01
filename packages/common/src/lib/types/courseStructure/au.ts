import z from 'zod/v4';
import { KSATElementSchema } from '../activities/ksat';
import { SlideSchema } from './slide';
import { MoveOnCriteriaEnum } from '../activities/baseActivity';

export const CourseAuSchema = z.object({
  auName: z.string().describe('Human-readable AU/lesson name.'),
  // An author can delete the value and leave the rest of the line, which must not
  // hide the course.
  keptId: z
    .preprocess(
      (value) => (value === null || value === '' ? undefined : value),
      z.string().optional(),
    )
    .optional()
    .describe(
      'Written by the editor when a lesson is renamed. Keep it when a course moves with its courseId, and leave it out of a new course.',
    ),
  assetsPath: z.string().optional(),
  description: z.string().optional(),
  promptClassId: z.boolean().optional(),
  defaultClassId: z.string().optional(),
  // Older courses can carry a rule the editor does not offer.
  moveOn: z.string().optional(),
  slides: z.array(SlideSchema),
  title: z.string().optional(),
  rangeosScenarioName: z.string().optional(),
  rangeosScenarioUUID: z.string().optional(),
  rangeosScenarioDraftUUID: z.string().optional(),
  teamSSOEnabled: z.boolean().optional(),
  dirPath: z
    .string()
    .describe(
      'AU folder name relative to the course root, lowercase with dashes, e.g. "introduction".',
    ),
  ksats: z.array(KSATElementSchema).optional(),
  moveOnCriteria: z.enum(MoveOnCriteriaEnum).optional(),
  slideDwellSeconds: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      'Seconds a learner must stay on a slide without activities before it is credited, unless they scroll to the bottom first. Defaults to 60; 0 credits a slide as soon as it is viewed.',
    ),
});

export const DEFAULT_SLIDE_DWELL_SECONDS = 60;

export type CourseAU = z.infer<typeof CourseAuSchema>;

export const moveOnValues = {
  completed: 'Completed',
  passed: 'Passed',
  'completed-and-passed': 'CompletedAndPassed',
  'not-applicable': 'NotApplicable',
  'completed-or-passed': 'CompletedOrPassed',
} as const;

/** Returns the rule written to the manifest, including rules from older courses. */
export function lessonMoveOn(
  lesson?: Pick<CourseAU, 'moveOn' | 'moveOnCriteria'>,
) {
  if (lesson?.moveOnCriteria)
    return moveOnValues[lesson.moveOnCriteria] ?? 'CompletedOrPassed';
  return lesson?.moveOn || 'CompletedOrPassed';
}
