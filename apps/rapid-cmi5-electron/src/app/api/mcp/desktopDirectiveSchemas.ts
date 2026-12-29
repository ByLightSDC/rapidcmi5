import { z, type ZodType } from 'zod/v4';
import {
  CodeRunnerContentSchema,
  CTFContentSchema,
  DirectiveName,
  directiveSchemas,
  ScenarioContentSchema,
} from '@rapid-cmi5/cmi5-build-common';

const baseFields = { rc5id: true, ksats: true, moveOnCriteria: true } as const;

const labNameMessage =
  'This lab has no scenario name. If it was already on the slide, that lab is the cause and not your new text: tell the author to choose its scenario in the form of the lab. For a new lab, ask the author for the name. Do not make one up.';
/** A lesson leaves out a lab without a name, and finds a team lab by its name. */
const labName = z
  .string({
    // A value of another kind keeps the usual message.
    error: ({ input }) => (input == null ? labNameMessage : undefined),
  })
  .regex(/\S/, labNameMessage);

/**
 * The schemas that the desktop tools check a block with before they write it.
 * They are the shared schemas, and each entry below is a difference from them.
 * Errors come in the order of the fields, so the picked fields keep the order
 * in which the tools have always reported them.
 */
export const desktopDirectiveSchemas: Record<DirectiveName, ZodType> = {
  ...directiveSchemas,
  // The passing score is a percentage.
  ctf: CTFContentSchema.extend({
    passingScore: CTFContentSchema.shape.passingScore.min(0).max(100),
  }),
  // The code may not be empty.
  codeRunner: CodeRunnerContentSchema.extend({
    evaluator: CodeRunnerContentSchema.shape.evaluator.min(1),
    student: CodeRunnerContentSchema.shape.student.min(1),
  }),
  // The name may not be blank, and promptClassId is not checked.
  scenario: ScenarioContentSchema.pick({
    ...baseFields,
    uuid: true,
    name: true,
    promptClass: true,
    defaultClassId: true,
    cmi5QuizId: true,
  }).extend({ name: labName }),
  // Only the fields that a team exercise uses are checked. The name may not be
  // blank.
  consoles: ScenarioContentSchema.pick({
    ...baseFields,
    uuid: true,
    name: true,
  }).extend({ name: labName }),
};
