import type {
  AssistantEvent,
  AssistantMessage,
  AssistantProblem,
} from '@rapid-cmi5/cmi5-build-common';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { z } from 'zod/v4';
import type { McpContext, ToolPolicy } from '../mcp/context';
import { askEditor } from '../mcp/rendererBridge';
import { startMcp } from '../mcp/main';
import { createPassword, directEnvironment } from '../mcp/toolAccess';
import { readOutline } from '../mcp/tools/getOutline';
import type { McpEndpoint } from '../mcp/transport';
import { chatTools, labelOf } from './chatTools';
import type { Assistant, Connection, Link } from './connection';
import { messageFor, type InEditor } from './instructions';
import {
  AssistantFailure,
  connectionLost,
  noAnswer,
  notInstalled,
  problemOf,
  tooOld,
} from './problems';
import {
  endProgram,
  findProgram,
  isAtLeast,
  startProgram,
  terminalEnvironment,
  type Program,
} from './programs';

/** How long an assistant may take until it is ready. */
const START_MS = 60_000;
/** How long an assistant may take to stop an answer. */
const STOP_MS = 5_000;

/** What a tool answers when no answer is being written, or the author has stopped it. */
const STOPPED = 'The author has stopped this answer. Do nothing more.';

/** What a tool answers to an edit of another slide than the one that the author had open. */
const OTHER_SLIDE =
  'The slide that you read last is not the one that this message is about, so nothing was suggested. Read the open slide again. If its course or place is still another one than the message names, suggest nothing. Tell the author to go back to that slide, or to ask about this one.';

type Told = AssistantEvent extends infer Event
  ? Event extends AssistantEvent
    ? Omit<Event, 'conversation'>
    : never
  : never;

export interface ConversationParts {
  assistant: Assistant;
  tools: McpContext;
  /** A folder of the app for the assistants. A conversation begins with a new one. */
  folder: string;
  /** Where the adapters are. */
  adapters: string;
  tell: (event: AssistantEvent) => void;
}

/** What is kept of a read of the open slide. */
const readFacts = z
  .object({
    revision: z.string(),
    target: z.object({ course: z.string(), place: z.string() }),
  })
  .transform(({ revision, target }) => ({ revision, ...target }));

/** Finds the program of an assistant, or says why it cannot be used. */
export async function readyProgram(
  assistant: Assistant,
  env: NodeJS.ProcessEnv,
): Promise<Program> {
  const program = await findProgram(assistant.program, env);
  if (!program) throw new AssistantFailure(notInstalled(assistant));
  const { minimum } = assistant;
  if (!program.version) throw new AssistantFailure(noAnswer(assistant));
  if (!isAtLeast(program.version, minimum))
    throw new AssistantFailure(tooOld(assistant, minimum));
  return program;
}

/** One conversation with an assistant, which has its own process and tool service. */
export class Conversation {
  readonly id = randomUUID();
  private readonly over = new AbortController();
  /** An answer is asked for when the assistant is done with the one before. */
  private answer: {
    id: string;
    isAsked: boolean;
    isStopped: boolean;
    /** Where the slide is that the author had open when asking. */
    course?: string;
    place?: string;
  } | null = null;
  /** The assistant, once it is ready for messages. */
  private connection?: Connection;
  /** Ends when the assistant is done with the last message. It never fails. */
  private turn = Promise.resolve();
  /** The open slide as this assistant has read it last. */
  private lastRead?: { revision: string; course: string; place: string };

  constructor(private readonly parts: ConversationParts) {}

  /** Starts the assistant. When it cannot answer, this fails with the words for the author. */
  async start(): Promise<void> {
    const { assistant } = this.parts;
    const late = setTimeout(() => this.end(), START_MS);
    try {
      await this.open();
      if (this.over.signal.aborted)
        throw new Error('It ended while it started.');
    } catch (error) {
      this.end();
      throw new AssistantFailure(problemOf(error, assistant));
    } finally {
      clearTimeout(late);
    }
  }

