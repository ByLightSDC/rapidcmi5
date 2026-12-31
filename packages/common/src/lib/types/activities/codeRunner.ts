// Ensure that whenever the types change ./utils/ajv-schema-generator.sh is ran

import z from 'zod/v4';
import { BaseActivitySchema } from './baseActivity';

export const defaultCodeDescription = '';

export const CodeRunnerContentSchema = BaseActivitySchema.extend({
  title: z.string(),
  description: z.string(),
  evaluator: z.string(),
  student: z.string(),
  cmi5QuizId: z.string(),
  programmingLanguage: z.string(),
  languageVersion: z.string(),
});

export type CodeRunnerContent = z.infer<typeof CodeRunnerContentSchema>;

export const CodeRunnerSubmitResponseSchema = z.object({
  isSuccess: z.boolean(),
  message: z.string(),
});

export type CodeRunnerSubmitResponse = z.infer<
  typeof CodeRunnerSubmitResponseSchema
>;
