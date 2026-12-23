// KSAT (Knowledge, Skills, Abilities, and Tasks) Competency Framework Types

import z from 'zod/v4';

export const KSATElementSchema = z.object({
  element_identifier: z.string().optional(),
  element_type: z.enum(['task', 'knowledge', 'skill']).optional(),
  title: z.string().optional(),
  text: z.string().optional(),
  doc_identifier: z.string().optional(),
});

export type KSATElementType = z.infer<typeof KSATElementSchema>;
