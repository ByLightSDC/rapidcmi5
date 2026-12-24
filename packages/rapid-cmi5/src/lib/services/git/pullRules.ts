import type * as Git from 'isomorphic-git';
import { stageTogether } from './gitIndex';

export * from './gitIndex';

// What a pull does, and how the merge that it can leave open is finished. The
// browser and the main process of the desktop app both run this file, so it
// imports no Git and no file system: each host passes its own in.

/** What a pull did. Electron passes data to the window whole, but no errors. */
export type PullOutcome =
  | { status: 'pulled' }
  | { status: 'upToDate' }
  /** The merge waits for the author to resolve these files. */
  | { status: 'conflicts'; files: string[] }
  /** Files that the pull could have mixed with, or written over. */
  | {
      status: 'refused';
      reason: 'changedFiles' | 'deletedAdditions';
      files: string[];
    }
  | { status: 'refused'; reason: 'filesInTheWay'; files: string[] }
  | {
      status: 'refused';
      reason: 'openMerge' | 'diverged' | 'cannotMerge' | 'otherBranch';
    }
  | { status: 'signInRefused'; code: 401 | 403 }
  | { status: 'notFound' };

/** What finishing a merge did. */
export type MergeOutcome =
  | { status: 'merged' }
  | { status: 'refused'; reason: 'noMerge' | 'olderMerge' | 'otherBranch' }
  | { status: 'refused'; reason: 'unresolved'; files: string[] };

type PullFs = Git.PromiseFsClient & {
  promises: {
    lstat: (path: string) => Promise<{ isDirectory: () => boolean }>;
    readdir: (path: string) => Promise<unknown[]>;
    readFile: (path: string, options: { encoding: 'utf8' }) => Promise<unknown>;
    writeFile: (path: string, data: string) => Promise<unknown>;
    unlink: (path: string) => Promise<unknown>;
  };
};

type PullGit = Pick<
  typeof Git,
  | 'add'
  | 'checkout'
  | 'commit'
  | 'currentBranch'
  | 'Errors'
  | 'fetch'
  | 'findMergeBase'
  | 'isDescendent'
  | 'listFiles'
  | 'merge'
  | 'remove'
  | 'resolveRef'
  | 'TREE'
  | 'walk'
  | 'writeRef'
>;

/** A file, and how the last commit, the disk and the index hold it. */
type StatusRow = [file: string, head: number, disk: number, index: number];

/** A project with the Git and the file system of its host. */
export interface PullProject {
  git: PullGit;
  fs: PullFs;
  dir: string;
  gitdir: string;
}

/** What the remote holds, once it is in the project's Git data. */
export interface Incoming {
  commit: string;
  description: string;
}

interface PullRequest {
  branch: string;
  username: string;
  password: string;
}

const isMissing = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR');

