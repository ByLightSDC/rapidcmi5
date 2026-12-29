import XAPI from '@xapi/xapi';

/** A save or a read of the course progress, or any other request. */
type RequestKind = 'save' | 'read' | 'other';

/** One statement can be held by its verb, while all others are answered. */
type StatementVerb = 'slidePassing' | 'passed' | 'completed' | 'terminated';

interface Answer {
  status: number;
  /** A text is sent as it is, like a page. Everything else is sent as JSON. */
  body?: unknown;
  /** Makes the body from the id of the statement that is answered. */
  toBody?: (id: unknown) => unknown;
  /** Where the browser was sent to for this answer, if not to the asked address. */
  address?: string;
}

/** One request that the test answers itself. Until then it has no answer. */
interface HeldRequest {
  hasArrived: () => boolean;
  accept: () => void;
  /** Any answer without storing anything, also one that looks like a success. */
  answer: (status: number, body?: unknown) => void;
  /** The connection ends without an answer, and nothing is stored. */
  disconnect: () => void;
  /** The store accepts the request, but the connection ends before the answer. */
  loseAnswer: () => void;
}

const PROGRESS_STATE = '/states/courseAUProgress';
const otherAddress = 'https://lms.example.com/start';

const toResponse = ({ status, body, address }: Answer, url: string) => {
  const text =
    typeof body === 'string' ? body : body ? JSON.stringify(body) : '';
  return {
    ok: status >= 200 && status < 300,
    status,
    url: address ?? url,
    text: async () => text,
  } as Response;
};

type Document = Record<string, unknown>;

const isDocument = (value: unknown): value is Document =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Some stores merge every level, although xAPI asks only for the top level. */
const mergeEveryLevel = (stored: Document, sent: Document): Document =>
  Object.entries(sent).reduce((merged, [name, value]) => {
    const before = merged[name];
    const isNested = isDocument(before) && isDocument(value);
    return {
      ...merged,
      [name]: isNested ? mergeEveryLevel(before, value) : value,
    };
  }, stored);

/**
 * A learning record store that stands where `fetch` is. It changes its data only
 * at the moment it accepts a write, so a test can compare what the player says
 * with what is stored.
 */
export function createFakeStore() {
  const documents = new Map<string, Document>();
  const log: string[] = [];
  const held: Array<{
    kind: RequestKind | StatementVerb;
    take: (run: Handler) => void;
  }> = [];
  const answers = new Map<RequestKind | StatementVerb, Answer>();
  const open = new Set<() => void>();
  let openSaves = 0;
  let merge = (stored: Document, sent: Document) => ({ ...stored, ...sent });

  type Handler = {
    accept: () => void;
    answer: (answer: Answer) => void;
    disconnect: () => void;
    loseAnswer: () => void;
  };

  const save = (id: string, sent: Document) =>
    documents.set(id, merge(documents.get(id) ?? {}, sent));

  const apply = (method: string, id: string, data: unknown): Answer => {
    if (method === 'GET') {
      const body = documents.get(id);
      return body ? { status: 200, body } : { status: 404 };
    }
    if (method === 'POST' && isDocument(data)) {
      // A statement is answered with a list of its id.
      if (!id) return { status: 200, body: [data.id] };
      save(id, data);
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
        accept: () =>
          end(() => resolve(toResponse(apply(method, id, data), url.href))),
        answer: (answer) => end(() => resolve(toResponse(answer, url.href))),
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
      const answer = answers.get(verb) ?? answers.get(kind);
      const body = answer?.toBody?.(data?.id) ?? answer?.body;
      if (answer) handler.answer({ ...answer, body });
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
        answer: (status, body) => handler?.answer({ status, body }),
        disconnect: () => handler?.disconnect(),
        loseAnswer: () => handler?.loseAnswer(),
      };
    },
    /** Answers every later request of this kind so, and stores nothing. */
    answerAll: (
      kind: RequestKind | StatementVerb,
      status: number,
      body?: unknown,
    ) => {
      answers.set(kind, { status, body });
    },
    /** Answers every later statement like this with 200, and stores nothing. */
    answerWithId: (verb: StatementVerb, toBody: (id: unknown) => unknown) => {
      answers.set(verb, { status: 200, toBody });
    },
    /**
     * Sends every later request of this kind on to another address, which only
     * tells that it has nothing to show. Nothing is stored.
     */
    redirectAll: (kind: RequestKind | StatementVerb) => {
      answers.set(kind, { status: 204, address: otherAddress });
    },
    acceptAgain: (kind: RequestKind | StatementVerb) => answers.delete(kind),
    mergeEveryLevel: () => {
      merge = mergeEveryLevel;
    },
    storedProgress: () =>
      [...documents].find(([id]) => id.endsWith(PROGRESS_STATE))?.[1],
    seedProgress: (activityId: string, record: Record<string, unknown>) =>
      documents.set(activityId + PROGRESS_STATE, record),
    /** Another window saves its record. */
    saveProgress: (activityId: string, record: Document) =>
      save(activityId + PROGRESS_STATE, record),
    /** Ends every open request, so that nothing reaches the next test. */
    disconnectAll: () => [...open].forEach((disconnect) => disconnect()),
  };
}

/** A page is no JSON, and the client of the player hands it over as a text. */
function parseBody(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * A client that rejects a refused request with its status, and tells for each
 * answer which address was asked and which one answered, like the player's.
 */
export const createStoreClient = () =>
  new XAPI({
    endpoint: 'https://lms.example.com/xapi/',
    adapter: async ({ url, method, data }) => {
      const response = await fetch(url, { method, body: JSON.stringify(data) });
      const text = await response.text();
      const { ok, status } = response;
      const answer = {
        data: parseBody(text),
        status,
        headers: {},
        config: { url, data: JSON.stringify(data) },
        request: { responseURL: response.url },
      };
      if (!ok) throw Object.assign(new Error(), { response: answer });
      return answer;
    },
  });