  private async open() {
    const { assistant, adapters, tools } = this.parts;
    const program = await readyProgram(assistant, await terminalEnvironment());
    // Each conversation has its own folder and removes the earlier ones. One that
    // was ended by now would remove the folder of the conversation after it.
    this.over.signal.throwIfAborted();
    const folder = path.join(this.parts.folder, this.id);
    const workFolder = path.join(folder, 'work');
    await fs.promises
      .rm(this.parts.folder, { recursive: true, force: true })
      // Windows keeps a folder that a program still works in.
      .catch((error) => console.error('An old folder is left:', error));
    await fs.promises.mkdir(workFolder, { recursive: true });
    const password = createPassword();
    const service = await startMcp(
      { ...tools, policy: this.policy },
      { password, signal: AbortSignal.timeout(START_MS) },
    );
    if (!this.whenOver(() => this.close(service))) return;

    const run: Link['run'] = (file, args, env) => {
      const child = startProgram(file, args, {
        cwd: workFolder,
        env: { ...program.env, ...directEnvironment(program.env), ...env },
      });
      this.whenOver(() => endProgram(child));
      child.once('error', () => this.lose());
      child.once('exit', () => this.lose());
      // The end of the process says the same, and it can come after a failed write.
      child.stdin.on('error', () => this.lose());
      return child;
    };
    this.connection = await assistant.connect({
      program,
      folder,
      workFolder,
      adapters,
      tools: { url: service.url, password },
      say: (text) => this.hear(text),
      run,
    });
  }

  /** Runs when the conversation is over. Returns false when it is already, after running it. */
  private whenOver(run: () => void): boolean {
    if (this.over.signal.aborted) {
      run();
      return false;
    }
    this.over.signal.addEventListener('abort', run, { once: true });
    return true;
  }

  private close(service: McpEndpoint) {
    service
      .close()
      .catch((error) => console.error('Could not close the tools:', error));
  }

  private tell(event: Told) {
    this.parts.tell({ conversation: this.id, ...event });
  }

  /** The answer that the assistant writes now. Between a stop and the next answer there is none. */
  private current() {
    return this.answer?.isAsked && !this.answer.isStopped ? this.answer : null;
  }

  private async draft(payload: Record<string, unknown>) {
    const answer = this.current();
    if (!answer) return { isError: true, text: STOPPED };
    const label = labelOf(
      payload.words !== undefined
        ? 'rc5_find_lab'
        : payload.outline
          ? 'rc5_propose_outline'
          : 'rc5_write_slide',
    );
    if (label) this.tell({ type: 'tool', answer: answer.id, label });
    const reply = await askEditor(this.parts.tools, 'lesson:draft', {
      ...payload,
      answer: answer.id,
    });
    if (answer !== this.current()) return { isError: true, text: STOPPED };
    return z
      .object({ text: z.string(), isError: z.boolean().optional() })
      .parse(reply);
  }

  /** Decides about each use of a tool, and tells the author about it. */
  private readonly policy: ToolPolicy = {
    tools: chatTools,
    lesson: {
      propose: (outline) => this.draft({ outline }),
      course: (outline, previousLesson) =>
        this.draft({ outline, course: true, previousLesson }),
      findLabs: (words) => this.draft({ words }),
      write: (number, markdown, verify, about) =>
        this.draft({ number, markdown, verify, about }),
    },
    use: async (tool, run) => {
      const answer = this.current();
      const refuse = (text: string) => ({
        isError: true,
        content: [{ type: 'text' as const, text }],
      });
      if (!answer) return refuse(STOPPED);
      if (
        tool === 'rc5_update_current_slide' &&
        answer.place &&
        this.lastRead &&
        (answer.course !== this.lastRead.course ||
          answer.place !== this.lastRead.place)
      )
        return refuse(OTHER_SLIDE);
      // The editor takes an edit only for the revision of the last read.
      const revision = this.lastRead?.revision;
      const result = await run();
      if (answer.isStopped) return refuse(STOPPED);
      if (tool === 'rc5_read_current_slide')
        this.lastRead =
          readFacts.safeParse(result.structuredContent).data ?? this.lastRead;
      const facts: Record<string, unknown> = result.structuredContent ?? {};
      const slide = typeof facts['slide'] === 'string' ? facts['slide'] : '';
      const isWaiting =
        tool === 'rc5_update_current_slide' && facts['status'] === 'waiting';
      if (isWaiting && revision)
        this.tell({ type: 'suggestion', answer: answer.id, slide, revision });
      const label = labelOf(tool, slide);
      if (label) this.tell({ type: 'tool', answer: answer.id, label });
      return result;
    },
  };

