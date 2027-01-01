import {
  agent,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
} from '@agentclientprotocol/sdk';
import { execFileSync } from 'child_process';
import { Readable, Writable } from 'stream';
import { follow, orderIn, type Order, type Service } from './orders';

// A program that stands in for an adapter and its assistant.

type AgentOrder =
  | Order
  | { do: 'request'; method: string; params: object }
  | { do: 'fail'; code: number; message: string; data?: object };

/** What the adapter gets for Codex, and what Codex itself is started with. */
const shown = {
  config: JSON.parse(process.env['CODEX_CONFIG'] ?? '{}'),
  started: execFileSync(process.env['CODEX_PATH'] ?? '', ['app-server'], {
    encoding: 'utf8',
  }).trim(),
};

let service: Service;
let stop: (() => void) | undefined;

agent({ name: 'stand-in' })
  .onRequest(methods.agent.initialize, () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: { mcpCapabilities: { http: true } },
  }))
  .onRequest(methods.agent.session.new, ({ params }) => {
    const [given] = params.mcpServers;
    if (!('url' in given)) throw new Error('There is no tool service.');
    const headers = given.headers.map(({ name, value }) => [name, value]);
    service = { url: given.url, headers: Object.fromEntries(headers) };
    return { sessionId: 'one' };
  })
  .onNotification(methods.agent.session.cancel, () => stop?.())
  .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
    const [message] = params.prompt;
    const text = message.type === 'text' ? message.text : '';
    const order: AgentOrder = orderIn(text);
    const say = (said: unknown) =>
      client.notify(methods.client.session.update, {
        sessionId: 'one',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: JSON.stringify(said) },
        },
      });
    if (order.do === 'fail')
      throw new RequestError(order.code, order.message, order.data);
    if (order.do === 'request') {
      const answer = client.request(order.method, {
        sessionId: 'one',
        ...order.params,
      });
      await say(await answer.catch(() => 'refused'));
      return { stopReason: 'end_turn' };
    }
    let isStopped = false;
    const stopped = new Promise<void>((resolve) => {
      stop = () => {
        isStopped = true;
        resolve();
      };
    });
    await follow(text, order, { service, stopped, say, shown });
    return { stopReason: isStopped ? 'cancelled' : 'end_turn' };
  })
  .connect(
    ndJsonStream(
      Writable.toWeb(process.stdout),
      Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
    ),
  );
