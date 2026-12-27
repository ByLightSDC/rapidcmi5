import type { ZodType } from 'zod/v4';
import {
  CodeRunnerContentSchema,
  CTFContentSchema,
  DirectiveName,
  ScenarioContentSchema,
} from '../types/activities';
import { directiveSchemas } from './directiveValidators';

const baseFields = { rc5id: true, ksats: true, moveOnCriteria: true } as const;

/**
 * The schemas that the desktop tools check a block with before they write it.
 * They are the shared schemas, and each entry below is a difference from them.
 * Errors come in the order of the fields, so the picked fields keep the order
 * in which the tools have always reported them. This module has its own export,
 * because the index would bring it into the player and the web editor.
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
  // The name may be missing, and promptClassId is not checked.
  scenario: ScenarioContentSchema.pick({
    ...baseFields,
    uuid: true,
    name: true,
    promptClass: true,
    defaultClassId: true,
    cmi5QuizId: true,
  }).partial({ name: true }),
  // Only the fields that a team exercise uses are checked.
  consoles: ScenarioContentSchema.pick({
    ...baseFields,
    uuid: true,
    name: true,
  }),
};
