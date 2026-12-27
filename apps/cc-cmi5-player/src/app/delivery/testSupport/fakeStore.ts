import XAPI from '@xapi/xapi';

/** A save or a read of the course progress, or any other request. */
export type RequestKind = 'save' | 'read' | 'other';

/** One statement can be held by its verb, while all others are answered. */
export type StatementVerb = 'slidePassing';

interface Answer {
  status: number;
  body?: unknown;
}

/** One request that the test answers itself. Until then it has no answer. */
export interface HeldRequest {
  hasArrived: () => boolean;
  accept: () => void;
  refuse: (status: number, body?: unknown) => void;
  /** The connection ends without an answer, and nothing is stored. */
  disconnect: () => void;
  /** The store accepts the request, but the connection ends before the answer. */
  loseAnswer: () => void;
}

const PROGRESS_STATE = '/states/courseAUProgress';

const toResponse = ({ status, body }: Answer) => {
  const text = body === undefined ? '' : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  } as Response;
};

/**
 * A learning record store that stands where `fetch` is. It changes its data only
 * at the moment it accepts a write, so a test can compare what the player says
 * with what is stored.
 */
export function createFakeStore() {
  const documents = new Map<string, Record<string, unknown>>();
  const log: string[] = [];
  const held: Array<{
    kind: RequestKind | StatementVerb;
    take: (run: Handler) => void;
  }> = [];
  const refusals = new Map<RequestKind, Answer>();
  const open = new Set<() => void>();
  let openSaves = 0;

  type Handler = {
    accept: () => void;
    answer: (answer: Answer) => void;
    disconnect: () => void;
    loseAnswer: () => void;
  };

  const apply = (method: string, id: string, data: unknown): Answer => {
    if (method === 'GET') {
      const body = documents.get(id);
      return body ? { status: 200, body } : { status: 404 };
    }
    if (method === 'POST' && id) {
      documents.set(id, {
        ...documents.get(id),
        ...(data as Record<string, unknown>),
      });
    }
    return { status: 204 };
  };

  const fetch = (input: unknown, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const id = url.searchParams.get('stateId') ?? '';
    const data = init.body ? JSON.parse(String(init.body)) : undefined;
    const isProgress = id.endsWith(PROGRESS_STATE);
    const kind = !isProgress ? 'other' : method === 'GET' ? 'read' : 'save';
    const verb = data?.verb?.id?.split('/').pop();
    log.push([kind, method, verb ?? id.split('/').pop()].join(' ').trim());

    return new Promise((resolve, reject) => {
      if (kind === 'save') openSaves++;
      const end = (finish: () => void) => {
        if (!open.delete(handler.disconnect)) return;
        if (kind === 'save') openSaves--;
        finish();
      };
      const handler: Handler = {
        accept: () => end(() => resolve(toResponse(apply(method, id, data)))),
        answer: (answer) => end(() => resolve(toResponse(answer))),
        disconnect: () => end(() => reject(new TypeError('Failed to fetch'))),
        loseAnswer: () =>
          end(() => {
            apply(method, id, data);
            reject(new TypeError('Failed to fetch'));
          }),
      };
      open.add(handler.disconnect);

      const next = held.findIndex((request) =>
        [kind, verb].includes(request.kind),
      );
      if (next >= 0) {
        held.splice(next, 1)[0].take(handler);
        return;
      }
      const refusal = refusals.get(kind);
      if (refusal) handler.answer(refusal);
      else handler.accept();
    });
  };

  return {
    fetch,
    /** Every request in the order in which it started. */
    log,
    countSaves: () => log.filter((entry) => entry.startsWith('save')).length,
    hasOpenSave: () => openSaves > 0,
    /** Leaves the next request of this kind without an answer. */
    hold: (kind: RequestKind | StatementVerb): HeldRequest => {
      let handler: Handler | undefined;
      held.push({ kind, take: (taken) => (handler = taken) });
      return {
        hasArrived: () => handler !== undefined,
        accept: () => handler?.accept(),
        refuse: (status, body) => handler?.answer({ status, body }),
        disconnect: () => handler?.disconnect(),
        loseAnswer: () => handler?.loseAnswer(),
      };
    },
    /** Refuses every later request of this kind until it accepts them again. */
    refuse: (kind: RequestKind, status: number, body?: unknown) => {
      refusals.set(kind, { status, body });
    },
    acceptAgain: (kind: RequestKind) => refusals.delete(kind),
    storedProgress: () =>
      [...documents].find(([id]) => id.endsWith(PROGRESS_STATE))?.[1],
    seedProgress: (activityId: string, record: Record<string, unknown>) =>
      documents.set(activityId + PROGRESS_STATE, record),
    /** Ends every open request, so that nothing reaches the next test. */
    disconnectAll: () => [...open].forEach((disconnect) => disconnect()),
  };
}

export type FakeStore = ReturnType<typeof createFakeStore>;

/** A client that rejects a refused request with its status, like the player's. */
export const createStoreClient = () =>
  new XAPI({
    endpoint: 'https://lms.example.com/xapi/',
    adapter: async ({ url, method, data }) => {
      const response = await fetch(url, { method, body: JSON.stringify(data) });
      const text = await response.text();
      const body = text ? JSON.parse(text) : undefined;
      const { ok, status } = response;
      const answer = { data: body, status, headers: {} };
      if (!ok) throw Object.assign(new Error(), { response: answer });
      return answer;
    },
  });
