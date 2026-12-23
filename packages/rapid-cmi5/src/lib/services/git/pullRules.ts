import type * as Git from 'isomorphic-git';

// What a pull does, and how the merge that it can leave open is finished. The
// browser and the main process of the desktop app both run this file, so it
// imports nothing that runs: each host passes Git and its file system in.

/** What a pull did. Electron passes data to the window whole, but no errors. */
export type PullOutcome =
  | { status: 'pulled' }
  | { status: 'upToDate' }
  /** The merge waits for the author to resolve these files. */
  | { status: 'conflicts'; files: string[] }
  | { status: 'refused'; reason: 'diverged' | 'cannotMerge' | 'otherBranch' }
  | { status: 'signInRefused'; code: 401 | 403 }
  | { status: 'notFound' };

/** What finishing a merge did. */
export type MergeOutcome =
  | { status: 'merged' }
  | { status: 'refused'; reason: 'noMerge' | 'otherBranch' }
  | { status: 'refused'; reason: 'unresolved'; files: string[] };

type PullFs = Git.PromiseFsClient & {
  promises: {
    lstat: (path: string) => Promise<unknown>;
    readFile: (path: string, options: { encoding: 'utf8' }) => Promise<unknown>;
    writeFile: (path: string, data: string) => Promise<unknown>;
    unlink: (path: string) => Promise<unknown>;
  };
};

type PullGit = Pick<
  typeof Git,
  | 'checkout'
  | 'commit'
  | 'currentBranch'
  | 'Errors'
  | 'fetch'
  | 'findMergeBase'
  | 'isDescendent'
  | 'merge'
  | 'resolveRef'
  | 'writeRef'
>;

/** A project with the Git and the file system of its host. */
export interface PullProject {
  git: PullGit;
  fs: PullFs;
  dir: string;
  gitdir: string;
}

/** What the remote holds, once it is in the project's Git data. */
interface Incoming {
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

const mergeHead = ({ gitdir }: PullProject) => `${gitdir}/MERGE_HEAD`;

/**
 * The commits that an open merge brings in, or none when no merge is open. Git
 * keeps them in a file of its own, so that a later fetch cannot change them.
 */
export async function readOpenMerge(project: PullProject): Promise<string[]> {
  const { git, fs, dir, gitdir } = project;
  const file = mergeHead(project);
  try {
    await fs.promises.lstat(file);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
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

/**
 * Brings the project from its own commit to the one of the remote. Everything
 * that keeps a pull from going ahead is returned, so that a host that stores
 * the changes of a call together also stores the conflicts of a merge.
 */
export async function applyIncoming(
  {
    filesOf,
    ...project
  }: Omit<PullProject, 'fs'> & {
    /** The file system for a call that ends with the files of a commit. */
    filesOf: (commit: string) => PullFs;
  },
  { commit, description }: Incoming,
  { branch, attemptMerge }: { branch: string; attemptMerge: boolean },
): Promise<PullOutcome> {
  const { git, dir, gitdir } = project;
  const fs = filesOf(commit);
  const repo = { fs, dir, gitdir };
  if ((await git.currentBranch(repo)) !== branch)
    return { status: 'refused', reason: 'otherBranch' };

  const ref = `refs/heads/${branch}`;
  const own = await git.resolveRef({ ...repo, ref });
  const bases = await git.findMergeBase({ ...repo, oids: [own, commit] });
  if (bases.includes(commit)) return { status: 'upToDate' };
  if (bases.includes(own)) {
    await moveTo({ ...project, fs }, branch, commit);
    return { status: 'pulled' };
  }

  try {
    const { oid } = await git.merge({
      ...repo,
      ours: ref,
      theirs: commit,
      message: `Merge ${description}`,
      noUpdateBranch: true,
      abortOnConflict: !attemptMerge,
    });
    if (!oid) throw new Error('The merge has made no commit.');
    await moveTo({ ...project, fs: filesOf(oid) }, branch, oid);
    return { status: 'pulled' };
  } catch (error) {
    if (error instanceof git.Errors.MergeNotSupportedError)
      return { status: 'refused', reason: 'cannotMerge' };
    if (!(error instanceof git.Errors.MergeConflictError)) throw error;
    if (!attemptMerge) return { status: 'refused', reason: 'diverged' };
    await fs.promises.writeFile(mergeHead({ ...project, fs }), `${commit}\n`);
    return { status: 'conflicts', files: error.data.filepaths };
  }
}

/** Commits an open merge with the commits that were merged as its parents. */
export async function finishMerge(
  project: PullProject,
  {
    branch,
    author,
  }: { branch: string; author: { name: string; email: string } },
): Promise<MergeOutcome> {
  const { git, fs, dir, gitdir } = project;
  const repo = { fs, dir, gitdir };
  if ((await git.currentBranch(repo)) !== branch)
    return { status: 'refused', reason: 'otherBranch' };
  const theirs = await readOpenMerge(project);
  if (theirs.length === 0) return { status: 'refused', reason: 'noMerge' };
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
  return { status: 'merged' };
}
