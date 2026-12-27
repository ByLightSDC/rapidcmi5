import { gitRefusals, isRefusedCall } from './gitIndex';
import { AuthorError } from '../course/authorError';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function hasErrorCode(error: unknown, code: string) {
  return isRecord(error) && error.code === code;
}

export function hasErrorName(error: unknown, name: string) {
  return isRecord(error) && error.name === name;
}

export function gitErrorData(error: unknown): Record<string, unknown> {
  return isRecord(error) && isRecord(error.data) ? error.data : {};
}

export function errorMessage(error: unknown, fallback = 'Unknown error') {
  if (typeof error === 'string' && error) return error;
  if (isRefusedCall(error)) return gitRefusals[error.reason];
  return isRecord(error) && typeof error.message === 'string' && error.message
    ? error.message
    : fallback;
}

/**
 * Gives the reason of a failed check in words that an author can see. An
 * absolute path is left out, because it can name folders outside the project.
 */
export function failureReason(error: unknown): string {
  const [reason] = errorMessage(error, '')
    .replace(/^Error invoking remote method '[^']*': /, '')
    .replace(/^.*and this error message: /s, '')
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

/** What the desktop app says about files that it could not stage, or null for any other error. */
export function stagingFailureMessage(error: unknown): string | null {
  if (isRefusedCall(error)) return gitRefusals[error.reason];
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
          ? 'Reload the page, then check the Git view before committing.'
          : 'Check the Git view before committing.',
      ]
        .filter(Boolean)
        .join(' '),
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
