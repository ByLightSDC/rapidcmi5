import type * as Git from 'isomorphic-git';
import type { MadeCommit } from './commitRules';
import { safe } from './courseComparison';
import type { Decision } from './mergeReview';
import { lstatIfThere, type PullProject, tipOf } from './pullRules';

// What a pull leaves in the Git data when the author has to decide. Nothing
// else of the project changes until the decisions are applied.

/** The last own commit, the one of the remote, and the one that both have. */
export type PulledCommits = Record<'base' | 'mine' | 'theirs', string>;

export interface PullNote {
  version: 1;
  branch: string;
  commits: PulledCommits;
  /** What the remote calls its commit, for the message of the merge. */
  description: string;
  /** What is being applied. It is set before the first file is written. */
  applying?: {
    decisions: Decision[];
    /** The content ID that each file gets, or null for one that goes. */
    files: Record<string, string | null>;
    /** The commit of the result. It is set right before the branch moves. */
    made?: MadeCommit;
  };
}

export type FoundNote =
  | { status: 'none' }
  | { status: 'unreadable' }
  /** The branch or its last commit is another one now. */
  | { status: 'outdated'; note: PullNote }
  | { status: 'open'; note: PullNote }
  /** The branch holds the commit of the note, but the index may be behind. */
  | { status: 'committed'; note: PullNote; made: MadeCommit };

type NoteProject = Pick<PullProject, 'fs' | 'dir' | 'gitdir'> & {
  git: Pick<typeof Git, 'currentBranch' | 'Errors' | 'isDescendent'> &
    PullProject['git'];
};

const noteOf = ({ gitdir }: Pick<PullProject, 'gitdir'>) =>
  `${gitdir}/rapid-review.json`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isText = (value: unknown): value is string => typeof value === 'string';

export const isObjectId = (value: unknown): value is string =>
  isText(value) && /^[0-9a-f]{40}$/.test(value);

/** Whether a value is a list of answers. */
export const isAnswers = (value: unknown): value is Decision[] =>
  Array.isArray(value) &&
  value.every(
    (each) =>
      isRecord(each) &&
      isText(each.id) &&
      isText(each.choice) &&
      ['mine', 'theirs', 'both'].includes(each.choice),
  );

/** Whether a value names the three commits of a pull. */
export const isCommits = (value: unknown): value is PulledCommits =>
  isRecord(value) && [value.base, value.mine, value.theirs].every(isObjectId);

export const isMade = (value: unknown): value is MadeCommit =>
  isRecord(value) &&
  isObjectId(value.commit) &&
  (value.index === null || isObjectId(value.index));

const isNote = (value: unknown): value is PullNote =>
  isRecord(value) &&
  value.version === 1 &&
  isText(value.branch) &&
  isText(value.description) &&
  isCommits(value.commits) &&
  (value.applying === undefined ||
    (isRecord(value.applying) &&
      isAnswers(value.applying.decisions) &&
      isRecord(value.applying.files) &&
      Object.entries(value.applying.files).every(
        ([file, id]) => safe(file) && (id === null || isObjectId(id)),
      ) &&
      (value.applying.made === undefined || isMade(value.applying.made))));

function parse(text: string): PullNote | null {
  try {
    const value: unknown = JSON.parse(text);
    return isNote(value) ? value : null;
  } catch {
    return null;
  }
}

/** Reads the note, and compares it with the branch that is open now. */
export async function readNote(project: NoteProject): Promise<FoundNote> {
  const { git, fs, dir, gitdir } = project;
  const file = noteOf(project);
  if (!(await lstatIfThere(fs, file))) return { status: 'none' };
  const text = String(await fs.promises.readFile(file, { encoding: 'utf8' }));
  // A pull that was stopped before it wrote the note has changed nothing.
  if (!text) return { status: 'none' };
  const note = parse(text);
  if (!note) return { status: 'unreadable' };
  const repo = { fs, dir, gitdir };
  const tip = await tipOf(project, 'HEAD');
  const { applying, commits } = note;
  const made = applying?.made;
  // A new branch at this commit has the same index, which can be behind.
  if (made && tip === made.commit) return { status: 'committed', note, made };
  if (tip === commits.mine && (await git.currentBranch(repo)) === note.branch)
    return { status: 'open', note };
  // The note was only not removed when the history holds what it was for. Once
  // files were written, only the commit made of them proves that. Another
  // merge of the same commits says nothing about the files on the disk.
  const ancestor = applying ? made?.commit : commits.theirs;
  const isOver =
    tip &&
    ancestor &&
    (tip === ancestor ||
      (await git.isDescendent({ ...repo, oid: tip, ancestor })));
  return isOver ? { status: 'none' } : { status: 'outdated', note };
}

/**
 * Whether the project waits for decisions, or for the end of an action that
 * wrote some of its files. Other work would mix with both.
 */
export async function hasOpenReview(project: NoteProject): Promise<boolean> {
  const found = await readNote(project);
  if (found.status === 'none') return false;
  return found.status !== 'outdated' || found.note.applying !== undefined;
}

export const writeNote = async (project: NoteProject, note: PullNote) => {
  await project.fs.promises.writeFile(noteOf(project), JSON.stringify(note));
};

export async function removeNote(project: NoteProject) {
  const file = noteOf(project);
  if (await lstatIfThere(project.fs, file))
    await project.fs.promises.unlink(file);
}
