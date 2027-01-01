import type {
  AssistantEvent,
  AssistantInfo,
  AssistantMessage,
  AssistantStarted,
} from '@rapid-cmi5/cmi5-build-common';
import type { WebContents } from 'electron';
import { assistants } from './assistants';
import {
  Conversation,
  readyProgram,
  type ConversationParts,
} from './conversation';
import { AssistantFailure } from './problems';
import { terminalEnvironment } from './programs';

/** The longest message, with room for a whole slide that the author has selected. */
const MAX_TEXT = 200_000;

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_TEXT;

function readMessage(value: unknown): AssistantMessage {
  const { text, selection } = Object(value);
  if (
    !isText(text) ||
    !text.trim() ||
    !(selection === undefined || isText(selection))
  )
    throw new Error('This message cannot be sent.');
  return { text, ...(selection?.trim() && { selection }) };
}

/** The AI chat of the app's window, which has one conversation at a time. */
export function createChat(
  parts: () => Omit<ConversationParts, 'assistant' | 'tell'>,
) {
  let current: { conversation: Conversation; page: WebContents } | null = null;

  const end = () => {
    const { conversation } = current ?? {};
    current = null;
    conversation?.end();
  };
  /** The conversation with this ID. The page can still name one that has just ended. */
  const find = (id: unknown) =>
    current?.conversation.id === id ? current?.conversation : undefined;

  return {
    async list(): Promise<AssistantInfo[]> {
      const env = await terminalEnvironment();
      return Promise.all(
        assistants.map(async (assistant) => {
          const { id, name } = assistant;
          try {
            const { version } = await readyProgram(assistant, env);
            return { id, name, version };
          } catch (error) {
            if (!(error instanceof AssistantFailure)) throw error;
            const { problem } = error;
            return { id, name, problem };
          }
        }),
      );
    },

    async start(page: WebContents, id: unknown): Promise<AssistantStarted> {
      const assistant = assistants.find((one) => one.id === id);
      if (!assistant) throw new Error('The app does not know this assistant.');
      end();
      const tell = (event: AssistantEvent) => {
        if (current?.conversation === conversation && !page.isDestroyed())
          page.send('assistant:event', event);
      };
      const conversation = new Conversation({ ...parts(), assistant, tell });
      current = { conversation, page };
      try {
        await conversation.start();
        return { status: 'started', conversation: conversation.id };
      } catch (error) {
        if (!(error instanceof AssistantFailure)) throw error;
        return { status: 'failed', problem: error.problem };
      }
    },

    send(id: unknown, message: unknown): string {
      const conversation = find(id);
      if (!conversation) throw new Error('This conversation is over.');
      return conversation.send(readMessage(message));
    },

    stop(id: unknown): void {
      find(id)?.stop();
    },

    end(id: unknown): void {
      if (id === undefined || find(id)) end();
    },

    /** Ends the conversation when its page is closed, reloaded or crashes. */
    endWithPage(page: WebContents): void {
      const leave = () => {
        if (current?.page === page) end();
      };
      page.on('did-navigate', leave);
      page.on('render-process-gone', leave);
      page.on('destroyed', leave);
    },
  };
}