/** What is at a path, or null when nothing is. */
async function lstatIfThere(fs: PullFs, path: string) {
  try {
    return await fs.promises.lstat(path);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** The names in a folder. */
const namesIn = async (fs: PullFs, folder: string) =>
  (await fs.promises.readdir(folder)).map(String);

const mergeHead = ({ gitdir }: PullProject) => `${gitdir}/MERGE_HEAD`;

/**
 * The commits that an open merge brings in, or none when no merge is open. Git
 * keeps them in a file of its own, so that a later fetch cannot change them.
 */
export async function readOpenMerge(project: PullProject): Promise<string[]> {
  const { git, fs, dir, gitdir } = project;
  const file = mergeHead(project);
  if (!(await lstatIfThere(fs, file))) return [];
  const text = String(await fs.promises.readFile(file, { encoding: 'utf8' }));
  const commits = text.split('\n').filter(Boolean);
  const own = await git.resolveRef({ fs, dir, gitdir, ref: 'HEAD' });
  for (const ancestor of commits) {
    // The file of a merge that is in the history already was only not removed.
    const isMerged =
      ancestor === own ||
      (await git.isDescendent({ fs, dir, gitdir, oid: own, ancestor }));
    if (!isMerged) return commits;
  }
  return [];
}

/** Brings the commits of the remote in, and changes nothing the author works on. */
export async function fetchIncoming(
  { git, fs, dir, gitdir }: PullProject,
  http: Git.HttpClient,
  { branch, username, password }: PullRequest,
): Promise<Incoming | PullOutcome> {
  try {
    const { fetchHead, fetchHeadDescription } = await git.fetch({
      fs,
      http,
      dir,
      gitdir,
      ref: branch,
      singleBranch: true,
      onAuth: () => ({ username, password }),
    });
    // A remote without a commit has nothing to bring in.
    if (!fetchHead) return { status: 'upToDate' };
    return { commit: fetchHead, description: fetchHeadDescription ?? branch };
  } catch (error) {
    if (error instanceof git.Errors.HttpError) {
      const { statusCode } = error.data;
      if (statusCode === 401 || statusCode === 403)
        return { status: 'signInRefused', code: statusCode };
      if (statusCode === 404) return { status: 'notFound' };
    }
    throw error;
  }
}

/**
 * Gives a project the files of a commit and then moves its branch there. When
 * the files cannot be written, the branch still tells what the author has, so
 * the next commit does not take the work of the remote out again.
 */
async function moveTo(
  { git, fs, dir, gitdir }: PullProject,
  branch: string,
  commit: string,
) {
  await git.checkout({ fs, dir, gitdir, ref: commit, noUpdateHead: true });
  await git.writeRef({
    fs,
    dir,
    gitdir,
    ref: `refs/heads/${branch}`,
    value: commit,
    force: true,
  });
}

/** The changes no commit holds, including files kept only in the index. */
function pendingChanges(rows: StatusRow[]): PullOutcome | null {
  const deleted: string[] = [];
  const changed: string[] = [];
  for (const [file, head, disk, index] of rows) {
    if (head === 1 && disk === 1 && index === 1) continue;
    if (head === 0 && index === 0) continue;
    if (head === 0 && disk === 0) deleted.push(file);
    else changed.push(file);
  }
  // The list of changes hides deleted additions. A checkout would drop
  // their staged copies even when the incoming commit changes other files.
  if (deleted.length)
    return { status: 'refused', reason: 'deletedAdditions', files: deleted };
  if (changed.length)
    return { status: 'refused', reason: 'changedFiles', files: changed };
  return null;
}

/** The folders above a file, from the top. */
const foldersOf = (file: string) =>
  file
    .split('/')
    .slice(0, -1)
    .map((_part, index, parts) => parts.slice(0, index + 1).join('/'));

/**
 * Finds the author's files that Git does not know where the incoming ones go.
 * The disk is read for this, because the status leaves out the files that are
 * ignored.
 */
async function findFilesInTheWay(
  { fs, dir }: PullProject,
  tracked: Set<string>,
  incoming: string[],
): Promise<string[]> {
  const found = new Set<string>();
  const looked = new Map<string, Promise<boolean>>();

  /** The name that a file has on the disk, which can ignore its case. */
  const nameOnDisk = async (file: string) => {
    const at = file.lastIndexOf('/') + 1;
    const [folder, name] = [file.slice(0, at), file.slice(at)];
    const names = await namesIn(fs, `${dir}/${folder}`);
    const same = names.includes(name)
      ? name
      : names.find((each) => each.toLowerCase() === name.toLowerCase());
    return folder + (same ?? name);
  };
  const note = async (file: string) => {
    const own = await nameOnDisk(file);
    if (!tracked.has(own)) found.add(own);
  };
  const noteFolder = async (folder: string) => {
    for (const name of await namesIn(fs, `${dir}/${folder}`)) {
      const inside = `${folder}/${name}`;
      const stats = await lstatIfThere(fs, `${dir}/${inside}`);
      if (stats?.isDirectory()) await noteFolder(inside);
      else if (stats) await note(inside);
    }
  };
  /** Whether a folder is there. A file in its place is noted. */
  const isFolder = (folder: string) => {
    const known = looked.get(folder);
    if (known) return known;
    const look = lstatIfThere(fs, `${dir}/${folder}`).then(async (stats) => {
      if (stats && !stats.isDirectory()) await note(folder);
      return stats?.isDirectory() ?? false;
    });
    looked.set(folder, look);
    return look;
  };

  for (const file of incoming) {
    if (tracked.has(file)) continue;
    let isReachable = true;
    for (const folder of foldersOf(file)) {
      isReachable = await isFolder(folder);
      if (!isReachable) break;
    }
    const stats = isReachable && (await lstatIfThere(fs, `${dir}/${file}`));
    if (!stats) continue;
    if (stats.isDirectory()) await noteFolder(file);
    else await note(file);
  }
  return [...found].sort();
}

/** Whether one side has a file where the other has a folder, which the checkout leaves out without an error. */
function swapsFileAndFolder(own: string[], incoming: string[]) {
  const holds = (files: string[], others: string[]) => {
    const names = new Set(files);
    return others.some((other) =>
      foldersOf(other).some((folder) => names.has(folder)),
    );
  };
  return holds(own, incoming) || holds(incoming, own);
}

/**
 * Stages what only the remote has changed. A merge that stops at a conflict
 * leaves it out, so that the commit of the merge would claim the work of the
 * remote and take it out again.
 */
async function stageIncoming(
  project: PullProject,
  { own, base, commit }: { own: string; base: string; commit: string },
) {
  const { git, fs, dir, gitdir } = project;
  const changes: { file: string; isRemoved: boolean }[] = await git.walk({
    fs,
    dir,
    gitdir,
    trees: [own, base, commit].map((ref) => git.TREE({ ref })),
    map: async (file, entries) => {
      const [ours, before, theirs] = await Promise.all(
        entries.map(async (entry) =>
          entry && (await entry.type()) !== 'tree'
            ? `${await entry.mode()} ${await entry.oid()}`
            : null,
        ),
      );
      return ours === before && theirs !== before
        ? { file, isRemoved: !theirs }
        : undefined;
    },
  });
  const filesThat = (isRemoved: boolean) =>
    changes
      .filter((change) => change.isRemoved === isRemoved)
      .map(({ file }) => file);
  const removed = filesThat(true);
  for (const file of removed) await fs.promises.unlink(`${dir}/${file}`);
  // The remote can hold files that are ignored.
  await stageTogether(
    project,
    { added: filesThat(false), removed },
    { force: true },
  );
}

/** The commit of a branch, or null when it has none yet. */
async function tipOf(
  { git, fs, dir, gitdir }: PullProject,
  ref: string,
): Promise<string | null> {
  try {
    return await git.resolveRef({ fs, dir, gitdir, ref });
  } catch (error) {
    if (error instanceof git.Errors.NotFoundError) return null;
    throw error;
  }
}

/**
 * Brings the project from its own commit to the one of the remote. Everything
 * that keeps a pull from going ahead is returned, so that a host that stores
 * the changes of a call together also stores the conflicts of a merge.
 */
export async function applyIncoming(
  {
    filesOf,
    readStatus,
    ...rest
  }: Omit<PullProject, 'fs'> & {
    /** The file system for a call that ends with the files of a commit. */
    filesOf: (commit: string) => PullFs;
    /** Compares every file of the last commit, the disk and the index. */
    readStatus: () => Promise<StatusRow[]>;
  },
  { commit, description }: Incoming,
  { branch, attemptMerge }: { branch: string; attemptMerge: boolean },
): Promise<PullOutcome> {
  const project = { ...rest, fs: filesOf(commit) };
  const { git, fs, dir, gitdir } = project;
  const repo = { fs, dir, gitdir };
  if ((await git.currentBranch(repo)) !== branch)
    return { status: 'refused', reason: 'otherBranch' };
  if ((await readOpenMerge(project)).length)
    return { status: 'refused', reason: 'openMerge' };

  const ref = `refs/heads/${branch}`;
  const own = await tipOf(project, ref);
  const bases: string[] = own
    ? await git.findMergeBase({ ...repo, oids: [own, commit] })
    : [];
  if (bases.includes(commit)) return { status: 'upToDate' };

  // Everything is checked before anything of the author is touched.
  const pending = pendingChanges(await readStatus());
  if (pending) return pending;
  const isBehind = !own || bases.includes(own);
  if (!isBehind && bases.length !== 1)
    return { status: 'refused', reason: 'cannotMerge' };
  if (!isBehind && !attemptMerge)
    return { status: 'refused', reason: 'diverged' };
  const ownFiles = own ? await git.listFiles({ ...repo, ref: own }) : [];
  const incoming = await git.listFiles({ ...repo, ref: commit });
  if (swapsFileAndFolder(ownFiles, incoming))
    return { status: 'refused', reason: 'cannotMerge' };
  const files = await findFilesInTheWay(project, new Set(ownFiles), incoming);
  if (files.length)
    return { status: 'refused', reason: 'filesInTheWay', files };

  if (isBehind) {
    await moveTo(project, branch, commit);
    return { status: 'pulled' };
  }
  const merge = (abortOnConflict: boolean) =>
    git.merge({
      ...repo,
      ours: ref,
      theirs: commit,
      message: `Merge ${description}`,
      noUpdateBranch: true,
      abortOnConflict,
    });
  try {
    // A merge that can stop at conflicts puts the merged files in the index
    // only. The checkout would take them for changes of the author and leave
    // the old text on the disk, so that merge runs only for real conflicts.
    const { oid } = await merge(true).catch((error: unknown) => {
      if (error instanceof git.Errors.MergeConflictError) return merge(false);
      throw error;
    });
    if (!oid) throw new Error('The merge has made no commit.');
    await moveTo({ ...rest, fs: filesOf(oid) }, branch, oid);
    return { status: 'pulled' };
  } catch (error) {
    if (error instanceof git.Errors.MergeNotSupportedError)
      return { status: 'refused', reason: 'cannotMerge' };
    if (!(error instanceof git.Errors.MergeConflictError)) throw error;
    await stageIncoming(project, { own, base: bases[0], commit });
    // The merge is only open once all of it is there to be finished.
    await fs.promises.writeFile(mergeHead(project), `${commit}\n`);
    return { status: 'conflicts', files: error.data.filepaths };
  }
}

const oldMarker = (gitdir: string) => `${gitdir}/failedMerge.txt`;

/** Clears the old note only when the files that it describes are committed. */
export async function clearOldMerge({ fs, gitdir }: PullProject) {
  const marker = oldMarker(gitdir);
  if (await lstatIfThere(fs, marker)) await fs.promises.unlink(marker);
}

/** Commits an open merge with the commits that were merged as its parents. */
export async function finishMerge(
  project: PullProject,
  {
    branch,
    author,
    readStatus,
  }: {
    branch: string;
    author: { name: string; email: string };
    /** Compares every file of the last commit, the disk and the index. */
    readStatus: () => Promise<StatusRow[]>;
  },
): Promise<MergeOutcome> {
  const { git, fs, dir, gitdir } = project;
  const repo = { fs, dir, gitdir };
  if ((await git.currentBranch(repo)) !== branch)
    return { status: 'refused', reason: 'otherBranch' };
  const theirs = await readOpenMerge(project);
  if (theirs.length === 0) {
    const older = await lstatIfThere(fs, oldMarker(gitdir));
    return { status: 'refused', reason: older ? 'olderMerge' : 'noMerge' };
  }
  // The commit holds the staged files, so it would leave out what the author
  // changed after staging them. A file that Git does not know can stay.
  const files = (await readStatus())
    .filter(([, head, disk, index]) => (head || index) && disk !== index)
    .map(([file]) => file);
  if (files.length) return { status: 'refused', reason: 'unresolved', files };
  try {
    await git.commit({
      ...repo,
      author,
      message: `Merge '${branch}' into origin ${branch}`,
      parent: ['HEAD', ...theirs],
    });
  } catch (error) {
    if (!(error instanceof git.Errors.UnmergedPathsError)) throw error;
    return {
      status: 'refused',
      reason: 'unresolved',
      files: error.data.filepaths,
    };
  }
  await fs.promises.unlink(mergeHead(project));
  await clearOldMerge(project);
  return { status: 'merged' };
}
