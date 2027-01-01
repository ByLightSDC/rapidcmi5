import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod/v4';
import type { McpContext } from '../context';
import { askEditor } from '../rendererBridge';

const placeText = 'Where the slide is. Pass it to rc5_read_slide.';

const outline = z.object({
  course: z.string(),
  lessons: z.array(
    z.object({
      block: z.string(),
      lesson: z.string(),
      slides: z.array(
        z.object({ place: z.string().describe(placeText), slide: z.string() }),
      ),
    }),
  ),
  open: z
    .object({
      place: z.string(),
      lesson: z.string(),
      slide: z.string(),
      revision: z
        .string()
        .optional()
        .describe('The last read of the slide, while it stays as it was read.'),
    })
    .optional()
    .describe('The slide that the author has open.'),
});
export type OpenPlace = NonNullable<z.infer<typeof outline>['open']>;

/** The lessons and slides of the open course as the editor holds them now. */
export const readOutline = async (ctx: McpContext) =>
  outline.parse(await askEditor(ctx, 'course:outline'));

export const registerGetOutline = (server: McpServer, ctx: McpContext) =>
  server.registerTool(
    'rc5_get_outline',
    {
      title: 'Get course outline',
      description:
        'List the lessons and slides of the course that is open in the editor, in their order and with changes that are not saved yet. Use this for questions about the whole course or a lesson, and to find a slide by its title.',
      inputSchema: {},
      outputSchema: outline.shape,
      annotations: { readOnlyHint: true },
    },
    async () => {
      const course = await readOutline(ctx);
      return {
        content: [{ type: 'text', text: JSON.stringify(course) }],
        structuredContent: course,
      };
    },
  );
