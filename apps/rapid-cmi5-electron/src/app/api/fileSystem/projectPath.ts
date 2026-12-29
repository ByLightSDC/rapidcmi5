import fs from 'fs';
import path from 'path';
import git from 'isomorphic-git';
import {
  GitRefusedError,
  isDamagedObject,
} from '@rapid-cmi5/react-editor/pull-rules';
import { codeOf, ifThere, lstatIfThere } from './onDisk';
import { recordName } from './projectOwner';
import {
  busyCodes,
  createBusyTime,
  ReplaceError,
  replaceFile,
  replaceWithLink,
  type ReplaceOptions,
  type GitLock,
  withGitLock,
} from './replace';
import { withoutTemporaryFiles } from './temporaryFiles';

/** The folder inside the RapidCMI5 folder that holds the projects. */
export const projectsFolder = 'localFileSystem';

/**
 * The folders the window names from the root, which are kept in the RapidCMI5
 * folder: the projects, browser projects and the build of a course that is
 * launched in the player.
 */
const windowRoots = [projectsFolder, 'inBrowser', 'gitfs'];

/**
 * A path the app refuses to change. Its message is shown to the author, so it
 * never holds a path of the computer.
 */
export class ProjectPathError extends Error {
  override name = 'ProjectPathError';
}

/**
 * A project the app does not open. The window recognises this refusal by the
 * error's name, which Electron keeps in the text it sends to the window, and
 * keeps the project in Recent projects.
 */
export class ProjectRefusedError extends ProjectPathError {
  override name = 'ProjectRefusedError';
}

/** The two folders that can be links themselves, as the places they lead to. */
export interface Roots {
  /** The RapidCMI5 folder. */
  base: string;
  /** The folder that holds the projects. */
  projects: string;
}

export interface ChangeOptions {
  /**
   * The call changes a link at the path itself and never what the link leads
   * to, as removing or staging a link does.
   */
  atLink?: boolean;
}

/**
 * Finds where the RapidCMI5 folder and the projects folder really are. Both can
 * be links, so that an author can keep all projects on another disk. A folder
 * that is not there yet keeps the path it is made at.
 */
export async function resolveRoots(rapidBase: string): Promise<Roots> {
  const base = (await ifThere(fs.promises.realpath(rapidBase))) ?? rapidBase;
  const projects = path.join(base, projectsFolder);
  return {
    base,
    projects: (await ifThere(fs.promises.realpath(projects))) ?? projects,
  };
}

/** The full path of a path the window names, below the root that holds it. */
export function locate(roots: Roots, userPath: string): string {
  const [first, ...rest] = path
    .normalize(userPath)
    .split(path.sep)
    .filter(Boolean);
  return first === projectsFolder
    ? path.join(roots.projects, ...rest)
    : path.join(roots.base, userPath);
}

/** The path of a file or folder relative to one that holds it, or null when it is elsewhere. */
function relativeInside(parent: string, child: string): string | null {
  const relative = path.relative(parent, child);
  const outside =
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative);
  return outside ? null : relative;
}

/**
 * Refuses to change a path that leaves the RapidCMI5 folder or goes through a
 * link. Each part below a root is looked at itself, because resolving the whole
 * path reports a link that leads nowhere as missing, and a write then creates
 * the file it names.
 */
export async function assertChangeable(
  roots: Roots,
  full: string,
  { atLink = false }: ChangeOptions = {},
): Promise<void> {
  const inProjects = relativeInside(roots.projects, full);
  const relative = inProjects ?? relativeInside(roots.base, full);
  if (relative === null)
    throw new ProjectPathError('The path is outside the RapidCMI5 folder.');

  const isProject = inProjects !== null;
  const parts = relative.split(path.sep).filter(Boolean);
  let current = isProject ? roots.projects : roots.base;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const stats = await lstatIfThere(current);
    if (!stats) return;
    if (!stats.isSymbolicLink()) continue;
    if (atLink && index === parts.length - 1) return;
    if (isProject && index === 0) throw linkedProject(part);
    throw linkedFile(parts.slice(isProject ? 1 : 0, index + 1).join('/'));
  }
}

/** The refusal to change what is a link, on the disk or in the last commit. */
export const linkedFile = (file: string) =>
  new ProjectPathError(
    `"${file}" is a link to another place, so it cannot be changed here.`,
  );

