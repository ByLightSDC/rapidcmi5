import fs from 'fs';
import path from 'path';
import {
  createBusyTime,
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
 * A project whose own folder is a link. The window recognises this refusal by
 * the error's name, which Electron keeps in the text it sends to the window.
 */
export class LinkedProjectError extends ProjectPathError {
  override name = 'LinkedProjectError';

  constructor(folder: string) {
    super(
      `The project folder "${folder}" is a link to another place. Nothing was changed. Move the project into the RapidCMI5 folder, or link the whole RapidCMI5 folder instead.`,
    );
  }
}

export interface ChangeOptions {
  /**
   * The call changes a link at the path itself and never what the link leads
   * to, as removing or staging a link does.
   */
  atLink?: boolean;
}

/** The path of a file or folder relative to one that holds it, or null when it is elsewhere. */
export function relativeInside(parent: string, child: string): string | null {
  const relative = path.relative(parent, child);
  const outside =
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative);
  return outside ? null : relative;
}

/**
 * Refuses to change a path that leaves the RapidCMI5 folder or goes through a
 * link. Each part is looked at itself, because resolving the whole path
 * reports a link that leads nowhere as missing, and a write then creates the
 * file it names. The RapidCMI5 folder and the projects folder can be links,
 * so that an author can keep all projects on another disk.
 */
export async function assertChangeable(
  base: string,
  full: string,
  { atLink = false }: ChangeOptions = {},
): Promise<void> {
  const relative = relativeInside(base, full);
  if (relative === null)
    throw new ProjectPathError('The path is outside the RapidCMI5 folder.');

  const parts = relative.split(path.sep).filter(Boolean);
  const isProject = parts[0] === projectsFolder;
  let current = base;
  if (isProject) {
    parts.shift();
    current = path.join(current, projectsFolder);
  }
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const stats = await lstatIfThere(current);
    if (!stats) return;
    if (!stats.isSymbolicLink()) continue;
    if (atLink && index === parts.length - 1) return;
    // This is the one rule for a project folder that is itself a link.
    if (isProject && index === 0) throw new LinkedProjectError(part);
    throw new ProjectPathError(
      `"${parts.slice(isProject ? 1 : 0, index + 1).join('/')}" is a link to another place, so it cannot be changed here.`,
    );
  }
}

/** The full path of a file or folder the window asks to change, once it is safe to change. */
export async function resolveChangeable(
  base: string,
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

  const full = path.join(base, userPath);
  await assertChangeable(base, full, options);
  return full;
}

/** The full path of a project the window names by its folder, which is never a path. */
export async function resolveProject(
  base: string,
  id: string,
): Promise<string> {
  if (!id || id === '.' || id === '..' || /[\\/]/.test(id))
    throw new ProjectPathError('This is not the name of a project folder.');
  return resolveChangeable(base, `/${projectsFolder}/${id}`);
}

/**
 * Refuses to move, replace or remove the folders that hold every project. They
 * are compared by identity, because some disks ignore case in names.
 */
export async function assertNotProjectsFolder(
  base: string,
  full: string,
): Promise<void> {
  const [target, ...holders] = await Promise.all(
    [full, base, path.join(base, projectsFolder)].map(lstatIfThere),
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
 * The full path of a project whose Git data can be changed. Git follows a .git
 * file to the folder it names, wherever that is, so only a folder is accepted.
 */
export async function resolveGitProject(
  base: string,
  userPath: string,
): Promise<string> {
  const dir = await resolveChangeable(base, userPath);
  const gitFolder = path.join(dir, '.git');
  await assertChangeable(base, gitFolder);
  if ((await lstatIfThere(gitFolder))?.isFile())
    throw new ProjectPathError(
      'The Git data of this project is kept in another place, so it cannot be changed here.',
    );
  return dir;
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
  base: string,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
  writesHistory = false,
) {
  const { promises } = fs;
  const busyTime = createBusyTime();
  type Fs = typeof fs.promises;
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
        await assertChangeable(base, target);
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
        await assertChangeable(base, target);
        return promises.mkdir(target);
      },
      unlink: async (target: string) => {
        await assertChangeable(base, target, { atLink: true });
        return promises.unlink(target);
      },
      rmdir: async (target: string) => {
        await assertChangeable(base, target, { atLink: true });
        return promises.rmdir(target);
      },
      rm: async (target: string, options?: Parameters<Fs['rm']>[1]) => {
        await assertChangeable(base, target, { atLink: true });
        return promises.rm(target, options);
      },
      // A repository can hold links of its own. Making one changes nothing at
      // the place it leads to, and later changes through it are refused.
      symlink: async (link: string, target: string) => {
        await assertChangeable(base, target, { atLink: true });
        return promises.symlink(link, target);
      },
    },
  };
}
