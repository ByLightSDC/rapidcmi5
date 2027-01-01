import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod/v4';
import type { McpContext } from '../context';
import { askEditor } from '../rendererBridge';

const slide = z.object({
  markdown: z.string(),
  lesson: z.string(),
  slide: z.string(),
  isOpen: z.boolean().describe('Whether the author has this slide open.'),
});

export const registerReadSlide = (server: McpServer, ctx: McpContext) =>
  server.registerTool(
    'rc5_read_slide',
    {
      title: 'Read any slide',
      description:
        'Read the markdown of any slide of the open course by its place, with changes that are not saved yet. It gives no revision, so an edit cannot be suggested from it: use rc5_read_current_slide for that.',
      inputSchema: {
        place: z
          .string()
          .describe(
            'The place of the slide from rc5_get_outline, such as "1.2.3".',
          ),
      },
      outputSchema: slide.shape,
      annotations: { readOnlyHint: true },
    },
    async ({ place }) => {
      const found = slide.parse(await askEditor(ctx, 'slide:read', { place }));
      const { markdown, ...about } = found;
      return {
        content: [
          { type: 'text', text: markdown },
          { type: 'text', text: JSON.stringify(about) },
        ],
        structuredContent: found,
      };
    },
  );
