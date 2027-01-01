import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  LessonOutlineSchema,
  type DraftAnswer,
  type LessonOutline,
} from '@rapid-cmi5/cmi5-build-common';
import { z } from 'zod/v4';

const resultOf = ({ text, isError }: DraftAnswer): CallToolResult => ({
  content: [{ type: 'text', text }],
  isError,
});

/** The tools with which an assistant writes a lesson. They fill the draft and change nothing in the course. */
export function registerLessonTools(
  server: McpServer,
  draft: {
    course?: (
      outline: LessonOutline,
      previousLesson?: number,
    ) => Promise<DraftAnswer>;
    propose: (outline: LessonOutline) => DraftAnswer | Promise<DraftAnswer>;
    write: (
      number: number,
      text: string,
      verify?: string,
      about?: number[],
    ) => Promise<DraftAnswer>;
    findLabs?: (words: string) => Promise<DraftAnswer>;
  },
): void {
  const { findLabs } = draft;
  server.registerTool(
    'rc5_propose_outline',
    {
      title: 'Propose the outline of a lesson',
      description:
        'Show the author the outline of a new lesson, before any slide is written. Count two minutes for a slide and one for a question, and give about half of the time to practice. If that is too long, leave out special cases and second methods. Use it again when the author wants another outline. The answer says how slides are written.',
      inputSchema: draft.course
        ? {
            ...LessonOutlineSchema.omit({ lab: true }).shape,
            previousLesson: z
              .number()
              .int()
              .positive()
              .optional()
              .describe(
                'For a revision, copy the previousLesson number from the original plan, even after a rename or move. Omit it for a new lesson.',
              ),
            course: z
              .boolean()
              .optional()
              .describe(
                'For a whole course set true and call this once per lesson in order. End the answer after the last lesson.',
              ),
          }
        : findLabs
          ? LessonOutlineSchema.shape
          : LessonOutlineSchema.omit({ lab: true }).shape,
      annotations: { destructiveHint: false },
    },
    async (
      outline: LessonOutline & { course?: boolean; previousLesson?: number },
    ) => {
      const plan = LessonOutlineSchema.parse(outline);
      return resultOf(
        await (draft.course && 'course' in outline && outline.course
          ? draft.course(plan, outline.previousLesson)
          : draft.propose(plan)),
      );
    },
  );
  server.registerTool(
    'rc5_write_slide',
    {
      title: 'Write a slide of the lesson',
      description:
        'Write one slide of the outline that the author agreed to. Call it for every slide in the same answer. A slide with a fault is not taken, and the answer says why. A slide that is written again replaces the earlier one.',
      // The text stands alone here. In a list of slides, assistants sometimes
      // forget to escape it, and the whole lesson is lost.
      inputSchema: {
        verify: z
          .string()
          .max(400)
          .optional()
          .describe('Exact sentence that needs confirmation by the author.'),
        about: z
          .array(z.number().int().positive())
          .max(100)
          .optional()
          .describe(
            'For each quiz question, the number of the slide it asks about.',
          ),
        number: z.number().int().describe('Its number in the outline.'),
        markdown: z
          .string()
          .describe(
            'The text below the title, in the form that rc5_propose_outline gave: Markdown, a quiz in :::quiz with a ### line for each question, the lab as :::lab.',
          ),
      },
      annotations: { destructiveHint: false },
    },
    async ({ number, markdown, verify, about }) =>
      resultOf(await draft.write(number, markdown, verify, about)),
  );
  if (!findLabs) return;
  server.registerTool(
    'rc5_find_lab',
    {
      title: 'Find a lab',
      description: draft.course
        ? 'Search by lab name. Gives names only. The author picks a lab in the editor. Never invent what learners do.'
        : 'Search the labs that the author can use by words of their name. Gives ID, name and description. Use it only when the author wants a lab and has not picked one.',
      inputSchema: { words: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ words }) => resultOf(await findLabs(words)),
  );
}
