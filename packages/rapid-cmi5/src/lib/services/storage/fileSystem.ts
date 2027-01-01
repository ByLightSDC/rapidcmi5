import * as git from 'isomorphic-git';
import { errorMessage, hasErrorCode, hasErrorName } from '../git/gitErrors';
import {
  FolderStruct,
  RC5_FILENAME,
  generateCourseDist,
  FsOperations,
  generateCmi5Xml,
  DirMeta,
  readCourseForExport,
  sortProjectMetas,
} from '@rapid-cmi5/cmi5-build-common';
import JSZip from 'jszip';
import path, { basename, dirname, join, relative } from 'path-browserify';
import {
  bindContext,
  boundContexts,
  configure,
  fs as zenFs,
  InMemory,
  umount,
} from '@zenfs/core';
import type { FileSystem } from '@zenfs/core';
import { WebAccess } from '@zenfs/dom';
import { wrapBrowserGitFs } from './browserGitFs';
import {
  decodeText,
  findUnreadSlides,
  isTextFile,
  type UnreadFiles,
} from './courseText';
import type { RepositoryCompatibilityWarning } from './repositoryCompatibility';
import { fsType, getRepoPath, RepoAccessObject } from './repository';
import {
  contentDigest,
  FolderFileError,
  FolderPermissionError,
  FolderStore,
  FolderUnavailableError,
  KeptFileError,
  StalledMoveError,
  StalledReadError,
  StalledWriteError,
} from './folderStore';
import { PickedFolders } from './pickedFolders';
import {
  checkProjectName,
  nameInUse,
  reserveRoot,
  UnfinishedProjectError,
} from './reserveRoot';
import { set, get, keys, getMany, delMany } from 'idb-keyval';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import { desktopFile, DirEntry, electronFs } from './ElectronFsApi';
import { AuthorError } from '../course/authorError';
import { toCopiedCourse } from '../course/copiedCourse';
import { FileRenameError, PartialCopyError } from '../course/partialSaveError';
import { IFs } from 'memfs';
import saveAs from 'file-saver';
import {
  isBrowserLocalPath,
  getLocalGitDirectory,
  getLocalGitConfig,
  isGitMetadataPath,
  isUnfinishedSave,
  STANDARD_GIT_DIRECTORY,
  BROWSER_GIT_DIRECTORY,
  BROWSER_GIT_IGNORE,
  getGitDirectory,
  prepareLocalGitDirectory,
} from '../git/gitMetadata';
import {
  assertCanBeSaved,
  findCourseFile,
  getRc5Content,
  hasCourseFolder,
  ImportedCourse,
  isExcludedAuFile,
  pathInCourse,
  resolveCourseZipPaths,
  textsWithoutFile,
  updateCourseData,
} from '../course/courseImport';
import {
  courseFolderInUseMessage,
  importRefusedMessage,
} from '../course/messages';
import { createClashCheck, staysBelow } from './archivePaths';
import { getPackageSize, requiredPlayerFiles } from './packageSize';
import {
  isCaseRename,
  readTemporaryNames,
  saveTemporaryNames,
  temporaryNamesKey,
  TemporaryName,
} from './temporaryNames';
import { StepTimeoutError, withTimeout, withTimeoutOr } from './withTimeout';
import {
  BUILD_CACHE_DIRECTORY,
  BUILD_CACHE_ROOT,
  removeAbandonedBuildFolders,
  withBuildLock,
} from './buildCache';
import { randomUuid } from '../../shared/randomUuid';
import {
  BrowserStore,
  PROJECT_DATABASE,
  PROJECTS_MOUNT,
  StorageFullError,
} from './browserStore';
import { watchDatabase } from './databaseWatch';
import {
  discardMountWrites,
  fenceWrites,
  refuseMountWrites,
  storeOf,
} from './writeFence';
import { askForStore, TakeOverRequest, TakeOverResult } from './writerHandover';
import {
  acquireWriter,
  runStorageWork,
  StorageHeldError,
  StorageNotOwnedError,
  StorageRoot,
  WriterLease,
  writerLease,
} from './writerLock';

// Bounds for browser storage calls that have been seen to stall indefinitely.
const IDB_TIMEOUT_MS = 10_000;

/**
 * Gives the answer of the browser's list of projects. A browser that stops the
 * request reports it as an abort, or with no error at all, and that must not
 * look like a choice of the author to cancel.
 */
const listAnswer = <T>(request: Promise<T>): Promise<T> =>
  request.catch((error: unknown) => {
    if (error && !hasErrorName(error, 'AbortError')) throw error;
    console.error('The browser stopped a request to its projects:', error);
    throw new AuthorError(
      'The browser could not use its list of projects. Try again.',
    );
  });

const FS_STEP_TIMEOUT_MS = 15_000;
// A healthy saved handle answers in milliseconds. Since Chrome 158, handles
// restored from IndexedDB can hang forever on every call (queryPermission,
// isSameEntry, getDirectoryHandle) instead of rejecting.
const HANDLE_PROBE_MS = 2_000;

export { getRepoPath };

export type FileSystemObject = typeof zenFs | typeof electronFs | IFs;

/**
 * Returns the stats of a path, or null when it is confirmed that nothing
 * exists there. Any other error, such as a denied access, is thrown.
 */
export const statIfExists = async (fs: FileSystemObject, path: string) => {
  try {
    return await fs.promises.stat(path);
  } catch (error: any) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null;
    throw error;
  }
};

/**
 * Passes on that a folder did not answer. That says nothing about a file, so it
 * must not read as a missing or an empty one.
 */
export const rethrowStall = (error: unknown) => {
  if (error instanceof StalledReadError) throw error;
};

// Update the FolderStruct type to include modification time
// You'll need to add this to your @rapid-cmi5/cmi5-build-common package
// or create a local extended type:

export type FolderStructWithMtime = FolderStruct & {
  mtime?: number; // milliseconds since epoch
  mtimeDate?: string; // ISO string
};

// A second mount under the same writer lease must leave the last copy
// to the live operation until the browser answers its removal.
const pendingRemovals = new Set<string>();

/** The course files in a copy that still have something of their original. */
export interface KeptInCopy {
  /** The files whose course id could not be changed. */
  ids: string[];
  /** The files whose lessons and slides still name the original. */
  paths: string[];
}

/** What a paste made. A file has the state in which the paste left it. */
interface PastedEntry {
  path: string;
  fileState?: string;
}

/** Differs once a file was written again. */
const stateOf = (stat: { size: unknown; mtimeMs: unknown; ctimeMs: unknown }) =>
  [stat.size, stat.mtimeMs, stat.ctimeMs].join();

export type OpenedRepo = RepoAccessObject & { recentWarning?: string };

type OpenPickedProject = (
  repo: RepoAccessObject,
  warnings: string[],
) => Promise<void>;

interface OpenFolderOptions {
  id?: string;
  onCompatibilityWarning?: RepositoryCompatibilityWarning;
  onOpen?: OpenPickedProject;
}

function playerWriteFailed(error: unknown): never {
  if (error instanceof AuthorError) throw error;
  if (
    hasErrorCode(error, 'ENOSPC') ||
    hasErrorName(error, 'QuotaExceededError')
  )
    throw new StorageFullError();
  if (hasErrorCode(error, 'EACCES') || hasErrorName(error, 'NotAllowedError'))
    throw new FolderFileError('EACCES', 'Player files', error);
  debugLogError(`Could not write the player files: ${error}`);
  throw new AuthorError(
    'The player files could not be written. Check your storage and try again.',
  );
}

export class GitFS {
  public fs: FileSystemObject;

  getFs(): FileSystemObject {
    return this.isElectron ? this.fs : wrapBrowserGitFs(this.fs);
  }

  /** True only after the storage that holds the sandbox has been mounted. */
  public isBrowserFsLoaded = false;
  public isLocalFsLoaded = false;
  public isMountStarted = false;
  public isElectron = false;
  public cache = {};

  /** The lease under which each store was opened. */
  private leases = new Map<StorageRoot, WriterLease>();
  /** The mounted file systems of the browser storage, by mount point. */
  private mounts = new Map<string, FileSystem>();
  /** The folders on the author's disk that this tab has open. */
  private folders = new PickedFolders();
  /** The entry of each opened folder in the list of recent projects. */
  private readonly recentFolders = new Map<
    string,
    { id: string; folder: FileSystemDirectoryHandle }
  >();
  /** How much work needs the lock of the picked folders now. */
  private pickedFolderWork = 0;
  /** Whether that lock stays once the work has ended. */
  private keepsPickedFolders = false;
  /** The project database, from the request to open it until it is mounted. */
  private openingProjects?: Promise<BrowserStore>;
  /** The browser projects, while they are mounted. */
  private projects?: BrowserStore;
  /** Whether every change of this instance belongs to one running save. */
  private isInSave = false;
  /** Settles when the Git work on browser projects that was started has ended. */
  runningGitWork: Promise<unknown> | undefined;
  private projectWatch?: IDBDatabase;
  private isBuildCacheMounted = false;
  private lossListeners = new Set<(store: StorageRoot) => void>();

  constructor(isElectron = false) {
    if (isElectron) {
      this.fs = electronFs;
      this.isElectron = true;
    } else {
      this.fs = fenceWrites(this.folders.route(zenFs), () => this.projects);
      this.isElectron = false;
    }
  }

  /**
   * Whether a change of this path needs `inOneSave` to be stored as a whole.
   * Desktop and picked folders are written file by file.
   */
  savesTogether = (path: string) =>
    Boolean(this.projects) && storeOf(path) === 'browser-store';

  /**
   * Runs work that changes a project. In browser storage, all of its changes
   * are stored together or none are. The work must only use the instance that
   * it is given: this one would wait for the save that is waiting for it.
   */
  inOneSave = async <T>(
    path: string,
    work: (files: GitFS) => Promise<T>,
  ): Promise<T> => {
    if (!this.projects || !this.savesTogether(path)) return work(this);
    const lease = writerLease('browser-store');
    if (!lease) throw new StorageNotOwnedError();
    const save = this.projects.save((fs) => {
      const files = new GitFS();
      files.fs = fenceWrites(fs);
      files.isInSave = true;
      return work(files);
    });
    lease.track(save);
    return save;
  };

  /** Runs work on files that only the work can see and that nothing stores. */
  inMemory = async <T>(work: (memory: GitFS) => Promise<T>): Promise<T> => {
    const context = bindContext({ mounts: { '/': InMemory.create({}) } });
    const memory = new GitFS();
    // A bound context has every call except the ones that change the mounts.
    memory.fs = { ...zenFs, ...context.fs };
    try {
      return await work(memory);
    } finally {
      umount.call(context, '/');
      boundContexts.delete(context.id);
    }
  };

  /** Copies a folder without links to the same path of another instance. */
  copyTo = async (target: GitFS, folder: string) => {
    await target.fs.promises.mkdir(folder, { recursive: true });
    for (const item of await this.fs.promises.readdir(folder)) {
      const path = join(folder, item.toString());
      if ((await this.fs.promises.stat(path)).isDirectory()) {
        await this.copyTo(target, path);
      } else {
        const content = await this.fs.promises.readFile(path);
        await target.fs.promises.writeFile(path, content);
      }
    }
  };

  /**
   * Runs Git work on browser projects one after another. The Git library has
   * one lock for each file name in the whole page. A pull can hold such a lock
   * while its next write waits for a save, so no save may need it meanwhile,
   * not even to read a branch.
   */
  runGitWork = async <T>(path: string, work: () => Promise<T>): Promise<T> => {
    if (!this.savesTogether(path)) return work();
    const run = Promise.resolve(this.runningGitWork).then(work);
    const running = Promise.allSettled([run]).then(() => {
      if (this.runningGitWork === running) this.runningGitWork = undefined;
    });
    this.runningGitWork = running;
    return run;
  };

  /** Settles when the saves of browser projects that were started have ended. */
  get runningSaves() {
    return this.projects?.running;
  }

  /** Reports an error that the caller is not told about. */
  private logFailure(message: string, error: unknown) {
    console.error(message, error);
    // A save must not store the rest of a change that failed.
    if (this.isInSave) throw error;
  }

  init = async () => {
    if (this.isElectron) {
      this.isMountStarted = true;
      this.isBrowserFsLoaded = true;
      return;
    }
    if (this.isMountStarted) {
      throw new Error('The browser storage is still opening');
    }

    this.isMountStarted = true;

    try {
      const lease = await this.own('browser-store');
      const projects = await this.openProjects(lease);

      // The author's projects come first and alone, so that no problem with the
      // build cache can keep them from being mounted.
      try {
        await configure({ mounts: { [PROJECTS_MOUNT]: projects.mount } });
      } catch (error) {
        projects.close();
        this.giveUp('browser-store');
        throw error;
      }
      this.openingProjects = undefined;
      this.projects = projects;
      this.mounts.set(PROJECTS_MOUNT, projects.mount);
      this.watchProjects(lease);

      try {
        await this.fs.promises.mkdir('/inBrowser', { recursive: true });
      } catch (error) {
        debugLogError(errorMessage(error));
      }

      try {
        await this.migrateBrowserStorage();
      } catch (error) {
        // The projects are mounted at this point, so they can still be opened.
        console.error('Failed to migrate the stored projects:', error);
      }

      try {
        // this exists for the git cache, it is needed to speed up operations for the
        // file system access api
        if (!this.isBuildCacheMounted) {
          const cache = await withTimeout(
            'opening the build cache',
            this.openBuildCache(),
            FS_STEP_TIMEOUT_MS,
          );
          await configure({ mounts: { [BUILD_CACHE_ROOT]: cache } });
          this.isBuildCacheMounted = true;
        }
      } catch (error) {
        // Builds then use the in-memory root, which holds nothing of the author's.
        console.error('Failed to open the build cache:', error);
      }

      // Another page can have changed the database while it was being opened.
      this.isBrowserFsLoaded = lease.isHeld;
      if (!lease.isHeld) throw new StorageNotOwnedError();
    } finally {
      this.isMountStarted = false;
    }
  };

