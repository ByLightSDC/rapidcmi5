import { errorMessage } from '../git/gitErrors';

// The desktop app does not open a project whose folder is a link or whose Git
// data is kept in another place. Electron passes only the text of an error to
// the window, with the error's name in it.
const refusal = /\bProjectRefusedError: (.+)$/s;

/** What to tell the author when the desktop app does not open a project, or null for any other error. */
export function projectRefusalMessage(error: unknown): string | null {
  return refusal.exec(errorMessage(error, ''))?.[1] ?? null;
}
