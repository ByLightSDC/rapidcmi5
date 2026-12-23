import { errorMessage } from '../git/gitErrors';

// The desktop app refuses to open a project whose own folder is a link. Electron
// passes only the text of an error to the window, with the error's name in it.
const refusal = /\bLinkedProjectError: (.+)$/s;

/** What to tell the author when a project was not opened because its folder is a link, or null for any other error. */
export function linkedProjectMessage(error: unknown): string | null {
  return refusal.exec(errorMessage(error, ''))?.[1] ?? null;
}