  /** Makes this tab the only writer of a store before it is opened. */
  private async own(
    store: StorageRoot,
    signal?: AbortSignal,
  ): Promise<WriterLease> {
    const lease = await acquireWriter(store, signal);
    if (this.leases.get(store) !== lease) {
      // What was mounted under a lease that was lost may be out of date.
      this.unmountStore(store);
      this.leases.set(store, lease);
      lease.onLost(() => this.stopStore(store));
    }
    return lease;
  }

  /**
   * Opens the project database. The request cannot be cancelled, so after a
   * timeout the lock is kept and the next attempt waits for the same request.
   */
  private async openProjects(lease: WriterLease) {
    if (!this.openingProjects) {
      const opening = BrowserStore.open(lease);
      this.openingProjects = opening;
      lease.track(opening);
      opening.catch(() => {
        this.openingProjects = undefined;
        this.giveUp('browser-store');
      });
    }
    return withTimeout(
      'opening the browser storage',
      this.openingProjects,
      FS_STEP_TIMEOUT_MS,
    );
  }

  /** Gives the lock up when another page takes the project database away. */
  private watchProjects(lease: WriterLease) {
    watchDatabase(PROJECT_DATABASE, () => lease.lose()).then(
      (database) => {
        if (lease.isHeld) this.projectWatch = database;
        else database.close();
      },
      (error) =>
        // A database that was taken away then still refuses each write itself.
        console.error('Failed to watch the project storage:', error),
    );
  }

  /** Stops a store whose lock was lost. What is open can still be read. */
  private stopStore(store: StorageRoot) {
    if (store === 'picked-folders') {
      this.folders.refuseWrites();
    } else {
      this.mounts.forEach(refuseMountWrites);
      this.openingProjects = undefined;
      this.isBrowserFsLoaded = false;
      this.closeProjectWatch();
    }
    this.lossListeners.forEach((listener) => listener(store));
  }

  private unmountStore(store: StorageRoot) {
    if (store === 'picked-folders') {
      this.folders.refuseWrites();
      this.folders.clear();
      this.recentFolders.clear();
    } else {
      this.mounts.forEach((mount, mountPoint) => {
        discardMountWrites(mount);
        zenFs.umount(mountPoint);
      });
      this.mounts.clear();
      this.openingProjects = undefined;
      this.isBrowserFsLoaded = false;
      this.projects?.close();
      this.projects = undefined;
      this.closeProjectWatch();
    }
  }

  private closeProjectWatch() {
    this.projectWatch?.close();
    this.projectWatch = undefined;
  }

  /** Listens for a store that this tab may no longer write. */
  onStoreLost(listener: (store: StorageRoot) => void): () => void {
    this.lossListeners.add(listener);
    return () => {
      this.lossListeners.delete(listener);
    };
  }

  /** Makes this tab the writer of a store that no other tab writes. */
  acquireStore = async (store: StorageRoot): Promise<void> => {
    await this.own(store);
  };

  /** Asks the tab that writes a store to hand it over to this one. */
  takeOver = (
    store: StorageRoot,
    request: TakeOverRequest,
  ): Promise<TakeOverResult> =>
    askForStore(store, request, (signal) => this.own(store, signal));

  /** Lets another tab write a store, once the work that is running has ended. */
  closeStore = async (store: StorageRoot) => {
    await writerLease(store)?.release(() => this.unmountStore(store));
  };

  /**
   * Closes a store that could not be opened. The caller does not wait, because
   * it is often itself the work that has to end first.
   */
  private giveUp(store: StorageRoot) {
    this.closeStore(store).catch((error) =>
      console.error('Failed to close the project storage:', error),
    );
  }

  /**
   * Runs work that needs the picked folders. The lock comes first, so an author
   * who has to wait for another tab is not asked for a folder. The lock stays
   * when a project was opened or when this tab had it before.
   */
  private async withPickedFolders<T>(
    work: () => Promise<T>,
    { opensProject = true } = {},
  ): Promise<T> {
    if (this.isElectron) return work();
    // A removal can run beside an opening, so only the last of them gives the
    // lock back.
    if (this.pickedFolderWork === 0)
      this.keepsPickedFolders = Boolean(writerLease('picked-folders')?.isHeld);
    this.pickedFolderWork += 1;
    try {
      await this.own('picked-folders');
      const result = await work();
      if (opensProject) this.keepsPickedFolders = true;
      return result;
    } finally {
      this.pickedFolderWork -= 1;
      if (this.pickedFolderWork === 0 && !this.keepsPickedFolders)
        this.giveUp('picked-folders');
    }
  }

  /**
   * Opens the editor's own cache directory and removes the build folders that
   * no running export or launch holds any more.
   */
  private async openBuildCache() {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getDirectoryHandle(BUILD_CACHE_DIRECTORY, {
      create: true,
    });

    try {
      await removeAbandonedBuildFolders(handle);
    } catch (error) {
      // Removing old folders is best effort, so the mount still goes ahead.
      console.error('Failed to remove old build folders:', error);
    }

    return await WebAccess.create({ handle });
  }

  /**
   * Runs one export or player launch in a build folder of its own, which no
   * other tab or build clears while it runs, and removes the folder after.
   */
  withBuildFolder = <T>(build: (folder: string) => Promise<T>): Promise<T> =>
    // A build reads the project, so the project stays open until it is done.
    runStorageWork(() =>
      withBuildLock(async (name) => {
        const folder = join(BUILD_CACHE_ROOT, name);
        await this.createDirRecursive(folder);
        try {
          return await build(folder);
        } finally {
          try {
            await this.clearDirectory(folder);
            await this.fs.promises.rmdir(folder);
          } catch (error) {
            // The lock is released next, so the next tab to start removes the rest.
            console.error(
              `Failed to remove the build folder ${folder}:`,
              error,
            );
          }
        }
      }),
    );

  /** Internal browser storage has no native .git restrictions; rename in place. */
  async migrateBrowserStorage() {
    if (this.isElectron) return;
    for (const name of await this.fs.promises.readdir('/inBrowser')) {
      const repoPath = join('/inBrowser', name.toString());
      const source = join(repoPath, STANDARD_GIT_DIRECTORY);
      const target = getGitDirectory(repoPath);
      await this.inOneSave(repoPath, async (files) => {
        if (
          (await files.dirExists(source)) &&
          !(await files.dirExists(target))
        ) {
          await files.fs.promises.rename(source, target);
        }
        await files.ignoreBrowserGitDirectory(repoPath);
      });
    }
  }

  async ignoreBrowserGitDirectory(repoPath: string) {
    if (this.isElectron) return;
    const gitDirectory = getGitDirectory(repoPath);
    if (!(await this.dirExists(gitDirectory))) return;
    const ignoreFile = join(gitDirectory, '.gitignore');
    // This runs at every start, which must not write when nothing changes.
    if (
      (await statIfExists(this.fs, ignoreFile)) &&
      (await this.fs.promises.readFile(ignoreFile, 'utf8')) ===
        BROWSER_GIT_IGNORE
    ) {
      return;
    }
    await this.fs.promises.writeFile(ignoreFile, BROWSER_GIT_IGNORE);
  }

  buildCmi5Course = async (
    r: RepoAccessObject,
    coursePath: string,
    zipName: string,
    buildFolder: string,
  ) => {
    const zipBlob = await this.buildCmi5CourseBlob(r, coursePath, buildFolder);
    saveAs(zipBlob, zipName);
  };

  /**
   * Seeds a build folder with the three files that copyIndexFile
   * needs (index.html, cfg.json, favicon.ico) by fetching them directly from
   * the running player dev server.  This lets buildCmi5CourseBlob work without
   * a pre-built cc-cmi5-player.zip — useful after a fresh clone or when the zip
   * is stale.
   */
  seedPlayerCacheFromDevServer = async (
    playerUrl: string,
    buildFolder: string,
  ): Promise<void> => {
    for (const filename of requiredPlayerFiles) {
      const res = await fetch(new URL(filename, playerUrl).href);
      if (!res.ok)
        throw new Error(
          `Failed to fetch ${filename} from player dev server (${res.status})`,
        );
      const buf = await res.arrayBuffer();
      await this.fs.promises
        .writeFile(join(buildFolder, filename), new Uint8Array(buf))
        .catch(playerWriteFailed);
    }
  };

  /** Reads a course from the project for a package, see readCourseForExport. */
  readCourseForPackage = async (
    r: RepoAccessObject,
    coursePath: string,
    reportMissingSlide?: (message: string) => void,
  ) => {
    const folderStructure = await this.getFolderStructure(
      join(getRepoPath(r), coursePath),
      coursePath,
      true,
      null,
      true,
    );
    if (!folderStructure) throw new Error('Course folder was empty');
    return readCourseForExport(folderStructure, coursePath, reportMissingSlide);
  };

  /** Reads the saved text for checks or lab links without loading media. */
  readCourseWithoutMedia = (
    r: RepoAccessObject,
    coursePath: string,
    reportMissingSlide: (message: string) => void = () => undefined,
  ) => this.readCourseForPackage(r, coursePath, reportMissingSlide);

  /**
   * Builds the CMI5 course zip and returns the raw Blob without saving to disk.
   * Used by TestInPlayerDialog to ship the zip directly to the player dev server.
   */
  buildCmi5CourseBlob = async (
    r: RepoAccessObject,
    coursePath: string,
    buildFolder: string,
  ): Promise<Blob> => {
    const repoPath = getRepoPath(r);

    try {
      const { courseData, folder, includeEditor } =
        await this.readCourseForPackage(r, coursePath);

      const fsOps: FsOperations = {
        readFile: async (path: string, encoding?: string) => {
          const content = await this.fs.promises.readFile(path);
          if (encoding === 'utf-8') {
            return new TextDecoder().decode(content as Uint8Array);
          }
          return content;
        },
        writeFile: async (
          path: string,
          content: string | Uint8Array,
          encoding?: string,
        ) => {
          await this.fs.promises.writeFile(path, content);
        },
        deleteFolder: async (
          path: string,
          options: { recursive: boolean; force: boolean },
        ) => {
          try {
            await this.fs.promises.rm(path, options);
          } catch (err) {
            if (!options.force) throw err;
          }
        },
        copy: async (
          src: string,
          dest: string,
          options: { recursive: boolean },
        ) => {
          await this.copyRecursive(src, dest, true);
        },
        mkdir: async (path: string, options: { recursive: boolean }) => {
          await this.fs.promises.mkdir(path, options);
        },
      };
      await generateCourseDist(
        join(repoPath, coursePath),
        buildFolder,
        courseData,
        fsOps,
        join,
        relative,
        folder,
      );
      const cmi5Xml = generateCmi5Xml(courseData);
      const cmi5Path = path.join(buildFolder, 'cmi5.xml');

      await this.fs.promises.writeFile(cmi5Path, cmi5Xml.trim());

      const builtZip = await this.generateZip(buildFolder, '');

      if (includeEditor) {
        builtZip.forEach((name, entry) => {
          if (!entry.dir && name.startsWith('assets/vs/'))
            entry.options.compression = 'DEFLATE';
        });
      } else {
        builtZip.remove('assets/vs/');
      }

      return await builtZip.generateAsync({ type: 'blob' });
    } finally {
      try {
        await this.clearDirectory(join(buildFolder, 'compiled_course'));
      } catch {
        // Cleanup is best effort and must not hide the build result.
      }

      try {
        await this.fs.promises.rmdir(join(buildFolder, 'compiled_course'));
      } catch {
        // Cleanup is best effort and must not hide the build result.
      }
    }
  };

  /**
   * The bytes of the package that buildCmi5CourseBlob gives, without building
   * it. The files of the course are only counted.
   */
  measurePackage = async (
    r: RepoAccessObject,
    coursePath: string,
    downloadPlayer: () => Promise<Pick<Response, 'blob'>>,
    content: { lessons: number; includeEditor: boolean },
  ): Promise<number> => {
    const courseBytes = await this.getFolderSize(
      join(getRepoPath(r), coursePath),
    );
    const response = await downloadPlayer();
    const player = await (await response.blob()).arrayBuffer();
    return getPackageSize({ player, courseBytes, ...content });
  };

  /** The bytes of the files in a folder, as far as an export takes them. */
  private async getFolderSize(dir: string): Promise<number> {
    let bytes = 0;
    const entries = await this.readEntries(dir, {
      mustBeComplete: true,
      isArchive: true,
    });
    for (const { path: itemPath, stat } of entries)
      bytes += stat.isDirectory()
        ? await this.getFolderSize(itemPath)
        : Number(stat.size);
    return bytes;
  }

  /**
   * Downloads the cmi5-player zip file and extracts it into a build folder.
   *
   * @param downloadPlayer - Fetches the player zip file
   * @param buildFolder - The build folder of this export or launch
   * @returns Promise<void>
   */
  downloadCmi5PlayerIfNeeded = async (
    downloadPlayer: () => Promise<Pick<Response, 'blob'>>,
    buildFolder: string,
  ): Promise<void> => {
    try {
      const response = await downloadPlayer();
      if ('ok' in response && !response.ok)
        throw new Error('Player unavailable');
      const zipBlob = await response.blob();
      const zipArrayBuffer = await zipBlob.arrayBuffer();
      const zip = await JSZip.loadAsync(zipArrayBuffer, { checkCRC32: true });

      debugLog('Extracting cmi5-player...');

      const fileNames = Object.keys(zip.files).filter((p) => p && p !== '/');

      const topLevels = new Set(
        fileNames.map((p) => p.split('/')[0]).filter(Boolean),
      );

      const stripRoot =
        topLevels.size === 1 && fileNames.some((p) => p.includes('/'));

      const root = stripRoot ? fileNames[0].split('/')[0] + '/' : '';
      for (const name of requiredPlayerFiles) {
        if (!zip.file(root + name)) throw new Error('Incomplete player');
      }

      await this.createDirRecursive(buildFolder).catch(playerWriteFailed);
      for (const relativePath of fileNames) {
        const entry = zip.files[relativePath];
        const cleanedPath = relativePath.slice(root.length);
        if (!entry || !cleanedPath) continue;

        const fullPath = join(buildFolder, cleanedPath);
        if (entry.dir) {
          await this.createDirRecursive(fullPath).catch(playerWriteFailed);
          continue;
        }

        const content = await entry.async('uint8array');
        try {
          await this.createDirRecursive(dirname(fullPath));
          await this.fs.promises.writeFile(fullPath, content);
          const stat = await this.fs.promises.stat(fullPath);
          if (stat.size !== content.length)
            throw new Error('Incomplete player file write');
        } catch (error) {
          playerWriteFailed(error);
        }
      }
      debugLog('cmi5-player downloaded and extracted successfully');
    } catch (error) {
      if (error instanceof AuthorError) throw error;
      debugLogError(`Error downloading cmi5-player: ${error}`);
      throw new Error(
        'The course player could not be loaded. Reload RapidCMI5 and try exporting again.',
      );
    }
  };

