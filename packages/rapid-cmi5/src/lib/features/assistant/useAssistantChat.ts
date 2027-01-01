import type {
  AssistantApi,
  AssistantEvent,
  AssistantId,
  AssistantMessage,
  AssistantProblem,
} from '@rapid-cmi5/cmi5-build-common';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { chatReducer, type ChatEdit } from './chatTurns';

/** One conversation, from its first message until a new chat or its end. */
interface Talk {
  /** It is missing until the assistant is ready. */
  conversation?: string;
  isStarted?: boolean;
  /** What came before the ID of the new answer was known. */
  early?: AssistantEvent[];
}

const notSent = 'The message could not be sent.';
const notStopped = 'The assistant did not stop, so this chat has ended.';

/** The author has moved on by then, so there is nothing to tell. */
const logFailure = (error: unknown) =>
  console.error('The chat could not be ended.', error);

/** Asks an assistant and keeps what is said. Nothing starts before the first message. */
export function useAssistantChat(api: AssistantApi, edit: ChatEdit | null) {
  const [{ turns }, dispatch] = useReducer(chatReducer, { turns: [], edit });
  // Each chat has an object of its own, so whatever comes late for an earlier one is known by it.
  const talk = useRef<Talk>({});

  const leave = useCallback(() => {
    const { isStarted, conversation } = talk.current;
    talk.current = {};
    if (isStarted) api.end(conversation).catch(logFailure);
  }, [api]);
  useEffect(() => leave, [leave]);

  useEffect(() => dispatch({ type: 'edit', edit }), [edit]);

  useEffect(
    () =>
      api.onEvent((event) => {
        const now = talk.current;
        if (event.conversation !== now.conversation) return;
        // An end without an answer is about the message that is on its way.
        if (now.early && event.answer !== undefined) now.early.push(event);
        else dispatch({ type: 'heard', event, at: Date.now() });
        if (event.type === 'failed' && event.isOver) talk.current = {};
      }),
    [api],
  );

  /** Starts the assistant when it does not run yet, and gives it the message. */
  const deliver = async (
    now: Talk,
    assistant: AssistantId,
    message: AssistantMessage,
    id: string,
  ) => {
    if (!now.conversation) {
      now.isStarted = true;
      const started = await api.start(assistant);
      if (talk.current !== now) {
        if (started.status === 'started') await api.end(started.conversation);
        return;
      }
      if (started.status === 'failed') {
        talk.current = {};
        const { problem } = started;
        dispatch({ type: 'fail', problem, isOver: false });
        return;
      }
      now.conversation = started.conversation;
    }
    const early: AssistantEvent[] = [];
    now.early = early;
    const answer = await api.send(now.conversation, message);
    // After a stop, the next message can be on its way already.
    if (now.early === early) now.early = undefined;
    dispatch({ type: 'taken', id, answer });
    const at = Date.now();
    for (const event of early) dispatch({ type: 'heard', event, at });
  };

  /** Ends the conversation after something that the assistant did not do. */
  const giveUp = (now: Talk, message: string, error: unknown) => {
    console.error(message, error);
    if (talk.current !== now) return;
    leave();
    const problem: AssistantProblem = { kind: 'other', message };
    dispatch({ type: 'fail', problem, isOver: true });
  };

  /** @param id Asks an earlier message again. */
  const ask = (
    assistant: AssistantId,
    message: AssistantMessage,
    id: string = crypto.randomUUID(),
    prompt?: string,
  ) => {
    const now = talk.current;
    dispatch({ type: 'ask', id, message, prompt, at: Date.now() });
    deliver(
      now,
      assistant,
      prompt ? { ...message, text: prompt } : message,
      id,
    ).catch((error) => giveUp(now, notSent, error));
  };

  const stop = () => {
    const now = talk.current;
    dispatch({ type: 'stop' });
    // An assistant that is still starting has said nothing yet that could go on.
    if (!now.conversation) return leave();
    api.stop(now.conversation).catch((error) => giveUp(now, notStopped, error));
  };

  const clear = () => {
    leave();
    dispatch({ type: 'clear' });
  };

  const question = (request: string, text: string) =>
    dispatch({ type: 'question', id: crypto.randomUUID(), request, text });
  return { turns, ask, stop, clear, question, leave };
}