// The app does not open a project whose folder is itself a link, or whose Git
// data is kept elsewhere. Both rules are in this file and nowhere else.

/** The refusal of a project whose own folder is a link. */
const linkedProject = (folder: string) =>
  new ProjectRefusedError(
    `The project folder "${folder}" is a link to another place. Nothing was changed. Move the project into the RapidCMI5 folder, or link the whole RapidCMI5 folder instead.`,
  );

// The app never writes a hook, and it never follows a record of the owner that
// is a link.
const uncheckedGitParts = ['hooks', recordName];

// Only opening a project and a pull need a full walk. Each other write checks
// its own path.
async function findLink(folder: string, root = true): Promise<string | null> {
  for (const item of await fs.promises.readdir(folder, {
    withFileTypes: true,
  })) {
    if (root && uncheckedGitParts.includes(item.name)) continue;
    const full = path.join(folder, item.name);
    if (item.isSymbolicLink()) return full;
    const link = item.isDirectory() ? await findLink(full, false) : null;
    if (link) return link;
  }
  return null;
}

/** The parts of the Git data that a save writes. */
const savedGitParts = ['HEAD', 'index', 'objects', 'refs'];

/**
 * Refuses a project whose Git data is kept in another place: a .git file, as a
 * linked worktree and a submodule have, or a .git folder that is a link or holds
 * links for what a save writes. Git would follow them out of the project, and a
 * save that is refused there has written its files already.
 */
async function assertOwnGitData(dir: string, isWhole = false): Promise<void> {
  const gitFolder = path.join(dir, '.git');
  const git = await lstatIfThere(gitFolder);
  if (!git) return;
  if (git.isDirectory()) {
    const saved = savedGitParts.map((part) => path.join(gitFolder, part));
    const found = await Promise.all(saved.map(lstatIfThere));
    const link =
      saved.find((_part, index) => found[index]?.isSymbolicLink()) ??
      (isWhole ? await findLink(gitFolder) : null);
    if (!link) return;
    const inProject = path.relative(dir, link).split(path.sep).join('/');
    throw new ProjectRefusedError(
      `The project folder "${path.basename(dir)}" has a link inside its ".git" folder, at "${inProject}". Nothing was changed. Open a normal clone of the repository instead.`,
    );
  }
  throw new ProjectRefusedError(
    `The project folder "${path.basename(dir)}" keeps its Git data in another place, as a linked worktree or a submodule does. Nothing was changed. Open a normal clone of the repository instead.`,
  );
}

/** The full path of a file or folder the window asks to change, once it is safe to change. */
export async function resolveChangeable(
  roots: Roots,
  userPath: string,
  options?: ChangeOptions,
): Promise<string> {
  const parts = userPath.split(/[\\/]/).filter(Boolean);
  if (parts.includes('..'))
    throw new ProjectPathError('A path with ".." cannot be changed here.');
  // Any path from a root that is not the window's own, from a drive or from a
  // server is one of the computer's.
  const isRooted = /^[\\/]/.test(userPath) && parts.length > 0;
  if (
    (isRooted && !windowRoots.includes(parts[0])) ||
    /^[a-z]:([\\/]|$)/i.test(userPath)
  )
    throw new ProjectPathError('The path is outside the RapidCMI5 folder.');

  const full = locate(roots, userPath);
  await assertChangeable(roots, full, options);
  // Nothing in a project that cannot be saved is changed, whoever asks. The
  // project folder itself can still be made, moved or deleted.
  const [folder, ...inside] =
    relativeInside(roots.projects, full)?.split(path.sep) ?? [];
  if (inside.length > 0)
    await assertOwnGitData(path.join(roots.projects, folder));
  return full;
}

/**
 * Makes the folder that holds the projects when nothing has its name, as in a
 * new installation. A link whose target is away has the name, so it stays as it
 * is, and nothing is made while the RapidCMI5 folder is away. The check of a
 * project then refuses it.
 */
export async function makeProjectsFolder({ base }: Roots): Promise<void> {
  try {
    await ifThere(fs.promises.mkdir(path.join(base, projectsFolder)));
  } catch (error) {
    if (codeOf(error) !== 'EEXIST') throw error;
  }
}

