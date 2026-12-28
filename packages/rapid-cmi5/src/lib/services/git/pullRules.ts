import type * as Git from 'isomorphic-git';
import { withTimeout } from '../storage/withTimeout';
import { stageTogether } from './gitIndex';

export * from './gitIndex';
export { readGitFacts, pushBranch, pushRefusal } from './projectFacts';
export { makeGitProject } from '../storage/reserveRoot';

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
  /** The name of a folder in which the pull may not create a file. */
  | { status: 'refused'; reason: 'folderRefuses'; folder: string }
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
  | 'getConfig'
  | 'isDescendent'
  | 'listFiles'
  | 'merge'
  | 'readBlob'
  | 'remove'
  | 'resolveRef'
  | 'STAGE'
  | 'TREE'
  | 'walk'
  | 'writeBlob'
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
  /**
   * How many milliseconds a failed pull waits while none of its changes ends.
   * A host whose file system ends every change itself needs no limit here.
   */
  changeLimit?: number;
}

/** What the remote holds, once it is in the project's Git data. */
export interface Incoming {
  commit: string;
  description: string;
}

/** Where the requests of a pull or a push go. */
export interface RemoteTarget {
  /** The address of the remote. */
  url: string;
  /** Every request goes to this server first, also the sign-in. */
  proxy?: string;
}

/**
 * The options that make the Git library send its requests to a target. Without
 * them it reads the settings of the project again, which can have changed since
 * the author agreed to the target. An empty proxy means that there is none.
 */
export const requestOptions = ({ url, proxy = '' }: RemoteTarget) => ({
  url,
  corsProxy: proxy,
});

/** What is asked of the remote of a project. */
export type RemoteAction = 'pull' | 'push';

/** Reads each file once, so that all answers come from the same text. */
function readOnce(fs: PullFs): PullFs {
  const texts = new Map<string, Promise<unknown>>();
  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (method !== 'readFile') return original;
      return (...args: unknown[]) => {
        const path = String(args[0]);
        const text =
          texts.get(path) ??
          Promise.resolve(Reflect.apply(original, target, args));
        texts.set(path, text);
        return text;
      };
    },
  });
  return { promises };
}

/**
 * Reads from the Git settings of a project where an action on a branch goes. A
 * pull goes to the remote of the branch and a push always to origin. The
 * settings are read once, also on a slow disk. Without an address there is no
 * target.
 */
export async function readRemoteTarget(
  { git, fs, dir, gitdir }: PullProject,
  action: RemoteAction,
  branch: string | null | undefined,
): Promise<RemoteTarget | undefined> {
  const settings = { fs: readOnce(fs), dir, gitdir };
  const read = async (path: string): Promise<string | undefined> => {
    const value: unknown = await git.getConfig({ ...settings, path });
    return typeof value === 'string' && value ? value : undefined;
  };
  const urlOfPull = async () => {
    const remote = branch && (await read(`branch.${branch}.remote`));
    return read(`remote.${remote || 'origin'}.url`);
  };
  const urlOfPush = async () =>
    (await read('remote.origin.pushurl')) ?? (await read('remote.origin.url'));

  const url = await (action === 'pull' ? urlOfPull() : urlOfPush());
  return url ? { url, proxy: await read('http.corsProxy') } : undefined;
}