  /** Makes the files of a picked folder readable and writable at a path. */
  openLocalDirectory = (
    dirHandle: FileSystemDirectoryHandle,
    mountPoint: string,
    rememberCreations = false,
  ) => {
    // A change that nobody waits for any more must not outlive the lock.
    const track = (change: Promise<unknown>) =>
      writerLease('picked-folders')?.track(change);
    // A folder that is open already keeps its store, because that one knows the
    // changes that have not ended.
    if (this.folders.isMounted(mountPoint)) return;
    this.folders.mount(
      mountPoint,
      new FolderStore(dirHandle, track, rememberCreations),
    );
  };

  async openLocalRepo(
    id?: string,
    onCompatibilityWarning?: RepositoryCompatibilityWarning,
    onOpen?: OpenPickedProject,
    onPicking?: (active: boolean) => void,
  ): Promise<OpenedRepo> {
    return this.withPickedFolders(() =>
      this.openRepoFolder(id, onCompatibilityWarning, onOpen, onPicking),
    );
  }

  private async openRepoFolder(
    id?: string,
    onCompatibilityWarning?: RepositoryCompatibilityWarning,
    onOpen?: OpenPickedProject,
    onPicking?: (active: boolean) => void,
  ): Promise<OpenedRepo> {
    if (this.isElectron) {
      const dirName =
        id ||
        (await chooseFolder(() => window.fsApi.chooseProject(), onPicking));
      if (!dirName) throw new DOMException('No project selected', 'AbortError');
      // The desktop app says first whether it opens this project. Everything
      // below follows links, and could offer to convert a folder elsewhere.
      await window.fsApi.projectLocation(dirName);
      const repoPath = join('/', fsType.localFileSystem, dirName);
      if (id && !(await this.dirExists(repoPath)))
        throw Error('Could not find dir');
      if (
        !(await this.dirExists(join(repoPath, STANDARD_GIT_DIRECTORY))) &&
        (await this.dirExists(join(repoPath, BROWSER_GIT_DIRECTORY)))
      ) {
        if (onCompatibilityWarning) {
          await onCompatibilityWarning('desktop');
          throw new DOMException(
            'Browser repository requires desktop conversion',
            'AbortError',
          );
        }
        throw new Error(
          'This browser project uses .rapid-git. Back up the project, rename .rapid-git to .git using your file manager, and open it again in the desktop app.',
        );
      }
      await this.openOnDesktop(dirName);
      // It is listed only now that the checks and the author have let it open.
      await window.fsApi.addRecentProject(dirName);
      return { fileSystemType: fsType.localFileSystem, repoName: dirName };
    } else {
      const saved = id ? await this.reconnect(id) : undefined;
      const folder = saved ?? (await chooseFolder(pickFolder, onPicking));
      return this.openPickedFolder(folder, { onCompatibilityWarning, onOpen });
    }
  }

  /**
   * Opens a folder that the author picks for a recent project whose own folder
   * cannot be reached. It writes nothing to another folder before the yes.
   * @param confirm Asks whether this other folder is the project. It can only
   * read the folder.
   */
  async locateLocalRepo(
    id: string,
    confirm: (r: RepoAccessObject) => Promise<boolean>,
    onCompatibilityWarning?: RepositoryCompatibilityWarning,
    onOpen?: OpenPickedProject,
    onPicking?: (active: boolean) => void,
  ): Promise<OpenedRepo> {
    return this.withPickedFolders(async () => {
      const saved = await this.readRecentProject(id);
      const folder = await chooseFolder(pickFolder, onPicking);
      // A folder that cannot be compared may be another one, so it is asked about.
      const isSame =
        saved?.dirHandle &&
        (await withTimeout(
          `comparing with recent project "${saved.name}"`,
          saved.dirHandle.isSameEntry(folder),
          HANDLE_PROBE_MS,
        ).catch(() => false));
      if (!isSame) {
        const r = await this.placeOf(folder);
        const path = getRepoPath(r);
        const wasOpen = this.folders.isMounted(path);
        if (!wasOpen) this.openLocalDirectory(folder, path);
        try {
          if (!(await confirm(r)))
            throw new DOMException('Another folder was chosen', 'AbortError');
        } finally {
          if (!wasOpen) this.folders.unmount(path);
        }
      }
      return this.openPickedFolder(folder, {
        id,
        onCompatibilityWarning,
        onOpen,
      });
    });
  }

  /** The path of a picked folder, which stays the same while it is open. */
  private placeOf = async (
    folder: FileSystemDirectoryHandle,
    open?: (r: RepoAccessObject) => void,
  ): Promise<RepoAccessObject> => {
    const placeFor = (folderKey: string) => ({
      fileSystemType: fsType.localFileSystem,
      repoName: folder.name,
      folderKey,
    });
    return placeFor(
      await this.folders.keyFor(folder, (key) => open?.(placeFor(key))),
    );
  };

  /**
   * @param options.id The recent project whose place this folder takes. It stays
   * in the list until everything else that can fail has worked.
   */
  private async openPickedFolder(
    folder: FileSystemDirectoryHandle,
    options: OpenFolderOptions,
  ): Promise<OpenedRepo> {
    try {
      return await this.openGitFolder(folder, options);
    } catch (error) {
      // The author can take the permission back at any moment.
      if (hasErrorName(error, 'NotAllowedError'))
        throw new FolderPermissionError(folder.name, error);
      throw error;
    }
  }

  private async openGitFolder(
    folder: FileSystemDirectoryHandle,
    options: OpenFolderOptions,
  ): Promise<OpenedRepo> {
    const metadata = await withTimeout(
      'checking the project Git folder',
      getLocalGitDirectory(folder),
      FS_STEP_TIMEOUT_MS,
    );
    const { id, onCompatibilityWarning } = options;
    if (
      metadata?.name === STANDARD_GIT_DIRECTORY &&
      onCompatibilityWarning &&
      !(await onCompatibilityWarning('browser'))
    ) {
      throw new DOMException('Repository migration canceled', 'AbortError');
    }

    // A folder that may not be opened now is refused before it is changed.
    await this.placeOf(folder);
    // Migrate legacy .git metadata using read-only access to the source.
    // Validate saved handles too when reopening a project.
    await prepareLocalGitDirectory(folder);
    let mounted = false;
    const r = await this.placeOf(folder, (place) => {
      this.openLocalDirectory(folder, getRepoPath(place));
      mounted = true;
    });
    const root = getRepoPath(r);
    let opened = false;
    try {
      await this.setDirHandle(folder, id, root, async (sameId) => {
        const names =
          sameId && mounted ? await listAnswer(readTemporaryNames(sameId)) : [];
        const warnings =
          sameId && names.length
            ? await this.removeLeftCopies(root, folder, sameId, names)
            : [];
        await options.onOpen?.(r, warnings);
        opened = true;
        // An earlier folder can have had the same place.
        this.recentFolders.delete(root);
        if (sameId) {
          this.recentFolders.set(root, { id: sameId, folder });
          if (names.length) await saveTemporaryNames(sameId, []);
        }
      });
      return r;
    } catch (error) {
      if (opened) {
        console.error('Could not update Recent:', error);
        return {
          ...r,
          recentWarning:
            'The project is open, but Recent could not be updated.',
        };
      }
      if (mounted) this.folders.unmount(root);
      throw error;
    }
  }

  /** Reports when a project loses its folder, or a write to it never ends. */
  onFolderTrouble = this.folders.onTrouble;

  /** Asks the author for the permission again. Call it right after a click. */
  restoreAccess = (r: RepoAccessObject) =>
    this.folders.requestPermission(getRepoPath(r));

  // This will just remove a recent local project. The caller has the writer lock.
  async removeRecentProject(id: string) {
    if (this.isElectron) {
      await window.fsApi.removeRecentProject(id);
    } else {
      // One transaction removes both records or none, so a project that stays
      // listed can still be opened. It has no time limit, because it could
      // still remove them after a failure was reported.
      await listAnswer(delMany(['courses/' + id, temporaryNamesKey(id)]));
    }
  }

  /** Takes a deleted folder off the list, where a browser project is not. */
  async removeDeletedFolder(r: RepoAccessObject) {
    const root = getRepoPath(r);
    const recent = this.recentFolders.get(root);
    if (!recent) return;
    this.recentFolders.delete(root);
    await this.removeRecentProject(recent.id);
  }

  /**
   * Takes a project off the list to make room, or because another folder took
   * its place. One with an unfinished rename stays, because only its record can
   * repair its folder. Says whether the project was removed.
   */
  private async removeUnlessRenaming(id: string): Promise<boolean> {
    if ((await listAnswer(readTemporaryNames(id))).length > 0) return false;
    await this.removeRecentProject(id);
    return true;
  }

  /**
   * Takes a project off the list because the author asks for it. The record of
   * an unfinished rename is found only through the list, and the first opening
   * after a reload uses it to repair the file, so such a project stays.
   */
  async forgetRecentProject(id: string) {
    try {
      await this.withPickedFolders(
        async () => {
          const isRenaming =
            !this.isElectron &&
            (await listAnswer(readTemporaryNames(id))).length > 0;
          if (isRenaming)
            throw new AuthorError(
              'A rename in this project was not finished. Save your work, reload this page and open the project to repair it. Then remove it from the list.',
            );
          await this.removeRecentProject(id);
        },
        { opensProject: false },
      );
    } catch (error) {
      if (error instanceof StorageHeldError)
        throw new AuthorError(
          'Another tab has a project folder open. Close that tab, then remove this project.',
        );
      throw error;
    }
  }

  /** Gets a project of the desktop app ready, unless the author leaves it to another RapidCMI5. */
  private async openOnDesktop(name: string) {
    if (!(await window.fsApi.openProject(name)))
      throw new DOMException(
        'The project is open in another RapidCMI5, so nothing was changed.',
        'AbortError',
      );
  }

  /** Notes that the author has left the open project. Only the desktop app keeps a record of it. */
  async closeProject() {
    if (this.isElectron) await window.fsApi.closeProject();
  }

  /**
   * Creates a project in a folder that the author picks.
   * @param create Makes the files of the project, and gets its place.
   */
  async createRepoInDir(
    repoName: string,
    create: (r: RepoAccessObject) => Promise<void>,
  ): Promise<RepoAccessObject> {
    return this.withPickedFolders(() =>
      this.createRepoFolder(repoName, create),
    );
  }

  private async createRepoFolder(
    repoName: string,
    create: (r: RepoAccessObject) => Promise<void>,
  ): Promise<RepoAccessObject> {
    checkProjectName([], repoName);
    const fileSystemType = fsType.localFileSystem;
    if (this.isElectron) {
      const r = { fileSystemType, repoName };
      // The folder that holds the projects can be missing before the first one.
      await window.fsApi.makeProjectsFolder();
      // The main process reserves the name before Git writes. Opening an
      // existing project here could change its ownership and temporary files.
      await create(r);
      try {
        await this.openOnDesktop(repoName);
        await window.fsApi.addRecentProject(repoName);
      } catch (error) {
        throw new UnfinishedProjectError(repoName, error);
      }
      return r;
    }
    const dirHandle = await pickFolder();

    // The project is made through the chosen folder, because it has no folder
    // of its own yet. Afterwards only the project can be written.
    const r = { fileSystemType, repoName, folderKey: randomUuid() };
    const parentPath = dirname(getRepoPath(r));
    this.openLocalDirectory(dirHandle, parentPath, true);
    try {
      const dir = getRepoPath(r);
      await reserveRoot(
        repoName,
        () => this.fs.promises.readdir(parentPath),
        () => this.fs.promises.mkdir(dir),
      );
      try {
        await create(r);
      } catch (error) {
        if (error instanceof StalledWriteError) throw error;
        let remains: boolean;
        try {
          await withTimeout(
            'cleaning up the new project',
            this.folders.removeMade(dir),
            30_000,
          );
          remains = !!(await statIfExists(this.fs, dir));
        } catch {
          throw new UnfinishedProjectError(repoName, error);
        }
        if (remains) throw new UnfinishedProjectError(repoName, error);
        throw error;
      }

      try {
        const repoDir = this.folders.madeFolder(dir);
        const same = await withTimeout(
          `finding the new "${repoName}" folder`,
          dirHandle
            .getDirectoryHandle(repoName)
            .then((current) => repoDir?.isSameEntry(current)),
          FS_STEP_TIMEOUT_MS,
        );
        if (!repoDir || !same) throw new Error('The project folder changed.');

        await this.setDirHandle(repoDir, undefined, getRepoPath(r));
        this.openLocalDirectory(repoDir, getRepoPath(r));
      } catch (error) {
        console.error(error);
        this.recentFolders.delete(getRepoPath(r));
        throw new UnfinishedProjectError(repoName, error);
      }
    } catch (error) {
      if (error instanceof StalledWriteError) error.folderName = repoName;
      throw error;
    } finally {
      this.folders.unmount(parentPath);
    }
    return r;
  }

