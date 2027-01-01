import { withSourceControlHelp } from './pullMessages';
import { GitRefusedError, isRefusedCall, refusalMessage } from './gitIndex';
import { AuthorError } from '../course/authorError';
import { destinationText, type Destination } from './destinations';
import type { RemoteAction } from './pullRules';
import { errorMessage, gitErrorData, isRecord } from './errorFacts';

export * from './errorFacts';

/**
 * Gives the reason of a failed check in words that an author can see. An
 * absolute path is left out, because it can name folders outside the project.
 */
export function failureReason(error: unknown): string {
  const [reason] = errorMessage(error, '')
    .replace(/^Error invoking remote method '[^']*': /, '')
    .replace(/^.*this error message: /s, '')
    .replace(/^(?:\w*Error: )+/, '')
    .split(/\n|(?<![\w.])(?:[a-z]:)?[\\/]/i);
  return (
    reason.replace(/(?:, \w+)?[\s'"(.:,]*$/, '') || 'The app got no reason'
  );
}

// Electron passes only the text of an error to the window, after the name of
// the call. The desktop app writes the texts of these calls for the author.
const stagingFailure =
  /^Error invoking remote method 'fs:git(?:Add|Remove|Stage)': Error: (.+)$/s;

/** What the app says about files that it could not stage, or null for any other error. */
export function stagingFailureMessage(
  error: unknown,
  developerTools = true,
): string | null {
  if (isRefusedCall(error) || error instanceof GitRefusedError) {
    const message = refusalMessage(error);
    return error.reason === 'noteKept'
      ? withSourceControlHelp(message, developerTools)
      : message;
  }
  return stagingFailure.exec(errorMessage(error, ''))?.[1] ?? null;
}

export function gitErrorMessage(error: unknown, fallback: string) {
  const { response } = gitErrorData(error);
  return typeof response === 'string' && response
    ? response
    : errorMessage(error, fallback);
}

/** The files are saved, but the index could already contain some or all of them. */
export class StagingNotConfirmedError extends AuthorError {
  constructor(reload: boolean, reason?: string | null) {
    super(
      [
        'Could not confirm which files were staged in Git.',
        reason,
        reload
          ? 'Reload the page, then look at Changes before committing.'
          : 'Look at Changes before committing.',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
}

/** A slide has another text than the editor, so nothing was staged. */
export class SlideChangedError extends AuthorError {}

/** Whether staging was refused because a slide has another text than the editor. */
export const isSlideChanged = (error: unknown) =>
  isRecord(error) && error.reason === 'slideChanged';

/**
 * The author did not enter the sign-in for where the project goes. The project
 * went elsewhere then, or it was not known where it goes.
 */
export class DestinationChangeError extends AuthorError {
  constructor(
    readonly destination: Destination,
    action: RemoteAction,
    wasKnown: boolean,
  ) {
    super(
      `${destinationText(destination, action, wasKnown)} Nothing was sent. Enter the sign-in for it, then try again.`,
    );
  }
}

export class RemoteChangeError extends AuthorError {
  constructor() {
    super(
      'Your name and email were saved. The remote repository URL cannot be changed here.',
    );
  }
}