/** Refuses to look for a project while the folder of all projects is away, as with a disk that is unplugged. */
async function assertProjectsReachable({ projects }: Roots): Promise<void> {
  if (!(await lstatIfThere(projects))?.isDirectory())
    throw new ProjectRefusedError(
      'The folder that holds the projects cannot be reached. Nothing was changed. Connect the disk it is on, and try again.',
    );
}

/**
 * The full path of a project the app can open. The window names it by its
 * folder, which is never a path. Nothing is changed and no link is followed.
 */
export async function resolveProject(
  roots: Roots,
  id: string,
): Promise<string> {
  if (!id || id === '.' || id === '..' || /[\\/]/.test(id))
    throw new ProjectPathError('This is not the name of a project folder.');
  await assertProjectsReachable(roots);
  const full = await resolveChangeable(roots, `/${projectsFolder}/${id}`);
  await assertOwnGitData(full, true);
  return full;
}

/**
 * Refuses to move, replace or remove the folders that hold every project. They
 * are compared by identity, because some disks ignore case in names. The entry
 * of the projects folder is one of them, because it can be a link.
 */
export async function assertNotProjectsFolder(
  roots: Roots,
  full: string,
): Promise<void> {
  const [target, ...holders] = await Promise.all(
    [
      full,
      roots.base,
      roots.projects,
      path.join(roots.base, projectsFolder),
    ].map(lstatIfThere),
  );
  if (
    target &&
    holders.some(
      (holder) => holder?.dev === target.dev && holder.ino === target.ino,
    )
  )
    throw new ProjectPathError(
      'The folder that holds the projects cannot be moved or deleted.',
    );
}

/**
 * The full path of a project whose Git data can be changed. All of the data is
 * looked at for a call that must not stop halfway.
 */
export async function resolveGitProject(
  roots: Roots,
  userPath: string,
  isWhole = false,
): Promise<string> {
  const dir = await resolveChangeable(roots, userPath);
  await assertOwnGitData(dir, isWhole);
  return dir;
}

/**
 * The name of the project folder an author chose in a folder picker, which can
 * give any path that leads there. The choice counts only as an entry of the
 * projects folder itself, so that a folder deeper down never stands for a
 * project of the same name.
 */
export async function chosenProject(
  roots: Roots,
  chosen: string,
): Promise<string> {
  await assertProjectsReachable(roots);
  const { projects } = roots;
  const { realpath, readdir } = fs.promises;
  const holder = await ifThere(realpath(path.dirname(chosen)));
  if (holder === projects) return path.basename(chosen);

  // Some pickers name a link by where it leads, so its own name is looked up.
  const target = await ifThere(realpath(chosen));
  for (const entry of await readdir(projects, { withFileTypes: true })) {
    if (!entry.isSymbolicLink()) continue;
    const place = await ifThere(realpath(path.join(projects, entry.name)));
    if (place !== null && place === target) return entry.name;
  }
  throw new ProjectRefusedError(
    'Choose the folder of one project, directly inside the folder that holds the projects.',
  );
}

export interface GitFsOptions {
  /** A lock that the caller holds on the file that Git writes. */
  gitLock?: GitLock;
  /**
   * The call writes files of the project that are in its history, as a
   * checkout, a clone and a pull do. They do not wait for the disk to store
   * them, because Git can restore them and there can be thousands.
   */
  writesHistory?: boolean;
  /**
   * Whether the project holds a file once the call has ended. Git removes a
   * file before it writes it with other permissions or takes it from a stash,
   * so such a file stays until the new one takes its place.
   */
  holdsInTheEnd?: (target: string) => Promise<boolean>;
}

/** Whether a path is in a project's Git data, and whether it is an object there. */
function placeInGit(target: string) {
  const parts = target.split(/[\\/]/);
  const at = parts.lastIndexOf('.git');
  return {
    isGitData: at >= 0,
    isRefs: at >= 0 && parts[at + 1] === 'refs',
    isIndex: at >= 0 && parts[at + 1] === 'index',
    needsLock: at >= 0 && ['HEAD', 'index', 'refs'].includes(parts[at + 1]),
    isObject: at >= 0 && parts[at + 1] === 'objects',
  };
}

/**
 * The file system isomorphic-git works on. A checkout, a pull or a stash picks
 * the files it changes itself, so every call that changes the disk is checked
 * here. The methods of Node are looked up at each call, so that a test that
 * replaces one is seen. Git tries a failed write once more, so all writes of
 * one file system share the time they wait for other programs, and a file that
 * another program created before the first try still stays at the second.
 */