  async getGitRemoteUrl(
    dirHandle: FileSystemDirectoryHandle,
  ): Promise<string | undefined> {
    try {
      const gitDir = await getLocalGitDirectory(dirHandle);
      if (!gitDir) return undefined;

      const configFile = await getLocalGitConfig(gitDir);

      const file = await configFile.getFile();
      const text = await file.text();

      // Match: [remote "origin"] ... url = xxx
      const match = text.match(/\[remote\s+"origin"\][\s\S]*?url\s*=\s*(.+)/);

      return match?.[1]?.trim();
    } catch (err) {
      // Not a git repo or no access
      return undefined;
    }
  }

  // save the local file access directory handle so we dont have to ask for it each time
  // replacedId names the recent project whose place the folder takes.
  setDirHandle = async (
    dirHandle: FileSystemDirectoryHandle,
    replacedId: string | undefined,
    root: string,
    open?: (sameId?: string) => Promise<void>,
  ) => {
    // Check if this directory is already in recents using isSameEntry.
    // Probed in parallel with a short bound: saved handles can go stale (they
    // hang rather than reject), and must not stall opening a freshly picked one.
    const dirMetas = (await this.readRecentMetas()).filter(
      (m): m is DirMeta & { dirHandle: FileSystemDirectoryHandle } =>
        !!m?.dirHandle,
    );
    const probes = await Promise.all(
      dirMetas.map(async (meta) => {
        try {
          const same = await withTimeout(
            `comparing with recent project "${meta.name}"`,
            meta.dirHandle.isSameEntry(dirHandle),
            HANDLE_PROBE_MS,
          );
          return { meta, result: same ? 'same' : 'different' } as const;
        } catch (error) {
          return {
            meta,
            result: error instanceof StepTimeoutError ? 'stale' : 'different',
          } as const;
        }
      }),
    );

    // Prefer a live match; otherwise take a stale entry with the same name off
    // the list, so re-picking a folder repairs its recents entry, not duplicates it.
    const same = probes.find((p) => p.result === 'same')?.meta;
    // A replaced link is never the identity used for recovery.
    await open?.(same?.id);
    // Another folder gets an id of its own, because a list in another tab still
    // shows the old folder under the old id.
    const replaced =
      replacedId ??
      (same
        ? undefined
        : probes.find(
            (p) => p.result === 'stale' && p.meta.name === dirHandle.name,
          )?.meta.id);

    if (same) {
      const updatedMeta: DirMeta = {
        ...same,
        name: dirHandle.name,
        lastAccessed: new Date().toISOString(),
        isValid: true,
        dirHandle,
      };
      await withTimeout(
        'saving recent project (IndexedDB)',
        set('courses/' + same.id, updatedMeta),
        IDB_TIMEOUT_MS,
      );
      this.recentFolders.set(root, { id: same.id, folder: dirHandle });
      if (replaced && replaced !== same.id)
        await this.removeUnlessRenaming(replaced);
      return;
    }

    // No existing entry found — create a new one
    const id = crypto.randomUUID();

    const now = new Date().toISOString();
    const dirMeta: DirMeta = {
      lastAccessed: now,
      addedAt: now,
      dirHandle,
      id,
      name: dirHandle.name,
      isValid: true,
      remoteUrl: await withTimeoutOr(
        'reading git remote url',
        this.getGitRemoteUrl(dirHandle),
        FS_STEP_TIMEOUT_MS,
        undefined,
      ),
    };

    await withTimeout(
      'saving recent project (IndexedDB)',
      set('courses/' + id, dirMeta),
      IDB_TIMEOUT_MS,
    );
    this.recentFolders.set(root, { id, folder: dirHandle });
    if (replaced) await this.removeUnlessRenaming(replaced);

    // Enforce 10-project limit: remove oldest entries beyond the cap
    const updatedKeys = await withTimeout(
      'listing recent projects (IndexedDB)',
      keys(),
      IDB_TIMEOUT_MS,
    );
    const courseKeys = updatedKeys.filter(
      (key): key is string =>
        typeof key === 'string' && key.startsWith('courses/'),
    );
    if (courseKeys.length > 10) {
      const allMetas = await getMany<DirMeta>(courseKeys);
      const sorted = allMetas
        .filter((m): m is DirMeta => !!m)
        .sort(
          (a, b) =>
            new Date(a.lastAccessed).getTime() -
            new Date(b.lastAccessed).getTime(),
        );
      let excess = sorted.length - 10;
      for (const old of sorted) {
        if (excess <= 0) break;
        // The project that was just opened stays, even if no other one can go.
        if (old.id !== id && (await this.removeUnlessRenaming(old.id)))
          excess--;
      }
    }
  };

  getRecentProjects = async () => {
    const newMetas: DirMeta[] = [];

    if (this.isElectron) {
      try {
        return await window.fsApi.getRecentProjects();
      } catch (error) {
        console.error('Could not read the recent projects:', error);
        throw new AuthorError(
          'RapidCMI5 could not read its list. Your projects are not affected.',
        );
      }
    } else {
      const dirMetas = await this.readRecentMetas();

      // Entries are probed in parallel and bounded independently so one stale
      // handle can't hide (or delay) the rest of the list
      const resolved = await Promise.all(
        dirMetas.map(async (meta): Promise<DirMeta | undefined> => {
          const handle = meta?.dirHandle;
          if (!meta || !handle) return undefined;
          const permission = await withTimeoutOr<boolean | 'stale'>(
            `checking permission for "${meta.name}"`,
            verifyHandlePermission(handle),
            HANDLE_PROBE_MS,
            'stale',
          );
          // A stale handle hangs on every call; don't wait on it twice
          const remoteUrl =
            permission === 'stale'
              ? meta.remoteUrl
              : await withTimeoutOr(
                  `reading git remote url for "${meta.name}"`,
                  this.getGitRemoteUrl(handle),
                  HANDLE_PROBE_MS,
                  meta.remoteUrl,
                );
          return {
            ...meta,
            isValid: permission === true,
            remoteUrl: remoteUrl || 'No remote URL',
          };
        }),
      );
      newMetas.push(...resolved.filter((m): m is DirMeta => !!m));
    }
    return sortProjectMetas(newMetas);
  };

  private readRecentMetas = async (): Promise<(DirMeta | undefined)[]> => {
    const allKeys = await listAnswer(
      withTimeout(
        'listing recent projects (IndexedDB)',
        keys(),
        IDB_TIMEOUT_MS,
      ),
    );
    const matchingKeys = allKeys.filter(
      (key): key is string =>
        typeof key === 'string' && key.startsWith('courses/'),
    );
    return listAnswer(
      withTimeout(
        'loading recent projects (IndexedDB)',
        getMany<DirMeta>(matchingKeys),
        IDB_TIMEOUT_MS,
      ),
    );
  };

  private readRecentProject = (id: string) =>
    listAnswer(
      withTimeout(
        'loading recent project (IndexedDB)',
        get<DirMeta>('courses/' + id),
        IDB_TIMEOUT_MS,
      ),
    );

  /** The folder of a recent project, once the author can write it again. */
  private reconnect = async (id: string) => {
    const saved = await this.readRecentProject(id);
    // Another tab can have removed the project, or given its place to another folder.
    if (!saved)
      throw new AuthorError(
        'This project is no longer in the list. Reload this page to see the current list.',
      );
    const folder = saved.dirHandle;
    if (!folder) return undefined;

    // Some browser versions never answer for a saved folder. The bound also
    // keeps the click valid, without which the browser shows no prompt.
    const answer = <T>(step: string, call: Promise<T>) =>
      withTimeout(`${step} "${saved.name}"`, call, HANDLE_PROBE_MS).catch(
        (error) => {
          if (error instanceof StepTimeoutError)
            throw new FolderUnavailableError(saved.name, 'stalled');
          if (hasErrorName(error, 'NotFoundError'))
            throw new FolderUnavailableError(saved.name, 'missing');
          if (hasErrorName(error, 'NotAllowedError'))
            throw new FolderPermissionError(saved.name, error);
          throw error;
        },
      );
    if (
      !(await answer('checking permission for', verifyHandlePermission(folder)))
    ) {
      // Not bounded, because this waits for the author.
      const permission = await folder.requestPermission({ mode: 'readwrite' });
      if (permission !== 'granted') throw new FolderPermissionError(saved.name);
    }
    await answer('finding the folder', folder.keys().next());
    return folder;
  };

  /** The parent mount remembers exactly which folder this operation made. */
  isCreatingPickedProject = (r: RepoAccessObject) =>
    !!r.folderKey && !!this.folders.madeFolder(getRepoPath(r));

  /**
   * Deletes a local repository directory by name.
   *
   * @param repoName - The name of the repository to delete. Must not be null or an empty string.
   *
   * @remarks
   * - This function checks if the repo directory exists, clears its contents,
   *   and then removes the directory itself.
   * - If `repoName` is null or empty, the function logs an error and exits early.
   * - Returns whether it removed the files of the project.
   */
  deleteRepo = async (r: RepoAccessObject) => {
    const repoPath = getRepoPath(r);

    if (repoPath === null || repoPath === '') {
      console.error(
        'Deletion of repo was cancelled due to null or empty string given for repoName',
      );
      return false;
    }
    const exists = await this.fs.promises.stat(repoPath).catch(() => null);
    if (!exists) {
      debugLogError('Repository does not exist');
      return false;
    }

    if (this.isPickedPath(repoPath)) {
      for (const name of await this.fs.promises.readdir(repoPath)) {
        await this.fs.promises.rm(join(repoPath, name.toString()), {
          recursive: true,
        });
      }
      // The folder that the author picked stays, because only a file manager
      // can remove it. Every other one is a part of a clone that failed.
      if (this.folders.isMounted(repoPath)) this.folders.unmount(repoPath);
      else await this.fs.promises.rmdir(repoPath);
      return true;
    }

    await this.inOneSave(repoPath, async (files) => {
      await files.clearDirectory(repoPath);
      // .git is blocked from enumeration by the browser's File System Access API,
      // so clearDirectory won't see it. Delete it explicitly by name.
      try {
        await files.fs.promises.rmdir(`${repoPath}/.git`);
      } catch {
        // The folder may have no .git directory, so there is nothing to remove.
      }

      await files.fs.promises.rmdir(repoPath);
    });
    return true;
  };

  /** Whether the browser reads and writes a path on the author's disk. */
  private isPickedPath = (path: string) =>
    !this.isElectron && isBrowserLocalPath(path);

  /**
   * Deletes a directory.
   *
   * @param repoName - The name of the repository to delete. Must not be null or an empty string.
   * @param dirPath - The relative path to the directory for deletetion. Must not be null or an empty string.
   *
   */
  deleteDir = async (r: RepoAccessObject, dirPath: string) => {
    const repoPath = getRepoPath(r);
    const fullPath = join(repoPath, dirPath);
    try {
      await this.inOneSave(fullPath, async (files) => {
        if (this.isPickedPath(fullPath)) {
          // A folder can hold entries that the browser does not list.
          await files.fs.promises.rm(fullPath, { recursive: true });
          return;
        }
        await files.clearDirectory(fullPath);
        await files.fs.promises.rmdir(fullPath);
      });
    } catch (error) {
      this.logFailure(
        `Error deleting dir ${fullPath} in repository ${r.repoName}:`,
        error,
      );
    }
  };

  /**
   * Deletes a file.
   *
   * @param repoName - The name of the repository where the file exists. Must not be null or an empty string.
   * @param filePath - The relative path to the file for deletetion. Must not be null or an empty string.
   *
   */
  deleteFile = async (r: RepoAccessObject, filePath: string) => {
    const repoPath = getRepoPath(r);
    const fullPath = join(repoPath, filePath);

    try {
      const exists = await this.fs.promises.stat(fullPath).catch(() => null);
      if (!exists || !exists.isFile()) {
        console.error(
          `File ${filePath} does not exist in repository ${r.repoName}.`,
        );
        return;
      }

      await this.fs.promises.unlink(fullPath);
    } catch (error) {
      this.logFailure(
        `Error deleting file ${filePath} in repository ${r.repoName}:`,
        error,
      );
    }
  };

  /**
   * Lets the page handle input during a save. The work of a save only waits for
   * memory, so without this a large project blocks the page. A hidden page has
   * no input, and its timers are slow.
   */
  private letPageAnswer = async () => {
    if (!this.isInSave || document.hidden) return;
    await new Promise((resolve) => setTimeout(resolve));
  };

  clearDirectory = async (dir: string) => {
    await this.letPageAnswer();
    for (const item of await this.fs.promises.readdir(dir)) {
      const item_path = `${dir}/` + item;
      if ((await this.fs.promises.stat(item_path)).isFile()) {
        await this.fs.promises.unlink(item_path);
      } else {
        await this.clearDirectory(item_path);
        await this.fs.promises.rmdir(item_path);
      }
    }
  };

  clearFiles = async (
    r: RepoAccessObject,
    dir: string,
    extensions: string[],
  ) => {
    const repoPath = getRepoPath(r);
    const dirPath = join(repoPath, dir);

    try {
      const items = await this.fs.promises.readdir(dirPath);

      for (const item of items) {
        const itemPath = `${dirPath}/${item}`;
        const stat = await this.fs.promises.stat(itemPath);

        if (stat.isFile()) {
          for (const extension of extensions) {
            if (itemPath.endsWith(extension)) {
              await this.fs.promises.unlink(itemPath);
            }
          }
        } else if (stat.isDirectory()) {
          // await clearFiles(itemPath, extensions); // Recursively clear subdirectories
        }
      }
    } catch (error) {
      console.error(`Error clearing files of directory ${dirPath}:`, error);
    }
  };

