import { z } from 'zod/v4';

const title = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^\r\n]*$/, 'A title is one line.');

export const LessonOutlineSchema = z.object({
  title,
  goal: z
    .string()
    .trim()
    .min(1)
    .describe('What the learner can do after the lesson.'),
  lab: z
    .string()
    .optional()
    .describe(
      'The ID of a lab from rc5_find_lab. Leave it out if the author picked the lab.',
    ),
  slides: z
    .array(
      z.object({
        title,
        goal: z.string().trim().min(1).describe('The one idea of the slide.'),
        practice: z
          .enum(['quiz', 'lab'])
          .optional()
          .describe('What the learner does on this slide, if anything.'),
      }),
    )
    .min(1),
});
export type LessonOutline = z.infer<typeof LessonOutlineSchema>;

/** Says what is wrong with an outline before the author sees it. */
export function outlineProblems({ slides }: LessonOutline): string[] {
  const problems: string[] = [];
  const titles = slides.map(({ title }) => title.toLowerCase());
  if (new Set(titles).size !== titles.length)
    problems.push('Two slides have the same title.');
  // The player starts one lab for a lesson.
  if (slides.filter(({ practice }) => practice === 'lab').length > 1)
    problems.push('A lesson has room for one lab.');
  return problems;
}
