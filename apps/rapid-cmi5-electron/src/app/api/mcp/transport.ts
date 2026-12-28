import http, { type IncomingMessage, type ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { randomUUID, timingSafeEqual } from 'crypto';
import { TOOLS_HOST } from './toolAccess';

const MCP_ENDPOINT = '/mcp';

/** The largest request that is read, which leaves room for a whole course. */
export const MAX_BODY_BYTES = 16 * 1024 * 1024;

// JSON-RPC error codes — see https://www.jsonrpc.org/specification#error_object
const JSON_RPC_PARSE_ERROR = -32700;
const JSON_RPC_APPLICATION_ERROR = -32000;

export interface McpEndpoint {
  port: number;
  url: string;
  close: () => Promise<void>;
}

interface Session {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
}

export async function startTransport(
  createServer: () => McpServer,
  password: string,
  signal: AbortSignal,
): Promise<McpEndpoint> {
  const sessions = new Map<string, Session>();

  const httpServer = http.createServer((req, res) => {
    handleRequest(req, res, createServer, sessions, password).catch((err) => {
      console.error('Unhandled MCP request error:', err);
      if (!res.headersSent) {
        sendJsonRpcError(
          res,
          500,
          JSON_RPC_APPLICATION_ERROR,
          errorMessage(err),
        );
      }
    });
  });

  const port = await listen(httpServer, 0, TOOLS_HOST, signal);
  return {
    port,
    url: `http://${TOOLS_HOST}:${port}${MCP_ENDPOINT}`,
    close: () => closeAll(httpServer, sessions),
  };
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  createServer: () => McpServer,
  sessions: Map<string, Session>,
  password: string,
): Promise<void> {
  if (!isAllowed(req, password)) {
    // The rest of the request is not read, so the connection ends here.
    res.setHeader('Connection', 'close');
    sendJsonRpcError(res, 403, JSON_RPC_APPLICATION_ERROR, 'Forbidden');
    return;
  }

  if (req.url !== MCP_ENDPOINT) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'not_found',
        message: 'No such endpoint. The MCP server endpoint is /mcp.',
      }),
    );
    return;
  }

  let parsedBody: unknown;
  if (req.method === 'POST') {
    const parsed = await readJsonBody(req, res);
    if (!parsed.ok) return;
    parsedBody = parsed.body;
  }

  const sessionId = req.headers['mcp-session-id'] as string | undefined;

  if (sessionId && sessions.has(sessionId)) {
    await sessions
      .get(sessionId)
      ?.transport.handleRequest(req, res, parsedBody);
    return;
  }

  if (!sessionId) {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        sessions.set(sid, { transport, server });
      },
    });
    transport.onclose = () => {
      if (transport.sessionId) sessions.delete(transport.sessionId);
      server.close().catch(() => {
        /* server already closing — ignore */
      });
    };
    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
    return;
  }

  sendJsonRpcError(res, 404, JSON_RPC_APPLICATION_ERROR, 'Unknown session');
}

async function readJsonBody(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<{ ok: true; body: unknown } | { ok: false }> {
  const chunks: Buffer[] = [];
  let size = Number(req.headers['content-length'] ?? 0);
  if (size <= MAX_BODY_BYTES) {
    size = 0;
    // Leaving the loop early keeps the connection, which carries the answer.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) break;
      chunks.push(chunk);
    }
  }
  if (size > MAX_BODY_BYTES) {
    sendJsonRpcError(
      res,
      413,
      JSON_RPC_APPLICATION_ERROR,
      'The request is too large',
    );
    return { ok: false };
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.length === 0) {
    return { ok: true, body: undefined };
  }

  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    sendJsonRpcError(res, 400, JSON_RPC_PARSE_ERROR, 'Parse error');
    return { ok: false };
  }
}

/**
 * Whether a request comes from a program that the app gave the password. A
 * browser names the page that asks, and no page may use the tools.
 */
function isAllowed(req: IncomingMessage, password: string): boolean {
  const { host, origin, authorization = '' } = req.headers;
  return (
    host === `${TOOLS_HOST}:${req.socket.localPort}` &&
    origin === undefined &&
    isSameText(authorization, `Bearer ${password}`)
  );
}

/**
 * Compares two texts in a time that does not depend on where they differ. It
 * can show whether they are equally long, and the length of the password is
 * public.
 */
function isSameText(one: string, other: string): boolean {
  const bytes = Buffer.from(one);
  const otherBytes = Buffer.from(other);
  return (
    bytes.length === otherBytes.length && timingSafeEqual(bytes, otherBytes)
  );
}

function sendJsonRpcError(
  res: ServerResponse,
  httpStatus: number,
  jsonRpcCode: number,
  message: string,
): void {
  res.writeHead(httpStatus, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: { code: jsonRpcCode, message },
    }),
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Waits until the server listens. One that is late is closed, also when it listens after all. */
function listen(
  server: http.Server,
  port: number,
  host: string,
  signal: AbortSignal,
): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const giveUp = () => {
      server.close();
      reject(new Error('The tool service took too long to start.'));
    };
    signal.addEventListener('abort', giveUp, { once: true });
    server.once('error', reject);
    server.listen(port, host, () => {
      if (signal.aborted) {
        server.close();
        return;
      }
      signal.removeEventListener('abort', giveUp);
      const addr = server.address() as AddressInfo | null;
      if (!addr) {
        reject(new Error('Failed to determine MCP server address.'));
        return;
      }
      resolve(addr.port);
    });
  });
}

async function closeAll(
  httpServer: http.Server,
  sessions: Map<string, Session>,
): Promise<void> {
  await Promise.all([
    new Promise<void>((r) => httpServer.close(() => r())),
    ...Array.from(sessions.values()).flatMap((s) => [
      s.transport.close(),
      s.server.close().catch(() => undefined),
    ]),
  ]);
}