  /**
   * Imports a deployed cmi5 course through a zip file, into a new folder. The
   * whole package is checked before that folder is made.
   * @param onFolderMade Called once the folder is there and belongs to this import.
   */
  importCmi5CourseZip = async (
    zip: JSZip,
    r: RepoAccessObject,
    course: ImportedCourse,
    onFolderMade?: () => void,
  ): Promise<void> => {
    if (this.savesTogether(getRepoPath(r))) {
      return this.inOneSave(getRepoPath(r), (files) =>
        files.importCmi5CourseZip(zip, r, course, onFolderMade),
      );
    }
    const courseData = await getRc5Content(zip);

    if (!courseData.rc5Version) {
      throw new Error(
        'Cannot upload an RC5 zip file without a version number.\n' +
          'Add rc5Version: 0.0.1 to the bottom of your RC5.yaml file to override.',
      );
    }

    try {
      const auDirPaths = courseData.blocks.flatMap((b) =>
        b.aus.map((au) => au.dirPath),
      );
      const repoPath = getRepoPath(r);

      const zipPaths = Object.values(zip.files)
        .filter((entry) => !entry.dir)
        .map((entry) => entry.name);
      const mainCourseFile = findCourseFile(zipPaths);
      const replacesFolder = hasCourseFolder(mainCourseFile);

      const incoming = [];
      const clashes = createClashCheck();
      for (const [relativePath, entry] of Object.entries(zip.files)) {
        // The entry of the package itself has no name, and nothing to write.
        if (entry.name === '/') continue;
        // The library tidies the name of a file and keeps the original beside it.
        const name = entry.unsafeOriginalName ?? entry.name;
        if (!staysBelow(name)) {
          throw new AuthorError(
            importRefusedMessage(name, 'has no place in the course folder'),
          );
        }
        const isCourseFile =
          !entry.dir && basename(entry.name) === RC5_FILENAME;
        // The project would list a copy inside the course as a course of its own.
        if (!replacesFolder && isCourseFile && entry.name !== mainCourseFile)
          continue;
        const paths = resolveCourseZipPaths(
          relativePath,
          course.folder,
          replacesFolder,
        );
        if (!paths || isExcludedAuFile(paths.pathInZip, auDirPaths)) continue;
        const { pathInZip, pathInRepo } = paths;
        if (!entry.dir) await this.assertShownName(join(repoPath, pathInRepo));
        // Finder leaves a file in each folder that is opened, also beside the
        // course folder. The last one is kept, and so is the last loose file.
        // A course without a folder of its own has no loose files.
        const isCompared =
          (!replacesFolder || pathInZip.includes('/')) &&
          basename(pathInZip) !== '.DS_Store';
        const segments = pathInRepo.split('/').filter(Boolean);
        if (isCompared && clashes(segments, entry.dir)) {
          throw new AuthorError(
            importRefusedMessage(name, 'has the same name as another entry'),
          );
        }
        // We need to regenerate the RC5.yaml file to reflect the new name, course id, and description
        const courseFile = isCourseFile
          ? await updateCourseData(courseData, course, entry.name, zipPaths)
          : undefined;
        // The next course file changes the same data, so each keeps its own copy.
        const written = courseFile && structuredClone(courseData);
        incoming.push({ entry, name, pathInRepo, courseFile, written });
      }
      const files = new Set(
        incoming.flatMap(({ entry, pathInRepo }) =>
          entry.dir ? [] : pathInRepo,
        ),
      );
      const slideTexts = new Map<string, string>();
      for (const { name, written } of incoming) {
        if (!written) continue;
        assertCanBeSaved(written, course.folder, name);
        // A course with a folder of its own is imported with the files it has.
        if (replacesFolder) continue;
        for (const [path, text] of textsWithoutFile(written, files, name)) {
          // The path comes from the course file, so it gets the check of an entry name.
          if (!staysBelow(pathInCourse(path))) {
            throw new AuthorError(
              importRefusedMessage(
                name,
                `has a text for the slide "${pathInCourse(path)}", which has no place in the course folder`,
              ),
            );
          }
          await this.assertShownName(join(repoPath, path));
          if (clashes(path.split('/'), false)) {
            throw new AuthorError(
              importRefusedMessage(
                name,
                `has a text for the slide "${pathInCourse(path)}", and another entry has the same name`,
              ),
            );
          }
          slideTexts.set(path, text);
        }
      }

      await this.makeCourseFolder(repoPath, course.folder);
      onFolderMade?.();

      for (const { entry, pathInRepo, courseFile } of incoming) {
        if (entry.dir) {
          await this.createDirRecursive(`${repoPath}/${pathInRepo}`);
        } else {
          const content = courseFile ?? (await entry.async('uint8array'));
          await this.createFile(r, pathInRepo, content);
        }
      }
      for (const [path, text] of slideTexts) {
        await this.createFile(r, path, text);
      }
    } catch (error) {
      if (
        error instanceof AuthorError ||
        error instanceof UnfinishedProjectError
      ) {
        throw error;
      }
      console.error('Could not import course', error);
      throw Error('Could not complete the course import process.');
    }
  };

  /** Makes the folder of a new course, or fails when anything has its name. */
  private makeCourseFolder = async (repoPath: string, folder: string) => {
    const { promises } = this.fs;
    const taken = nameInUse(await promises.readdir(repoPath), folder);
    if (taken !== undefined) {
      throw new AuthorError(courseFolderInUseMessage(taken));
    }
    const path = join(repoPath, folder);
    try {
      await promises.mkdir(path);
    } catch (error) {
      // Another program can have made it since the folder was listed.
      if (await statIfExists(this.fs, path)) {
        throw new AuthorError(courseFolderInUseMessage(folder));
      }
      throw error;
    }
    // A browser gives a folder that another program just made as a new one.
    const names = await promises.readdir(path).catch((error: unknown) => {
      // Nothing shows whose folder it is, so it stays and is named.
      throw new UnfinishedProjectError(folder, error);
    });
    if (names.length > 0) {
      throw new AuthorError(courseFolderInUseMessage(folder));
    }
  };

  /**
   * Generates a zip file from the current course.
   *
   * @param repoName - The name of the repository where the file exists. Must not be null or an empty string.
   * @param repoName - The relative path to the course (where the mkdocs.yaml file exists).
   *
   */
  generateCourseZip = async (r: RepoAccessObject, courseFolder: string) => {
    const zip = new JSZip();
    const courseRoot = zip.folder(courseFolder);
    const repoPath = getRepoPath(r);
    const fullPath = join(repoPath, courseFolder);
    await this.getFolderStructure(fullPath, repoPath, true, courseRoot);

    return zip;
  };

  /**
   * Generates a zip file from the current course.
   *
   * @param repoName - The name of the repository where the file exists. Must not be null or an empty string.
   * @param repoName - The relative path to the course (where the mkdocs.yaml file exists).
   *
   */
  generateZip = async (path: string, basePath: string) => {
    const zip = new JSZip();
    const courseRoot = zip.folder(basePath);
    const fullPath = join(path);
    await this.getFolderStructure(fullPath, path, true, courseRoot);

    return zip;
  };

  /**
   * Gets folder structure with file modification times
   */
  getFolderStructureWithMtime = async (
    dir: string,
    basePath: string,
    getContents = false,
    zip: JSZip | null = null,
  ): Promise<FolderStructWithMtime[]> => {
    const folderStruct = await this.getFolderStructureRecWithMtime(
      dir,
      getContents,
      zip,
      basePath,
    );
    return folderStruct;
  };

  /**
   * Recursive helper that captures modification times
   */
  getFolderStructureRecWithMtime = async (
    dir: string,
    getContents = false,
    zip: JSZip | null = null,
    basePath: string,
  ): Promise<FolderStructWithMtime[]> => {
    const childItems: FolderStructWithMtime[] = [];

    const entries = await this.readEntries(dir, {
      mustBeComplete: getContents || zip !== null,
      isArchive: zip !== null,
    });
    for (const { name, path: itemPath, stat } of entries) {
      const id = join(basePath, name);

      // Capture modification time
      const mtime = stat.mtimeMs as number;
      const mtimeDate = new Date(mtime).toISOString();

      const node: FolderStructWithMtime = {
        id,
        name,
        isBranch: true,
        mtime,
        mtimeDate,
      };

      if (stat.isFile()) {
        node.isBranch = false;

        if (getContents || zip) {
          const raw = await this.fs.promises.readFile(itemPath);
          const text =
            typeof raw === 'string' ? raw : new TextDecoder().decode(raw);

          node.content = text;
          if (zip) {
            zip.file(name, text);
          }
        }
      } else if (stat.isDirectory()) {
        node.isBranch = true;
        node.children = await this.getFolderStructureRecWithMtime(
          itemPath,
          getContents,
          zip?.folder(name),
          join(basePath, node.name),
        );
      }

      childItems.push(node);
    }

    return childItems;
  };

  getFolderStructure = async (
    dir: string,
    basePath: string,
    getContents = false,
    zip: JSZip | null = null,
    isArchive = zip !== null,
  ): Promise<FolderStruct[]> => {
    if (this.isElectron) {
      const folderStruct = await window.fsApi.getFolderStructure(
        dir,
        basePath,
        getContents,
      );
      if (zip) {
        this.fillZip(folderStruct, zip);
      }
      return folderStruct;
    } else {
      const unread: UnreadFiles = new Map();
      const folderStruct = await this.getFolderStructureRec(
        dir,
        getContents,
        zip,
        basePath,
        isArchive,
        undefined,
        unread,
      );
      // An archive already has the bytes of every file.
      if (zip) return folderStruct;
      for (const [node, path] of findUnreadSlides(folderStruct, unread)) {
        node.content = decodeText(await this.fs.promises.readFile(path));
      }
      return folderStruct;
    }
  };

  /**
   * Lists every folder and file as getFolderStructure does, and fails when one
   * cannot be read. A list without it looks as if it was deleted.
   */
  getWholeFolderStructure = (
    dir: string,
    basePath: string,
  ): Promise<FolderStruct[]> =>
    this.isElectron
      ? window.fsApi.getFolderStructure(dir, basePath, false, true)
      : this.getFolderStructureRec(dir, false, null, basePath, false, true);

  fillZip(folderStruct: FolderStruct[], zip: JSZip) {
    for (const item of folderStruct) {
      if (item.isBranch) {
        const subZip = zip.folder(item.name);
        if (subZip && item.children) {
          this.fillZip(item.children, subZip);
        }
      } else {
        zip.file(item.name, item.content || '');
      }
    }
  }
  /**
   * This is a non repo protected function and can be used anywhere in the file system.
   * This function is able to get every folder in the frontend lightning-fs and return it as a list
   * of FolderStructure items.
   * You can use it to get the contents of the file or simply the tree structure.
   * Additionally it can fill a zip file as seen with the generateZip function.
   *
   * @param dir - The name of the directory where the recursion will begin.
   * @param getContents - If you want the folder structure returned to have the contents of each text file.
   * It then fails when one of them cannot be read.
   * @param zip - If you want the contents of the directories to be zipped up.
   * @param mustBeComplete - Fails when a folder or a file cannot be read.
   * @param unread - Receives the files that came without their contents,
   * because they are not text.
   *
   */
  getFolderStructureRec = async (
    dir: string,
    getContents = false,
    zip: JSZip | null = null,
    baseBath: string,
    isArchive = zip !== null,
    mustBeComplete = getContents || zip !== null,
    unread?: UnreadFiles,
  ): Promise<FolderStruct[]> => {
    const childItems: FolderStruct[] = [];
    const entries = await this.readEntries(dir, {
      mustBeComplete,
      contentBase: getContents ? baseBath : undefined,
      isArchive,
    });
    for (const { name, path: itemPath, stat } of entries) {
      const id = join(baseBath, name);

      const node: FolderStruct = { id, name, isBranch: true };

      if (stat.isFile()) {
        node.isBranch = false;
        const isText = getContents && isTextFile(name);
        if (isText || zip) {
          const raw = await this.fs.promises.readFile(itemPath);
          if (isText) node.content = decodeText(raw);
          zip?.file(name, raw);
        }
        if (getContents && !isText) unread?.set(node, itemPath);
      } else if (stat.isDirectory()) {
        node.isBranch = true;

        node.children = await this.getFolderStructureRec(
          itemPath,
          getContents,
          zip?.folder(name),
          join(baseBath, node.name),
          isArchive,
          mustBeComplete,
          unread,
        );
      }

      childItems.push(node);
    }

    return childItems;
  };

  updateFile = async (
    r: RepoAccessObject,
    filePath: string,
    newContent: string | Uint8Array,
  ) => {
    try {
      const repoPath = getRepoPath(r);

      const fullPath = join(repoPath, filePath);

      // Check if the file exists before updating
      try {
        await this.fs.promises.stat(fullPath); // If this succeeds, the file exists
      } catch (error) {
        console.error('File does not exist, cannot update:', error);
        throw error;
      }

      // Update the file
      await this.fs.promises.writeFile(fullPath, newContent);
    } catch (error) {
      console.error('Error updating file:', error);
      throw error;
    }
  };

  dirExists = async (path: string): Promise<boolean> => {
    try {
      const stat = await this.fs.promises.stat(path);
      return stat.isDirectory();
    } catch (error) {
      rethrowStall(error);
      return false;
    }
  };

  createDirRecursive = async (dirPath: string) => {
    const parts = dirPath.split('/').filter(Boolean); // Split path into parts
    let currentPath = '';

    for (const part of parts) {
      currentPath += `/${part}`;
      if (!(await this.dirExists(currentPath))) {
        try {
          await this.fs.promises.mkdir(currentPath); // Create directory with POSIX mode
        } catch (error) {
          // In this case its not an error if it already exists
          if (!hasErrorCode(error, 'EEXIST')) {
            console.error(`Error creating directory: ${currentPath}`, error);
            throw error;
          }
        }
      }
    }
  };

