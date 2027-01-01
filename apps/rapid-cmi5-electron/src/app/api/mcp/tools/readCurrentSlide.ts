import { z } from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { requestFromRenderer, RendererReply } from '../rendererBridge';
import type { McpContext } from '../context';

const readResult = z.object({
  markdown: z
    .string()
    .describe(
      'Markdown body of the current slide, including any unsaved edits.',
    ),
  revision: z
    .string()
    .optional()
    .describe(
      'Names this read. Pass it to rc5_update_current_slide as expectedRevision. It works for one suggestion, and only while the slide stays as it was read. It is missing when there is a problem.',
    ),
  problem: z
    .string()
    .optional()
    .describe(
      'Why the editor could not show the slide, and how the author corrects it. No edit can be suggested then, and the markdown can lack the newest edits.',
    ),
  target: z
    .object({
      project: z.string(),
      course: z.string(),
      lesson: z.string(),
      slide: z.string(),
      place: z
        .string()
        .describe('The place of the slide, as in the outline of the course.'),
    })
    .describe('Where the slide is, by the names that the author sees.'),
  lastSuggestion: z
    .enum(['waiting', 'applied', 'undone', 'declined', 'stale'])
    .optional()
    .describe(
      'What became of your last suggested edit. Stale means that the slide changed before the author applied it.',
    ),
});

type ReadCurrentSlideReply = RendererReply & z.infer<typeof readResult>;

export function registerReadCurrentSlide(server: McpServer, ctx: McpContext) {
  return server.registerTool(
    'rc5_read_current_slide',
    {
      title: 'Read current slide',
      description:
        "Read the markdown of the slide currently open in the editor. Use this when the user asks about 'this slide', 'the current slide', or wants to refer to whatever they're looking at right now. The returned markdown reflects live editor state and may include unsaved edits. If the editor could not show the slide, `problem` says so: tell the author what to correct. Read the slide again before each edit that you suggest, and to learn what the author did with the last one.",
      inputSchema: {},
      outputSchema: readResult.shape,
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      const win = ctx.getMainWindow();
      if (!win || win.isDestroyed()) {
        return {
          content: [
            {
              type: 'text',
              text: 'No editor window is currently available. The user may not have a course open.',
            },
          ],
          isError: true,
        };
      }

      const reply = await requestFromRenderer<ReadCurrentSlideReply>(win, {
        sendChannel: 'slide:readCurrent',
        replyChannel: 'slide:readCurrent:done',
      });

      if (!reply.ok) {
        return {
          content: [
            {
              type: 'text',
              text:
                reply.error ?? 'The editor failed to read the current slide.',
            },
          ],
          isError: true,
        };
      }

      const slide = readResult.parse(reply);
      const { markdown, ...about } = slide;
      return {
        content: [
          { type: 'text', text: markdown },
          { type: 'text', text: JSON.stringify(about) },
        ],
        structuredContent: slide,
      };
    },
  );
}