interface PullRequest {
  branch: string;
  username: string;
  password: string;
  target: RemoteTarget;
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
  { branch, username, password, target }: PullRequest,
): Promise<Incoming | PullOutcome> {
  try {
    const { fetchHead, fetchHeadDescription } = await git.fetch({
      fs,
      http,
      dir,
      gitdir,
      ...requestOptions(target),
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

const changingCalls = new Set<PropertyKey>([
  'writeFile',
  'mkdir',
  'unlink',
  'rmdir',
  'rm',
  'symlink',
]);

/**
 * Runs a Git call that fails only once the changes it has started are over. Git
 * makes many of them at once and fails at the first refusal, so the others
 * would go on while the author already works on the files again. A change that
 * it asks for after its failure, such as a second try, is refused.
 */
async function endWithChanges<T>(
  { fs, changeLimit }: Pick<PullProject, 'fs' | 'changeLimit'>,
  run: (fs: PullFs) => Promise<T>,
): Promise<T> {
  const running = new Set<Promise<unknown>>();
  let hasFailed = false;
  let lastEnd = 0;
  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (!changingCalls.has(method)) return original;
      return async (...args: unknown[]) => {
        if (hasFailed) throw new Error('This part of the pull has failed.');
        const change = Promise.resolve(Reflect.apply(original, target, args));
        running.add(change);
        const ended = () => {
          running.delete(change);
          lastEnd = performance.now();
        };
        change.then(ended, ended);
        return change;
      };
    },
  });
  try {
    return await run({ promises });
  } catch (error) {
    hasFailed = true;
    const ends = Promise.allSettled(running);
    if (changeLimit === undefined) await ends;
    else
      await withTimeout(
        'the last changes of a failed pull',
        ends,
        changeLimit,
        () => lastEnd,
      ).catch((stalled: unknown) => {
        // The first failure is the one that the author can do something about.
        console.error('A failed pull has left a change behind:', stalled);
      });
    throw error;
  }
}

/**
 * Gives a project the files of a commit and then moves its branch there. When
 * the files cannot be written, the branch still tells what the author has, so
 * the next commit does not take the work of the remote out again.
 */
async function moveTo(project: PullProject, branch: string, commit: string) {
  const { git, fs, dir, gitdir } = project;
  await endWithChanges(project, (files) =>
    git.checkout({ fs: files, dir, gitdir, ref: commit, noUpdateHead: true }),
  );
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

/** What a commit holds at a path that is no folder. */
interface Held {
  id: string;
  isLink: boolean;
  /** Another repository, of which a commit holds no files. */
  isRepository: boolean;
}

/** A path that the remote has changed, as the author, the common commit and the remote hold it. */
interface Change {
  file: string;
  ours: Held | null;
  before: Held | null;
  theirs: Held | null;
}

/** What a pull does in the project, so that a host can refuse it before it starts. */
export interface PullPlan {
  /** The files and links that are written. */
  written: string[];
  /** The other names that come or go, those of folders included. */
  named: string[];
}

/** The name of a commit without files, which Git knows without storing it. */
const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** Finds what the remote has changed and the author does not have yet. */
const findChanges = (
  { git, fs, dir, gitdir }: PullProject,
  { own, base, commit }: { own: string; base: string; commit: string },
): Promise<Change[]> =>
  git.walk({
    fs,
    dir,
    gitdir,
    trees: [own, base, commit].map((ref) => git.TREE({ ref })),
    map: async (file, entries) => {
      const [ours, before, theirs] = await Promise.all(
        entries.map(async (entry): Promise<Held | null> => {
          const type = await entry?.type();
          if (!entry || type === 'tree') return null;
          const mode = await entry.mode();
          return {
            id: `${mode} ${await entry.oid()}`,
            isLink: mode === 0o120000,
            isRepository: type === 'commit',
          };
        }),
      );
      return theirs?.id === before?.id || theirs?.id === ours?.id
        ? undefined
        : { file, ours, before, theirs };
    },
  });

const isOnlyTheirs = ({ ours, before }: Change) => ours?.id === before?.id;

/** Git would join the places that two links lead to as if they were texts. */
const joinsLinks = (change: Change) =>
  !isOnlyTheirs(change) &&
  [change.ours, change.before, change.theirs].some((held) => held?.isLink);

/**
 * Whether a merge that stops at a conflict cannot bring a change in. It writes
 * every link as a file, and it knows no other repositories.
 */
const isLostAtConflict = ({ ours, before, theirs }: Change) =>
  (theirs !== null && (theirs.isLink || ours?.isLink)) ||
  [ours, before, theirs].some((held) => held?.isRepository);

function planOf(ownFiles: string[], changes: Change[]): PullPlan {
  const written: string[] = [];
  const named: string[] = [];
  const left = new Set(ownFiles);
  const removed: string[] = [];
  for (const change of changes) {
    const { file, theirs } = change;
    if (theirs) {
      left.add(file);
      (theirs.isRepository ? named : written).push(file);
    } else if (isOnlyTheirs(change)) {
      left.delete(file);
      removed.push(file);
    }
  }
  // A folder goes with its last file.
  const folders = new Set([...left].flatMap(foldersOf));
  const emptied = removed
    .flatMap(foldersOf)
    .filter((folder) => !folders.has(folder));
  return { written, named: [...new Set([...named, ...removed, ...emptied])] };
}

/**
 * The file system for a merge that stops at a conflict. That merge writes every
 * file of the project, so the ones that the pull does not change are left out.
 * A link among them would stop it halfway.
 */
function leaveFiles(fs: PullFs, dir: string, files: Set<string>): PullFs {
  const kept = new Set([...files].map((file) => `${dir}/${file}`));
  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (method !== 'writeFile') return original;
      return async (...args: unknown[]) =>
        kept.has(String(args[0]))
          ? undefined
          : Reflect.apply(original, target, args);
    },
  });
  return { promises };
}

/**
 * Stores the files that are staged after a merge has stopped at a conflict.
 * Staging stores them too, and a store that refuses them has to do so while the
 * project is still as it was.
 */
