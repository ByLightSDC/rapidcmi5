import type * as Git from 'isomorphic-git';
import {
  type CommitNote,
  CommitNoteError,
  readCommitNote,
  removeCommitNote,
  writeCommitNote,
} from './commitNote';
import { GitRefusedError, isBytes, isSame } from './gitIndex';
import { hasOpenReview } from './pullNote';
import {
  clearMergeNotes,
  emptyTree,
  type FileStatus,
  findUnmerged,
  foldersOf,
  lstatIfThere,
  mergeHead,
  oldMarker,
  type PullProject,
  readOpenMerge,
  type StatusRow,
  tipOf,
} from './pullRules';
import {
  type Entry,
  type NotedFiles,
  readStagedNote,
  rememberStagedNote,
  writeStagedNote,
} from './stagedNote';

// How every commit of the app is made. It is built beside the index and only
// then takes its place, so a commit that is refused has changed nothing. The
// browser and the main process of the desktop app both run this file, so it
// imports no Git and no file system: each host passes its own in.

type CommitFs = PullProject['fs'] & {
  promises: {
    readFile: (
      path: string,
      options?: { encoding: 'utf8' },
    ) => Promise<unknown>;
    writeFile: (path: string, data: string | Uint8Array) => Promise<unknown>;
  };
};

/** A project with what its host can do to keep other programs out. */
export interface CommitProject extends PullProject {
  git: PullProject['git'] &
    Pick<
      typeof Git,
      'hashBlob' | 'isIgnored' | 'statusMatrix' | 'updateIndex' | 'WORKDIR'
    >;
  fs: CommitFs;
  /** Whether a file is never shown, such as the Git data of the browser. */
  isHidden?: (file: string, isTracked: boolean) => boolean;
  /**
   * Stores the changed index beside the old one, moves the branch, and then
   * puts the new index in place with one step. A branch that does not move
   * leaves the old index. A host with locks holds the one of the index.
   */
  replaceIndex?: (
    change: (current: Uint8Array | null) => Promise<Uint8Array>,
    moveBranch: () => Promise<void>,
  ) => Promise<void>;
  /** Runs work while no other program can change a branch or open another one. */
  holdBranch?: (
    ref: string,
    work: (fs: CommitFs) => Promise<void>,
  ) => Promise<void>;
  /**
   * Gives the content ID of a file that was read before and is as it was, or
   * reads it. Only a status uses this. A commit reads every file that it takes.
   */
  recallId?: (file: string, read: () => Promise<string>) => Promise<string>;
  /**
   * Whether the host stages all files of the app through `stageInCopy`. A save
   * then commits only what the app has staged, and leaves the rest staged.
   */
  isStagingNoted?: boolean;
  /** Runs work while the app changes neither the index nor the note of it. */
  inTurn?: (work: () => Promise<void>) => Promise<void>;
}

/** What the author was shown, and so what a commit of it holds. */
export interface Reviewed {
  branch: string | null;
  commit: string | null;
  /** The content ID of each file that differs from the commit, or null for a deleted one. */
  files: Map<string, string | null>;
}

/** A place that commits what is staged. */
export type CommitPlace = 'sourceControl' | 'save';

export interface CommitRequest {
  /** The place that commits. Only a review names its files, the others commit what is staged. */
  from: CommitPlace | Reviewed;
  /** The branch that the author was shown, when the place shows one. */
  branch?: string;
  message: string;
  /** Without one, Git takes the author that the project is set up with. */
  author?: { name: string; email: string };
  /**
   * The commit of the remote that the files of a review bring in. The commit
   * joins both, so it is also made when all files stay as they are.
   */
  merge?: string;
  /** Runs right before the branch moves, and stops the commit when it fails. */
  beforeMove?: (made: MadeCommit) => Promise<unknown>;
}

/** A commit, and the content ID of the index that it has to replace. */
export interface MadeCommit {
  commit: string;
  index: string | null;
}

type RefusedFiles =
  /** Conflicts that nobody has resolved. */
  | 'unresolved'
  /** The staged text is not the one on the disk. */
  | 'stagedDiffers'
  /** Staged as deleted, and on the disk all the same. */
  | 'stagedAsDeleted'
  /** Staged by the app, and then with another text by another program. */
  | 'stagedAgain'
  /** Staged as it was before the last commit, which could not replace it. */
  | 'indexBehind'
  /** Not what the author was shown any more. */
  | 'changed';

