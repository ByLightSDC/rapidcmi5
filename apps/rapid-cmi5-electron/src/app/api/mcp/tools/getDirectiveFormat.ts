import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { blockGuide } from '@rapid-cmi5/cmi5-build-common';

const text = `These are all the parts that you can add to a slide. What the author has there in another form stays in that form, or goes: change only the text inside. To add a row to an existing HTML table, copy a similar row and change its cell text. A quiz or a lab that is stored as JSON is changed in its JSON, never written anew: keep its IDs and fields, and give a new question an ID of its own. A new lab stays empty until the author picks it.

${blockGuide}`;

/** Gives one page on all blocks. The tool has its name from the time when each had a page. */
export function registerGetDirectiveFormat(server: McpServer) {
  return server.registerTool(
    'rc5_get_directive_format',
    {
      title: 'How to write a slide',
      description:
        'One page on what a slide can have and how to write it: quizzes, labs, boxes, steps, tabs. Read it once before you add such a block.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async () => ({ content: [{ type: 'text', text }] }),
  );
}
