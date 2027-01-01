import fs from 'fs';
import path from 'path';
import { createInterface } from 'readline';
import { z } from 'zod/v4';
import { PASSWORD_VARIABLE } from '../mcp/toolAccess';
import { CHAT_SERVER, chatTools } from './chatTools';
import type { Assistant, Connection, Link } from './connection';
import { instructions } from './instructions';
import {
  AssistantFailure,
  limitReached,
  noAnswer,
  notSignedIn,
} from './problems';
import { endsWith } from './programs';

/**
 * Claude gets no tool of its own and reads no settings, so nothing that the
 * author has set up for other work comes into the chat. Only the tools of the
 * chat are allowed, and nobody is asked about another one. The conversation is
 * not kept on the disk.
 */
const optionsOf = (toolsFile: string, instructionsFile: string) => [
  '--print',
  ...['--input-format', 'stream-json'],
  ...['--output-format', 'stream-json'],
  '--verbose',
  '--include-partial-messages',
  ...['--tools', ''],
  ...['--setting-sources', ''],
  '--strict-mcp-config',
  ...['--mcp-config', toolsFile],
  ...['--permission-mode', 'dontAsk'],
  ...['--permission-prompts', 'none'],
  '--allowedTools',
  chatTools.map((tool) => `mcp__${CHAT_SERVER}__${tool}`).join(','),
  '--disable-slash-commands',
  '--no-session-persistence',
  ...['--system-prompt-file', instructionsFile],
];

/** The lines of Claude that the chat uses. It writes many others. */
const line = z.union([
  z.object({
    type: z.literal('stream_event'),
    event: z.object({
      type: z.literal('content_block_delta'),
      delta: z.object({ type: z.literal('text_delta'), text: z.string() }),
    }),
  }),
  z.object({
    type: z.literal('stream_event'),
    event: z.object({
      type: z.literal('content_block_start'),
      content_block: z.object({ type: z.literal('text') }),
    }),
  }),
  z.object({
    type: z.literal('rate_limit_event'),
    rate_limit_info: z.object({
      status: z.literal('rejected'),
      /** In seconds. */
      resetsAt: z.number().optional(),
    }),
  }),
  z.object({ type: z.literal('assistant'), error: z.string() }),
  z.object({ type: z.literal('result'), is_error: z.boolean() }),
]);

function readLine(text: string) {
  try {
    return line.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

/** Starts Claude with its own command line, which reads messages and writes what happens as lines of JSON. */
async function connect(link: Link): Promise<Connection> {
  const { program, folder, tools, say, run } = link;
  // Only the way it ends is read, which says nothing about the account.
  if (await endsWith(1, program, ['auth', 'status']))
    throw new AssistantFailure(notSignedIn(claude));

  // Files keep the command line short and free of quotes, which Windows needs.
  const toolsFile = path.join(folder, 'claude-tools.json');
  const instructionsFile = path.join(folder, 'claude-instructions.txt');
  // Claude puts the password here from its environment. No file and no command line has it.
  const headers = { Authorization: `Bearer \${${PASSWORD_VARIABLE}}` };
  const service = { type: 'http', url: tools.url, headers };
  await fs.promises.writeFile(
    toolsFile,
    JSON.stringify({ mcpServers: { [CHAT_SERVER]: service } }),
  );
  await fs.promises.writeFile(instructionsFile, instructions);
  const child = run(program.path, optionsOf(toolsFile, instructionsFile), {
    [PASSWORD_VARIABLE]: tools.password,
    // Some versions ask for a title too, one more request on the account of the author.
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
    // Claude could publish a page with a service of its own, which is there with strict tools too.
    CLAUDE_CODE_DISABLE_ARTIFACT: '1',
  });
  const write = (message: object) =>
    child.stdin.write(`${JSON.stringify(message)}\n`);

  let hasText = false;
  let isStopped = false;
  let error: string | undefined;
  let limitEnd: Date | undefined;
  let settle: ((isDone: boolean) => void) | undefined;

  createInterface({ input: child.stdout }).on('line', (text) => {
    const told = readLine(text);
    switch (told?.type) {
      case 'stream_event':
        if (told.event.type === 'content_block_delta') {
          hasText = true;
          say(told.event.delta.text);
        } else if (hasText) {
          // Text after the use of a tool begins a new paragraph.
          say('\n\n');
        }
        break;
      case 'rate_limit_event': {
        const { resetsAt } = told.rate_limit_info;
        limitEnd = resetsAt ? new Date(resetsAt * 1000) : undefined;
        break;
      }
      case 'assistant':
        error = told.error;
        break;
      case 'result':
        settle?.(!told.is_error || isStopped);
        break;
    }
  });

  const problem = () => {
    switch (error) {
      case 'authentication_failed':
        return notSignedIn(claude);
      case 'rate_limit':
      case 'billing_error':
        return limitReached(claude, limitEnd);
      default:
        console.error('Claude could not answer:', error);
        return noAnswer(claude);
    }
  };

  return {
    ask: async (text) => {
      hasText = false;
      isStopped = false;
      error = undefined;
      limitEnd = undefined;
      const isDone = new Promise<boolean>((resolve) => (settle = resolve));
      write({
        type: 'user',
        message: { role: 'user', content: text },
        parent_tool_use_id: null,
      });
      if (!(await isDone)) throw new AssistantFailure(problem());
    },
    // The Agent SDK of Claude stops an answer with this message. A signal would end the program.
    stop: () => {
      isStopped = true;
      write({
        type: 'control_request',
        request_id: 'stop',
        request: { subtype: 'interrupt' },
      });
    },
  };
}

export const claude: Assistant = {
  id: 'claude',
  name: 'Claude',
  signIn:
    'Claude is not signed in on this computer. Open Claude, sign in there, and come back.',
  program: 'claude',
  // The first version that can be told that nobody answers its questions.
  minimum: '2.1.259',
  connect,
};
