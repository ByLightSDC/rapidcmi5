import type {
  AssistantApi,
  AssistantEvent,
  AssistantInfo,
  AssistantStarted,
} from '@rapid-cmi5/cmi5-build-common';

type Told = AssistantEvent extends infer Event
  ? Event extends AssistantEvent
    ? Omit<Event, 'conversation' | 'answer'>
    : never
  : never;

export const bothAssistants: AssistantInfo[] = [
  { id: 'claude', name: 'Claude', version: '2.0.0' },
  { id: 'codex', name: 'Codex', version: '1.0.0' },
];

/** Assistants that say what a spec or a picture lets them say. */
export function fakeAssistants(found = bothAssistants) {
  const handlers = new Set<(event: AssistantEvent) => void>();
  const calls: unknown[][] = [];
  let conversations = 0;
  let answers = 0;
  const fake = {
    found,
    calls,
    /** What the next start gives instead of a conversation. */
    refusal: undefined as AssistantStarted | undefined,
    /** Says something about the newest answer, or about the named one. */
    tell(
      told: Told,
      {
        answer = `answer-${answers}` as string | undefined,
        conversation = `conversation-${conversations}`,
      } = {},
    ) {
      const event = { conversation, ...(answer && { answer }), ...told };
      handlers.forEach((handler) => handler(event as AssistantEvent));
    },
  };
  const api: AssistantApi = {
    list: async () => fake.found,
    start: async (assistant) => {
      calls.push(['start', assistant]);
      const { refusal } = fake;
      fake.refusal = undefined;
      if (refusal) return refusal;
      conversations += 1;
      return {
        status: 'started',
        conversation: `conversation-${conversations}`,
      };
    },
    send: async (conversation, message) => {
      calls.push(['send', conversation, message]);
      answers += 1;
      return `answer-${answers}`;
    },
    stop: async (conversation) => {
      calls.push(['stop', conversation]);
    },
    end: async (conversation) => {
      calls.push(['end', conversation]);
    },
    onEvent: (handler) => {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
  return { api, fake };
}