async function storeIncoming(
  { git, fs, dir, gitdir }: PullProject,
  { commit, changes }: { commit: string; changes: Change[] },
) {
  const repo = { fs, dir, gitdir };
  for (const { file } of changes.filter(
    (change) => isOnlyTheirs(change) && change.theirs,
  )) {
    const { blob } = await git.readBlob({
      ...repo,
      oid: commit,
      filepath: file,
    });
    await git.writeBlob({ ...repo, blob });
  }
}

/**
 * Stages what only the remote has changed. A merge that stops at a conflict
 * leaves it out, so that the commit of the merge would claim the work of the
 * remote and take it out again.
 */
async function stageIncoming(project: PullProject, changes: Change[]) {
  const { fs, dir } = project;
  const incoming = changes.filter(isOnlyTheirs);
  const added = incoming.filter(({ theirs }) => theirs).map(({ file }) => file);
  const removed = incoming
    .filter(({ theirs }) => !theirs)
    .map(({ file }) => file);
  for (const file of removed) await fs.promises.unlink(`${dir}/${file}`);
  // The remote can hold files that are ignored.
  await stageTogether(project, { added, removed }, { force: true });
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
    canChange,
    onChange,
    ...rest
  }: Omit<PullProject, 'fs'> & {
    /** The file system for a call that ends with the files of a commit. */
    filesOf: (commit: string) => PullFs;
    /** Compares every file of the last commit, the disk and the index. */
    readStatus: () => Promise<StatusRow[]>;
    /**
     * Whether the host can do all that a pull does in the project. It is asked
     * before the first change, and can fail with the reason instead.
     */
    canChange?: (plan: PullPlan) => Promise<boolean>;
    /**
     * Is told right before the files, the index or the branch can change. A
     * pull that fails earlier has left all of them as they were.
     */
    onChange?: () => void;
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
  const changes = await findChanges(project, {
    own: own ?? emptyTree,
    base: isBehind ? (own ?? emptyTree) : bases[0],
    commit,
  });
  const plan = planOf(ownFiles, changes);
  if (changes.some(joinsLinks) || (canChange && !(await canChange(plan))))
    return { status: 'refused', reason: 'cannotMerge' };

  if (isBehind) {
    onChange?.();
    await moveTo(project, branch, commit);
    return { status: 'pulled' };
  }
  const merge = (abortOnConflict: boolean, files = fs) =>
    endWithChanges({ ...project, fs: files }, (watched) =>
      git.merge({
        ...repo,
        fs: watched,
        ours: ref,
        theirs: commit,
        message: `Merge ${description}`,
        noUpdateBranch: true,
        abortOnConflict,
      }),
    );
  try {
    // A merge that can stop at conflicts puts the merged files in the index
    // only. The checkout would take them for changes of the author and leave
    // the old text on the disk, so that merge runs only for real conflicts.
    const { oid } = await merge(true).catch(async (error: unknown) => {
      if (!(error instanceof git.Errors.MergeConflictError)) throw error;
      if (changes.some(isLostAtConflict))
        throw new git.Errors.MergeNotSupportedError();
      await storeIncoming(project, { commit, changes });
      const kept = new Set(ownFiles);
      for (const file of plan.written) kept.delete(file);
      onChange?.();
      return merge(false, leaveFiles(fs, dir, kept));
    });
    if (!oid) throw new Error('The merge has made no commit.');
    onChange?.();
    await moveTo({ ...rest, fs: filesOf(oid) }, branch, oid);
    return { status: 'pulled' };
  } catch (error) {
    if (error instanceof git.Errors.MergeNotSupportedError)
      return { status: 'refused', reason: 'cannotMerge' };
    if (!(error instanceof git.Errors.MergeConflictError)) throw error;
    await stageIncoming(project, changes);
    // The merge is only open once all of it is there to be finished.
    await fs.promises.writeFile(mergeHead(project), `${commit}\n`);
    return { status: 'conflicts', files: error.data.filepaths };
  }
}

const oldMarker = (gitdir: string) => `${gitdir}/failedMerge.txt`;

/**
 * Removes the notes of a merge once its files are committed. The commit is
 * made by then, so a note that cannot be removed only warns. It stays until a
 * later commit removes it, and it does not open the merge again.
 */
async function clearMergeNotes(project: PullProject) {
  const { fs, gitdir } = project;
  for (const note of [mergeHead(project), oldMarker(gitdir)])
    try {
      if (!(await lstatIfThere(fs, note))) continue;
      const isOpen =
        note === mergeHead(project) && (await readOpenMerge(project)).length;
      if (!isOpen) await fs.promises.unlink(note);
    } catch (error) {
      console.warn('Could not remove the note of a finished merge', error);
    }
}

