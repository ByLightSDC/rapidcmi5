import { logger } from '../debug';
import { httpStatus } from '../utils/httpStatus';

type Write = () => Promise<unknown>;

export interface PendingWrite {
  open: number;
  latest: Write;
  content: string;
  changed: boolean;
}

/**
 * Start each save immediately because the tab may close before an earlier reply.
 * Even a failed request can have reached storage. When different values overlap,
 * send the newest once more after the last reply, independently of the callers.
 */
export async function keepNewest(
  pending: Map<string, PendingWrite>,
  id: string,
  content: string,
  send: Write,
): Promise<void> {
  const group = pending.get(id) ?? {
    open: 0,
    latest: send,
    content,
    changed: false,
  };
  group.changed ||= group.content !== content;
  group.content = content;
  group.latest = send;
  group.open++;
  pending.set(id, group);
  try {
    await send();
  } finally {
    group.open--;
    if (!group.open) {
      pending.delete(id);
      // A confirmation on its own starts a fresh group and cannot repeat itself.
      if (group.changed) {
        keepNewest(pending, id, group.content, group.latest).catch((error) => {
          logger.error(
            'Could not confirm the latest save',
            { status: httpStatus(error) },
            'lms',
          );
        });
      }
    }
  }
}
