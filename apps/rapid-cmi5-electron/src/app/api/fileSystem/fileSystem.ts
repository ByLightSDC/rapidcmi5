import {
  DirMeta,
  FolderStruct,
  sortProjectMetas,
} from '@rapid-cmi5/cmi5-build-common';

import fs, { constants } from 'fs';

import { app, dialog } from 'electron';
import {
  recentProjectsStore,
  addRecentProject,
  removeRecentProject,
} from '../userSettings/recentProjects';

import {
  readGitFacts,
  pushBranch,
  pushRefusal,
  fetchIncoming,
  findConflicts,
  finishMerge,
  markUnmerged,
  markUnmergedFile,
  GitRefusedError,
  makeGitProject,
  type MergeOutcome,
  namingUnreachable,
  type Incoming,
  type PullOutcome,
  type PullPlan,
  readOpenMerge,
  readRemoteTarget,
  type RemoteAction,
  type RemoteTarget,
  requestOptions,
  stageTogether,
} from '@rapid-cmi5/react-editor/pull-rules';
import {
  commitFiles,
  type CommitProject,
  finishBeforeStaging,
  finishLastCommit,
  markOtherText,
  markOtherTextOf,
  forgetCommitted,
  readReview,
  stageInCopy,
  type Reviewed,
} from '@rapid-cmi5/react-editor/commit-rules';
import {
  applyReview,
  type Decision,
  endReview,
  isAnswers,
  isCommits,
  pullIncoming,
  putBack,
  readPullReview,
  type ReviewProject,
} from '@rapid-cmi5/react-editor/pull-review';
import path, { join } from 'path';
import git from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import { getAssetPath } from '../cmi5Builder/build';
import { readSavedPlayerConfig, savePlayerConfig } from '../playerConfig';
import {
  assertNotProjectsFolder,
  assertChangeable,
  ChangeOptions,
  chosenProject,
  createGitFs,
  linkedFile,
  locate,
  makeProjectsFolder,
  ProjectPathError,
  ProjectRefusedError,
  projectsFolder,
  resolveChangeable,
  resolveGitProject,
  resolveProject,
  resolveRoots,
} from './projectPath';
import { readListedSlides, type UnreadFiles } from './listedSlides';
import { ifThere, lstatIfThere } from './onDisk';
import { ProjectOwner, type ProjectHolder } from './projectOwner';
import {
  assertNotHeld,
  canReplaceAll,
  rememberFile,
  ReplaceError,
  replaceFile,
  replaceWithCopy,
  type DiskLimit,
  type GitLock,
  withGitLock,
} from './replace';
import {
  isTemporaryFile,
  removeLeftovers,
  withoutTemporaryFiles,
} from './temporaryFiles';

const AuthenticationErrorMessage =
  'The credentials provided are invalid; authentication has failed.';
const AuthorizationErrorMessage =
  'The credentials provided do not have proper access; authorization has failed. Please give the personal access token proper repository access.';
const fsp = fs.promises;

/**
 * How long a failed pull waits while none of its changes ends, as long as a
 * picked folder waits for a change. The system can leave a call without any
 * answer, and the project would be held until the app is closed.
 */
const pullChangeLimit = 60_000;

// Keep the full file identity when checking the entries of a failed clone.
const projectDisk = {
  lstat: (file: string) => fsp.lstat(file, { bigint: true }),
  readFile: (file: string) => fsp.readFile(file),
  readdir: async (folder: string) => {
    try {
      return await fsp.readdir(folder);
    } catch (error) {
      throw safeError('Could not list the project folders', error);
    }
  },
  mkdir: async (folder: string) => {
    try {
      await fsp.mkdir(folder);
    } catch (error) {
      throw safeError('Could not create the project folder', error);
    }
  },
  unlink: (file: string) => fsp.unlink(file),
  rmdir: (folder: string) => fsp.rmdir(folder),
};

function toPosix(p: string) {
  return path.posix.normalize(p.replace(/\\/g, '/'));
}

function projectPath(p: string) {
  const parts = toPosix(p).split('/').filter(Boolean);
  if (parts.includes('..')) return 'project';
  if (parts[0] === 'localFileSystem') parts.shift();
  return parts.slice(1).join('/') || 'project';
}

// Type aliases for readability
export type FileData = string | Uint8Array;
export interface FileStat {
  size: number;
  mtimeMs: number;
  ctimeMs: number;
  birthtimeMs: number;
  mode: number;
  isFile: boolean;
  isDirectory: boolean;
  path: string;
  isSymbolicLink: boolean;
}

export interface DirEntry {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
}
export function getRapidBase(isTestMode: boolean) {
  // Change this if you prefer another location
  return path.join(
    app.getPath('userData'),
    isTestMode ? 'RapidCMI5Test' : 'RapidCMI5',
  );
}