/** The files that a save leaves staged, because the app did not stage them. */
export interface LeftOut {
  leftOut?: string[];
  /** New files that were staged and are not on the disk any more. */
  gone?: string[];
}

/** What a commit did. One that fails with an error has committed nothing. */
export type CommitOutcome =
  /** With an index that is behind, each new file has to be staged once more. */
  | ({ status: 'committed'; commit: string; isIndexBehind: boolean } & LeftOut)
  | ({ status: 'nothingToCommit' } & LeftOut)
  /** The branch could not be read after an error, so the commit may be there. */
  | { status: 'notConfirmed'; commit: string }
  | {
      status: 'refused';
      reason:
        | 'openMerge'
        | 'openReview'
        | 'noBranch'
        | 'otherBranch'
        | 'otherCommit'
        /** Nobody can tell which files are staged as before the last commit. */
        | 'indexUnknown';
    }
  | { status: 'refused'; reason: RefusedFiles; files: string[] };

/** The files that Git knows, and the places that are no files. */
interface Tracked {
  files: Map<string, { head: Entry | null; index: Entry | null }>;
  folders: Set<string>;
  repositories: Map<string, { head: Entry | null; index: Entry | null }>;
}

const isSameEntry = (one?: Entry | null, other?: Entry | null) =>
  one?.id === other?.id && one?.mode === other?.mode;

const isSameIndex = (one: Uint8Array | null, other: Uint8Array | null) =>
  one && other ? isSame(one, other) : one === other;

const indexOf = ({ gitdir }: PullProject) => `${gitdir}/index`;

/** The bytes of the index, or null before the first file is staged. */
async function readIndex(project: CommitProject): Promise<Uint8Array | null> {
  const { fs } = project;
  if (!(await lstatIfThere(fs, indexOf(project)))) return null;
  const bytes = await fs.promises.readFile(indexOf(project));
  if (!isBytes(bytes)) throw new TypeError('The Git index has no bytes.');
  return bytes;
}

/** When the index was written, or null when there is none. */
async function indexTimeOf(project: CommitProject): Promise<number | null> {
  const found = await lstatIfThere(project.fs, indexOf(project));
  return found && Number(found.mtimeMs);
}

/** The content ID that Git gives to bytes. */
export const idOf = async (
  { git }: CommitProject,
  bytes: Uint8Array | null,
): Promise<string | null> =>
  bytes && (await git.hashBlob({ object: bytes })).oid;

/**
 * The project with an index of its own. What Git writes to it stays in memory,
 * and what other programs stage meanwhile does not get in.
 */
function withIndex(project: CommitProject, first: Uint8Array | null) {
  let bytes = first;
  const promises = new Proxy(project.fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (method !== 'readFile' && method !== 'writeFile') return original;
      return async (...args: unknown[]) => {
        if (args[0] !== indexOf(project))
          return Reflect.apply(original, target, args);
        if (method === 'readFile') {
          if (bytes) return bytes;
          throw Object.assign(new Error('ENOENT: no index'), {
            code: 'ENOENT',
          });
        }
        if (isBytes(args[1])) bytes = args[1];
        return undefined;
      };
    },
  });
  return { project: { ...project, fs: { promises } }, bytes: () => bytes };
}

/** Reads the files of a commit and of the index, and nothing from the disk. */
async function readTracked(
  { git, fs, dir, gitdir }: CommitProject,
  commit: string | null,
): Promise<Tracked> {
  const files: Tracked['files'] = new Map();
  const folders = new Set<string>();
  const repositories: Tracked['repositories'] = new Map();
  await git.walk({
    fs,
    dir,
    gitdir,
    trees: [git.TREE({ ref: commit ?? emptyTree }), git.STAGE()],
    map: async (file, entries) => {
      const types = await Promise.all(entries.map((entry) => entry?.type()));
      if (types.includes('tree')) folders.add(file);
      for (const [type, found] of [
        ['blob', files],
        ['commit', repositories],
      ] as const) {
        const [head, index] = await Promise.all(
          entries.map(async (entry, at) =>
            entry && types[at] === type
              ? { id: await entry.oid(), mode: await entry.mode() }
              : null,
          ),
        );
        if (head || index) found.set(file, { head, index });
      }
    },
  });
  return { files, folders, repositories };
}