  /**
   * Copies a file or a folder within a project. A course in a copied folder gets
   * a new id, because an LMS takes two courses with one id for the same course. Its
   * lessons and slides name the copy, because a save only writes in its own folder.
   * @returns The course files in the copy whose id or paths could not be changed.
   * @throws PartialCopyError when a copy that stopped has left a file with its id.
   */
  copyToDir = async (
    r: RepoAccessObject,
    srcPath: string,
    destDirPath: string,
    includeTopLevelFolder = true,
  ): Promise<KeptInCopy> => {
    const repoPath = getRepoPath(r);
    if (this.savesTogether(repoPath)) {
      return this.inOneSave(repoPath, (files) =>
        files.copyToDir(r, srcPath, destDirPath, includeTopLevelFolder),
      );
    }
    const absSrcPath = path.join(repoPath, srcPath);
    const absDestDirPath = path.join(repoPath, destDirPath);

    if (this.isElectron)
      await this.assertNoLink(repoPath, absSrcPath, 'copied');
    const stat = await this.fs.promises.stat(absSrcPath);
    if (stat.isFile() || includeTopLevelFolder) {
      await this.assertFreeTarget(
        absSrcPath,
        path.join(absDestDirPath, basename(absSrcPath)),
      );
    }

    if (stat.isFile()) {
      await this.copyFile(absSrcPath, absDestDirPath);
      return { ids: [], paths: [] };
    } else if (stat.isDirectory()) {
      const folderName = absSrcPath.split('/').pop();
      if (!folderName) return { ids: [], paths: [] };

      const targetPath = includeTopLevelFolder
        ? path.join(absDestDirPath, folderName)
        : absDestDirPath;
      const kept: KeptInCopy = { ids: [], paths: [] };
      const toNames = (files: string[]) =>
        files.map((file) => relative(repoPath, file));
      // Without its own folder the copy is mixed with other files, so nothing is
      // removed from there.
      const made: PastedEntry[] | undefined = includeTopLevelFolder
        ? []
        : undefined;
      try {
        await this.copyFolderContent(
          repoPath,
          absSrcPath,
          targetPath,
          kept,
          made,
        );
      } catch (error) {
        let failure = error;
        if (made) {
          try {
            await this.removePartialCopy(repoPath, targetPath, made, error);
          } catch (leftError) {
            failure = leftError;
          }
        }
        // A save that stores all or nothing leaves no file of a stopped copy.
        const left = this.isInSave ? [] : await this.filesStillThere(kept.ids);
        if (left.length === 0) throw failure;
        throw new PartialCopyError(failure, toNames(left));
      }
      return { ids: toNames(kept.ids), paths: toNames(kept.paths) };
    } else {
      throw new Error(`Unknown file type for: ${absSrcPath}`);
    }
  };

  async copyRecursive(src: string, dest: string, isArchive = false) {
    try {
      const st = await this.fs.promises.stat(src);

      if (st.isDirectory()) {
        // Create destination directory
        await this.fs.promises.mkdir(dest, { recursive: true });

        // Read all entries in the directory
        const entries = await this.listWithoutUnfinished(src, isArchive);

        // Recursively copy all entries sequentially
        for (const name of entries) {
          await this.copyRecursive(
            join(src, name),
            join(dest, name),
            isArchive,
          );
        }
      } else {
        // It's a file - ensure parent directory exists
        await this.fs.promises.mkdir(dirname(dest), { recursive: true });

        // Copy the file
        const content = await this.fs.promises.readFile(src);
        await this.fs.promises.writeFile(dest, content);
      }
    } catch (error) {
      debugLogError(`Failed to copy ${src} to ${dest}: ${error}`);
      throw error; // Re-throw so caller knows it failed
    }
  }

  /**
   * The entries of a folder in the order of their names, without Git data and
   * without the files that a save is still writing.
   * @param options.mustBeComplete Fails when an entry cannot be read. A list
   * leaves that entry out, but content that misses a file looks like lost work.
   */
  private async readEntries(
    dir: string,
    options: {
      mustBeComplete: boolean;
      isArchive: boolean;
      contentBase?: string;
    },
  ) {
    const orSkip = (path: string) => (error: unknown) => {
      if (options.mustBeComplete) throw error;
      rethrowStall(error);
      console.error(`Could not read ${path}:`, error);
      return null;
    };
    const names = await this.listWithoutUnfinished(
      dir,
      options.isArchive,
    ).catch((error) =>
      options.contentBase === undefined && hasErrorCode(error, 'ENOENT')
        ? []
        : orSkip(dir)(error),
    );
    const entries = [];
    for (const name of (names ?? []).sort()) {
      if (isGitMetadataPath(name)) continue;
      const path = `${dir}/${name}`;
      // An entry can go between the two calls, as the file of a save does.
      const stat = await statIfExists(this.fs, path).catch(orSkip(path));
      if (stat) entries.push({ name, path, stat });
      else if (
        options.contentBase !== undefined &&
        !(await this.fs.promises.lstat(path)).isSymbolicLink()
      ) {
        // Only a dangling link can be skipped without losing listed content.
        throw new Error(`Could not read ${join(options.contentBase, name)}`);
      }
    }
    return entries;
  }

  /**
   * The names in a folder, without the files that a save is still writing. One
   * that was committed belongs to the project and stays. All names stay when Git
   * cannot tell, because hiding a file of the author is worse than showing one
   * of a save.
   * @param isArchive Fails instead when Git cannot tell which files belong in.
   */
  private async listWithoutUnfinished(
    dir: string,
    isArchive = false,
  ): Promise<string[]> {
    const names = (await this.fs.promises.readdir(dir)).map(String);
    if (!this.hidesUnfinished(dir)) return names;
    const unfinished = new Set<string>();
    for (const name of names) {
      if (
        isUnfinishedSave(name) &&
        (await statIfExists(this.fs, join(dir, name)))?.isFile()
      )
        unfinished.add(name);
    }
    if (!unfinished.size) return names;

    try {
      const isTracked = await this.readTracked(dir);
      return names.filter(
        (name) => !unfinished.has(name) || isTracked(join(dir, name)),
      );
    } catch (error) {
      rethrowStall(error);
      console.error('Could not read which files are in Git:', error);
      if (!isArchive) return names;
      throw new AuthorError(
        `No archive was made, because the Git data of the project cannot be read. It would tell whether "${unfinished.values().next().value}" is your file. If you do not need that file, remove it and try again.`,
      );
    }
  }

  /** Whether the browser puts the files of a save beside the files of a path. */
  hidesUnfinished = (path: string) =>
    !this.isElectron && this.folders.isOpen(path);

  /** A staged deletion still belongs to the current commit. */
  private async readTracked(path: string) {
    const dir = this.folders.rootOf(path);
    const repo = { fs: this.getFs(), dir, gitdir: getGitDirectory(dir) };
    const files = new Set(await git.listFiles(repo));
    const head = await git
      .resolveRef({ ...repo, ref: 'HEAD' })
      .catch((error: unknown) => {
        if (hasErrorCode(error, 'NotFoundError')) return undefined;
        throw error;
      });
    if (head)
      for (const file of await git.listFiles({ ...repo, ref: head }))
        files.add(file);
    return (entry: string) => files.has(relative(dir, entry));
  }

  /**
   * Refuses a file with the name of an unfinished save, unless Git knows it.
   * Nothing would show it, so it would be lost to its author.
   */
  assertShownName = async (path: string) => {
    if (!isUnfinishedSave(path) || !this.hidesUnfinished(path)) return;
    if ((await this.readTracked(path))(path)) return;
    throw new AuthorError(
      `${relative(this.folders.rootOf(path), path)} has a name the app uses for temporary files. Rename it and try again.`,
    );
  };

  /**
   * Adds files to Git under their new paths before they move, when their names
   * are those of a save. Such a file is only shown while Git knows it, so it
   * would be missing from the next commit.
   * @param files The files that move, relative to the source.
   * @returns What to do once the move has worked, or has been undone.
   */
  private async trackMove(source: string, target: string, files: string[]) {
    const unfinished = files.filter((file) =>
      isUnfinishedSave(join(source, file)),
    );
    if (unfinished.length === 0 || !this.hidesUnfinished(source))
      return { finish: async () => undefined, undo: async () => undefined };

    const dir = this.folders.rootOf(source);
    const repo = { fs: this.getFs(), dir, gitdir: getGitDirectory(dir) };
    const inProject = (path: string) => path.slice(dir.length + 1);
    const targets = new Map(
      unfinished.map((file) => [
        inProject(join(source, file)),
        inProject(join(target, file)),
      ]),
    );
    const tracked: { from: string; to: string; oid: string; mode: number }[] =
      await git.walk({
        ...repo,
        trees: [git.STAGE()],
        map: async (from, [entry]) => {
          const to = targets.get(from);
          if (!to || !entry) return undefined;
          const [oid, mode] = [await entry.oid(), await entry.mode()];
          return { from, to, oid, mode };
        },
      });
    const remove = async (paths: string[]) => {
      for (const filepath of paths) await git.remove({ ...repo, filepath });
    };
    for (const { to: filepath, oid, mode } of tracked)
      await git.updateIndex({ ...repo, filepath, oid, mode, add: true });
    return {
      finish: () => remove(tracked.map(({ from }) => from)),
      undo: () => remove(tracked.map(({ to }) => to)),
    };
  }

  /** Moves one file of a project. */
  private async moveSingleFile(source: string, target: string) {
    const inGit = await this.trackMove(source, target, ['']);
    try {
      await this.fs.promises.rename(source, target);
    } catch (error) {
      // The copy of a stalled move is complete, so Git keeps knowing it.
      if (!(error instanceof StalledMoveError && error.isMoved))
        await inGit.undo();
      throw error;
    }
    await inGit.finish();
  }

  /** Lists a folder. A link is neither a file nor a directory here. */
  async listEntries(dir: string): Promise<DirEntry[]> {
    if (this.isElectron) return desktopFile(window.fsApi.readdir(dir));

    const entries: DirEntry[] = [];
    for (const name of await this.listWithoutUnfinished(dir)) {
      const stat = await this.fs.promises.lstat(join(dir, name));
      entries.push({
        name,
        isFile: stat.isFile(),
        isDirectory: stat.isDirectory(),
      });
    }
    return entries;
  }

  /**
   * Refuses to copy or rename a link, or what is reached through one, because
   * the files behind it can be outside the project. A folder lists a link as
   * neither a file nor a directory.
   */
  private async assertNoLink(
    repoPath: string,
    source: string,
    action: 'copied' | 'renamed',
  ) {
    const check = (entry: DirEntry, path: string) => {
      if (!entry.isFile && !entry.isDirectory)
        throw new AuthorError(
          `"${relative(repoPath, path)}" is a link to another place, so it cannot be ${action}. Nothing was changed.`,
        );
    };
    let current = repoPath;
    let isFolder = false;
    for (const part of relative(repoPath, source).split('/')) {
      const entries = await this.listEntries(current);
      const entry = entries.find(({ name }) => name === part);
      current = join(current, part);
      if (entry) check(entry, current);
      isFolder = Boolean(entry?.isDirectory);
    }
    if (action === 'copied' || !isFolder) return;

    // A copy leaves the links in a folder out. A rename removes the folder in
    // the end, so there each link in it would be lost.
    const folders = [source];
    for (const folder of folders) {
      for (const entry of await this.listEntries(folder)) {
        const path = join(folder, entry.name);
        check(entry, path);
        if (entry.isDirectory) folders.push(path);
      }
    }
  }

  /**
   * Removes what a failed paste made, so that no half folder stays. A file that
   * someone else added or changed meanwhile stays, with the folders it is in.
   * @param made What the paste made, in that order.
   */
  private async removePartialCopy(
    repoPath: string,
    folder: string,
    made: PastedEntry[],
    reason: unknown,
  ) {
    if (made.length === 0) return;
    for (const { path, fileState } of [...made].reverse()) {
      try {
        if (fileState === undefined) await this.removeEmptyFolder(path);
        else {
          const now = await statIfExists(this.fs, path);
          if (now && stateOf(now) === fileState)
            await this.fs.promises.unlink(path);
        }
      } catch (error) {
        console.error(`Could not remove the copied ${path}:`, error);
        // Each further call would wait for the same disk again.
        if (
          error instanceof StalledWriteError ||
          error instanceof StalledReadError
        )
          break;
      }
    }
    // A folder that cannot be looked at is not known to be gone.
    const isLeft = await statIfExists(this.fs, folder).catch(() => true);
    if (!isLeft) return;
    console.error(`Could not copy to ${folder}:`, reason);
    throw new AuthorError(
      `"${basename(folder)}" could not be copied, and a part of the copy is left in "${relative(repoPath, folder)}". Another program may have saved files there, so look at them before you delete that folder.`,
    );
  }

  /** Returns the files that are not known to be gone. */
  private async filesStillThere(files: string[]) {
    // All are looked at together, so a disk that stalls is waited for once.
    const areThere = await Promise.all(
      files.map((file) => statIfExists(this.fs, file).catch(() => true)),
    );
    return files.filter((_, index) => areThere[index]);
  }

  private async removeEmptyFolder(folder: string) {
    // The folder removal of the desktop file system also removes what is inside.
    if (this.isElectron)
      await desktopFile(window.fsApi.removeEmptyFolder(folder));
    else await this.fs.promises.rmdir(folder);
  }

