/** What the editor and the side that runs the assistants say to each other about the AI chat. */

/** The assistants that the chat can work with. */
export type AssistantId = 'claude' | 'codex';

/** Why an assistant cannot answer, in kinds that the editor can tell apart. */
export type AssistantProblemKind =
  | 'notInstalled'
  | 'tooOld'
  | 'notSignedIn'
  | 'limitReached'
  | 'connectionLost'
  | 'other';

export interface AssistantProblem {
  kind: AssistantProblemKind;
  /** What happened and what to do next, in sentences for the author. */
  message: string;
  /** When the limit ends, as an ISO time, if the assistant told it. */
  until?: string;
}

export interface AssistantInfo {
  id: AssistantId;
  /** The name that the author knows it by. */
  name: string;
  /** The version that the chat uses, when the assistant is ready. */
  version?: string;
  /** Why it cannot be used. It is missing when the assistant is ready. */
  problem?: AssistantProblem;
}

export type AssistantStarted =
  | { status: 'started'; conversation: string }
  | { status: 'failed'; problem: AssistantProblem };

export interface AssistantMessage {
  text: string;
  /** The text that the author has selected on the slide. */
  selection?: string;
}

/** What happens in a conversation. All but the end of the connection belong to an answer. */
export type AssistantEvent = { conversation: string } & (
  | { type: 'text'; answer: string; text: string }
  /** What the assistant looks at, such as "Reading this slide". */
  | { type: 'tool'; answer: string; label: string }
  /**
   * An edit waits on the slide with this title. The author applies or declines
   * it there. The editor knows the edit by the revision that the assistant read.
   */
  | { type: 'suggestion'; answer: string; slide: string; revision: string }
  | { type: 'finished'; answer: string }
  | { type: 'stopped'; answer: string }
  /**
   * The answer can already hold words of the assistant about the same failure,
   * so the message is shown in place of an answer that has nothing else.
   */
  | {
      type: 'failed';
      /** It is missing when the connection ends between two answers. */
      answer?: string;
      problem: AssistantProblem;
      /** Whether the conversation is over, so that only a new one can go on. */
      isOver: boolean;
    }
);

export interface AssistantApi {
  /** Names the unsaved suggestion in the window's close question. */
  pendingLesson?: (title?: string) => Promise<void>;
  /** Looks for the assistants, each time anew. */
  list: () => Promise<AssistantInfo[]>;
  /** Starts a new conversation. The one before it ends. */
  start: (assistant: AssistantId) => Promise<AssistantStarted>;
  /** Sends a message and gives the ID of its answer, which comes as events. */
  send: (conversation: string, message: AssistantMessage) => Promise<string>;
  /** Stops the answer that is being written. The conversation goes on. */
  stop: (conversation: string) => Promise<void>;
  /** Ends a conversation. Without an ID it ends the one that is still starting. */
  end: (conversation?: string) => Promise<void>;
  /** @returns What stops listening. */
  onEvent: (handler: (event: AssistantEvent) => void) => () => void;
}