/** Reads some files of a commit, and nothing from the index or the disk. */
async function readCommitted(
  { git, fs, dir, gitdir }: CommitProject,
  commit: string | null,
  wanted: string[],
): Promise<Map<string, Entry>> {
  const files = new Map<string, Entry>();
  const onTheWay = new Set(['.', ...wanted, ...wanted.flatMap(foldersOf)]);
  await git.walk({
    fs,
    dir,
    gitdir,
    trees: [git.TREE({ ref: commit ?? emptyTree })],
    map: async (file, [entry]) => {
      // Null keeps Git out of a folder.
      if (!onTheWay.has(file)) return null;
      if (entry && (await entry.type()) === 'blob')
        files.set(file, { id: await entry.oid(), mode: await entry.mode() });
      return undefined;
    },
  });
  return files;
}

/**
 * Reads the content IDs of files on the disk. Size and time are not trusted,
 * because an edit can keep both.
 * @param wanted The only files to read. Without it, every file that Git knows
 * or that the project does not ignore is read.
 * @param onCompared Is told how many files are done. It can throw to stop.
 */
async function readDisk(
  project: CommitProject,
  { files, folders, repositories }: Tracked,
  wanted?: Set<string>,
  onCompared?: (count: number) => void,
): Promise<Map<string, string>> {
  const { git, fs, dir, gitdir, isHidden } = project;
  const onTheWay = new Set([...(wanted ?? [])].flatMap(foldersOf));
  const isLeftOut = async (file: string) => {
    if (repositories.has(file)) return true;
    const isTracked = files.has(file) || folders.has(file);
    if (isHidden?.(file, isTracked)) return true;
    if (wanted) return !wanted.has(file) && !onTheWay.has(file);
    return (
      !isTracked && (await git.isIgnored({ fs, dir, gitdir, filepath: file }))
    );
  };
  const found: [string, Git.WalkerEntry][] = [];
  await git.walk({
    // Git reads the content of every file that its index does not know.
    fs: withIndex(project, null).project.fs,
    dir,
    gitdir,
    trees: [git.WORKDIR({ refresh: false })],
    map: async (file, [entry]) => {
      if (file === '.') return undefined;
      // Null keeps Git out of a folder.
      if (await isLeftOut(file)) return null;
      if (entry && (await entry.type()) === 'blob') found.push([file, entry]);
      return undefined;
    },
  });
  const ids = new Map<string, string>();
  // An entry keeps the content it has read, so each is let go before the next.
  for (let next = found.pop(); next; next = found.pop()) {
    const [file, entry] = next;
    const read = () => entry.oid();
    ids.set(file, await (project.recallId?.(file, read) ?? read()));
    onCompared?.(ids.size);
  }
  return ids;
}

/** The branch that is open, and its last commit. */
async function readTip(project: CommitProject) {
  const { git, fs, dir, gitdir } = project;
  const branch = (await git.currentBranch({ fs, dir, gitdir })) ?? null;
  const ref = branch ? `refs/heads/${branch}` : 'HEAD';
  return { branch, ref, commit: await tipOf(project, ref) };
}

/**
 * Finds every file that differs from the last commit, by its content.
 * @param onCompared Is told how many files are done. It can throw to stop.
 */
export async function readReview(
  project: CommitProject,
  onCompared?: (count: number) => void,
): Promise<Reviewed> {
  const { branch, commit } = await readTip(project);
  const tracked = await readTracked(project, commit);
  const disk = await readDisk(project, tracked, undefined, onCompared);
  const files: Reviewed['files'] = new Map();
  for (const file of new Set([...tracked.files.keys(), ...disk.keys()])) {
    if (project.isHidden?.(file, tracked.files.has(file))) continue;
    const id = disk.get(file) ?? null;
    if (id !== (tracked.files.get(file)?.head?.id ?? null)) files.set(file, id);
  }
  return { branch, commit, files };
}

/** The files whose staged text differs from the disk by size and time too. */
async function findPlainDifferences(
  { git, fs, dir, gitdir }: CommitProject,
  files: string[],
): Promise<string[]> {
  if (!files.length) return [];
  const rows = await git.statusMatrix({
    fs,
    dir,
    gitdir,
    filepaths: files,
    refresh: false,
  });
  return rows
    .filter(([file, , , index]) => index === 3 && files.includes(file))
    .map(([file]) => file);
}

/** The files that the index holds with another text than the disk. */
async function findOtherText(
  project: CommitProject,
  files: string[],
): Promise<Set<string>> {
  if (!files.length) return new Set();
  const tracked = await readTracked(project, null);
  const disk = await readDisk(project, tracked, new Set(files));
  return new Set(
    files.filter(
      (file) =>
        disk.has(file) && disk.get(file) !== tracked.files.get(file)?.index?.id,
    ),
  );
}

