import type { MadeCommit } from './commitRules';
import { isMade, isObjectId } from './pullNote';
import { lstatIfThere, type PullProject } from './pullRules';

// A commit from Changes moves the branch first and replaces the index after it.
// An app that is stopped in between leaves an index that is behind, in which a
// new file looks like one that somebody has staged as deleted. So the commit
// notes in the Git data which index it is about to replace. The index alone does
// not tell, because another program can stage the same earlier files on purpose.
// That can even give the same bytes, but never the same time of the file.

export interface CommitNote {
  /** The last commit before this one, or null when there was none. */
  earlier: string | null;
  made: MadeCommit;
  /** When the index to replace was written, or null when there was none. */
  time: number | null;
}

/** The note may be right, but what it takes to use it cannot be read. */
export class CommitNoteError extends Error {
  override name = 'CommitNoteError';

  constructor(
    message: string,
    readonly original: unknown,
  ) {
    super(message);
  }
}

/** A note holds three content IDs, so a file that is much larger is none. */
const largestNote = 1024;

type NoteProject = Pick<PullProject, 'fs' | 'gitdir'>;

const noteOf = ({ gitdir }: NoteProject) => `${gitdir}/rapid-commit.json`;

function parse(text: string): CommitNote | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' &&
      value !== null &&
      'version' in value &&
      value.version === 1 &&
      'earlier' in value &&
      (value.earlier === null || isObjectId(value.earlier)) &&
      'made' in value &&
      isMade(value.made) &&
      'time' in value &&
      (value.time === null || typeof value.time === 'number')
      ? { earlier: value.earlier, made: value.made, time: value.time }
      : null;
  } catch {
    return null;
  }
}

/**
 * Reads which index the last commit had to replace. A note that is damaged says
 * nothing, because the app writes it whole before the branch moves, and neither
 * does anything else in its place.
 * @throws {CommitNoteError} When the note is there and the disk does not give it.
 */
export async function readCommitNote(
  project: NoteProject,
): Promise<CommitNote | null> {
  const file = noteOf(project);
  const found = await lstatIfThere(project.fs, file);
  if (!found?.isFile() || found.size > largestNote) return null;
  try {
    return parse(
      String(await project.fs.promises.readFile(file, { encoding: 'utf8' })),
    );
  } catch (error) {
    throw new CommitNoteError('Could not read the note of a commit', error);
  }
}

/** Writes the note, unless a folder that is not of the app has its place. */
export async function writeCommitNote(project: NoteProject, note: CommitNote) {
  const file = noteOf(project);
  if ((await lstatIfThere(project.fs, file))?.isDirectory()) {
    console.warn('A folder is in the place of the note of a commit');
    return;
  }
  await project.fs.promises.writeFile(
    file,
    JSON.stringify({ version: 1, ...note }),
  );
}

/** Removes the note. One that stays does no harm, so an error is only logged. */
export async function removeCommitNote(project: NoteProject) {
  const file = noteOf(project);
  try {
    const found = await lstatIfThere(project.fs, file);
    if (found && !found.isDirectory()) await project.fs.promises.unlink(file);
  } catch (error) {
    console.warn('Could not remove the note of a commit', error);
  }
}
