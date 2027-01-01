import fs from 'fs';
import { createInterface } from 'readline';
import { follow, orderIn, type Order } from './orders';

// A program that stands in for Claude and its own command line.

type ClaudeOrder = Order | { do: 'fail'; error?: string; resetsAt?: number };

const option = (name: string) => process.argv[process.argv.indexOf(name) + 1];
const { mcpServers } = JSON.parse(
  fs.readFileSync(option('--mcp-config'), 'utf8'),
);
const { url, headers } = mcpServers.rapidcmi5;
const Authorization = headers.Authorization.replace(
  /\$\{(\w+)\}/,
  (_all: string, name: string) => process.env[name],
);
const write = (line: object) =>
  process.stdout.write(`${JSON.stringify(line)}\n`);
let stop: (() => void) | undefined;

createInterface({ input: process.stdin }).on('line', async (line) => {
  const { type, message, request } = JSON.parse(line);
  if (type === 'control_request' && request.subtype === 'interrupt') stop?.();
  if (type !== 'user') return;
  const order: ClaudeOrder = orderIn(message.content);
  if (order.do === 'fail') {
    const { error, resetsAt } = order;
    const info = { status: 'rejected', resetsAt };
    if (resetsAt) write({ type: 'rate_limit_event', rate_limit_info: info });
    const content = [{ type: 'text', text: 'Failed at /home/me' }];
    write({ type: 'assistant', error, message: { content } });
    write({ type: 'result', subtype: 'success', is_error: true });
    return;
  }
  let isStopped = false;
  const stopped = new Promise<void>((resolve) => {
    stop = () => {
      isStopped = true;
      resolve();
    };
  });
  await follow(message.content, order, {
    service: { url, headers: { Authorization } },
    stopped,
    say: (said) => {
      const delta = { type: 'text_delta', text: JSON.stringify(said) };
      const event = { type: 'content_block_delta', index: 0, delta };
      write({ type: 'stream_event', event, parent_tool_use_id: null });
    },
  });
  write({ type: 'result', is_error: isStopped });
});
