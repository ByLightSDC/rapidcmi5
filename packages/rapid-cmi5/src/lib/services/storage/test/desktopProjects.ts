import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { known } from '../../git/projectFacts';
import { stageTogether } from '../../git/gitIndex';
import { repoNameInUseMessage } from '../../course/messages';
import { GitFS } from '../fileSystem';

/** The folder of all projects, as the desktop app shows it to the window. */
export const desktopRoot = '/localFileSystem';

/**
 * The calls of the desktop app that a new project needs, on a disk in memory.
 * A test replaces a single call to let it fail.
 */
export function desktopProjects() {
  const disk = createFsFromVolume(new Volume());
  // The browser reads a folder into the same shape as the desktop app does.
  const reader = new GitFS(false);
  reader.fs = disk;
  const { promises } = disk;
  const nameOf = (dir: string) => dir.split('/').pop() ?? '';
  const listed: string[] = [];
  const opened: string[] = [];
  const calls = {
    makeProjectsFolder: async () => {
      disk.mkdirSync(desktopRoot, { recursive: true });
    },
    openProject: async (name: string) => {
      opened.push(name);
      return true;
    },
    closeProject: async () => undefined,
    addRecentProject: async (name: string) => {
      listed.push(name);
    },
    getRecentProjects: async () =>
      listed.map((name) => ({
        id: name,
        name,
        isValid: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        lastAccessed: '2026-01-01T00:00:00.000Z',
      })),
    gitInitRepo: async (dir: string, defaultBranch: string) => {
      const names = disk.readdirSync(desktopRoot).map(String);
      if (names.includes(nameOf(dir))) throw new Error(repoNameInUseMessage);
      disk.mkdirSync(dir);
      await git.init({ fs: disk, dir, defaultBranch });
    },
    setGitConfig: (dir: string, path: string, value: string) =>
      git.setConfig({ fs: disk, dir, path, value }),
    getGitConfig: (dir: string, path: string) =>
      git.getConfig({ fs: disk, dir, path }),
    gitAddRemote: (dir: string, url: string) =>
      git.addRemote({ fs: disk, dir, remote: 'origin', url }),
    listRepoRemotes: (dir: string) => git.listRemotes({ fs: disk, dir }),
    getAllGitBranches: (dir: string) => git.listBranches({ fs: disk, dir }),
    getCurrentBranch: (dir: string) => git.currentBranch({ fs: disk, dir }),
    finishCommit: async () => [],
    getStatus: (dir: string) => git.statusMatrix({ fs: disk, dir }),
    getStashStatus: async () => [],
    gitLog: async () => [],
    gitFacts: async (dir: string) => ({
      branch: await git.currentBranch({ fs: disk, dir }),
      committed: known(null),
      remote: known(false),
      unpushed: known(0),
    }),
    gitStage: (dir: string, added: string[], removed: string[]) =>
      stageTogether(
        { git, fs: disk, dir, gitdir: `${dir}/.git` },
        { added, removed },
      ),
    isInMerge: async () => false,
    findUnresolved: async () => [],
    getFolderStructure: (dir: string, basePath: string, contents: boolean) =>
      reader.getFolderStructure(dir, basePath, contents),
    exists: async (path: string) => disk.existsSync(path),
    stat: async (path: string) => {
      if (!disk.existsSync(path)) return null;
      const entry = await promises.stat(path);
      return {
        isFile: entry.isFile(),
        isDirectory: entry.isDirectory(),
        isSymbolicLink: false,
        mtimeMs: Number(entry.mtimeMs),
        ctimeMs: Number(entry.ctimeMs),
        size: Number(entry.size),
        mode: Number(entry.mode),
      };
    },
    readdir: async (path: string) =>
      (await promises.readdir(path)).map((name) => ({ name: String(name) })),
    readFile: async (path: string) =>
      new Uint8Array(Buffer.from(await promises.readFile(path))),
    writeFile: async (
      path: string,
      data: string | Uint8Array,
      isNew = false,
    ) => {
      await promises.writeFile(path, data, { flag: isNew ? 'wx' : 'w' });
    },
    mkdir: async (path: string, recursive: boolean) => {
      await promises.mkdir(path, { recursive });
    },
    rm: (path: string, recursive?: boolean) =>
      promises.rm(path, { recursive, force: true }),
  };
  return { disk, calls, listed, opened };
}
