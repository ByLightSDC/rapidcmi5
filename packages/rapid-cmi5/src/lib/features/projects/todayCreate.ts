import type { ContextType } from 'react';
import type { GitUserConfig } from '@rapid-cmi5/cmi5-build-common';
import { AuthorError } from '../../services/course/authorError';
import { repoNameInUseMessage } from '../../services/course/messages';
import { ProjectNotOpenedError } from '../../services/course/writeNewProject';
import {
  errorMessage,
  hasErrorCode,
  hasErrorName,
} from '../../services/git/gitErrors';
import { StalledWriteError } from '../../services/storage/folderStore';
import { UnfinishedProjectError } from '../../services/storage/reserveRoot';
import { StorageHeldError } from '../../services/storage/writerLock';
import type { GitContext } from '../../state/session/GitContext';
import type {
  NewProjectDialogProps,
  NewProjectOutcome,
} from './NewProjectDialog';

type Failure = Extract<NewProjectOutcome, { kind: 'failed' }>;

const notCreated =
  'The project could not be created. Check that there is space on the disk and that the folder can be changed, then try again.';
const notFinished = 'The project could not be finished.';
const notAllowed =
  'The browser did not allow saving in that folder. Choose it again and allow changes.';

/** Electron passes only the text of an error, with the error's name in it. */
const unfinishedOnDesktop = /\bUnfinishedProjectError: /;

/** Says what the author can do about a project that was not made. */
function failure(error: unknown, name: string): Failure {
  if (error instanceof StorageHeldError) {
    return { kind: 'failed', message: error.message };
  }
  const text = errorMessage(error, '');
  if (error instanceof StalledWriteError) {
    return {
      kind: 'failed',
      message:
        'The browser has not finished writing the project. Close this tab before you use its folder.',
      leftAt: error.folderName ?? name,
    };
  }
  if (error instanceof UnfinishedProjectError) {
    const { cause, folderName } = error;
    return {
      kind: 'failed',
      message:
        cause instanceof AuthorError
          ? `${notFinished} ${cause.message}`
          : notFinished,
      leftAt: folderName,
    };
  }
  if (unfinishedOnDesktop.test(text)) {
    return { kind: 'failed', message: notFinished, leftAt: name };
  }
  if (text.includes(repoNameInUseMessage)) {
    return { kind: 'failed', message: repoNameInUseMessage, field: 'name' };
  }
  // A refused window and a refused write of the browser are the same to the author.
  if (hasErrorName(error, 'NotAllowedError') || hasErrorCode(error, 'EACCES')) {
    return { kind: 'failed', message: notAllowed, field: 'place' };
  }
  return {
    kind: 'failed',
    message: error instanceof AuthorError ? error.message : notCreated,
  };
}

/**
 * Creates the project of the New project dialog with the call that the app has
 * today. That call changes the view itself when the project is open, and it
 * cannot be stopped.
 * @param calls Gives the newest calls, because they change with every render.
 */
export function todayCreate(
  calls: () => Pick<ContextType<typeof GitContext>, 'createProject'>,
  {
    onHeld,
    onNotOpened,
    rememberAuthor,
  }: {
    /** Hears that another tab has the storage. */
    onHeld: () => void;
    /** Hears that a project was made and listed, but is not open. */
    onNotOpened: () => void;
    /** Gets the author only when the author asked to be remembered. */
    rememberAuthor: (author: GitUserConfig) => void;
  },
): NewProjectDialogProps['onCreate'] {
  return async (request, onStep) => {
    const { name, start, branch, author, remote } = request;
    // The start screen offers no package and requires an author.
    if (start.kind !== 'blank' || !author)
      throw new Error('This project cannot be created here.');
    let isWriting = false;
    let outcome: NewProjectOutcome = { kind: 'done' };
    try {
      // The call starts at once, because the browser shows its folder window
      // only right after a click.
      await calls().createProject(
        {
          name,
          branch,
          author: { name: author.name, email: author.email },
          remoteUrl: remote?.url,
          course: {
            name: request.courseName,
            id: start.courseId,
            description: request.description,
            lessonName: start.lessonName,
          },
        },
        (step) => {
          isWriting = true;
          onStep(step);
        },
      );
    } catch (error) {
      if (!isWriting && hasErrorName(error, 'AbortError')) {
        return { kind: 'cancelled' };
      }
      if (error instanceof StorageHeldError) onHeld();
      else console.error('Could not create the project', error);
      if (!(error instanceof ProjectNotOpenedError)) {
        return failure(error, name);
      }
      onNotOpened();
      outcome = { kind: 'failed', message: error.message };
    }
    if (author.remember) {
      rememberAuthor({ authorName: author.name, authorEmail: author.email });
    }
    return outcome;
  };
}
