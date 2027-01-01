import type { ChildProcessByStdio } from 'child_process';
import type { AssistantId } from '@rapid-cmi5/cmi5-build-common';
import type { Readable, Writable } from 'stream';
import type { AssistantWords } from './problems';
import type { Program } from './programs';

// The assistants speak different languages. A conversation knows only this.

/** An assistant that runs and waits for messages. */
export interface Connection {
  /**
   * Sends a message and ends when the assistant is done with it, also after a
   * stop. An AssistantFailure says why there is no answer. With any other error
   * the assistant is lost.
   */
  ask: (text: string) => Promise<void>;
  /** Tells the assistant to stop the answer that it writes. */
  stop: () => void;
}

/** What a conversation gives to an assistant that starts. */
export interface Link {
  program: Program;
  /** A folder of the app for what an assistant starts with. */
  folder: string;
  /** The empty folder that the assistant works in. */
  workFolder: string;
  /** Where the adapters are. */
  adapters: string;
  tools: { url: string; password: string };
  /** Passes on a part of the answer. */
  say: (text: string) => void;
  /** Runs a program in the work folder. It ends with the conversation, and the conversation ends with it. */
  run: (
    file: string,
    args: string[],
    env: Record<string, string>,
  ) => ChildProcessByStdio<Writable, Readable, null>;
}

/** The assistant that the author installed, and how it runs in the chat. */
export interface Assistant extends AssistantWords {
  id: AssistantId;
  /** The name of the program that the author installs. */
  program: string;
  /** The oldest version that works in the chat. */
  minimum: string;
  connect: (link: Link) => Promise<Connection>;
}