export function resolveSafe(userPath: string, isTestMode: boolean): string {
  const base = getRapidBase(isTestMode);

  // Coerce to string
  const raw = String(userPath);

  // Resolve against base and verify containment

  const resolved = path.join(base, raw);
  const rel = path.relative(base, resolved);

  // rel must NOT climb out (start with '..') and must not be absolute
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path escapes the Rapid CMI5 sandbox ${resolved}`);
  }

  return resolved;
}

class FileError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(
      code === 'ENOSPC'
        ? `${message} The disk is full. Free some space and try again.`
        : message,
    );
  }
}

/** An error for the window, which names only the kind of failure and no path of the computer. */
function safeError(message: string, error: unknown) {
  const code = (error as NodeJS.ErrnoException)?.code;
  const knownCodes = [
    'EACCES',
    'EPERM',
    'ENOSPC',
    'EROFS',
    'EIO',
    'ENOENT',
    'ENOTDIR',
    'ENOTEMPTY',
    'EISDIR',
    'EEXIST',
    'EBUSY',
    'EXDEV',
    'ENAMETOOLONG',
    'EDQUOT',
  ];
  const reason = code && knownCodes.includes(code) ? ` (${code})` : '';
  const advice =
    error instanceof ReplaceError && error.advice ? ` ${error.advice}` : '';
  return new FileError(
    `${message}${reason}.${advice}`,
    reason ? code : undefined,
  );
}

/** Electron drops error fields, so only the safe parts travel as data. */
export function fileFailure(error: unknown, action: string, file: unknown) {
  let failure: FileError;
  if (error instanceof FileError) {
    // The project handler already logged the original failure.
    failure = error;
  } else {
    const name =
      typeof file === 'string' ? path.posix.basename(toPosix(file)) : '';
    const message = `Could not ${action} ${name || 'the file'}`;
    console.error(message, error);
    if (error instanceof GitRefusedError || error instanceof ProjectPathError)
      throw error;
    failure = safeError(message, error);
    if (error instanceof ReplaceError && (failure.code || !error.code))
      failure = new FileError(error.message, failure.code);
  }
  if (!failure.code) throw failure;
  return { status: 'fileError', code: failure.code, message: failure.message };
}

/**
 * Runs a Git call that writes files of the project. Git reports the files it
 * could not write as one error that says nothing about them, so the reason of
 * the first one is passed on.
 */
async function withFirstReason<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const reasons: unknown[] =
      error instanceof git.Errors.MultipleGitError ? error.errors : [];
    throw (
      reasons.find(
        (each) =>
          each instanceof ReplaceError || each instanceof GitRefusedError,
      ) ?? error
    );
  }
}

/** The name of the folder that did not allow a new file or folder, or null for any other error. */
function refusingFolderOf(error: unknown): string | null {
  if (error instanceof ReplaceError) return error.refusingFolder;
  // Git makes the folders that are missing for its own files.
  const { code, syscall, path: made } = (error ?? {}) as NodeJS.ErrnoException;
  const isRefused = code === 'EACCES' || code === 'EPERM';
  return isRefused && syscall === 'mkdir' && made
    ? path.basename(path.dirname(made))
    : null;
}

/**
 * Runs a part of a pull, and gives the refusal of a folder as a result. This
 * tells the author that nothing was pulled, so it is only for a failure that
 * came before the pull changed the project.
 */
async function withRefusingFolder<T>(
  run: () => Promise<T>,
  isUnchanged: () => boolean = () => true,
): Promise<T | PullOutcome> {
  try {
    return await run();
  } catch (error) {
    const folder = isUnchanged() ? refusingFolderOf(error) : null;
    if (folder === null) throw error;
    return { status: 'refused', reason: 'folderRefuses', folder };
  }
}

/**
 * The file system for a fetch. Git writes the fetched branches before the
 * commits that they name, so the branches are held back until all of the
 * commits are stored. A fetch that fails then leaves none without its commit.
 */
function holdFetchedBranches(
  { promises }: ReturnType<typeof createGitFs>,
  gitdir: string,
) {
  const held = new Map<string, string>();
  const branches = path.join(gitdir, 'refs', 'remotes') + path.sep;
  const writeFile: typeof promises.writeFile = async (target, data, options) =>
    path.normalize(target).startsWith(branches)
      ? void held.set(path.relative(gitdir, target), String(data).trim())
      : promises.writeFile(target, data, options);
  return {
    fs: { promises: { ...promises, writeFile } },
    writeBranches: async () => {
      for (const [file, value] of held) {
        const symbolic = value.startsWith('ref: ');
        await git.writeRef({
          fs: { promises },
          gitdir,
          ref: toPosix(file),
          value: symbolic ? value.slice('ref: '.length) : value,
          symbolic,
          force: true,
        });
      }
    },
  };
}

const notUnderstood = 'The window sent a request that cannot be understood.';
const commitId = /^[0-9a-f]{40}$/;

/** How long two changes can get the same time. Some disks store every second one. */
const settledAfter = 3_000;

/** What files look like, or null while a later change could look the same. */
async function lookOf(files: string[]) {
  const found = await Promise.all(files.map(lstatIfThere));
  const looks = found.map(
    (at) =>
      at?.ctimeNs &&
      Date.now() - Number(at.ctimeMs) > settledAfter &&
      [at.dev, at.ino, at.size, at.mtimeNs, at.ctimeNs].join(),
  );
  return looks.every(Boolean) ? looks.join() : null;
}

/** Whether the window sent what Changes has shown, in full. */
function isReviewed(value: unknown): value is Reviewed {
  if (typeof value !== 'object' || value === null) return false;
  const { branch, commit, files } = value as Partial<Reviewed>;
  const isId = (id: unknown) =>
    id === null || (typeof id === 'string' && commitId.test(id));
  return (
    (branch === null || typeof branch === 'string') &&
    isId(commit) &&
    files instanceof Map &&
    [...files].every(([file, id]) => typeof file === 'string' && isId(id))
  );
}

/** Refuses a request whose values are not the texts that the call takes. */
function assertTexts(...values: unknown[]) {
  if (!values.every((value) => typeof value === 'string'))
    throw new TypeError(notUnderstood);
}

/** Refuses decisions that are not a list of answers. */
function answersOf(value: unknown): Decision[] {
  if (!isAnswers(value)) throw new TypeError(notUnderstood);
  return value;
}

/** Without an address, the Git library would take one from the project. */
function assertTarget(target: RemoteTarget) {
  assertTexts(target?.url, target?.proxy ?? '');
  if (!target.url) throw new TypeError(notUnderstood);
}

async function clearDirectory(dir: string) {
  const entries = await fs.promises.readdir(dir);

  await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(dir, entry);
      await fs.promises.rm(fullPath, { recursive: true, force: true });
    }),
  );
}

/** What the author is told, once, about a disk that lacks something. */
const diskWarnings: Record<DiskLimit, string> = {
  flush:
    'Your files are saved, but this disk cannot confirm that they are stored. A save can be lost when the power fails or the disk is unplugged right after it.',
  permissions:
    'Your files are saved, but this disk does not keep their permissions. A script in a project may have to be made executable again.',
};

export class ElectronFsHandler {
  public isTestMode: boolean;
  private baseReady: Promise<void>;
  private warnedOf = new Set<DiskLimit>();
  private owner: ProjectOwner;
  private latestReview?: { id: number };

  constructor(
    isTestMode: boolean,
    private showWarning: (warning: string) => void = console.warn,
  ) {
    this.isTestMode = isTestMode;

    this.owner = new ProjectOwner(app.getPath('userData'), this.onDiskLimit);

    const base = getRapidBase(isTestMode);

    this.baseReady = (async () => {
      if (isTestMode) {
        await clearDirectory(base);
      }

      await fsp.mkdir(base, { recursive: true });
    })();
  }

  async readPlayerConfig(): Promise<Record<string, any>> {
    const installed = getAssetPath('cc-cmi5-player-dist', 'cfg.json');
    const text =
      (await readSavedPlayerConfig()) ??
      new TextDecoder().decode(await fsp.readFile(installed));
    return JSON.parse(text);
  }

  async writePlayerConfig(config: Record<string, any>) {
    const obj = typeof config === 'string' ? JSON.parse(config) : config;

    const pretty = JSON.stringify(obj, null, 2) + '\n';

    await savePlayerConfig(pretty, this.onDiskLimit);
  }

  /** Where the folders of the app really are, which is looked up at each call because they can be moved. */
  private getRoots = async () => {
    await this.baseReady;
    return resolveRoots(getRapidBase(this.isTestMode));
  };

  private async getFullPath(p: string): Promise<string> {
    const roots = await this.getRoots();
    const safe = resolveSafe(p, this.isTestMode);
    return locate(roots, path.relative(getRapidBase(this.isTestMode), safe));
  }

  /** The full path of a file or folder the window asks to change, or the reason it is refused. */
  private async getChangeablePath(
    p: string,
    options?: ChangeOptions,
  ): Promise<string> {
    return resolveChangeable(await this.getRoots(), String(p), options);
  }

  /** The full path of a project whose Git data the window asks to change. */
  private async getGitProjectPath(p: string): Promise<string> {
    return resolveGitProject(await this.getRoots(), String(p));
  }

  /**
   * The full path of a project in which the window asks to stage or unstage a
   * file. The file can be a link itself, because Git stores a link as one.
   */
  private async getStagePath(p: string, filepath: string): Promise<string> {
    await this.getChangeablePath(`${p}/${filepath}`, { atLink: true });
    return this.getGitProjectPath(p);
  }

  private onDiskLimit = (limit: DiskLimit) => {
    if (this.warnedOf.has(limit)) return;
    this.warnedOf.add(limit);
    this.showWarning(diskWarnings[limit]);
  };

  private get gitFs() {
    return createGitFs(this.getRoots, this.onDiskLimit);
  }

  /**
   * The file system for a Git call that writes project files, and ends with the
   * files of a commit. The commit is looked up when Git first removes a file,
   * because a pull makes it.
   */
  private getWorkingFs(
    dir: string,
    findRef: () => Promise<string>,
    writesHistory: boolean,
  ) {
    let files: Promise<Set<string>> | undefined;
    const readFiles = async () => {
      const found: string[] = await git.walk({
        fs,
        dir,
        trees: [git.TREE({ ref: await findRef() })],
        map: async (filepath, [entry]) =>
          (await entry?.type()) === 'blob'
            ? path.join(dir, filepath)
            : undefined,
      });
      return new Set(found);
    };
    return createGitFs(this.getRoots, this.onDiskLimit, {
      writesHistory,
      holdsInTheEnd: async (target) =>
        (await (files ??= readFiles())).has(path.normalize(target)),
    });
  }

  /** The commit whose files a stash that is taken back leaves in the project. */
  private async findStashedCommit(dir: string) {
    const oid = await git.resolveRef({ fs, dir, ref: 'refs/stash' });
    const { commit } = await git.readCommit({ fs, dir, oid });
    return commit.parent.at(-1) ?? oid;
  }

  /** The project as the pull rules see it. */
  private pullProject(dir: string) {
    return { git, fs: this.gitFs, dir, gitdir: path.join(dir, '.git') };
  }

  /** The project as the commit rules see it. */
  commitProject(dir: string): CommitProject {
    const project = this.pullProject(dir);
    const index = path.join(project.gitdir, 'index');
    const head = path.join(project.gitdir, 'HEAD');
    return {
      ...project,
      isStagingNoted: true,
      inTurn: (work) => this.inIndexTurn(index, work),
      replaceIndex: async (change, moveBranch) => {
        let failure: unknown;
        await this.changeIndex(dir, async (fs, lock) => {
          // The branch can have moved, so nothing is tried a second time.
          if (failure) throw failure;
          lock.beforePublish = moveBranch;
          try {
            await fs.promises.writeFile(
              index,
              await change(await ifThere(fsp.readFile(index))),
            );
          } catch (error) {
            failure = error;
            throw error;
          }
        });
      },
      // A commit by Git takes these two locks in this order too. The index stays
      // free, so an app that is stopped here does not keep files from being staged.
      holdBranch: async (ref, work) => {
        const target = path.join(project.gitdir, ref);
        for (const file of [head, target])
          await assertChangeable(await this.getRoots(), file);
        // The folder is missing while Git keeps the branch in its packed list.
        await fsp.mkdir(path.dirname(target), { recursive: true });
        const run = (gitLock: GitLock) =>
          work(createGitFs(this.getRoots, this.onDiskLimit, { gitLock }));
        // Without a branch the commit is written to HEAD itself.
        await withGitLock(head, (headLock) =>
          target === head ? run(headLock) : withGitLock(target, run),
        );
      },
    };
  }

  /** The content IDs of files that a status has read, with what they looked like. */
  private readonly knownIds = new Map<string, { look: string; id: string }>();

  /** The project for a status, which reads a file only once while it is as it was. */
  private statusProject(dir: string): CommitProject {
    return {
      ...this.commitProject(dir),
      recallId: async (file, read) => {
        const full = path.join(dir, file);
        // The settings decide which line ends the ID is made of.
        const look = () => lookOf([full, path.join(dir, '.git', 'config')]);
        const before = await look();
        const known = this.knownIds.get(full);
        if (before && known?.look === before) return known.id;
        const id = await read();
        if (before && before === (await look()))
          this.knownIds.set(full, { look: before, id });
        else this.knownIds.delete(full);
        return id;
      },
    };
  }

  private async withProjectPath<T>(
    p: string,
    action: string,
    run: (full: string) => Promise<T>,
    resolve: () => Promise<string> = () => this.getFullPath(p),
  ): Promise<T> {
    try {
      return await run(await resolve());
    } catch (error) {
      const message = `Could not ${action} ${projectPath(p)}`;
      console.error(message, error);
      if (error instanceof GitRefusedError) throw error;
      if (error instanceof ProjectPathError)
        throw new FileError(`${message}. ${error.message}`);
      throw safeError(message, error);
    }
  }

  /** @param isNew Whether a file that is there already stays, and this fails. */
  async writeFile(p: string, data: FileData, isNew = false) {
    return this.withProjectPath(
      p,
      'write',
      async (full) => {
        await fsp.mkdir(path.dirname(full), { recursive: true });
        await replaceFile(full, data, {
          onDiskLimit: this.onDiskLimit,
          isNew,
        });
        return true;
      },
      () => this.getChangeablePath(p),
    );
  }

  async readFile(
    p: string,
    encoding?: BufferEncoding,
  ): Promise<string | Buffer<ArrayBufferLike>> {
    return this.withProjectPath(p, 'read', (full) =>
      fsp.readFile(full, { encoding }),
    );
  }

  async exists(p: string) {
    const full = await this.getFullPath(p);
    try {
      await fsp.access(full, constants.F_OK);
      return true; // path exists
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'ENOENT' || error.code === 'ENOTDIR')
      )
        return false;
      throw error;
    }
  }

  async stat(p: string): Promise<FileStat | null> {
    return this.withProjectPath(p, 'inspect', async (full) => {
      const s = await fsp.stat(full).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
        throw error;
      });
      if (!s) return null;

      return {
        size: s.size,
        mtimeMs: s.mtimeMs,
        ctimeMs: s.ctimeMs,
        birthtimeMs: s.birthtimeMs,
        mode: s.mode,
        isFile: s.isFile(),
        isDirectory: s.isDirectory(),
        path: projectPath(p),
        isSymbolicLink: s.isSymbolicLink(),
      };
    });
  }

  /**
   * Copies a file on disk. The copy has the permissions of its source, or those
   * of any new file when `isOrdinary` is set. A file that is replaced keeps its own.
   * With `isNew` no file is replaced, and the copy fails when its name is taken.
   */
  async copyFile(src: string, dest: string, isOrdinary = false, isNew = false) {
    const fullSrc = await this.getChangeablePath(src);
    const fullDest = await this.getChangeablePath(dest);
    await fsp.mkdir(path.dirname(fullDest), { recursive: true });
    await replaceWithCopy(fullSrc, fullDest, {
      onDiskLimit: this.onDiskLimit,
      isNew,
      ...(isOrdinary && { mode: 0o666 }),
    });
    return true;
  }

  async rm(p: string, recursive = false) {
    const full = await this.getChangeablePath(p, { atLink: true });
    await assertNotProjectsFolder(await this.getRoots(), full);
    await fsp.rm(full, { recursive, force: true });
    return true;
  }

  /** Removes a folder only while nothing is in it. */
  async removeEmptyFolder(p: string) {
    return this.withProjectPath(
      p,
      'remove',
      async (full) => {
        await assertNotProjectsFolder(await this.getRoots(), full);
        await fsp.rmdir(full);
        return true;
      },
      () => this.getChangeablePath(p, { atLink: true }),
    );
  }

  async rename(oldPath: string, newPath: string) {
    return this.withProjectPath(
      oldPath,
      'move',
      async (fullOld) => {
        const fullNew = await this.getChangeablePath(newPath);
        const roots = await this.getRoots();
        await assertNotProjectsFolder(roots, fullOld);
        await assertNotProjectsFolder(roots, fullNew);
        await fsp.mkdir(path.dirname(fullNew), { recursive: true });
        await fsp.rename(fullOld, fullNew);
        await this.owner.follow(fullOld, fullNew);
        return true;
      },
      () => this.getChangeablePath(oldPath),
    );
  }

  async mkdir(p: string, recursive = false) {
    return this.withProjectPath(
      p,
      'create',
      async (full) => {
        await fsp.mkdir(full, { recursive });
        return true;
      },
      () => this.getChangeablePath(p),
    );
  }

  async readdir(p: string): Promise<DirEntry[]> {
    const full = await this.getFullPath(p);
    const entries = await fsp.readdir(full, { withFileTypes: true });
    const kept = await withoutTemporaryFiles(full, entries, (e) => e.name);
    return kept.map((e) => ({
      name: e.name,
      isFile: e.isFile(),
      isDirectory: e.isDirectory(),
    }));
  }

  async readlink(vpath: string): Promise<string> {
    const full = await this.getFullPath(vpath);

    const target = await fsp.readlink(full, { encoding: 'utf8' });
    // Return POSIX-style path to keep isomorphic-git happy
    return target;
  }

  // On Windows, fs.symlink needs a "type" hint ('file' | 'dir') and may require admin/dev mode
  async symlink(targetV: string, linkV: string): Promise<void> {
    const full = await this.getFullPath(targetV);

    // If the target is absolute (virtual), map it; if it's relative, leave as-is
    const isAbsVirtual = targetV.startsWith('/');
    const targetReal = isAbsVirtual ? await this.getFullPath(targetV) : targetV;

    let type: 'file' | 'dir' | undefined = undefined;
    try {
      const st = await fsp.lstat(
        isAbsVirtual
          ? targetReal
          : await this.getFullPath(
              path.posix.join(path.posix.dirname(linkV), targetV),
            ),
      );
      type = st.isDirectory() ? 'dir' : 'file';
    } catch {
      // If target doesn't exist yet, leave type undefined (Node will guess)
    }

    try {
      await fsp.symlink(targetReal, full, type);
    } catch (e: any) {
      // Windows often throws EPERM if not admin or dev-mode; fall back or rethrow
      if (
        process.platform === 'win32' &&
        (e.code === 'EPERM' || e.code === 'EWINDOWS')
      ) {
        // Fallback: emulate a symlink by writing the link text into a file.
        // NOTE: This is not a true symlink; isomorphic-git may treat it as a plain file.
        await fsp.writeFile(full, targetV, 'utf8');
        return;
      }
      throw e;
    }
  }

  getFolderStructure = async (
    p: string,
    repoPath: string,
    getContents = false,
    zip = false,
    mustBeComplete = getContents,
  ): Promise<FolderStruct[]> => {
    const full = await this.getFullPath(p);
    const unread: UnreadFiles = new Map();

    const struct = await this.getFolderStructureRec(
      full,
      repoPath,
      getContents,
      zip,
      false,
      mustBeComplete,
      unread,
    );
    if (getContents) await readListedSlides(struct, unread);
    return struct;
  };

  /**
   * The full paths of a project and of a course in it, which the window names.
   * Where the links of the course lead is checked before it is copied.
   */
  async resolveCourse(project: string, course: string) {
    assertTexts(project, course);
    const projectPath = await resolveProject(await this.getRoots(), project);
    // A course in the project folder itself has the name ".".
    if (
      course !== '.' &&
      course.split(/[\\/]/).some((part) => ['', '.', '..'].includes(part))
    )
      throw new ProjectPathError('This is not the path of a course folder.');
    return { projectPath, coursePath: path.join(projectPath, course) };
  }

  /** Reads the contents of a course after the export has checked its links. */
  async getExportTree(coursePath: string) {
    return this.getFolderStructureRec(
      await this.getFullPath(coursePath),
      coursePath,
      true,
      true,
      true,
    );
  }

  getFolderStructureRec = async (
    dir: string,
    basePath: string,
    getContents = false,
    zip = false,
    followLinks = false,
    mustBeComplete = getContents,
    unread?: UnreadFiles,
  ): Promise<FolderStruct[]> => {
    const childItems: FolderStruct[] = [];

    try {
      const dirents = (
        await withoutTemporaryFiles(
          dir,
          await fsp.readdir(dir, { withFileTypes: true }),
          (entry) => entry.name,
        )
      ).sort((a, b) => a.name.localeCompare(b.name));

      const nodes = await Promise.all(
        dirents.map(async (entry) => {
          const name = entry.name;

          // Fast skip of .git folder (and files named .git)
          if (name === '.git') {
            return null;
          }

          const itemPath = path.join(dir, name);

          const item =
            followLinks && entry.isSymbolicLink()
              ? await fsp.stat(itemPath)
              : entry;
          const id = toPosix(join(basePath, name));
          const node: FolderStruct = {
            id,
            name,
            isBranch: item.isDirectory(),
          };

          if (item.isFile()) {
            const extension = path.extname(entry.name);
            node.isBranch = false;

            const validExtensions = ['.md', '.yaml', '.json'];

            if (getContents) {
              if (zip) {
                const text = await fsp.readFile(itemPath);
                node.content = text;
              } else if (validExtensions.includes(extension)) {
                const text = await fsp.readFile(itemPath, 'utf8');
                node.content = text;
              } else {
                unread?.set(node, itemPath);
              }
            }
          } else if (item.isDirectory()) {
            // 3) Recurse for directories
            node.isBranch = true;
            node.children = await this.getFolderStructureRec(
              path.join(dir, name),
              toPosix(join(basePath, name)),
              getContents,
              zip,
              followLinks,
              mustBeComplete,
              unread,
            );
          } else if (item.isSymbolicLink()) {
            node.isLink = true;
          }

          return node;
        }),
      );

      for (const n of nodes) {
        if (n) childItems.push(n);
      }
    } catch (error: any) {
      // Without this, a file that could not be read looks like a deleted one.
      if (getContents) throw error;
      // Only log unexpected errors (ENOENT is expected when checking if directories exist)
      if (error?.code !== 'ENOENT') {
        if (mustBeComplete) throw error;
        console.error(`Error reading directory: ${dir}`, error);
      }
    }

    return childItems;
  };

  async gitAddRemote(p: string, remoteUrl: string) {
    const fullPath = await this.getGitProjectPath(p);

    await git.addRemote({
      fs: this.gitFs,
      dir: fullPath,
      remote: 'origin',
      url: remoteUrl,
    });
  }

  /**
   * Gives a file the text and the executable permission of the last commit,
   * also where it was deleted, and stages it as that commit holds it. The file
   * changes once the new index is stored in its lock. The file gets its old
   * state back when that index cannot take its place.
   */
  async revertFileToHEAD(p: string, filepath: string) {
    assertTexts(p, filepath);
    const dir = await this.getGitProjectPath(p);
    const full = await this.getChangeablePath(`${p}/${filepath}`);
    const repo = { fs: this.gitFs, dir };
    const head = await git.resolveRef({ ...repo, ref: 'HEAD' });
    const { blob, oid } = await git.readBlob({ ...repo, oid: head, filepath });
    const folder = path.posix.dirname(filepath);
    const { tree } = await git.readTree({
      ...repo,
      oid: head,
      filepath: folder === '.' ? '' : folder,
    });
    const name = path.posix.basename(filepath);
    const mode = tree.find((entry) => entry.path === name)?.mode;
    if (mode === '120000') throw linkedFile(filepath);

    let notWritten: unknown;
    const writeFile = async (attempt: { undo?: () => Promise<void> }) => {
      try {
        attempt.undo = await rememberFile(full, blob, this.onDiskLimit);
        await fsp.mkdir(path.dirname(full), { recursive: true });
        await replaceFile(full, blob, {
          onDiskLimit: this.onDiskLimit,
          isExecutable: mode === '100755',
        });
      } catch (error) {
        notWritten = error;
        throw error;
      }
    };
    try {
      await this.withProjectPath(p, 'stage file in', () =>
        this.changeIndex(dir, async (fs, lock) => {
          // A second try would take the reverted text for the old one.
          if (notWritten) throw notWritten;
          const attempt: { undo?: () => Promise<void> } = {};
          try {
            // The entry of the commit is staged and not the file, because a disk
            // can lack the permission and the project can ignore the file.
            await this.changeNoted(
              dir,
              fs,
              lock,
              [filepath],
              async (project) => {
                await git.updateIndex({
                  fs: project.fs,
                  dir,
                  gitdir: project.gitdir,
                  filepath,
                  oid,
                  mode: Number.parseInt(String(mode), 8),
                  add: true,
                });
              },
              () => writeFile(attempt),
            );
          } catch (error) {
            if (!lock.published)
              await attempt.undo?.().catch((reason: unknown) => {
                console.error('Could not take back a revert', reason);
                notWritten ??= new Error(
                  `"${filepath}" has the text of the last commit again, but Git could not update its list of changes. Close other programs that use the project and revert the file again.`,
                );
              });
            throw error;
          }
        }),
      );
    } catch (error) {
      // The reason of a file that was not written names the file itself.
      throw notWritten ?? error;
    }
  }

  async gitWriteRef(p: string, branch: string, commitHash: string) {
    const fullPath = await this.getGitProjectPath(p);

    return await git.writeRef({
      fs: this.gitFs,
      dir: fullPath,
      ref: `refs/heads/${branch}`,
      value: commitHash,
      force: true,
    });
  }

  async gitCheckout(p: string, branch: string) {
    const fullPath = await this.getGitProjectPath(p);

    await withFirstReason(() =>
      git.checkout({
        fs: this.getWorkingFs(fullPath, async () => branch, true),
        dir: fullPath,
        ref: branch,
      }),
    );
  }

  async getAllGitBranches(p: string): Promise<string[]> {
    const fullPath = await this.getFullPath(p);
    return await git.listBranches({ fs: this.gitFs, dir: fullPath });
  }
  async getGitConfig(p: string, configPath: string): Promise<any> {
    const fullPath = await this.getFullPath(p);
    return await git.getConfig({
      fs,
      dir: fullPath,
      path: configPath,
    });
  }

  async setGitConfig(
    p: string,
    configPath: string,
    value: string,
  ): Promise<void> {
    const fullPath = await this.getGitProjectPath(p);
    return await git.setConfig({
      fs: this.gitFs,
      dir: fullPath,
      path: configPath,
      value,
    });
  }

  async getCurrentBranch(p: string): Promise<string | void> {
    return this.withProjectPath(p, 'read branch for', (dir) =>
      git.currentBranch({ fs: fsp, dir }),
    );
  }

  async chmod(vpath: string, mode: number | string): Promise<void> {
    const real = await this.getFullPath(vpath);
    const m = typeof mode === 'string' ? parseInt(mode, 8) : mode;
    try {
      await fsp.chmod(real, m);
    } catch (e: any) {
      // On Windows chmod is mostly a no-op; you can safely ignore EPERM here if desired
      if (
        process.platform === 'win32' &&
        (e.code === 'EPERM' || e.code === 'EINVAL')
      ) {
        return; // swallow as no-op
      }
      throw e;
    }
  }

  async getStatus(p: string, written: string[] = []): Promise<any[]> {
    if (!Array.isArray(written)) throw new TypeError(notUnderstood);
    // Reading the status must not write the index, so its stat cache is left
    // as it is.
    return this.withProjectPath(p, 'read status for', async (dir) =>
      markUnmerged(
        this.pullProject(dir),
        await markOtherText(
          this.statusProject(dir),
          await git.statusMatrix({ fs: this.gitFs, dir, refresh: false }),
          written,
        ),
      ),
    );
  }

  private async newProjectPath(p: string) {
    if (!p.startsWith('/' + projectsFolder + '/'))
      throw new ProjectPathError('Choose a project folder name.');
    const id = p.slice(projectsFolder.length + 2);
    return (await this.getProjectLocation(id)).path;
  }

  async gitInitRepo(p: string, defaultBranch: string) {
    const fullPath = await this.newProjectPath(p);

    await makeGitProject(
      projectDisk,
      fullPath,
      path.join(fullPath, '.git'),
      this.gitFs,
      (files) => git.init({ fs: files, dir: fullPath, defaultBranch }),
    );
  }

  async gitFacts(p: string) {
    assertTexts(p);
    return readGitFacts(this.pullProject(await this.getGitProjectPath(p)));
  }

  async gitLog(p: string): Promise<any[]> {
    const fullPath = await this.getFullPath(p);

    return await git.log({
      fs,
      dir: fullPath,
    });
  }

  async cloneRepo(
    p: string,
    url: string,
    branch: string,
    shallowClone: boolean,
    username: string,
    password: string,
  ) {
    const fullPath = await this.newProjectPath(p);
    await makeGitProject(
      projectDisk,
      fullPath,
      path.join(fullPath, '.git'),
      this.getWorkingFs(
        fullPath,
        async () => branch || 'refs/remotes/origin/HEAD',
        true,
      ),
      (files) =>
        withFirstReason(() =>
          git.clone({
            fs: files,
            http: namingUnreachable(http),
            dir: fullPath,
            url,
            // Without a name, Git takes the default branch of the repository.
            ref: branch || undefined,
            depth: shallowClone ? 1 : undefined,
            singleBranch: true,
            // With an empty sign-in, Git would ask the server the same thing twice.
            onAuth:
              username || password ? () => ({ username, password }) : undefined,
          }),
        ),
    );
  }

  /**
   * Compares every file with the last commit. A later comparison ends this one.
   * @param onCompared Is told how many files are done. It can throw to stop.
   * @param id Names this comparison for stopReview.
   */
  async readReview(p: string, onCompared?: (count: number) => void, id = 0) {
    assertTexts(p);
    const review = { id };
    this.latestReview = review;
    const project = this.commitProject(await this.getGitProjectPath(p));
    return readReview(project, (count) => {
      if (review !== this.latestReview)
        throw new Error('The comparison was stopped.');
      onCompared?.(count);
    });
  }

  /** Stops this comparison, and leaves one that has started since. */
  stopReview(id = 0) {
    if (this.latestReview?.id === id) this.latestReview = undefined;
  }

  async gitCommit(
    p: string,
    message: string,
    committerName: string,
    committerEmail: string,
    from: unknown = 'sourceControl',
    branch?: string,
  ) {
    if (from !== 'sourceControl' && from !== 'save' && !isReviewed(from))
      throw new TypeError(notUnderstood);
    if (branch !== undefined) assertTexts(branch);
    const fullPath = await this.getGitProjectPath(p);

    return commitFiles(this.commitProject(fullPath), {
      from,
      branch,
      message,
      author: { name: committerName, email: committerEmail },
    });
  }

  /** Stages the files of a commit that was interrupted, and names those it cannot. */
  async finishCommit(p: string) {
    assertTexts(p);
    return finishLastCommit(
      this.commitProject(await this.getGitProjectPath(p)),
    );
  }

  async pushRepo(
    p: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ) {
    assertTexts(p, username, password);
    assertTarget(target);
    const fullPath = await this.getGitProjectPath(p);

    try {
      return await pushBranch(this.pullProject(fullPath), {
        http,
        ...requestOptions(target),
        onAuth: () => ({ username, password }),
      });
    } catch (error: any) {
      if (error?.code === 'NotFoundError') {
        throw Error(
          'No branch was found to push. Please ensure your course has a branch to be pushed to the remote.',
        );
      }
      if (error?.data?.reason === 'not-fast-forward') {
        throw Error(
          'Push failed because it was not a simple fast forward. Additional commits exist on the remote; please pull and try again.',
        );
      }

      if (error?.message === 'Failed to fetch') {
        throw Error(
          "Couldn't confirm the push. Check the network connection and the remote URL.",
        );
      }

      if (error?.data?.statusCode === 401) {
        throw Error(AuthenticationErrorMessage);
      }

      if (error?.data?.statusCode === 403) {
        throw Error(AuthorizationErrorMessage);
      }

      if (error instanceof git.Errors.GitPushError)
        throw Error(pushRefusal(error.data.result));
      if (error instanceof GitRefusedError) throw error;
      throw Error(
        "Couldn't confirm the push. Check the network connection and the remote before trying again.",
      );
    }
  }

  /** Reads from the project where an action on a branch goes. */
  async getRemoteTarget(
    p: string,
    action: RemoteAction,
    branch: string,
  ): Promise<RemoteTarget | undefined> {
    assertTexts(p, branch);
    if (action !== 'pull' && action !== 'push')
      throw new TypeError(notUnderstood);
    const project = this.pullProject(await this.getFullPath(p));
    return readRemoteTarget({ ...project, fs }, action, branch);
  }

  /** Brings the commits of the remote in, and changes no project files. */
  async fetchIncoming(
    p: string,
    branch: string,
    username: string,
    password: string,
    target: RemoteTarget,
  ): Promise<Incoming | PullOutcome> {
    assertTexts(p, branch, username, password);
    assertTarget(target);
    const project = this.pullProject(await this.getGitProjectPath(p));
    const held = holdFetchedBranches(project.fs, project.gitdir);
    return withRefusingFolder(async () => {
      const incoming = await fetchIncoming({ ...project, fs: held.fs }, http, {
        branch,
        username,
        password,
        target,
      });
      await held.writeBranches();
      return incoming;
    });
  }

  /** Asks before the first change whether all files of a pull can be replaced. */
  private async canChange(
    { dir, gitdir }: Pick<CommitProject, 'dir' | 'gitdir'>,
    branch: string,
    { written, named }: PullPlan,
  ) {
    // The end of a pull and its commit need all three.
    const inGit = ['index', 'HEAD', `refs/heads/${branch}`].map((file) =>
      path.join(gitdir, file),
    );
    const inProject = (file: string) => path.join(dir, file);
    await assertNotHeld(inGit);
    return canReplaceAll(
      [...inGit, ...written.map(inProject)],
      named.map(inProject),
    );
  }

  /** The project as the review of a pull sees it. */
  private async reviewProject(p: string): Promise<ReviewProject> {
    const dir = await resolveGitProject(await this.getRoots(), p, true);
    const project = this.commitProject(dir);
    return {
      ...project,
      git,
      fs: this.gitFs,
      readStatus: () => this.getStatus(p),
      canChange: async (plan) => {
        const branch = await git.currentBranch({ fs: this.gitFs, dir });
        return this.canChange(project, branch ?? 'HEAD', plan);
      },
    };
  }

  /** Says what the author has to decide after a pull. */
  async readPullReview(p: string, decisions: unknown) {
    return readPullReview(await this.reviewProject(p), answersOf(decisions));
  }

  /** Writes and commits what the decisions make of both versions. */
  async applyReview(
    p: string,
    commits: unknown,
    decisions: unknown,
    name: string,
    email: string,
  ) {
    assertTexts(p, name, email);
    if (!isCommits(commits)) throw new TypeError(notUnderstood);
    return applyReview(await this.reviewProject(p), {
      commits,
      decisions: answersOf(decisions),
      author: { name, email },
    });
  }

  /** Takes back the files of a review that was not applied to its end. */
  async putBackReview(p: string): Promise<string[]> {
    return putBack(await this.reviewProject(p));
  }

  /** Ends a pull that waits for decisions, and changes no file. */
  async endReview(p: string): Promise<void> {
    return endReview(await this.reviewProject(p));
  }

  /** Brings the project to a commit that was fetched before. */
  async applyIncoming(
    p: string,
    incoming: Incoming,
    branch: string,
    attemptMerge: boolean,
  ): Promise<PullOutcome> {
    assertTexts(p, branch, incoming?.commit, incoming?.description);
    if (typeof attemptMerge !== 'boolean' || !commitId.test(incoming.commit))
      throw new TypeError(notUnderstood);
    const project = await this.reviewProject(p);
    let isUnchanged = true;
    const apply = () =>
      pullIncoming(
        {
          ...project,
          changeLimit: pullChangeLimit,
          filesOf: (commit) =>
            this.getWorkingFs(project.dir, async () => commit, true),
          canChange: (plan) => this.canChange(project, branch, plan),
          onChange: () => {
            isUnchanged = false;
          },
        },
        incoming,
        { branch, attemptMerge },
      );
    return withRefusingFolder(
      () => withFirstReason(apply),
      () => isUnchanged,
    );
  }

  /** Whether a merge waits for the author to finish it. */
  async isInMerge(p: string): Promise<boolean> {
    const project = this.pullProject(await this.getGitProjectPath(p));
    return (await readOpenMerge(project)).length > 0;
  }

  /** The files that have to be fixed and staged before a merge is finished. */
  async findUnresolved(p: string): Promise<string[]> {
    const project = this.pullProject(await this.getGitProjectPath(p));
    return findConflicts(project, () => this.getStatus(p));
  }

  /** Commits the merge that a pull left open. */
  async completeMerge(
    p: string,
    branch: string,
    authorName: string,
    authorEmail: string,
  ): Promise<MergeOutcome> {
    assertTexts(p, branch, authorName, authorEmail);
    const project = this.commitProject(await this.getGitProjectPath(p));
    const outcome = await finishMerge(project, {
      branch,
      author: { name: authorName, email: authorEmail },
      readStatus: () => this.getStatus(p),
    });
    await forgetCommitted(project);
    return outcome;
  }

  async gitStash(p: string, op: 'list' | 'pop' | 'push') {
    const fullPath =
      op === 'list'
        ? await this.getFullPath(p)
        : await this.getGitProjectPath(p);

    // Taking back a stash leaves its files, and making one those of the commit.
    const findRef = async () =>
      op === 'pop' ? this.findStashedCommit(fullPath) : 'HEAD';
    return await git.stash({
      fs: this.getWorkingFs(fullPath, findRef, false),
      dir: fullPath,
      op,
    });
  }

  async listRepoRemotes(p: string) {
    return this.withProjectPath(p, 'read remotes for', (dir) =>
      git.listRemotes({ fs, dir }),
    );
  }

  async gitResolveFile(p: string, filepath: string) {
    return this.withProjectPath(p, 'read file status for', async (dir) =>
      markUnmergedFile(
        this.pullProject(dir),
        filepath,
        await markOtherTextOf(
          this.statusProject(dir),
          filepath,
          await git.status({ fs, dir, filepath, refresh: false }),
        ),
      ),
    );
  }

  async gitRemove(p: string, filepath: string) {
    await this.stageFiles(p, 'stage deletion in', [], [filepath]);
  }

  async gitAdd(p: string, filepath: string) {
    await this.stageFiles(p, 'stage file in', [filepath], []);
  }

  /** Stages files and takes others out of the index with one write of it. */
  async gitStage(
    p: string,
    added: string[],
    removed: string[],
    texts: Record<string, string> = {},
  ) {
    if (
      !Array.isArray(added) ||
      !Array.isArray(removed) ||
      typeof texts !== 'object' ||
      texts === null
    )
      throw new TypeError(notUnderstood);
    assertTexts(p, ...added, ...removed, ...Object.values(texts));
    await this.stageFiles(p, 'stage files in', added, removed, texts);
  }

  private async stageFiles(
    p: string,
    action: string,
    added: string[],
    removed: string[],
    texts: Record<string, string> = {},
  ) {
    await this.withProjectPath(
      p,
      action,
      async (dir) => {
        for (const file of added)
          if (await isTemporaryFile(path.join(dir, file)))
            throw new ProjectPathError(
              'This is a temporary file of a save that was interrupted. It is not staged, and is removed when the project is next opened.',
            );
        await finishBeforeStaging(this.commitProject(dir));
        await this.changeIndex(dir, (fs, lock) =>
          this.changeNoted(dir, fs, lock, [...added, ...removed], (project) =>
            stageTogether(project, { added, removed, texts }),
          ),
        );
      },
      async () => {
        for (const file of [...added, ...removed])
          await this.getStagePath(p, file);
        return this.getGitProjectPath(p);
      },
    );
  }

  /** Changes files in the index and notes that the app has staged them. */
  private async changeNoted(
    dir: string,
    fs: ReturnType<typeof createGitFs>,
    lock: GitLock,
    files: string[],
    change: (project: CommitProject) => Promise<void>,
    beforePublish?: () => Promise<void>,
  ) {
    const project = { ...this.commitProject(dir), fs };
    const staged = await stageInCopy(project, files, change);
    if (!staged) return;
    lock.beforePublish = async () => {
      await staged.note();
      await beforePublish?.();
    };
    try {
      await fs.promises.writeFile(
        path.join(project.gitdir, 'index'),
        staged.bytes,
      );
    } catch (error) {
      if (!lock.published) await staged.takeBackNote(error);
      throw error;
    }
  }

  private readonly indexChanges = new Map<string, Promise<void>>();

  /** Runs work on the index and its note after the work that came before it. */
  private async inIndexTurn(index: string, work: () => Promise<void>) {
    const turn = Promise.allSettled([this.indexChanges.get(index)]).then(work);
    this.indexChanges.set(index, turn);
    try {
      await turn;
    } finally {
      if (this.indexChanges.get(index) === turn)
        this.indexChanges.delete(index);
    }
  }

  /** Changes the index, and says so when it fails because the index is damaged. */
  private async changeIndex(
    dir: string,
    change: (
      fs: ReturnType<typeof createGitFs>,
      lock: GitLock,
    ) => Promise<void>,
  ) {
    const index = path.join(dir, '.git', 'index');
    // Git retries a refused write once. A failed lock file must be discarded
    // before that retry, and the new lock needs a fresh read of the index.
    const attempt = async (retry: boolean): Promise<void> => {
      let held: GitLock | undefined;
      try {
        await assertChangeable(await this.getRoots(), index);
        await withGitLock(index, (indexLock) => {
          held = indexLock;
          return withFirstReason(() =>
            change(
              createGitFs(this.getRoots, this.onDiskLimit, {
                gitLock: indexLock,
              }),
              indexLock,
            ),
          );
        });
      } catch (error) {
        if (
          !retry ||
          error instanceof GitRefusedError ||
          (held && !held.failure)
        )
          throw error;
        await attempt(false);
      }
    };
    try {
      await this.inIndexTurn(index, () => attempt(true));
    } catch (error) {
      if (!(error instanceof git.Errors.InternalError)) throw error;
      const isReadable = await git.listFiles({ fs: this.gitFs, dir }).then(
        () => true,
        () => false,
      );
      throw isReadable ? error : new GitRefusedError('indexDamaged');
    }
  }

  async gitResetIndex(p: string, filepath: string) {
    return this.withProjectPath(
      p,
      'unstage file in',
      async (dir) => {
        await finishBeforeStaging(this.commitProject(dir));
        await this.changeIndex(dir, (fs, lock) =>
          this.changeNoted(dir, fs, lock, [filepath], (project) =>
            git.resetIndex({
              fs: project.fs,
              dir,
              gitdir: project.gitdir,
              filepath,
            }),
          ),
        );
      },
      () => this.getStagePath(p, filepath),
    );
  }

  async getStashStatus(p: string) {
    const fullPath = await this.getFullPath(p);

    const raw = await git.walk({
      fs,
      dir: fullPath,
      trees: [git.TREE({ ref: 'HEAD' }), git.TREE({ ref: 'refs/stash' })],
      map: async (filepath: string, [left, right]: any) => {
        if (filepath === '.') return undefined;

        const [lt, rt] = await Promise.all([left?.type?.(), right?.type?.()]);

        const isBlobLeft = lt === 'blob';
        const isBlobRight = rt === 'blob';
        if (!isBlobLeft && !isBlobRight) return undefined;

        const [lOid, rOid] = await Promise.all([left?.oid?.(), right?.oid?.()]);

        if (!left && right) return { path: filepath, change: 'added' as const };
        if (left && !right)
          return { path: filepath, change: 'deleted_staged' as const };
        if (left && right && lOid !== rOid) {
          return { path: filepath, change: 'modified' as const };
        }
        return undefined;
      },
    });

    return raw.map((file: any) => ({
      name: file.path,
      status: file.change,
    }));
  }

  /**
   * The folder name and the full path of a project, which the window names by
   * its folder. It is refused when the app does not open the project, and
   * nothing is changed, so the window asks this before anything else.
   */
  async getProjectLocation(id: string) {
    try {
      return {
        name: id,
        path: await resolveProject(await this.getRoots(), String(id)),
      };
    } catch (error) {
      if (error instanceof ProjectPathError) throw error;
      console.error('Could not check a project', error);
      throw safeError(`Could not check the project folder "${id}"`, error);
    }
  }

  /** The full path of a project whose folder is there to be shown. */
  async getProjectFolder(id: string): Promise<string> {
    const { path: folder } = await this.getProjectLocation(id);
    if (!(await this.stat(`/localFileSystem/${id}`))?.isDirectory)
      throw new ProjectRefusedError(`There is no project folder "${id}".`);
    return folder;
  }

  /**
   * Makes the folder that holds the projects when nothing has its name. Only a
   * new project asks for it, because an existing one is not in a folder that is
   * not there. The setup of the coding agents makes it too, but it can fail or
   * be late, so a new project does not count on it.
   */
  async makeProjectsFolder() {
    try {
      await makeProjectsFolder(await this.getRoots());
    } catch (error) {
      const message = 'Could not create the folder that holds the projects';
      console.error(message, error);
      throw safeError(message, error);
    }
  }

  /**
   * Gets a project ready to be worked on, before the window reads it. When
   * another RapidCMI5 has it open, nothing is written before `goOn` agrees,
   * and its temporary files stay, because it can be using them. Returns
   * whether the project opens.
   */
  async openProject(
    id: string,
    goOn: (holder: ProjectHolder) => Promise<boolean>,
  ): Promise<boolean> {
    const { path: folder } = await this.getProjectLocation(id);
    const { opens, isShared } = await this.owner.ask(folder, goOn);
    if (!opens) return false;
    if (!isShared) await removeLeftovers(folder);
    await this.owner.hold(folder);
    return true;
  }

  /**
   * The folder of the open project, or null when none is open. Another program
   * can move the folder away or put a link in its place while the project is
   * open, so it is looked at each time. That is done at once, because a start
   * that waits would lose what the author types meanwhile.
   */
  getOpenProjectFolder(): string | null {
    const folder = this.owner.openFolder;
    if (!folder) return null;
    try {
      const found = fs.lstatSync(folder, { throwIfNoEntry: false });
      return found?.isDirectory() ? folder : null;
    } catch (error) {
      console.warn('The folder of the open project is not available', error);
      return null;
    }
  }

  /** Notes that no project is open any more. */
  closeProject() {
    this.owner.release();
  }

  /** Notes that a project was opened, unless it is one the app cannot save. */
  async addRecentProject(id: string) {
    await this.getProjectLocation(id);
    addRecentProject(id);
  }

  async getRecentProjects(): Promise<DirMeta[]> {
    const recentProjects = recentProjectsStore.get('recentProjects');

    const metas: DirMeta[] = [];
    for (const project of recentProjects) {
      try {
        // A project that is gone or cannot be checked is listed without the
        // facts of its folder. Opening it tells the author what is wrong.
        const stats = await this.stat(
          join('localFileSystem', project.id),
        ).catch(() => null);

        metas.push({
          createdAt: stats
            ? new Date(stats.birthtimeMs).toISOString()
            : undefined,
          lastAccessed: project.lastAccessed,
          id: project.id,
          isValid: true,
          name: project.id,
          remoteUrl: stats
            ? await this.getGitRemoteUrlElectron(
                join('localFileSystem', project.id),
              )
            : undefined,
        });
      } catch (error: any) {
        console.error('could not get stats for project', error);
        removeRecentProject(project.id);
        continue;
      }
    }

    return sortProjectMetas(metas);
  }

  async getGitRemoteUrlElectron(path: string): Promise<string | undefined> {
    try {
      const file = await this.readFile(join(path, '.git/config'), 'utf8');

      if (!file) return undefined;

      const text = file.toString();
      // Match: [remote "origin"] ... url = xxx
      const match = text.match(/\[remote\s+"origin"\][\s\S]*?url\s*=\s*(.+)/);

      return match?.[1]?.trim();
    } catch (err) {
      // Not a git repo or no access
      return undefined;
    }
  }

  async chooseProject(): Promise<string | null> {
    await this.baseReady;
    const localFsBase = path.join(
      getRapidBase(this.isTestMode),
      projectsFolder,
    );

    await fsp.mkdir(localFsBase, { recursive: true });

    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Choose Project',
      defaultPath: localFsBase,
      properties: ['openDirectory'],
    });

    if (canceled || filePaths.length === 0) {
      return null;
    }

    const id = await chosenProject(await this.getRoots(), filePaths[0]);
    await this.getProjectFolder(id);

    return id;
  }
}