  /**
   * Copies the raw bytes of every regular file in a folder, without git
   * metadata. Links and other special entries are left out. Only the id and the
   * paths of a course are changed on the way, so that no copy ever has the old
   * ones on disk.
   * @param kept Gets each written course file that could not be changed.
   * @param made Gets each folder and file as it is made. With it, the copy only
   * uses names that are free, and stops at one that is taken.
   */
  private async copyFolderContent(
    repoPath: string,
    src: string,
    dest: string,
    kept: KeptInCopy,
    made?: PastedEntry[],
  ) {
    // A folder pasted where it already is has nothing to copy.
    if (src === dest) return;

    const fs = this.fs.promises;
    const folders = [''];
    const files: string[] = [];

    // The whole folder is listed before the first write, so that a folder
    // copied into itself does not copy its own copy again without end.
    for (const folder of folders) {
      for (const entry of await this.listEntries(join(src, folder))) {
        if (isGitMetadataPath(entry.name)) continue;
        if (entry.isDirectory) folders.push(join(folder, entry.name));
        else if (entry.isFile) files.push(join(folder, entry.name));
      }
    }

    for (const file of files) await this.assertShownName(join(dest, file));

    const inProject = (path: string) => relative(repoPath, path);
    const toNewPaths = (names: string[]) =>
      new Set(names.map((name) => inProject(join(dest, name))));
    const copied = { files: toNewPaths(files), folders: toNewPaths(folders) };

    // Inside the source, a copied file can replace a deeper file that is still
    // to be copied. The deepest files go first so that each is read in time.
    if (dest.startsWith(`${src}/`)) files.reverse();

    if (made) await this.createDirRecursive(dirname(dest));
    for (const folder of folders) {
      const to = join(dest, folder);
      if (!made) {
        await this.createDirRecursive(to);
        continue;
      }
      try {
        await fs.mkdir(to);
      } catch (error) {
        await this.assertFreeTarget(join(src, folder), to);
        throw error;
      }
      made.push({ path: to });
    }
    for (const file of files) {
      const from = join(src, file);
      const to = join(dest, file);
      if (basename(file) === RC5_FILENAME) {
        const bytes = await this.readFileBytes(from);
        const course = toCopiedCourse(bytes, {
          ...copied,
          from: inProject(dirname(from)),
          to: inProject(dirname(to)),
        });
        if (made) await this.assertFreeTarget(from, to);
        await fs.writeFile(to, course.content);
        if (course.isIdKept) kept.ids.push(to);
        if (course.arePathsKept) kept.paths.push(to);
      } else if (this.isElectron) {
        // The desktop app copies on disk, so a large file is never loaded here.
        await desktopFile(
          window.fsApi.copyFile(from, to, false, Boolean(made)),
        );
      } else {
        const content = await fs.readFile(from);
        if (made) await this.assertFreeTarget(from, to);
        await fs.writeFile(to, content);
      }
      if (made) made.push({ path: to, fileState: stateOf(await fs.stat(to)) });
    }
  }

  copyFile = async (srcPath: string, destDirPath: string): Promise<void> => {
    const fileName = srcPath.split('/').pop();
    if (!fileName) throw new Error('Invalid file path');

    const destPath = path.join(destDirPath, fileName);
    await this.assertShownName(destPath);
    if (this.isElectron) {
      // The desktop app copies on disk and makes the folder, so a large file
      // is never loaded here. The copy is an ordinary new file, so that the
      // author can edit it also when its source is read only.
      await desktopFile(window.fsApi.copyFile(srcPath, destPath, true, true));
      return;
    }
    const content = await this.fs.promises.readFile(srcPath);
    await this.createDirRecursive(destDirPath); // Ensure destination dir exists
    await this.assertFreeTarget(srcPath, destPath);
    await this.fs.promises.writeFile(destPath, content);
  };

  private readFileBytes = async (path: string): Promise<Uint8Array> => {
    const bytes = await this.fs.promises.readFile(path);
    return typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  };

  /** Copies a file, and fails when the copy does not hold the same bytes. */
  private async copyVerified(from: string, to: string) {
    const size = (await this.fs.promises.stat(from)).size;
    const bytes = await this.readFileBytes(from);
    await this.fs.promises.writeFile(to, bytes);
    if (bytes.length !== size || !(await this.isSameFile(from, to)))
      throw new Error(`Could not verify the copy of ${from}`);
  }

  private async isSameFile(first: string, second: string | Uint8Array) {
    if (typeof second === 'string') {
      const stat = await statIfExists(this.fs, second);
      if (!stat?.isFile()) return false;
    }
    const [a, b] = [
      await this.readFileBytes(first),
      typeof second === 'string' ? await this.readFileBytes(second) : second,
    ];
    return a.length === b.length && a.every((byte, at) => byte === b[at]);
  }

  /**
   * Removes a file that was copied. It stays when it is not the same as its
   * copy, or when there is no copy any more.
   * @returns Whether the file is gone.
   */
  private async removeCopied(file: string, copy: string | Uint8Array) {
    // The folder compares the two as a part of the removal, after every save.
    if (this.folders.isOpen(file)) return this.folders.removeCopied(file, copy);
    if (!(await statIfExists(this.fs, file))) return true;
    if (!(await this.isSameFile(file, copy))) return false;
    await this.fs.promises.unlink(file);
    return true;
  }

  /**
   * Removes a folder that was copied, except for what is not in its copy.
   * @param isMoved Whether it is the old folder of a move.
   * @param courseFile What its course file holds, when that of the copy differs.
   */
  private async removeCopiedFolder(
    source: string,
    copy: string,
    files: string[],
    folders: string[],
    isMoved = false,
    courseFile?: Uint8Array,
  ) {
    const kept: string[] = [];
    for (const file of files) {
      const [from, to] = [join(source, file), join(copy, file)];
      const isCourseFile = courseFile && file === RC5_FILENAME;
      const isGone =
        isCourseFile && (await statIfExists(this.fs, to))
          ? await this.removeCopied(from, courseFile)
          : await this.removeCopied(from, to);
      if (!isGone) kept.push(join(basename(source), file));
    }
    if (kept.length > 0) throw new KeptFileError(kept, basename(copy), isMoved);
    // A new entry stops the removal of its folder.
    for (const folder of [...folders].reverse()) {
      const dir = join(source, folder);
      if (await statIfExists(this.fs, dir)) await this.fs.promises.rmdir(dir);
    }
  }

  /**
   * @param courseText What the course file holds in the new folder. The page can
   * end during the removals, so it names the new paths before the first one.
   */
  private async moveLocalFolder(
    source: string,
    target: string,
    courseText?: string,
  ) {
    const fs = this.fs.promises;
    const folders = [''];
    const files: string[] = [];
    let courseFiles: { old: Uint8Array; new: Uint8Array } | undefined;
    /**
     * Removes the folder that is not kept. When the browser does not answer, the
     * removal ends after the answer, and this fails.
     * @param finish What follows on a removal that ends late.
     * @param stall A change that is still in the way of the removal.
     */
    const keepOnly = async (
      kept: string,
      other: string,
      finish?: () => Promise<void>,
      stall?: StalledWriteError,
    ) => {
      const isMoved = kept === target;
      const remove = () =>
        this.removeCopiedFolder(
          other,
          kept,
          files,
          folders,
          isMoved,
          courseFiles?.[isMoved ? 'old' : 'new'],
        );
      try {
        if (stall) throw stall;
        await remove();
      } catch (error) {
        if (!(error instanceof StalledWriteError)) throw error;
        const repair = this.folders.repairAfter(
          error.settled,
          other,
          async () => {
            await remove();
            await finish?.();
          },
        );
        throw new StalledMoveError(
          basename(other),
          basename(kept),
          repair,
          isMoved,
        );
      }
    };

    // While an earlier move is still removing files, a copy would lack some.
    this.folders.assertSettled(source);
    // Only a newly created folder belongs to this move.
    if (await statIfExists(this.fs, target)) {
      throw new Error(`Destination already exists: ${target}`);
    }
    if (courseText !== undefined)
      courseFiles = {
        old: await this.readFileBytes(join(source, RC5_FILENAME)),
        new: new TextEncoder().encode(courseText),
      };
    await fs.mkdir(target);
    let inGit: Awaited<ReturnType<typeof this.trackMove>>;
    try {
      for (const folder of folders) {
        for (const name of await fs.readdir(join(source, folder))) {
          const entry = join(folder, name.toString());
          const from = join(source, entry);
          const to = join(target, entry);
          const stat = await fs.stat(from);
          if (stat.isDirectory()) {
            folders.push(entry);
            await fs.mkdir(to);
          } else if (stat.isFile()) {
            // What is left of a course must not open as one, so this goes first.
            if (entry === RC5_FILENAME) files.unshift(entry);
            else files.push(entry);
            if (entry !== RC5_FILENAME || !courseFiles)
              await this.copyVerified(from, to);
          } else {
            throw new Error(`Cannot move ${entry}`);
          }
        }
      }
      if (courseFiles)
        await fs.writeFile(join(target, RC5_FILENAME), courseFiles.new);
      inGit = await this.trackMove(source, target, files);
    } catch (error) {
      const stall = error instanceof StalledWriteError ? error : undefined;
      await keepOnly(source, target, undefined, stall);
      throw error;
    }

    try {
      await keepOnly(target, source, inGit.finish);
    } catch (error) {
      if (error instanceof StalledWriteError || error instanceof KeptFileError)
        throw error;
      await this.restoreFolder(
        source,
        target,
        files,
        folders,
        courseFiles?.old,
      );
      await keepOnly(source, target, inGit.undo);
      await inGit.undo();
      throw error;
    }
    await inGit.finish();
  }

  /** Puts back what a folder lacks after its removal stopped. */
  private async restoreFolder(
    source: string,
    copy: string,
    files: string[],
    folders: string[],
    courseFile?: Uint8Array,
  ) {
    try {
      for (const folder of folders) {
        const dir = join(source, folder);
        if (!(await statIfExists(this.fs, dir)))
          await this.fs.promises.mkdir(dir);
      }
      // The course file comes last, so that a half restored course is not listed.
      const isCourseFile = (file: string) => Number(file === RC5_FILENAME);
      for (const file of [...files].sort(
        (a, b) => isCourseFile(a) - isCourseFile(b),
      )) {
        const [from, to] = [join(copy, file), join(source, file)];
        if (await statIfExists(this.fs, to)) continue;
        if (courseFile && file === RC5_FILENAME)
          await this.fs.promises.writeFile(to, courseFile);
        else await this.copyVerified(from, to);
      }
    } catch {
      // The copy stays until everything is back.
      throw new Error(
        `Could not restore ${source}. The complete copy is at ${copy}.`,
      );
    }
  }

  /**
   * Moves a file or folder to a new location within the same repository.
   *
   * @param repoName - The name of the repository.
   * @param srcPath - The current path of the file/folder to move (relative to the repo root).
   * @param destPath - The new path for the file/folder (relative to the repo root).
   * @param courseText - What the course file holds after the move of a course folder.
   */
  mvFile = async (
    repoName: string,
    srcPath: string,
    destPath: string,
    courseText?: string,
  ): Promise<void> => {
    if (this.savesTogether(join('/', repoName))) {
      return this.inOneSave(join('/', repoName), (files) =>
        files.mvFile(repoName, srcPath, destPath, courseText),
      );
    }
    try {
      const fullSrcPath = join('/', repoName, srcPath);
      const fullDestPath = join('/', repoName, destPath);
      const srcStat = await this.fs.promises.stat(fullSrcPath);
      const localFolder =
        this.isPickedPath(fullSrcPath) && srcStat.isDirectory();
      if (localFolder && fullDestPath.startsWith(fullSrcPath + '/')) {
        throw new Error('Cannot move a folder inside itself.');
      }

      await this.createDirRecursive(dirname(fullDestPath));
      if (localFolder) {
        await this.moveLocalFolder(fullSrcPath, fullDestPath, courseText);
      } else {
        await this.moveSingleFile(fullSrcPath, fullDestPath);
        if (courseText !== undefined)
          await this.fs.promises.writeFile(
            join(fullDestPath, RC5_FILENAME),
            courseText,
          );
      }
    } catch (error) {
      console.error(
        `Error moving file or folder from ${srcPath} to ${destPath}:`,
        error,
      );
      throw error;
    }
  };

  /**
   * renames a repository.
   *
   * @param repoName - The name of the repository.
   * @param srcPath - The current path of the file/folder to move (relative to the repo root).
   * @param destPath - The new path for the file/folder (relative to the repo root).
   */
  renameRepo = async (
    srcR: RepoAccessObject,
    destR: RepoAccessObject,
  ): Promise<void> => {
    try {
      const fullSrcPath = getRepoPath(srcR);
      const fullDestPath = getRepoPath(destR);

      // Ensure source exists
      const srcStat = await this.fs.promises
        .stat(fullSrcPath)
        .catch(() => null);
      if (!srcStat) {
        console.error(`Source path does not exist: ${fullSrcPath}`);
        return;
      }
      // Perform the move
      await this.fs.promises.rename(fullSrcPath, fullDestPath);
    } catch (error) {
      this.logFailure(
        `Error moving file or folder from ${srcR.repoName} to ${destR.repoName}:`,
        error,
      );
    }
  };

  /**
   * Writes a file, ensuring directories exist.
   * @param isNew Whether a file that is there already stays, and this fails.
   */
  createFile = async (
    r: RepoAccessObject,
    filePath: string,
    content: string | Uint8Array,
    isNew = false,
  ) => {
    try {
      const repoPath = getRepoPath(r);
      const fullPath = join(repoPath, filePath);

      const dirPath = fullPath.substring(0, fullPath.lastIndexOf('/'));

      await this.assertShownName(fullPath);
      await this.inOneSave(fullPath, async (files) => {
        await files.createDirRecursive(dirPath);
        await files.fs.promises.writeFile(
          fullPath,
          content,
          isNew ? { flag: 'wx' } : undefined,
        );
      });
    } catch (error) {
      console.error('Error writing file:', error);
      throw error;
    }
  };

  // Function to create a directory
  createDir = async (r: RepoAccessObject, dirPath: string) => {
    const repoPath = getRepoPath(r);
    const fullPath = join(repoPath, dirPath);
    try {
      await this.inOneSave(fullPath, (files) =>
        files.createDirRecursive(fullPath),
      );
    } catch (error) {
      console.error('Error creating dir:', error);
      throw error;
    }
  };

