import type { AssistantProblem } from '@rapid-cmi5/cmi5-build-common';

/** The codes of the Agent Client Protocol for an assistant that cannot answer now. */
const NOT_SIGNED_IN = -32000;
const LIMIT_REACHED = -32003;
// The Codex adapter stays up when its process exits, but it cannot reopen an ephemeral chat.
const CODEX_PROCESS_EXITED = 1001;

/** What the words for the author need to know about an assistant. */
export interface AssistantWords {
  name: string;
  /** Where the author signs in. The app never does that. */
  signIn: string;
}

/** A failure that already has its words for the author. */
export class AssistantFailure extends Error {
  constructor(readonly problem: AssistantProblem) {
    super(problem.message);
  }
}

export const notInstalled = ({ name }: AssistantWords): AssistantProblem => ({
  kind: 'notInstalled',
  message: `${name} is not installed on this computer. Install it, then look again.`,
});

export const tooOld = (
  { name }: AssistantWords,
  minimum: string,
): AssistantProblem => ({
  kind: 'tooOld',
  message: `This version of ${name} is too old for the chat. Update it to ${minimum} or newer, then look again.`,
});

export const connectionLost = ({ name }: AssistantWords): AssistantProblem => ({
  kind: 'connectionLost',
  message: `The connection to ${name} ended. Start a new chat to go on.`,
});

export const notSignedIn = ({ signIn }: AssistantWords): AssistantProblem => ({
  kind: 'notSignedIn',
  message: signIn,
});

/** @param end When the author can go on, if the assistant told it. */
export const limitReached = (
  { name }: AssistantWords,
  end?: Date,
): AssistantProblem => ({
  kind: 'limitReached',
  message: `Your limit for ${name} is reached. Your slide has not changed.`,
  ...(end && { until: end.toISOString() }),
});

export const noAnswer = ({ name }: AssistantWords): AssistantProblem => ({
  kind: 'other',
  message: `${name} could not answer. Try again.`,
});

/**
 * The time in a text such as "try again at Jan 6th, 2027 1:48 AM". Without a day
 * it is the next time that the clock shows it.
 */
function timeIn(text: string, now: Date): Date | undefined {
  const [, day, clock] =
    /try again at (?:(\w+ \d+\w*, \d+) )?(\d+:\d\d [AP]M)/i.exec(text) ?? [];
  if (!clock) return undefined;
  const date =
    day?.replace(/(\d)(?:st|nd|rd|th),/, '$1,') ?? now.toDateString();
  const time = new Date(`${date} ${clock}`);
  if (Number.isNaN(time.getTime())) return undefined;
  if (!day && time < now) time.setDate(time.getDate() + 1);
  return time;
}

function limitEnd(error: object, message: string, now: Date) {
  const data = 'data' in error ? error.data : undefined;
  const told =
    data && typeof data === 'object' && 'resetsAt' in data
      ? new Date(String(data.resetsAt))
      : undefined;
  const isTime = told && !Number.isNaN(told.getTime());
  return isTime ? told : timeIn(message, now);
}

/**
 * What an error of an assistant means for the author. Its own words can name
 * files and settings of the computer, so they are only logged.
 */
export function problemOf(
  error: unknown,
  words: AssistantWords,
  now = new Date(),
): AssistantProblem {
  if (error instanceof AssistantFailure) return error.problem;
  const code = error instanceof Error && 'code' in error ? error.code : null;
  const message = error instanceof Error ? error.message : '';
  if (code === NOT_SIGNED_IN) return notSignedIn(words);
  if (code === CODEX_PROCESS_EXITED) return connectionLost(words);
  if (error instanceof Error && code === LIMIT_REACHED)
    return limitReached(words, limitEnd(error, message, now));
  console.error(`${words.name} could not answer:`, code, message);
  return noAnswer(words);
}