/**
 * Shows a staged file as changed since when its text differs from the disk. An
 * edit can keep the size and the time, which is all that Git compares, and a
 * commit would then refuse a file that looks ready.
 * @param written Files that were just written, which are compared as well.
 */
export async function markOtherText(
  project: CommitProject,
  rows: StatusRow[],
  written: string[] = [],
): Promise<StatusRow[]> {
  const others = await findOtherText(
    project,
    rows
      .filter(
        ([file, , disk, index]) =>
          disk === index &&
          (disk === 2 || (disk === 1 && written.includes(file))),
      )
      .map(([file]) => file),
  );
  return rows.map((row) => {
    const [file, head, , index] = row;
    return others.has(file) ? [file, head, 2, index === 1 ? 1 : 3] : row;
  });
}

/** Does the same for the status of one file, where a star means not staged. */
export async function markOtherTextOf(
  project: CommitProject,
  file: string,
  status: FileStatus,
): Promise<FileStatus> {
  const isStaged = status === 'modified' || status === 'added';
  return isStaged && (await findOtherText(project, [file])).has(file)
    ? `*${status}`
    : status;
}

/** Gives files in the index the entries that they have in a commit. */
async function setEntries(
  { git, fs, dir, gitdir }: CommitProject,
  entries: [file: string, entry: Entry | null][],
) {
  const repo = { fs, dir, gitdir };
  const removed = entries.filter(([, entry]) => !entry).map(([file]) => file);
  if (removed.length) await git.remove({ ...repo, filepath: removed });
  for (const [filepath, entry] of entries)
    if (entry)
      await git.updateIndex({
        ...repo,
        filepath,
        oid: entry.id,
        mode: entry.mode,
        add: true,
      });
}

/**
 * Puts the files of a commit in the index, after an app that was stopped has
 * moved the branch only. An index that is not the one from before the commit
 * can hold what somebody staged on purpose, so it stays as it is.
 * @param earlier The commit that the index was made from.
 * @param time When that index was written, where it was noted.
 * @returns The files that such an index may still hold as they were before.
 */
export async function stageLastCommit(
  project: CommitProject,
  earlier: string | null,
  { commit, index }: MadeCommit,
  time?: number | null,
): Promise<string[]> {
  let isOther = false;
  const readBehind = async (own: CommitProject) => {
    const { files: before, repositories } = await readTracked(own, earlier);
    const now = (await readTracked(own, commit)).files;
    return [...new Set([...before.keys(), ...now.keys()])].flatMap((file) => {
      const [old, entry] = [before.get(file), now.get(file)];
      const isBehind =
        // A commit of files leaves a submodule staged that has the same name.
        !repositories.get(file)?.index &&
        !isSameEntry(old?.head, entry?.head) &&
        isSameEntry(old?.head, old?.index);
      return isBehind ? [{ file, old: old?.head, entry: entry?.head }] : [];
    });
  };
  try {
    await (project.replaceIndex ?? replaceInPlace(project))(
      async (current) => {
        if ((await readTip(project)).commit !== commit)
          throw new Error('Another program changed the branch.');
        isOther =
          (await idOf(project, current)) !== index ||
          (time !== undefined && (await indexTimeOf(project)) !== time);
        if (isOther) throw new Error('Another program changed the index.');
        const own = withIndex(project, current);
        const behind = await readBehind(own.project);
        await setEntries(
          own.project,
          behind.map(({ file, entry }) => [file, entry ?? null]),
        );
        const bytes = own.bytes();
        if (!bytes) throw new Error('The project has no Git index.');
        return bytes;
      },
      async () => undefined,
    );
    return [];
  } catch (error) {
    if (!isOther) throw error;
  }
  const behind = await readBehind(project);
  const tracked = await readTracked(project, commit);
  const names = new Set(behind.map(({ file }) => file));
  const disk = await readDisk(project, tracked, names);
  // Staged as it is on the disk, a file is an ordinary change of the author.
  return behind.flatMap(({ file, old }) =>
    disk.get(file) === old?.id ? [] : [file],
  );
}