  splitLastOccurrence = (path: string): [string, string] => {
    const lastIndex = path.lastIndexOf('/');
    if (lastIndex === -1) return ['', path]; // No slash found, return as is
    return [path.substring(0, lastIndex), path.substring(lastIndex + 1)];
  };

  /**
   * Refuses a target that is taken, so that a rename or a paste never merges
   * into or replaces what is there. A case-insensitive disk also finds the
   * source under a name that differs only in case, and that name is free.
   */
  private async assertFreeTarget(source: string, target: string) {
    if (!(await statIfExists(this.fs, target))) return;

    const name = basename(target);
    const isCaseOnly =
      source !== target && source.toLowerCase() === target.toLowerCase();
    if (isCaseOnly) {
      const names = await this.fs.promises.readdir(dirname(target));
      if (!names.some((entry) => entry.toString() === name)) return;
    }
    throw new AuthorError(
      `A file or folder named "${name}" already exists there. Nothing was changed.`,
    );
  }

  /** Moves a file or folder by copying it and then removing the source. */
  private async moveByCopy(source: string, target: string) {
    if ((await this.fs.promises.stat(source)).isFile()) {
      // A picked folder checks that nobody changed the file meanwhile.
      if (this.folders.isOpen(source))
        return this.fs.promises.rename(source, target);
      const content = await this.fs.promises.readFile(source);
      await this.fs.promises.writeFile(target, content);
      await this.fs.promises.rm(source);
    } else if (this.isPickedPath(source)) {
      await this.moveLocalFolder(source, target);
    } else {
      await this.copyRecursive(source, target);
      await this.clearDirectory(source);
      await this.fs.promises.rmdir(source);
    }
  }

  /**
   * Changes only the case of a name. A case-insensitive disk sees both names as
   * one entry, so the entry goes through a free temporary name, which works on
   * every disk.
   */
  private async renameCase(source: string, target: string) {
    const name = join(dirname(source), `.${basename(source)}.renaming`);
    let copy = name;
    for (let count = 1; await statIfExists(this.fs, copy); count++)
      copy = `${name}-${count}`;

    const operation = randomUuid();
    const forget = await this.recordTemporaryName(
      copy,
      [source, target],
      operation,
    );
    let otherName = basename(source);
    try {
      const isFile = (await this.fs.promises.stat(source)).isFile();
      if (isFile && this.folders.isOpen(source)) {
        await this.folders.moveThrough(source, copy, target);
      } else {
        await this.moveByCopy(source, copy);
        otherName = basename(target);
        await this.moveByCopy(copy, target);
      }
    } catch (error) {
      debugLogError(`Could not finish the rename to ${target}: ${error}`);
      const undo = async () => {
        if (!(await this.putBack(copy, source, target)))
          throw new FileRenameError(
            basename(target),
            otherName,
            basename(copy),
          );
        await forget();
      };
      if (error instanceof StalledWriteError) {
        // The folder reports an undo that fails, and nobody waits for it here.
        // The next opening of the project then tries again.
        pendingRemovals.add(operation);
        this.folders
          .repairAfter(error.settled, copy, undo)
          .finally(() => pendingRemovals.delete(operation))
          .catch(() => undefined);
      } else await undo();
      if (
        error instanceof StalledMoveError &&
        basename(error.complete) === basename(copy)
      )
        error.message += ` "${basename(source)}" gets its old name back then.`;
      throw error;
    }
    await forget();
  }

  /** A directory copy must still contain the same names and complete files. */
  private async renameDigest(path: string): Promise<string> {
    const fs = this.fs.promises;
    if ((await fs.stat(path)).isFile())
      return 'file/' + contentDigest(await this.readFileBytes(path));
    const entries = [];
    for (const name of (await fs.readdir(path)).map(String).sort()) {
      entries.push([name, await this.renameDigest(join(path, name))]);
    }
    return (
      'folder/' +
      contentDigest(new TextEncoder().encode(JSON.stringify(entries)))
    );
  }

  private async recordTemporaryName(
    copy: string,
    [from, to]: [string, string],
    operation: string,
  ) {
    if (!this.folders.isOpen(copy)) return async () => undefined;
    const root = this.folders.rootOf(copy);
    const recent = this.recentFolders.get(root);
    if (!recent) return async () => undefined;
    const { id, folder } = recent;
    const record: TemporaryName = {
      version: 1,
      operation,
      folder,
      copy: relative(root, copy),
      originals: [relative(root, from), relative(root, to)],
      digest: await this.renameDigest(from),
    };
    await saveTemporaryNames(id, [...(await readTemporaryNames(id)), record]);
    return async () => {
      const names = await readTemporaryNames(id);
      await saveTemporaryNames(
        id,
        names.filter((name) => name.operation !== record.operation),
      );
    };
  }

  private async removeLeftCopies(
    root: string,
    folder: FileSystemDirectoryHandle,
    id: string,
    names: TemporaryName[],
  ) {
    // A page can close during repair or before it shows the warning.
    if (names.some((record) => !record?.tried)) {
      const tried = names.map((record) => ({ ...record, tried: true }));
      await saveTemporaryNames(id, tried).catch((error) => {
        // Without a stored attempt a repair could run twice, so only warn.
        console.error('Could not record the rename repair:', error);
        names = tried;
      });
    }
    const warnings: string[] = [];
    for (const record of names) {
      if (
        !isCaseRename(record) ||
        !(await withTimeout(
          'checking the rename folder',
          record.folder.isSameEntry(folder),
          HANDLE_PROBE_MS,
        ).catch(() => false))
      )
        continue;
      const [from, to] = record.originals;
      const copy = join(root, record.copy);
      const source = join(root, from);
      const target = join(root, to);
      if (!(await statIfExists(this.fs, copy))) continue;
      const present = (await this.fs.promises.readdir(dirname(source))).map(
        String,
      );
      const other = present.includes(basename(target)) ? to : from;
      if (
        !record.tried &&
        (await this.renameDigest(copy)) === record.digest &&
        (await this.putBack(copy, source, target, record.operation))
      )
        continue;
      if (present.includes(basename(other))) {
        warnings.push(
          `A rename was not finished. Both ${other} and ${record.copy} are kept. Keep the one you want and delete the other.`,
        );
      } else {
        warnings.push(
          `A rename was not finished. Check ${record.copy} before renaming it to ${from}.`,
        );
      }
    }
    return warnings;
  }

  /**
   * Gives a file or folder what only its temporary copy has, and removes the
   * copy. It gets its old name, which the course knows, unless it has the new one.
   * @param recovery On reopening even an empty original is an author's file.
   * @returns Whether the copy is gone.
   */
  private async putBack(
    copy: string,
    source: string,
    target: string,
    recovery?: string,
  ) {
    const fs = this.fs.promises;
    try {
      const root = await statIfExists(this.fs, copy);
      if (!root) return true;
      const files = root.isDirectory() ? [] : [''];
      const folders = root.isDirectory() ? [''] : [];
      // A disk that ignores case also finds the old name under the new one.
      const isRenamed = (await fs.readdir(dirname(target))).some(
        (name) => name.toString() === basename(target),
      );
      const original = isRenamed ? target : source;

      for (const folder of folders) {
        const dir = join(original, folder);
        if (!(await statIfExists(this.fs, dir))) await fs.mkdir(dir);
        for (const name of await fs.readdir(join(copy, folder))) {
          const entry = join(folder, name.toString());
          const stat = await fs.stat(join(copy, entry));
          (stat.isDirectory() ? folders : files).push(entry);
        }
      }
      for (const file of files) {
        const [from, to] = [join(copy, file), join(original, file)];
        const { size } = await fs.stat(from);
        const there = await statIfExists(this.fs, to);
        // A page that ends while it makes a file leaves an empty one.
        if (!there || (!recovery && there.size === 0 && size > 0))
          await this.copyVerified(from, to);
        else if (recovery) {
          if (
            pendingRemovals.has(recovery) ||
            !(await this.isSameFile(from, to))
          )
            return false;
        } else if (size === 0) await fs.unlink(from);
      }

      await this.removeCopiedFolder(copy, original, files, folders);
      return true;
    } catch (error) {
      rethrowStall(error);
      console.error(`Could not remove the temporary copy ${copy}:`, error);
      return false;
    }
  }

  renameFileOrFolder = async (
    r: RepoAccessObject,
    oldPath: string,
    newName: string,
  ): Promise<void> => {
    const repoPath = getRepoPath(r);
    if (this.savesTogether(repoPath)) {
      return this.inOneSave(repoPath, (files) =>
        files.renameFileOrFolder(r, oldPath, newName),
      );
    }
    try {
      const fullOldPath = join(repoPath, oldPath);

      const parentDir = dirname(fullOldPath);

      const fullNewPath = join('/', parentDir, newName);

      if (this.isElectron)
        await this.assertNoLink(repoPath, fullOldPath, 'renamed');
      // Ensure the old file/folder exists
      const stat = await this.fs.promises.stat(fullOldPath);
      await this.assertFreeTarget(fullOldPath, fullNewPath);
      if (stat.isFile()) await this.assertShownName(fullNewPath);

      if (this.isInSave) {
        // Browser storage tells names apart by case and moves them in one step.
        await this.fs.promises.rename(fullOldPath, fullNewPath);
        return;
      }

      if (fullOldPath.toLowerCase() !== fullNewPath.toLowerCase()) {
        await this.moveByCopy(fullOldPath, fullNewPath);
        return;
      }

      await this.renameCase(fullOldPath, fullNewPath);
    } catch (error) {
      console.error('Error renaming file or folder:', error);
      throw error;
    }
  };

  readFileContent = async (
    r: RepoAccessObject,
    filePath: string,
  ): Promise<{ content: string | Uint8Array; type: string } | null> => {
    try {
      const repoPath = getRepoPath(r);

      const fullPath = join(repoPath, filePath);
      const content = await this.fs.promises.readFile(fullPath);

      const fileType = filePath.split('.').pop() || 'plaintext';
      return { content, type: fileType };
    } catch (error) {
      rethrowStall(error);
      // Only log unexpected errors (ENOENT is expected when checking if files exist)
      if (!hasErrorCode(error, 'ENOENT')) {
        console.error('Error reading file:', error);
      }
      return null;
    }
  };

  blobImageFile = async (
    r: RepoAccessObject,
    filePath: string,
    fileType: string,
  ): Promise<Blob | MediaSource | null> => {
    try {
      const content = await this.readFileContent(r, filePath);
      if (content === null) return null;

      if (content.content instanceof Uint8Array) {
        const blob = new Blob([new Uint8Array(content.content)], {
          type: fileType,
        });
        return blob;
      } else {
        return null;
      }
    } catch (error) {
      console.error('Error blobbing image:', error);
      return null;
    }
  };

  fileExists = async (
    r: RepoAccessObject,
    filePath: string,
  ): Promise<boolean> => {
    try {
      const fullPath = join(getRepoPath(r), filePath);
      const stat = await this.fs.promises.stat(fullPath);
      return stat.isFile();
    } catch (error) {
      rethrowStall(error);
      return false;
    }
  };

  /**
   * Lists the names of all files (non-directory entries) in a directory
   * within the given repository.
   *
   * @param r - The repository access object identifying which repo to read from.
   * @param path - The directory path relative to the repository root.
   * @returns A promise resolving to an array of file names (not full paths)
   * contained directly within the directory. Subdirectories are excluded.
   *
   * @throws Will throw an error if the directory does not exist or if the
   * given path points to a file rather than a directory.
   */
  listDirectoryFiles = async (
    r: RepoAccessObject,
    path: string,
  ): Promise<string[]> => {
    const repoPath = getRepoPath(r);
    const fullPath = join(repoPath, path);

    if (!(await this.dirExists(fullPath))) {
      throw new Error(`Directory does not exist: ${fullPath}`);
    }

    const entries = await this.readEntries(fullPath, {
      mustBeComplete: false,
      isArchive: false,
    });
    return entries.flatMap(({ name, stat }) => (stat.isFile() ? [name] : []));
  };

  getFileContent = async (
    r: RepoAccessObject,
    filePath: string,
    mode?: 'preview',
  ): Promise<FileContent | null> => {
    try {
      const res = await this.readFileContent(r, filePath);
      if (res === null) {
        return null;
      }
      const content = res.content;

      if (
        /\.(png|jpg|jpeg|gif)$/i.test(filePath) &&
        typeof content !== 'string'
      ) {
        const blob = new Blob([new Uint8Array(content)], { type: 'image/png' });
        return { type: 'image', content: URL.createObjectURL(blob) };
      }

      // A lossy preview could overwrite the file when the author saves it.
      const preview = mode === 'preview';
      const binary = { type: 'binary', content: '' };
      if (preview && /\.(mp3|mp4|pdf|zip|webp)$/i.test(filePath)) return binary;
      let text: string;
      try {
        text =
          typeof content === 'string'
            ? content
            : new TextDecoder('utf-8', { fatal: preview }).decode(content);
      } catch (error) {
        if (preview) return binary;
        throw error;
      }
      if (preview && text.includes('\0')) return binary;
      return {
        type: filePath.endsWith('.json') ? 'json' : 'plaintext',
        content: text,
      };
    } catch (error) {
      rethrowStall(error);
      debugLog('Error reading file:', error);
      if (mode === 'preview') return null;
      return { content: '', type: 'plaintext' };
    }
  };
}

// Time spent in a native picker is independent of the work to open the project.
async function chooseFolder<T>(
  pick: () => Promise<T>,
  onPicking?: (active: boolean) => void,
) {
  onPicking?.(true);
  try {
    return await pick();
  } finally {
    onPicking?.(false);
  }
}

const pickFolder = () =>
  window.showDirectoryPicker({ mode: 'readwrite', startIn: 'documents' });

export async function verifyHandlePermission(
  fileHandle: FileSystemDirectoryHandle,
) {
  return (
    (await fileHandle.queryPermission({ mode: 'readwrite' })) === 'granted'
  );
}

export type FileContent = {
  content: string;
  type: string;
};