export function createGitFs(
  getRoots: () => Promise<Roots>,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
  { writesHistory = false, holdsInTheEnd, gitLock: held }: GitFsOptions = {},
) {
  const { promises } = fs;
  const busyTime = createBusyTime();
  /** The files that Git has removed, which stay until it writes them again. */
  const giveWay = new Set<string>();
  /** Whether each file Git writes was there before this call wrote it. */
  const wasThere = new Map<string, boolean>();
  type Fs = typeof fs.promises;
  const check = async (target: string, options?: ChangeOptions) =>
    assertChangeable(await getRoots(), target, options);
  return {
    promises: {
      readFile: (...args: Parameters<Fs['readFile']>) =>
        promises.readFile(...args),
      // Git would list a temporary file as a new file, or as a branch.
      readdir: async (target: string) => {
        const names = await promises.readdir(target);
        return withoutTemporaryFiles(
          target,
          placeInGit(target).isRefs
            ? names.filter((name) => !name.endsWith('.lock'))
            : names,
          (name) => name,
        );
      },
      // Git writes an object only when no file has its name, so a damaged one
      // is reported as missing.
      stat: async (target: string) => {
        const stats = await promises.stat(target);
        if (
          placeInGit(target).isObject &&
          (await isDamagedObject(git, { promises }, target))
        )
          throw Object.assign(new Error('ENOENT: the Git object is damaged'), {
            code: 'ENOENT',
          });
        return stats;
      },
      lstat: (target: string) => promises.lstat(target),
      readlink: (...args: Parameters<Fs['readlink']>) =>
        promises.readlink(...args),
      // Git writes text as UTF-8 only, so no other encoding is looked for.
      writeFile: async (
        target: string,
        data: string | Uint8Array,
        options?: string | { mode?: number },
      ) => {
        await check(target);
        const { isGitData, isObject, needsLock, isIndex } = placeInGit(target);
        const isOld =
          wasThere.get(target) ?? (await lstatIfThere(target)) !== null;
        wasThere.set(target, isOld);
        // Git marks its objects as read-only and names them by their bytes, so
        // a damaged one can be written again and two equal ones do no harm.
        const givesWay = isObject || giveWay.has(target);
        const write = (gitLock?: GitLock) =>
          replaceFile(target, data, {
            gitLock,
            onDiskLimit,
            busyTime,
            mode: typeof options === 'object' ? options.mode : undefined,
            givesWay,
            isNew: !isOld && !givesWay,
            isRestorable: writesHistory && !isGitData,
          });
        try {
          if (held && path.normalize(target) === held.target) await write(held);
          else if (needsLock) await withGitLock(target, write);
          else await write();
        } catch (error) {
          // A folder that takes no new files is named with its own advice.
          const isFolderRefusal =
            error instanceof ReplaceError && error.refusingFolder !== null;
          if (
            isIndex &&
            !isFolderRefusal &&
            [...busyCodes, 'EPERM'].includes(codeOf(error))
          )
            throw new GitRefusedError('indexBusy');
          throw error;
        }
        wasThere.set(target, true);
      },
      mkdir: async (target: string) => {
        await check(target);
        return promises.mkdir(target);
      },
      unlink: async (target: string) => {
        await check(target, { atLink: true });
        const stays =
          holdsInTheEnd !== undefined &&
          !placeInGit(target).isGitData &&
          (await lstatIfThere(target))?.isFile() &&
          (await holdsInTheEnd(target));
        if (stays) giveWay.add(target);
        else await promises.unlink(target);
      },
      rmdir: async (target: string) => {
        await check(target, { atLink: true });
        return promises.rmdir(target);
      },
      rm: async (target: string, options?: Parameters<Fs['rm']>[1]) => {
        await check(target, { atLink: true });
        return promises.rm(target, options);
      },
      // A repository can hold links of its own. Making one changes nothing at
      // the place it leads to, and later changes through it are refused.
      symlink: async (link: string, target: string) => {
        await check(target, { atLink: true });
        if (giveWay.has(target)) await replaceWithLink(link, target, busyTime);
        else await promises.symlink(link, target);
      },
    },
  };
}