/** Whether a note is about the commit that is open now, and about no other. */
async function isOfLastCommit(
  project: CommitProject,
  { earlier, made }: CommitNote,
): Promise<boolean> {
  const { git, fs, dir, gitdir } = project;
  if ((await readTip(project)).commit !== made.commit) return false;
  const { commit } = await git.readCommit({
    fs,
    dir,
    gitdir,
    oid: made.commit,
  });
  return (commit.parent[0] ?? null) === earlier;
}

/** Fails when the folders of a commit cannot be read. */
async function assertReadable(
  { git, fs, dir, gitdir }: CommitProject,
  commit: string | null,
) {
  try {
    await git.walk({
      fs,
      dir,
      gitdir,
      trees: [git.TREE({ ref: commit ?? emptyTree })],
      map: async () => undefined,
    });
  } catch (error) {
    throw new CommitNoteError('Could not read an earlier commit', error);
  }
}

/**
 * Puts the files of the last commit in the index when the app was stopped or
 * refused before it could. Without such a commit it changes nothing.
 * @returns The files that only the author can stage, because another program
 * has changed the index since. Until that is done, the note of the commit stays
 * and keeps other commits from taking these files back.
 * @throws {CommitNoteError} When nobody can tell what is left to do.
 */
export async function finishLastCommit(
  project: CommitProject,
): Promise<string[]> {
  const note = await readCommitNote(project);
  let left: string[] = [];
  if (note && (await isOfLastCommit(project, note))) {
    await assertReadable(project, note.earlier);
    left = await stageLastCommit(project, note.earlier, note.made, note.time);
  }
  if (!left.length) await removeCommitNote(project);
  return left.sort();
}

/**
 * Finishes the last commit before the app stages other files, which would make
 * the index one that only the author can finish. The files are staged in any
 * case, so an error is only logged and the next commit tries it again. The note
 * of a commit that is still under way stays.
 */
export async function finishBeforeStaging(project: CommitProject) {
  try {
    const note = await readCommitNote(project);
    if (note && (await readTip(project)).commit === note.made.commit)
      await finishLastCommit(project);
  } catch (error) {
    console.warn('Could not finish the last commit', error);
  }
}

/** Whether files of the last commit are still not staged after another attempt. */
async function isStillBehind(project: CommitProject): Promise<boolean> {
  try {
    return (await finishLastCommit(project)).length > 0;
  } catch (error) {
    console.warn('The files of the commit are not staged', error);
    return true;
  }
}

/** Whether a branch holds a commit, or null when nobody can tell. */
async function isOnBranch(
  project: CommitProject,
  { ref, commit }: { ref: string; commit: string | null },
  own: string,
): Promise<boolean | null> {
  const { git, fs, dir, gitdir } = project;
  try {
    const tip = await tipOf(project, ref);
    if (tip === commit) return false;
    if (tip === null) return null;
    return (
      tip === own ||
      (await git.isDescendent({ fs, dir, gitdir, oid: tip, ancestor: own }))
    );
  } catch (error) {
    console.warn('Could not look up a commit', error);
    return null;
  }
}

/** Replaces the index on a host without locks. */
const replaceInPlace =
  (project: CommitProject): NonNullable<CommitProject['replaceIndex']> =>
  async (change, moveBranch) => {
    const { promises } = project.fs;
    const beside = `${indexOf(project)}.next`;
    const first = await readIndex(project);
    const bytes = await change(first);
    try {
      // A disk without room refuses this copy while nothing is committed yet.
      await promises.writeFile(beside, bytes);
      await moveBranch();
      // Another program can stage a file while the branch moves.
      const latest = await readIndex(project);
      await promises.writeFile(
        indexOf(project),
        isSameIndex(latest, first) ? bytes : await change(latest),
      );
    } finally {
      await promises.unlink(beside).catch((error: unknown) => {
        console.warn('Could not remove the copy of the index', error);
      });
    }
  };

/** The staged files that differ from the last commit. */
const stagedChanges = (project: CommitProject, tracked: Tracked) =>
  [...tracked.files].flatMap(([file, { head, index }]) =>
    isSameEntry(head, index) || project.isHidden?.(file, true)
      ? []
      : [{ file, head, index }],
  );

const changedModules = (tracked: Tracked) =>
  [...tracked.repositories].flatMap(([file, { head, index }]) =>
    isSameEntry(head, index) ? [] : [{ file, head }],
  );

/**
 * Whether the note does not count for a staged file. The file has to be in the
 * last commit as it was then. A later commit of it makes the note old.
 */
const isUnnoted = (
  noted: NotedFiles,
  { file, head }: { file: string; head: Entry | null },
) => {
  const row = noted.get(file);
  return !row || !isSameEntry(row.head, head);
};