/** Whether the index holds the same files as the last commit. */
async function isAllCommitted({ git, fs, dir, gitdir }: PullProject) {
  const repo = { fs, dir, gitdir };
  if (!(await git.resolveRef({ ...repo, ref: 'HEAD' }).catch(() => null)))
    return false;
  const changes: unknown = await git.walk({
    ...repo,
    trees: [git.TREE({ ref: 'HEAD' }), git.STAGE()],
    map: async (_file, [head, index]) => {
      const types = [await head?.type(), await index?.type()];
      if (types.every((type) => type === 'tree')) return undefined;
      const isSame =
        (await head?.oid()) === (await index?.oid()) &&
        (await head?.mode()) === (await index?.mode());
      return isSame ? undefined : true;
    },
  });
  return !Array.isArray(changes) || changes.flat(Infinity).length === 0;
}

/**
 * Commits the staged files. A note of a merge can be left over from a commit
 * that holds all of them already. Then only the note is removed, because a
 * second commit would hold nothing new.
 */
export async function commitStaged(
  project: PullProject,
  request: { message: string; author: { name: string; email: string } },
): Promise<void> {
  const { git, fs, dir, gitdir } = project;
  const notes = [mergeHead(project), oldMarker(gitdir)];
  const found = await Promise.all(notes.map((note) => lstatIfThere(fs, note)));
  const isOver = found.some(Boolean) && (await isAllCommitted(project));
  // Git still refuses an index with conflicts when it stores no commit.
  await git.commit({ fs, dir, gitdir, ...request, dryRun: isOver });
  await clearMergeNotes(project);
}

/** The files that are not staged since a merge found conflicts in them. */
async function findUnmerged(project: PullProject): Promise<string[]> {
  const { git, fs, dir, gitdir } = project;
  const index = `${gitdir}/index`;
  if (!(await lstatIfThere(fs, index))) return [];
  // Git takes an index that it cannot read for an empty one.
  await fs.promises.readFile(index, { encoding: 'utf8' });
  try {
    // This writes nothing. It is refused with the files that are not staged.
    await git.commit({
      fs,
      dir,
      gitdir,
      author: { name: 'Check', email: '' },
      message: 'Check',
      ref: 'HEAD',
      parent: [],
      tree: emptyTree,
      dryRun: true,
      noUpdateBranch: true,
    });
    return [];
  } catch (error) {
    if (!(error instanceof git.Errors.UnmergedPathsError)) throw error;
    return error.data.filepaths;
  }
}

/**
 * Shows each file that waits for the author after a merge as not staged. Git
 * compares it with one of the versions that were merged, so a file that the
 * author put back to that version would look settled and leave the list.
 */
export async function markUnmerged(
  project: PullProject,
  rows: StatusRow[],
): Promise<StatusRow[]> {
  const unmerged = new Set(await findUnmerged(project));
  return rows.map((row) => {
    const [file, head, disk, index] = row;
    return unmerged.has(file) && disk === index ? [file, head, disk, 3] : row;
  });
}

type FileStatus = Awaited<ReturnType<typeof Git.status>>;

/** Does the same for the status of one file, where a star means not staged. */
export async function markUnmergedFile(
  project: PullProject,
  file: string,
  status: FileStatus,
): Promise<FileStatus> {
  const isSettled =
    status === 'unmodified' || status === 'modified' || status === 'added';
  if (!isSettled || !(await findUnmerged(project)).includes(file))
    return status;
  return `*${status}`;
}

/**
 * The files that an open merge cannot be finished with. The commit holds the
 * staged files, so it would leave out what the author changed after staging
 * them. A file that Git does not know can stay.
 * @param readStatus Compares files of the last commit, the disk and the index.
 */
async function findUnresolved(
  project: PullProject,
  readStatus: () => Promise<StatusRow[]>,
): Promise<string[]> {
  const files = (await readStatus())
    .filter(([, head, disk, index]) => (head || index) && disk !== index)
    .map(([file]) => file);
  // One of these can look like it did before both changes.
  return [...new Set([...files, ...(await findUnmerged(project))])];
}

/**
 * The files that an open merge waits for. A pull that could not note its merge
 * leaves files with conflicts too, so those are found without the note.
 * @param readStatus Compares files of the last commit, the disk and the index.
 */
export async function findConflicts(
  project: PullProject,
  readStatus: () => Promise<StatusRow[]>,
): Promise<string[]> {
  const files = (await readOpenMerge(project)).length
    ? await findUnresolved(project, readStatus)
    : await findUnmerged(project);
  if (!files.length) return files;
  // The list of changes hides a file that is neither in the last commit nor on
  // the disk, and the next commit leaves it out, so nothing waits for it.
  const gone = new Set(
    (await readStatus())
      .filter(([, head, disk]) => !head && !disk)
      .map(([file]) => file),
  );
  return files.filter((file) => !gone.has(file));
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
  const files = await findUnresolved(project, readStatus);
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
  await clearMergeNotes(project);
  return { status: 'merged' };
}