  private hear(text: string) {
    const answer = this.current();
    if (answer) this.tell({ type: 'text', answer: answer.id, text });
  }

  /** What is open now. A message can also be sent while the editor does not answer. */
  private async opened(): Promise<InEditor> {
    try {
      const outline = await readOutline(this.parts.tools);
      const { course, open } = outline;
      // A revision that this assistant has not read would let it write over a newer text.
      const revision =
        open?.revision === this.lastRead?.revision ? open?.revision : undefined;
      return { course, open: open && { ...open, revision } };
    } catch (error) {
      return { problem: error instanceof Error ? error.message : '' };
    }
  }

  /** Sends a message. The answer comes as events with the ID that this gives. */
  send({ text, selection }: AssistantMessage): string {
    const { connection } = this;
    if (this.over.signal.aborted || !connection)
      throw new Error('This conversation is over.');
    if (this.answer && !this.answer.isStopped)
      throw new Error('The assistant is still writing an answer.');
    const answer: NonNullable<typeof this.answer> = {
      id: randomUUID(),
      isAsked: false,
      isStopped: false,
    };
    this.answer = answer;
    const isOpen = () => !answer.isStopped && !this.over.signal.aborted;
    const before = this.turn;
    const work = async () => {
      await before;
      if (!isOpen()) return;
      const opened = await this.opened();
      if (!isOpen()) return;
      answer.course = opened.course;
      answer.place = opened.open?.place;
      answer.isAsked = true;
      await connection.ask(messageFor(text, opened, selection));
      if (!isOpen()) return;
      this.answer = null;
      this.tell({ type: 'finished', answer: answer.id });
    };
    this.turn = work().catch((error) => {
      if (!isOpen()) return;
      if (!(error instanceof AssistantFailure)) return this.lose();
      this.answer = null;
      this.fail(error.problem, answer.id);
    });
    return answer.id;
  }

  /** Tells about a failure. A sign-in is only seen by a new process, so that one ends the conversation. */
  private fail(problem: AssistantProblem, answer?: string) {
    const isOver = ['connectionLost', 'notSignedIn'].includes(problem.kind);
    if (isOver) this.end();
    this.tell({ type: 'failed', ...(answer && { answer }), problem, isOver });
  }

  /** Stops the answer at once for the author. The assistant is told, and ended when it does not stop. */
  stop(): void {
    const { answer, connection } = this;
    if (!answer || answer.isStopped) return;
    answer.isStopped = true;
    this.tell({ type: 'stopped', answer: answer.id });
    // Without this the assistant has not got the message, and never gets it.
    if (!answer.isAsked) return;
    const late = setTimeout(() => this.lose(), STOP_MS);
    this.turn.finally(() => clearTimeout(late));
    connection?.stop();
  }

  /** The assistant is gone. Before it was ready, the start tells about that. */
  private lose() {
    if (this.over.signal.aborted) return;
    const answer = this.answer?.isStopped ? undefined : this.answer?.id;
    this.answer = null;
    if (this.connection)
      this.fail(connectionLost(this.parts.assistant), answer);
    else this.end();
  }

  /** Ends the assistant and its tools. Nothing is told after it. */
  end(): void {
    if (this.over.signal.aborted) return;
    this.over.abort();
    this.answer = null;
  }
}