type Named = { file: string }[];

function nameLeftOut(leftOut: Named, gone: Named): LeftOut {
  const names = (files: Named) =>
    [...new Set(files.map(({ file }) => file))].sort();
  return {
    ...(leftOut.length && { leftOut: names(leftOut) }),
    ...(gone.length && { gone: names(gone) }),
  };
}

/**
 * Commits what the author was shown, or what is staged. Everything is checked
 * and built before the branch moves, and the branch moves only from the commit
 * that was checked.
 */
export async function commitFiles(
  project: CommitProject,
  { from, branch: shown, message, author, merge, beforeMove }: CommitRequest,
): Promise<CommitOutcome> {
  const { git, dir, gitdir } = project;
  const reviewed = typeof from === 'string' ? null : from;
  // This commit would claim only one side of the merge.
  if ((await readOpenMerge(project)).length)
    return { status: 'refused', reason: 'openMerge' };
  // The decisions are about the last commit, and another one would end them.
  if (!merge && (await hasOpenReview(project)))
    return { status: 'refused', reason: 'openReview' };
  // An index that is behind would take files of the last commit back.
  try {
    const files = await finishLastCommit(project);
    if (files.length)
      return { status: 'refused', reason: 'indexBehind', files };
  } catch (error) {
    if (!(error instanceof CommitNoteError)) throw error;
    // The author is told once and looks at the staged files. Without the note,
    // the next commit goes ahead.
    console.warn('Could not finish the last commit', error);
    await removeCommitNote(project);
    return { status: 'refused', reason: 'indexUnknown' };
  }
  const tip = await readTip(project);
  const { branch, ref, commit } = tip;
  if (reviewed && !branch) return { status: 'refused', reason: 'noBranch' };
  const expected = reviewed ? reviewed.branch : (shown ?? branch);
  if (branch !== expected) return { status: 'refused', reason: 'otherBranch' };
  if (reviewed && commit !== reviewed.commit)
    return { status: 'refused', reason: 'otherCommit' };

  const before = await readIndex(project);
  const own = withIndex(project, before);
  const repo = { fs: own.project.fs, dir, gitdir };
  const tracked = await readTracked(own.project, commit);
  const listed: Reviewed['files'] = reviewed?.files ?? new Map();
  const staged = stagedChanges(project, tracked);
  const noted =
    from === 'save' && project.isStagingNoted
      ? await readStagedNote(project, branch)
      : null;
  const isOfOthers = (entry: (typeof staged)[number]) =>
    noted !== null && isUnnoted(noted, entry);
  const taken = staged.filter((entry) => !isOfOthers(entry));
  const disk = await readDisk(
    own.project,
    tracked,
    new Set([...listed.keys(), ...staged.map(({ file }) => file)]),
  );
  const headOf = (file: string) => tracked.files.get(file)?.head ?? null;
  // A new file that was staged and then deleted is in no list of changes that
  // the author commits, so it stays staged and out of the commit.
  const isGone = (file: string) => !headOf(file) && !disk.has(file);

  const unresolved = (await findUnmerged(own.project)).filter(
    (file) => !isGone(file),
  );
  const differing = taken
    .filter(
      ({ file, head, index }) =>
        index &&
        index.id !== head?.id &&
        index.id !== disk.get(file) &&
        !isGone(file),
    )
    .map(({ file }) => file);
  const refusals: [RefusedFiles, string[]][] = [
    ['unresolved', unresolved],
    [
      'stagedAgain',
      taken
        .filter(
          ({ file, index }) =>
            noted &&
            !isSameEntry(noted.get(file)?.index, index) &&
            !isGone(file),
        )
        .map(({ file }) => file),
    ],
    [
      'stagedDiffers',
      // Nobody can have staged a part on purpose where size and time hide the
      // difference, so a review commits the text that it has shown.
      reviewed ? await findPlainDifferences(own.project, differing) : differing,
    ],
    [
      'stagedAsDeleted',
      from === 'sourceControl'
        ? []
        : taken
            .filter(({ file, index }) => !index && disk.has(file))
            .map(({ file }) => file),
    ],
    [
      'changed',
      [...listed]
        .filter(([file, id]) =>
          id === null ? disk.has(file) || !headOf(file) : disk.get(file) !== id,
        )
        .map(([file]) => file),
    ],
  ];
  for (const [reason, files] of refusals)
    if (files.length) return { status: 'refused', reason, files };

  let built = tracked;
  if (reviewed) {
    const names = [...listed.keys()];
    const removed = names.filter((file) => listed.get(file) === null);
    const added = names.filter((file) => listed.get(file) !== null);
    if (removed.length) await git.remove({ ...repo, filepath: removed });
    // The remote can hold files that are ignored.
    if (added.length)
      await git.add({ ...repo, filepath: added, force: Boolean(merge) });
    built = await readTracked(own.project, commit);
    // A program can write a file while it is staged.
    const files = names.filter(
      (file) => (built.files.get(file)?.index?.id ?? null) !== listed.get(file),
    );
    if (files.length) return { status: 'refused', reason: 'changed', files };
  }
  // A submodule that is staged in place of a listed file is in no list, so it
  // stays staged and out of the commit.
  const moduleOf = (file: string) =>
    tracked.repositories.get(file)?.index ?? null;
  const next = withIndex(project, own.bytes());
  await setEntries(
    next.project,
    [...listed.keys()].filter(moduleOf).map((file) => [file, moduleOf(file)]),
  );
  const after = next.bytes();
  const leftOut = staged.filter((entry) =>
    reviewed
      ? !listed.has(entry.file)
      : isOfOthers(entry) || isGone(entry.file),
  );
  // No list shows a submodule and the app stages none, so a commit of a list
  // or of what the app has staged leaves it out as well.
  const modules = changedModules(tracked);
  const leftModules = reviewed || noted ? modules : [];
  const ofOthers = leftOut.filter(isOfOthers);
  const named = nameLeftOut(
    [
      ...ofOthers.filter(({ file }) => !isGone(file)),
      ...(noted ? leftModules : []),
    ],
    ofOthers.filter(({ file }) => isGone(file)),
  );
  await setEntries(
    own.project,
    [...leftOut, ...leftModules].map(({ file, head }) => [file, head]),
  );

  // A note of a merge can be left over from a commit that holds all of it.
  const notes = [mergeHead(project), oldMarker(gitdir)];
  const isOver =
    commit !== null &&
    (
      await Promise.all(notes.map((note) => lstatIfThere(project.fs, note)))
    ).some(Boolean);
  const hasChanges = reviewed
    ? listed.size > 0
    : staged.length + modules.length > leftOut.length + leftModules.length;
  const isLeftOut = Object.keys(named).length > 0;
  if (!hasChanges && !merge && (reviewed || isOver || isLeftOut)) {
    await clearMergeNotes(project);
    return { status: 'nothingToCommit', ...named };
  }

  const made = await git.commit({
    ...repo,
    message,
    author,
    parent: [commit, merge].flatMap((each) => each ?? []),
    noUpdateBranch: true,
  });

  // A pull has a note of its own, and a save has often staged all files already.
  const leavesIndexBehind =
    !merge &&
    [...listed.keys()].some(
      (file) =>
        !moduleOf(file) &&
        !isSameEntry(
          tracked.files.get(file)?.index,
          built.files.get(file)?.index,
        ),
    );
  let state: 'waiting' | 'unknown' | 'made' = 'waiting';
  let moved: 'otherBranch' | 'otherCommit' | null = null;
  let replaced = before;
  const moveBranch = async () => {
    try {
      await (project.holdBranch ?? ((_ref, work) => work(project.fs)))(
        ref,
        async (fs) => {
          const now = await readTip(project);
          if (now.ref !== ref) moved = 'otherBranch';
          else if (now.commit !== commit) moved = 'otherCommit';
          if (moved) throw new Error('Another program changed the branch.');
          const index = await idOf(project, replaced);
          if (leavesIndexBehind)
            await writeCommitNote(project, {
              earlier: commit,
              made: { commit: made, index },
              time: await indexTimeOf(project),
            });
          await beforeMove?.({ commit: made, index });
          await git.writeRef({
            fs,
            dir,
            gitdir,
            ref,
            value: made,
            force: true,
          });
        },
      );
    } catch (error) {
      if (moved) throw error;
      const isMade = await isOnBranch(project, tip, made);
      if (isMade === null) state = 'unknown';
      if (!isMade) throw error;
    }
    state = 'made';
  };
  /** The index that another program may have changed, with the files of this commit. */
  const publish = async (current: Uint8Array | null) => {
    replaced = current;
    if (isSameIndex(current, before) && after) return after;
    const theirs = withIndex(project, current);
    const now = await readTracked(theirs.project, commit);
    await setEntries(
      theirs.project,
      [...listed.keys()]
        .filter((file) =>
          (['files', 'repositories'] as const).every((kind) =>
            isSameEntry(
              now[kind].get(file)?.index,
              tracked[kind].get(file)?.index,
            ),
          ),
        )
        .map((file) => [
          file,
          moduleOf(file) ?? built.files.get(file)?.index ?? null,
        ]),
    );
    const bytes = theirs.bytes();
    if (!bytes) throw new Error('The Git index was removed.');
    return bytes;
  };
  let isIndexBehind = false;
  try {
    // Without a review the index holds the commit already.
    if (reviewed)
      await (project.replaceIndex ?? replaceInPlace(project))(
        publish,
        moveBranch,
      );
    else await moveBranch();
    if (leavesIndexBehind) await removeCommitNote(project);
  } catch (error) {
    // TypeScript does not see that the calls above change the state.
    const reached: string = state;
    if (reached === 'unknown') return { status: 'notConfirmed', commit: made };
    if (reached !== 'made') {
      if (leavesIndexBehind) await removeCommitNote(project);
      if (moved) return { status: 'refused', reason: moved };
      throw error;
    }
    console.warn('The commit is made, but its files are not staged', error);
    isIndexBehind = Boolean(merge) || (await isStillBehind(project));
  }
  await clearMergeNotes(project);
  await forgetCommitted(project);
  return { status: 'committed', commit: made, isIndexBehind, ...named };
}

