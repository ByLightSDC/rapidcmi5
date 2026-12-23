import fs from 'fs';
import path from 'path';
import {
  createBusyTime,
  ifThere,
  isTemporaryName,
  lstatIfThere,
  replaceFile,
  type ReplaceOptions,
} from './replace';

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
    throw new ProjectPathError(
      `"${parts.slice(isProject ? 1 : 0, index + 1).join('/')}" is a link to another place, so it cannot be changed here.`,
    );
  }
}

// The app does not open a project whose folder is itself a link, or whose Git
// data is kept elsewhere. Both rules are in this file and nowhere else.

/** The refusal of a project whose own folder is a link. */
const linkedProject = (folder: string) =>
  new ProjectRefusedError(
    `The project folder "${folder}" is a link to another place. Nothing was changed. Move the project into the RapidCMI5 folder, or link the whole RapidCMI5 folder instead.`,
  );

/** The parts of the Git data that a save writes. */
const savedGitParts = ['HEAD', 'index', 'objects', 'refs'];

/**
 * Refuses a project whose Git data is kept in another place: a .git file, as a
 * linked worktree and a submodule have, or a .git folder that is a link or holds
 * links for what a save writes. Git would follow them out of the project, and a
 * save that is refused there has written its files already.
 */
async function assertOwnGitData(dir: string): Promise<void> {
  const gitFolder = path.join(dir, '.git');
  const git = await lstatIfThere(gitFolder);
  if (!git) return;
  if (git.isDirectory()) {
    const parts = await Promise.all(
      savedGitParts.map((part) => lstatIfThere(path.join(gitFolder, part))),
    );
    if (!parts.some((part) => part?.isSymbolicLink())) return;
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
  await assertOwnGitData(full);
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

/** The full path of a project whose Git data can be changed. */
export async function resolveGitProject(
  roots: Roots,
  userPath: string,
): Promise<string> {
  const dir = await resolveChangeable(roots, userPath);
  await assertOwnGitData(dir);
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

/**
 * The file system isomorphic-git works on. A checkout, a pull or a stash picks
 * the files it changes itself, so every call that changes the disk is checked
 * here. The methods of Node are looked up at each call, so that a test that
 * replaces one is seen. Git tries a failed write once more, so all writes of
 * one file system share the time they wait for other programs. A checkout, a
 * clone and a pull write files of the project that are in its history, and do
 * not wait for the disk to store those, because there can be thousands.
 */
export function createGitFs(
  getRoots: () => Promise<Roots>,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
  writesHistory = false,
) {
  const { promises } = fs;
  const busyTime = createBusyTime();
  type Fs = typeof fs.promises;
  const check = async (target: string, options?: ChangeOptions) =>
    assertChangeable(await getRoots(), target, options);
  return {
    promises: {
      readFile: (...args: Parameters<Fs['readFile']>) =>
        promises.readFile(...args),
      // Git would list a temporary file as a new file, or as a branch.
      readdir: async (target: string) =>
        (await promises.readdir(target)).filter(
          (name) => !isTemporaryName(name),
        ),
      stat: (target: string) => promises.stat(target),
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
        const mode = typeof options === 'object' ? options.mode : undefined;
        await replaceFile(target, data, {
          onDiskLimit,
          busyTime,
          mode,
          forGit: true,
          isRestorable:
            writesHistory && !target.split(/[\\/]/).includes('.git'),
        });
      },
      mkdir: async (target: string) => {
        await check(target);
        return promises.mkdir(target);
      },
      unlink: async (target: string) => {
        await check(target, { atLink: true });
        return promises.unlink(target);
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
        return promises.symlink(link, target);
      },
    },
  };
}
