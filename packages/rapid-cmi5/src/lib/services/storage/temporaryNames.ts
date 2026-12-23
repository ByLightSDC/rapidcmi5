import { del, get, set } from 'idb-keyval';
import { withTimeout } from './withTimeout';

// A rename that changes only the case of a name goes through a temporary one.
// The page can end in between, so the names are kept outside the project until
// the temporary one is gone. No other file is ever taken for a temporary one.

/** A temporary copy and the names it was made between, inside a project. */
export interface TemporaryName {
  copy: string;
  originals: string[];
}

const TIMEOUT_MS = 10_000;
const keyOf = (projectId: string) => `temporary-names/${projectId}`;

export const readTemporaryNames = async (projectId: string) =>
  (await withTimeout(
    'loading temporary names (IndexedDB)',
    get<TemporaryName[]>(keyOf(projectId)),
    TIMEOUT_MS,
  )) ?? [];

export const saveTemporaryNames = (projectId: string, names: TemporaryName[]) =>
  withTimeout(
    'saving temporary names (IndexedDB)',
    names.length > 0 ? set(keyOf(projectId), names) : del(keyOf(projectId)),
    TIMEOUT_MS,
  );
