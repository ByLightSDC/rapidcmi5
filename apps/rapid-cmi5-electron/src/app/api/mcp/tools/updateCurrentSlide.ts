import { z } from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { requestFromRenderer, RendererReply } from '../rendererBridge';
import type { McpContext } from '../context';
import {
  formatValidationError,
  validateDirectivesInMarkdown,
} from '../directiveValidation';

interface SuggestReply extends RendererReply {
  status: 'waiting' | 'unchanged';
  hasReplacedEarlier?: boolean;
}

function answerOf({ status, hasReplacedEarlier }: SuggestReply): string {
  if (status === 'unchanged') {
    return 'Nothing to change: the slide already has this text.';
  }
  const answer =
    'The suggested edit is waiting for the author. The slide has not changed.';
  return hasReplacedEarlier
    ? `${answer} It replaced your earlier suggestion, which was not applied.`
    : answer;
}

export function registerUpdateCurrentSlide(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    'rc5_update_current_slide',
    {
      title: 'Suggest an edit of the current slide',
      description:
        "Suggest a new text for the slide currently open in the editor. Use this for any 'update', 'rewrite', 'improve', 'fix', or 'add to' request targeting the current slide. This does NOT change the slide: the author sees the suggestion beside the slide and applies or declines it, and also saves the course. It answers at once and does not wait for the author, so tell the author that a suggestion is waiting, never that the slide was changed. A new suggestion replaces one that still waits. Text that the editor cannot show is refused with a reason; correct it and suggest it again with the same revision.",
      inputSchema: {
        markdown: z
          .string()
          .describe(
            'The full new markdown of the current slide. PRESERVE any existing YAML frontmatter (between `---` markers at the top) unless the user explicitly asked to change it. Start from the text that rc5_read_current_slide returned.',
          ),
        expectedRevision: z
          .string()
          .describe(
            'The revision from your last rc5_read_current_slide. A suggestion for a slide that has changed since then is refused.',
          ),
      },
      outputSchema: {
        ok: z.boolean(),
        status: z.enum(['waiting', 'unchanged']),
      },
      annotations: {
        destructiveHint: false,
      },
    },
    async ({ markdown, expectedRevision }) => {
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

      const validation = validateDirectivesInMarkdown(markdown);
      if (!validation.ok) {
        return {
          content: [
            {
              type: 'text',
              text: formatValidationError(
                'The slide markdown contains malformed activity directives:',
                validation.errors,
              ),
            },
          ],
          isError: true,
        };
      }

      const reply = await requestFromRenderer<SuggestReply>(win, {
        sendChannel: 'slide:suggest',
        replyChannel: 'slide:suggest:done',
        payload: { markdown, expectedRevision },
      });

      if (!reply.ok) {
        return {
          content: [
            {
              type: 'text',
              text:
                reply.error ?? 'The editor could not take the suggested edit.',
            },
          ],
          isError: true,
        };
      }

      return {
        content: [{ type: 'text', text: answerOf(reply) }],
        structuredContent: { ok: true, status: reply.status },
      };
    },
  );
}
