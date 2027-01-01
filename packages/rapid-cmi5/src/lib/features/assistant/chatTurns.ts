import type {
  AssistantEvent,
  AssistantMessage,
  AssistantProblem,
} from '@rapid-cmi5/cmi5-build-common';

/** What the chat needs to know of the edit that waits on a slide. */
export interface ChatEdit {
  /** It stays the same while the editor corrects how the edit is written. */
  suggestion: string;
  state: 'waiting' | 'elsewhere' | 'stale' | 'applied';
  /** Tells its slide apart from every other one, also in another course. */
  slideKey: string;
}

export interface ChatSuggestion {
  /** The edit that it stands for. */
  edit: string;
  /** The title of the slide. */
  slide: string;
  /** It is missing until the editor shows the edit. */
  slideKey?: string;
  state: 'waiting' | 'stale' | 'applied' | 'declined' | 'replaced';
}

/** A message of the author with all that came back for it. */
export interface ChatTurn {
  id: string;
  message: AssistantMessage;
  prompt?: string;
  local?: boolean;
  /** The ID of the answer, once the assistant has taken the message. */
  answer?: string;
  state: 'working' | 'finished' | 'stopped' | 'failed';
  askedAt: number;
  /** What the assistant does now. It is missing while text arrives. */
  activity?: string;
  steps: string[];
  /** How long it worked before it wrote the last part of its text. */
  worked?: number;
  text: string;
  suggestion?: ChatSuggestion;
  problem?: AssistantProblem;
  /** Whether the conversation ended with the problem. */
  isOver?: boolean;
}

export interface ChatState {
  turns: ChatTurn[];
  edit: ChatEdit | null;
}

export type ChatAction =
  | {
      type: 'ask';
      id: string;
      message: AssistantMessage;
      at: number;
      prompt?: string;
    }
  | { type: 'taken'; id: string; answer: string }
  | { type: 'heard'; event: AssistantEvent; at: number }
  | { type: 'question'; id: string; request: string; text: string }
  | { type: 'stop' }
  | { type: 'fail'; problem: AssistantProblem; isOver: boolean }
  | { type: 'edit'; edit: ChatEdit | null }
  | { type: 'clear' };

const firstActivity = 'Working';

const newTurn = (
  id: string,
  message: AssistantMessage,
  askedAt: number,
): ChatTurn => ({
  id,
  message,
  askedAt,
  state: 'working',
  activity: firstActivity,
  steps: [],
  text: '',
});

/** Follows the edit on the slide, which only the author applies or declines. */
function follow(
  suggestion: ChatSuggestion,
  before: ChatEdit | null,
  now: ChatEdit | null,
): ChatSuggestion {
  const { edit, state } = suggestion;
  if (now && now.suggestion === edit) {
    const { slideKey } = now;
    const next = now.state === 'elsewhere' ? 'waiting' : now.state;
    return next === state && slideKey === suggestion.slideKey
      ? suggestion
      : { ...suggestion, state: next, slideKey };
  }
  const isSettled = state !== 'waiting' && state !== 'stale';
  if (edit !== before?.suggestion || isSettled) return suggestion;
  return { ...suggestion, state: now ? 'replaced' : 'declined' };
}

function hear(
  turn: ChatTurn,
  event: AssistantEvent,
  at: number,
  edit: ChatEdit | null,
): ChatTurn {
  switch (event.type) {
    case 'text': {
      if (turn.activity === undefined)
        return { ...turn, text: turn.text + event.text };
      const gap = turn.text ? '\n\n' : '';
      const text = turn.text + gap + event.text;
      return { ...turn, activity: undefined, worked: at - turn.askedAt, text };
    }
    case 'tool': {
      const isSame = turn.steps[turn.steps.length - 1] === event.label;
      const steps = isSame ? turn.steps : [...turn.steps, event.label];
      return { ...turn, activity: event.label, steps };
    }
    case 'suggestion': {
      const { slide, revision } = event;
      // The editor can show the edit just before or just after this.
      const suggestion = { edit: revision, slide, state: 'waiting' } as const;
      return { ...turn, suggestion: follow(suggestion, null, edit) };
    }
    case 'finished': {
      const worked = turn.worked ?? at - turn.askedAt;
      return { ...turn, state: 'finished', activity: undefined, worked };
    }
    case 'stopped':
      return { ...turn, state: 'stopped' };
    case 'failed': {
      const { problem, isOver } = event;
      // Codex sends its limit notice as an answer before reporting the same limit.
      const text = problem.kind === 'limitReached' ? '' : turn.text;
      return { ...turn, text, state: 'failed', problem, isOver };
    }
  }
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  const { turns } = state;
  const last = turns[turns.length - 1];
  const change = (id: string, next: (turn: ChatTurn) => ChatTurn) => ({
    ...state,
    turns: turns.map((turn) => (turn.id === id ? next(turn) : turn)),
  });
  switch (action.type) {
    case 'question': {
      const turn = newTurn(action.id, { text: action.request }, 0);
      return {
        ...state,
        turns: [
          ...turns,
          {
            ...turn,
            state: 'finished',
            local: true,
            activity: undefined,
            text: action.text,
          },
        ],
      };
    }
    case 'ask': {
      const { id, message, at } = action;
      const earlier = turns.filter((turn) => turn.id !== id);
      return {
        ...state,
        turns: [
          ...earlier,
          { ...newTurn(id, message, at), prompt: action.prompt },
        ],
      };
    }
    case 'taken':
      return change(action.id, (turn) => ({ ...turn, answer: action.answer }));
    case 'heard': {
      const { event, at } = action;
      if (event.type === 'failed' && event.answer === undefined)
        return chatReducer(state, { ...event, type: 'fail' });
      const turn = turns.find(({ answer }) => answer === event.answer);
      if (turn?.state !== 'working') return state;
      return change(turn.id, (now) => hear(now, event, at, state.edit));
    }
    case 'stop':
      return last?.state === 'working'
        ? change(last.id, (turn) => ({ ...turn, state: 'stopped' }))
        : state;
    // The connection can also end between two answers or with the next message on its way.
    case 'fail': {
      if (!last) return state;
      const { problem, isOver } = action;
      return change(last.id, (turn) => ({
        ...turn,
        state: turn.state === 'working' ? 'failed' : turn.state,
        problem,
        isOver,
      }));
    }
    case 'edit': {
      const { edit } = action;
      const next = turns.map((turn) => {
        if (!turn.suggestion) return turn;
        const suggestion = follow(turn.suggestion, state.edit, edit);
        return suggestion === turn.suggestion ? turn : { ...turn, suggestion };
      });
      return { edit, turns: next };
    }
    case 'clear':
      return { ...state, turns: [] };
  }
}
