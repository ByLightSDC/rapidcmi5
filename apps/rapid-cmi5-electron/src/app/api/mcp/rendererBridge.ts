import { randomUUID } from 'crypto';
import type { BrowserWindow } from 'electron';
import type { PageAnswer, PageTask } from '../../constants';
import { onOwned } from '../../rendererOwner';

const DEFAULT_TIMEOUT_MS = 30_000;

export interface RendererReply {
  requestId: string;
  ok: boolean;
  error?: string;
}

export interface RendererRequestOptions {
  sendChannel: PageTask;
  replyChannel: PageAnswer;
  payload?: Record<string, unknown>;
  timeoutMs?: number;
}

export function requestFromRenderer<T extends RendererReply>(
  win: BrowserWindow,
  options: RendererRequestOptions,
): Promise<T> {
  const {
    sendChannel,
    replyChannel,
    payload = {},
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = options;
  const requestId = randomUUID();
  const isReply = (data: unknown): data is T =>
    typeof data === 'object' &&
    data !== null &&
    'requestId' in data &&
    data.requestId === requestId;

  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      stopListening();
      reject(new Error(`Timed out waiting for ${replyChannel}`));
    }, timeoutMs);

    const stopListening = onOwned(replyChannel, (reply) => {
      if (!isReply(reply)) {
        return;
      }
      clearTimeout(timeout);
      stopListening();
      resolve(reply);
    });

    try {
      win.webContents.send(sendChannel, { requestId, ...payload });
    } catch (err) {
      clearTimeout(timeout);
      stopListening();
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
