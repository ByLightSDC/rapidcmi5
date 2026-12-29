import type { HttpClient } from 'isomorphic-git';
import { AuthorError } from '../course/authorError';
import { repoNameInUseMessage } from '../course/messages';
import { UnfinishedProjectError } from '../storage/reserveRoot';
import { withTimeout } from '../storage/withTimeout';
import {
  errorMessage,
  gitErrorData,
  hasErrorCode,
  hasErrorName,
} from './errorFacts';

// The browser and the main process of the desktop app both run this file, and its
// preload script contains it, so it imports no Git, no file system and no package.

/** Why a clone did not work, as far as the author can do something about it. */
export type CloneFailure =
  | {
      reason:
        | 'sign-in'
        | 'no-access'
        | 'not-found'
        | 'no-branch'
        | 'unreachable'
        | 'name-in-use';
    }
  /** The message was written for the author, and is left out for any other error. */
  | { reason: 'other'; message?: string };

/**
 * What the desktop app returns for a clone that failed. Electron passes data to
 * the window whole, but only the text of an error.
 */
export interface CloneRefusal {
  failure: CloneFailure;
  /** The folder that was left because it may hold files that nobody checked. */
  leftAt?: string;
}

/** A clone that the desktop app refused, as an error in the window. */
export class CloneFailedError extends Error {
  constructor(readonly failure: CloneFailure) {
    super('The clone could not be finished.');
    this.name = 'CloneFailedError';
  }
}

/** Gives the refusal of the desktop app as the error that the web app has. */
export function refusedClone({ failure, leftAt }: CloneRefusal): Error {
  const error = new CloneFailedError(failure);
  return leftAt ? new UnfinishedProjectError(leftAt, error) : error;
}

/** The server was not reached, did not answer in time or stopped answering. */
export class UnreachableError extends Error {
  constructor(readonly cause: unknown) {
    super(errorMessage(cause));
    this.name = 'UnreachableError';
  }
}

/** How long a server can take to give the whole of its first answer. */
const answerLimit = 30_000;

async function* namingBreaks(
  body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
) {
  try {
    yield* body;
  } catch (error) {
    throw new UnreachableError(error);
  }
}

/**
 * Marks what went wrong with the connection itself. A dead network gives the
 * same plain error as a defect of the app. A server that does not finish its
 * first answer is given up, but a download can take as long as it needs.
 */
export function namingUnreachable(http: HttpClient): HttpClient {
  /** Asks for the branches, and gives the answer once all of it is there. */
  const askWhole: HttpClient['request'] = async (request) => {
    const stop = new AbortController();
    const readWhole = async () => {
      const answer = await http.request({ ...request, signal: stop.signal });
      // The Git library takes a list of branches that breaks off for a whole one.
      const parts: Uint8Array[] = [];
      for await (const part of answer.body ?? []) parts.push(part);
      return { ...answer, body: namingBreaks(parts) };
    };
    try {
      return await withTimeout(
        'the first answer of a Git server',
        readWhole(),
        answerLimit,
      );
    } catch (error) {
      stop.abort();
      throw error;
    }
  };
  return {
    request: async (request) => {
      try {
        // Only the question for the branches is asked without a body.
        if (!request.body) return await askWhole(request);
        const answer = await http.request(request);
        return { ...answer, body: namingBreaks(answer.body ?? []) };
      } catch (error) {
        throw new UnreachableError(error);
      }
    },
  };
}

/** Returns the error that ended a clone, without the errors that carry it. */
export function cloneCause(error: unknown): unknown {
  if (error instanceof UnfinishedProjectError) return cloneCause(error.cause);
  // The Git library collects the files that it could not write.
  return hasErrorCode(error, 'MultipleGitError') &&
    error instanceof Error &&
    'errors' in error &&
    Array.isArray(error.errors)
    ? cloneCause(error.errors[0])
    : error;
}

/** The errors whose message was written for the author, and holds no path. */
const errorsForAuthor = [
  // The author left a project that another app has open.
  'AbortError',
  'GitRefusedError',
  'ProjectPathError',
  'ProjectRefusedError',
  'ReplaceError',
];

/** Tells why a clone failed. No text of a server is in the answer. */
export function cloneFailure(error: unknown): CloneFailure {
  const cause = cloneCause(error);
  if (cause instanceof CloneFailedError) return cause.failure;
  if (cause instanceof UnreachableError) return { reason: 'unreachable' };
  if (hasErrorCode(cause, 'HttpError')) {
    switch (gitErrorData(cause).statusCode) {
      // Some servers answer 203 with the page on which a person signs in.
      case 203:
      case 401:
        return { reason: 'sign-in' };
      case 403:
        return { reason: 'no-access' };
      case 404:
        return { reason: 'not-found' };
    }
  }
  // The address leads to something that is not a Git repository.
  if (hasErrorCode(cause, 'SmartHttpError')) return { reason: 'not-found' };
  if (hasErrorCode(cause, 'NotFoundError')) return { reason: 'no-branch' };
  if (errorMessage(cause) === repoNameInUseMessage) {
    return { reason: 'name-in-use' };
  }
  return cause instanceof AuthorError ||
    errorsForAuthor.some((name) => hasErrorName(cause, name))
    ? { reason: 'other', message: errorMessage(cause) }
    : { reason: 'other' };
}

/** Returns what the desktop app tells the window about a clone that failed. */
export function cloneRefusal(error: unknown): CloneRefusal {
  return {
    failure: cloneFailure(error),
    leftAt:
      error instanceof UnfinishedProjectError ? error.folderName : undefined,
  };
}

/**
 * Returns what a log may hold about a failed clone. An error of the Git library
 * carries the answer of the server, which can repeat the sign-in.
 */
export function cloneLogEntry(error: unknown): unknown {
  const cause = cloneCause(error);
  if (!(cause instanceof Error) || !('data' in cause)) return cause;
  const { statusCode } = gitErrorData(cause);
  return [cause.name, statusCode].filter(Boolean).join(' ');
}
