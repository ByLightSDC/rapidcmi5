import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { spawn } from 'child_process';
import fs from 'fs';

// What the programs that stand in for the assistants do. The last line of a
// message is an order in JSON, and the answer is what came of it.

export type Order =
  | { do: 'show' }
  | { do: 'tool'; name: string; with?: object; afterStop?: boolean }
  | { do: 'exit' }
  | { do: 'child' };

export interface Service {
  url: string;
  headers: Record<string, string>;
}

export const orderIn = (text: string) =>
  JSON.parse(text.slice(text.lastIndexOf('\n') + 1));

async function useTool({ url, headers }: Service, name: string, given = {}) {
  const tools = new Client({ name: 'stand-in', version: '1' });
  await tools.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers },
    }),
  );
  const result = await tools.callTool({ name, arguments: given });
  await tools.close();
  return result;
}

/** Follows an order and says what came of it. */
export async function follow(
  text: string,
  order: Order,
  {
    service,
    stopped,
    say,
    shown,
  }: {
    service: Service;
    /** Ends when the app stops the answer. */
    stopped: Promise<void>;
    say: (said: unknown) => Promise<void> | void;
    /** What else a program shows about how it was started. */
    shown?: object;
  },
) {
  switch (order.do) {
    case 'show':
      await say({
        text,
        files: fs.readdirSync('.'),
        args: process.argv.slice(2),
        hasKept: Object.entries(process.env).flatMap(([name, value]) =>
          value?.includes(service.headers['Authorization'].slice(7))
            ? [name]
            : [],
        ),
        ...shown,
      });
      break;
    case 'tool':
      if (order.afterStop) {
        await say('ready');
        await stopped;
      }
      await say(await useTool(service, order.name, order.with));
      break;
    case 'exit':
      process.exit(1);
      break;
    case 'child': {
      // It has to be killed.
      process.on('SIGTERM', () => undefined);
      const { pid } = spawn('/bin/sleep', ['600'], { stdio: 'ignore' });
      await say([process.pid, pid]);
      break;
    }
  }
}
