import { del, get, set } from 'idb-keyval';
import { basename, dirname, join, normalize } from 'path-browserify';
import { isGitMetadataPath } from '../git/gitMetadata';
import { withTimeout } from './withTimeout';

// A rename that changes only the case of a name goes through a temporary one.
// The page can end in between, so the names are kept outside the project until
// the first reopening checks which copies still match the recorded operation.

/** A temporary copy and the names it was made between, inside a project. */
export interface TemporaryName {
  version: 1;
  operation: string;
  /** A later opening can still warn but must not repeat the repair. */
  tried?: boolean;
  folder: FileSystemDirectoryHandle;
  digest: string;
  copy: string;
  originals: [string, string];
}

const TIMEOUT_MS = 10_000;
/** Where the browser keeps the temporary names of a project. */
export const temporaryNamesKey = (projectId: string) =>
  `temporary-names/${projectId}`;

export const readTemporaryNames = async (projectId: string) =>
  (await withTimeout(
    'loading temporary names (IndexedDB)',
    get<TemporaryName[]>(temporaryNamesKey(projectId)),
    TIMEOUT_MS,
  )) ?? [];

export const saveTemporaryNames = (projectId: string, names: TemporaryName[]) =>
  withTimeout(
    'saving temporary names (IndexedDB)',
    names.length > 0
      ? set(temporaryNamesKey(projectId), names)
      : del(temporaryNamesKey(projectId)),
    TIMEOUT_MS,
  );

/** Only a case change through the writer's own sibling name can be replayed. */
export function isCaseRename(record: TemporaryName) {
  if (
    record?.version !== 1 ||
    typeof record.operation !== 'string' ||
    !record.operation ||
    typeof record.folder?.isSameEntry !== 'function' ||
    !Array.isArray(record.originals) ||
    record.originals.length !== 2
  )
    return false;
  const [from, to] = record.originals;
  const safe = (name: string) =>
    typeof name === 'string' &&
    name !== '' &&
    !name.startsWith('/') &&
    !name.startsWith('../') &&
    name !== '..' &&
    name !== '.' &&
    normalize(name) === name &&
    !isGitMetadataPath(name);
  if (
    ![from, to, record.copy].every(safe) ||
    dirname(from) !== dirname(to) ||
    from === to ||
    from.toLowerCase() !== to.toLowerCase()
  )
    return false;
  const first = join(dirname(from), `.${basename(from)}.renaming`);
  return (
    record.copy === first ||
    (record.copy.startsWith(first) &&
      /^-[1-9]\d*$/.test(record.copy.slice(first.length)))
  );
}
