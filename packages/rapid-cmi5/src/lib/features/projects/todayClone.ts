import type { GitUserConfig } from '@rapid-cmi5/cmi5-build-common';
import { repoNameInUseMessage } from '../../services/course/messages';
import {
  cloneCause,
  cloneFailure,
  cloneLogEntry,
} from '../../services/git/cloneFailure';
import { hasErrorName } from '../../services/git/gitErrors';
import { signInRefusedMessages } from '../../services/git/pullMessages';
import type { CloneProject } from '../../services/git/types';
import { StalledWriteError } from '../../services/storage/folderStore';
import { UnfinishedProjectError } from '../../services/storage/reserveRoot';
import { StorageHeldError } from '../../services/storage/writerLock';
import type { CloneDialogProps, CloneOutcome } from './CloneDialog';
import type { CloneRequest } from './cloneForm';

/** The folder that a failed clone could not clear, if there is one. */
function folderLeftBy(error: unknown) {
  return error instanceof UnfinishedProjectError ||
    error instanceof StalledWriteError
    ? error.folderName
    : undefined;
}

/** Says what the author can do about a clone that failed. */
function outcomeOf(error: unknown, request: CloneRequest): CloneOutcome {
  if (hasErrorName(error, 'AbortError')) return { kind: 'cancelled' };
  const leftAt = folderLeftBy(error);
  const failed = { kind: 'failed', leftAt } as const;
  const other = { ...failed, reason: 'other' } as const;
  if (hasErrorName(cloneCause(error), 'NotAllowedError')) {
    return {
      ...other,
      field: 'place',
      message:
        'The browser did not allow saving in that folder. Choose it again and allow changes.',
    };
  }
  const failure = cloneFailure(error);
  switch (failure.reason) {
    case 'sign-in':
      // The question for a sign-in has no room for a folder that was left.
      return leftAt
        ? {
            ...other,
            field: 'signInPassword',
            message: 'This server did not accept the sign-in.',
          }
        : { kind: 'sign-in' };
    case 'not-found':
    case 'unreachable':
      return { ...failed, reason: failure.reason };
    case 'no-access':
      return {
        ...other,
        field: 'signInPassword',
        message: signInRefusedMessages[403],
      };
    case 'no-branch':
      return {
        ...other,
        field: 'branch',
        message: request.branch
          ? 'The repository has no branch with this name.'
          : 'The repository has no default branch. Enter the name of a branch.',
      };
    case 'name-in-use':
      return { ...other, field: 'name', message: repoNameInUseMessage };
    case 'other':
      if (!failure.message) console.error(cloneLogEntry(error));
      return {
        ...other,
        message:
          failure.message ?? 'The project could not be cloned. Try again.',
      };
  }
}

/**
 * Answers the Clone dialog with the call that the app has today. That call asks
 * for the folder itself on every try, and it cannot be stopped.
 * @param calls Gives the newest calls, because they change with every render.
 */
export function todayClone(
  calls: () => { cloneProject: CloneProject },
  {
    onHeld,
    onNotOpened,
    rememberAuthor,
  }: {
    /** Hears that another tab has the project folders. */
    onHeld: () => void;
    /** Hears that a project was cloned and listed, but is not open. */
    onNotOpened: () => void;
    /** Gets the author to propose for new projects, when that was asked for. */
    rememberAuthor: (author: GitUserConfig) => void;
  },
): CloneDialogProps['onClone'] {
  return async (request, onProgress) => {
    const { name, url, branch, shallow, signIn, author } = request;
    let isCloned = false;
    let outcome: CloneOutcome = { kind: 'done' };
    try {
      // This starts at once, because the browser shows its folder window only
      // right after a click.
      await calls().cloneProject(
        {
          name,
          url,
          branch,
          shallow,
          signIn: signIn && { user: signIn.user, password: signIn.password },
          author: { name: author?.name ?? '', email: author?.email ?? '' },
        },
        (progress) => {
          isCloned = progress.step === 'opening';
          onProgress(progress);
        },
      );
    } catch (error) {
      if (error instanceof StorageHeldError) onHeld();
      outcome = outcomeOf(error, request);
      if (!isCloned) return outcome;
      onNotOpened();
    }
    if (author?.remember) {
      rememberAuthor({ authorName: author.name, authorEmail: author.email });
    }
    return outcome;
  };
}