/**
 * Takes the files of the last commit out of the note of staged files. Another
 * program can lead the branch back to the commit before it and stage the files
 * itself, and the note would then count them as staged by the app. The commit
 * is made, so an error is only logged.
 */
export async function forgetCommitted(project: CommitProject) {
  if (!project.isStagingNoted) return;
  const forget = async () => {
    const { branch, commit } = await readTip(project);
    const noted = await readStagedNote(project, branch);
    if (!noted.size) return;
    const files = await readCommitted(project, commit, [...noted.keys()]);
    const left = [...noted].filter(([file, { head }]) =>
      isSameEntry(head, files.get(file)),
    );
    if (left.length < noted.size)
      await writeStagedNote(project, branch, new Map(left));
  };
  try {
    await (project.inTurn ?? ((work) => work()))(forget);
  } catch (error) {
    console.warn('Could not renew the note of staged files', error);
  }
}

/**
 * Stages or unstages files in a copy of the index, and gives its bytes with a
 * way to note the files. The note belongs right before the bytes take the place
 * of the index, so that the app stages no file without a note of it. A host
 * that then cannot replace the index takes the note back, because the files of
 * an earlier save are still staged. The host writes the bytes itself, because
 * Git lets nobody read an index that it writes.
 */
export async function stageInCopy(
  project: CommitProject,
  changed: string[],
  change: (project: CommitProject) => Promise<void>,
) {
  const copy = withIndex(project, await readIndex(project));
  await change(copy.project);
  const bytes = copy.bytes();
  if (!bytes) return null;
  let putBack: (() => Promise<void>) | undefined;
  return {
    bytes,
    note: async () => {
      putBack = await rememberStagedNote(project);
      await noteStaged(project, changed, bytes);
    },
    /** @param reason Why the index was not replaced. */
    takeBackNote: async (reason: unknown) => {
      await putBack?.().catch((error: unknown) => {
        console.error('Could not take back the note of staged files', {
          reason,
          error,
        });
        throw new GitRefusedError('noteKept');
      });
    },
  };
}

async function noteStaged(
  project: CommitProject,
  changed: string[],
  index: Uint8Array,
) {
  const { branch, commit } = await readTip(project);
  const { files } = await readTracked(
    withIndex(project, index).project,
    commit,
  );
  const earlier = await readStagedNote(project, branch);
  const names = new Set(changed);
  // A folder is staged under its own name, and the index holds its files.
  const isChanged = (file: string) =>
    names.has(file) ||
    [...file.matchAll(/\//g)].some(({ index }) =>
      names.has(file.slice(0, index)),
    );
  const noted = [...files].flatMap(([file, entry]) => {
    const known = isChanged(file) ? entry : earlier.get(file);
    return known &&
      !isSameEntry(entry.head, entry.index) &&
      isSameEntry(known.head, entry.head)
      ? [[file, known] as const]
      : [];
  });
  await writeStagedNote(project, branch, new Map(noted));
}
