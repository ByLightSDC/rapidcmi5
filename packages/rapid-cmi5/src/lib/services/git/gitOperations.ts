import {
  errorMessage,
  gitErrorData,
  hasErrorCode,
  RemoteChangeError,
  stagingFailureMessage,
  StagingNotConfirmedError,
} from './gitErrors';
import {
  FileStatus,
  getFileStatus,
  mapGitStatus,
  stagedStatuses,
} from './StatusMatrix';
import { SaveNotConfirmedError } from '../storage/browserStore';
import { GitFS, statIfExists } from '../storage/fileSystem';
import {
  getFailedMergePath,
  getGitDirectory,
  isGitMetadataPath,
  isUnfinishedSave,
} from './gitMetadata';
import { withTimeout } from '../storage/withTimeout';
import { AuthorError } from '../course/authorError';
import { runPull } from '../course/exclusiveSave';
import {
  mergeRefusal,
  openMergeMessage,
  signInRefusedMessages,
} from './pullMessages';
import {
  applyIncoming,
  commitStaged,
  isRefusedCall,
  fetchIncoming,
  findConflicts,
  finishMerge,
  type Incoming,
  markUnmerged,
  markUnmergedFile,
  type PullOutcome,
  readOpenMerge,
  type RemoteTarget,
  requestOptions,
  stageTogether,
} from './pullRules';
import type { ModifiedFile } from './types';
import * as git from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import type { GitConfigType } from './types';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import { join } from 'path-browserify';
import { fsType, getRepoPath, RepoAccessObject } from '../storage/repository';
import { slugifyPath } from '../course/useCourseOperationsUtils';
import { repoNameInUseMessage, sandBoxName } from '../course/messages';

export { getRepoPath };

// Only the refusals defined by the app carry advice for the author.
function reportRefusal(error: unknown): never {
  if (isRefusedCall(error)) throw new AuthorError(errorMessage(error));
  throw error;
}

export class GitOperations {
  private gitFs: GitFS;
  private http: typeof http;

  constructor(gitFs: GitFS, httpPlugin?: typeof http) {
    this.gitFs = gitFs;
    this.http = httpPlugin ?? http;
  }

  cache = {};
  clearCache() {
    this.cache = {};
  }

  /** Whether browser storage keeps the files of this project. */
  private savesTogether = (r: RepoAccessObject) =>
    this.gitFs.savesTogether(getRepoPath(r));

  /**
   * Runs work that changes a project and its Git data. In browser storage, all
   * of its changes are stored together or none are. The work must only use the
   * instances that it is given.
   */
  inOneSave = async <T>(
    r: RepoAccessObject,
    work: (scoped: GitOperations, files: GitFS) => Promise<T>,
  ): Promise<T> => {
    if (!this.savesTogether(r)) return work(this, this.gitFs);
    const dir = getRepoPath(r);
    try {
      return await this.gitFs.runGitWork(dir, async () => {
        const saved = await this.gitFs.inOneSave(dir, async (files) => {
          const scoped = new GitOperations(files, this.http);
          scoped.cache = this.cache;
          return { result: await work(scoped, files), cache: scoped.cache };
        });
        this.cache = saved.cache;
        return saved.result;
      });
    } catch (error) {
      // The cache can hold an index that was not stored.
      this.clearCache();
      throw error;
    }
  };

  /**
   * Runs a change of the index. A change that fails can stay in the cached
   * index, where the next call that reads the index would write it, so the
   * cache is dropped and the index is read from storage again.
   */
  private changeIndex = async <T>(change: () => Promise<T>): Promise<T> => {
    try {
      return await change();
    } catch (error) {
      this.clearCache();
      throw error;
    }
  };

  listRepos = async (fileSystem: fsType): Promise<string[]> => {
    try {
      const raw = await this.gitFs.fs.promises.readdir(
        '/' + fileSystem.toString(),
      );
      const repos = raw.map((repo) => repo.toString());
      return repos;
    } catch (error) {
      debugLogError(`Could not list repos ${error}`);
      return [];
    }
  };

  checkSandBox = async (): Promise<boolean> => {
    try {
      const raw = await this.gitFs.fs.promises.readdir(
        '/' + fsType.inBrowser.toString(),
      );

      const folders = raw.map((folder) => folder.toString());
      return folders.some((folder) => folder === sandBoxName);
    } catch (error) {
      debugLogError(`Could not list repos ${error}`);
      return false;
    }
  };

  cloneRepo = async (
    repoDirName: string,
    fileSystemType: fsType,
    repoRemoteUrl: string,
    branch: string,
    username: string,
    password: string,
    shallowClone: boolean,
    folderKey?: string,
  ): Promise<RepoAccessObject> => {
    const cleanedName = slugifyPath(repoDirName);
    const r: RepoAccessObject = {
      repoName: cleanedName,
      fileSystemType,
      folderKey,
    };
    const dir = getRepoPath(r);

    // Only a name that is known to be free is used. A folder that cannot be read
    // may hold the work of the author.
    if (await statIfExists(this.gitFs.fs, dir)) {
      throw Error(repoNameInUseMessage);
    }

    const source = {
      http: this.http,
      url: repoRemoteUrl,
      ref: branch,
      depth: shallowClone ? 1 : undefined,
      singleBranch: true,
      onAuth: () => ({ username, password }),
    };
    if (this.savesTogether(r)) {
      await this.cloneInOneSave(r, source);
      return r;
    }

    const isPicked = await this.gitFs.makePickedProject(r);
    try {
      if (this.gitFs.isElectron) {
        await window.fsApi.cloneRepo(
          dir,
          repoRemoteUrl,
          branch,
          shallowClone,
          username,
          password,
        );
      } else {
        await this.gitFs.runGitWork(dir, () =>
          git.clone({
            ...source,
            fs: this.gitFs.getFs(),
            gitdir: getGitDirectory(dir, this.gitFs.isElectron),
            dir,
            cache: this.cache,
          }),
        );
        await this.gitFs.ignoreBrowserGitDirectory(dir);
      }
    } catch (err) {
      // If there was an error lets clean up anything that was created
      try {
        // Bounded so a stalled cleanup can't swallow the original clone error
        await withTimeout(
          'cleaning up the failed clone',
          isPicked ? this.gitFs.removeMadeProject(r) : this.gitFs.deleteRepo(r),
          30_000,
        );
      } catch (cleanupError) {
        debugLogError(String(cleanupError));
      }
      throw err;
    }

    return r;
  };

  /**
   * Clones a project into browser storage. Its history is fetched into memory,
   * because a server that does not answer must not hold the saves of the author.
   * One save then stores the project. A clone that fails has stored nothing, so
   * a folder that is there afterwards was made by another tab and is kept.
   */
  private cloneInOneSave = async (
    r: RepoAccessObject,
    source: Omit<
      Parameters<typeof git.clone>[0],
      'fs' | 'dir' | 'gitdir' | 'noCheckout'
    >,
  ): Promise<void> => {
    const dir = getRepoPath(r);
    const gitdir = getGitDirectory(dir);
    await this.gitFs.inMemory(async (memory) => {
      const fetched = { fs: memory.getFs(), gitdir };
      await git.clone({ ...source, ...fetched, dir, noCheckout: true });
      // A project without a commit has no files to check out.
      const hasCommit = await git.resolveRef({ ...fetched, ref: 'HEAD' }).then(
        () => true,
        (error: unknown) => {
          if (hasErrorCode(error, 'NotFoundError')) return false;
          throw error;
        },
      );
      await this.inOneSave(r, async (scoped, files) => {
        if (await files.dirExists(dir)) throw Error(repoNameInUseMessage);
        await memory.copyTo(files, gitdir);
        if (hasCommit) {
          const { cache } = scoped;
          await git.checkout({ fs: files.getFs(), dir, gitdir, cache });
        }
        await files.ignoreBrowserGitDirectory(dir);
      });
    });
  };

  initGitRepo = async (
    r: RepoAccessObject,
    defaultBranch = 'main',
  ): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.initGitRepo(r, defaultBranch),
      );
    }
    const dir = getRepoPath(r);

    try {
      if (this.gitFs?.isElectron) {
        await window.fsApi.gitInitRepo(dir, defaultBranch);
      } else {
        await git.init({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          defaultBranch,
        });
        await this.gitFs.ignoreBrowserGitDirectory(dir);
      }
    } catch (err) {
      debugLogError(
        `Git init failed for file system: ${r.fileSystemType}, repo: ${r.repoName}`,
      );
      throw err;
    }
  };

  private readRemotes = async (r: RepoAccessObject) => {
    const dir = getRepoPath(r);
    if (this.gitFs.isElectron) return window.fsApi.listRepoRemotes(dir);
    return git.listRemotes({
      fs: this.gitFs.getFs(),
      gitdir: getGitDirectory(dir),
      dir,
    });
  };

  listRepoRemotes = async (
    r: RepoAccessObject,
  ): Promise<{ remote: string; url: string }[]> => {
    try {
      return await this.readRemotes(r);
    } catch (error) {
      debugLogError(`Could not list remote repos ${error}`);
      return [];
    }
  };

  gitAttachRemoteRepo = async (
    r: RepoAccessObject,
    remoteUrl: string,
  ): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.gitAttachRemoteRepo(r, remoteUrl),
      );
    }
    const dir = getRepoPath(r);
    try {
      if (this.gitFs.isElectron) {
        await window.fsApi.gitAddRemote(dir, remoteUrl);
      } else {
        await git.addRemote({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          remote: 'origin',
          url: remoteUrl,
        });
      }
    } catch (error) {
      throw new Error(
        `Git add remote failed for filesystem: ${r.fileSystemType}, repo: ${r.repoName} to remote ${remoteUrl}, ${error}`,
      );
    }
  };

  gitCommits = async (r: RepoAccessObject): Promise<git.ReadCommitResult[]> => {
    const dir = getRepoPath(r);
    try {
      if (this.gitFs.isElectron) {
        return await window.fsApi.gitLog(dir);
      } else {
        return await git.log({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          cache: this.cache,
        });
      }
    } catch (error) {
      debugLogError(errorMessage(error));
      return [];
    }
  };

  /** The project as the pull rules see it. */
  private pullProject = (r: RepoAccessObject) => {
    const dir = getRepoPath(r);
    return {
      git,
      fs: this.gitFs.getFs(),
      dir,
      gitdir: getGitDirectory(dir, this.gitFs.isElectron),
    };
  };

  /**
   * Whether a merge waits for the author to finish it. The desktop window
   * cannot tell a missing file of Git from one it could not read, so its main
   * process answers.
   */
  isInMerge = async (r: RepoAccessObject): Promise<boolean> =>
    this.gitFs.isElectron
      ? window.fsApi.isInMerge(getRepoPath(r))
      : (await readOpenMerge(this.pullProject(r))).length > 0;

  /**
   * Whether a changed file holds the marks that Git puts around a conflict, or
   * null when it could not be read.
   */
  hasConflictMarks = async (
    r: RepoAccessObject,
    { name, status }: ModifiedFile,
  ): Promise<boolean | null> => {
    if (status !== 'staged_with_changes' && status !== 'modified') return false;
    const file = await this.gitFs.getFileContent(r, name);
    return file && /^<{7}[\s\S]*?={7}[\s\S]*?>{7}/m.test(file.content);
  };

  /**
   * Whether a file in this folder has a conflict to fix. An older version noted
   * only that a merge had failed, so its conflicts are looked for in the
   * changed files. Fails when it could not look at all of them.
   */
  hasConflictIn = async (
    r: RepoAccessObject,
    folder: string,
  ): Promise<boolean> => {
    const isInFolder = (file: string) =>
      folder === '.' || file.startsWith(`${folder}/`);
    const files = this.gitFs.isElectron
      ? await window.fsApi.findUnresolved(getRepoPath(r))
      : await findConflicts(this.pullProject(r), () =>
          this.readStatusRows(r, [folder]),
        );
    if (files.some(isInFolder)) return true;
    const olderNote = join(
      getRepoPath(r),
      getFailedMergePath(this.gitFs.isElectron),
    );
    if (!(await statIfExists(this.gitFs.fs, olderNote))) return false;
    for (const file of await this.gitRepoStatus(r, [folder])) {
      if (!isInFolder(file.name)) continue;
      const hasMarks = await this.hasConflictMarks(r, file);
      if (hasMarks) return true;
      if (hasMarks === null) throw new Error(`Could not read ${file.name}`);
    }
    return false;
  };

  completeMerge = async (
    r: RepoAccessObject,
    authorName: string,
    authorEmail: string,
    branch: string,
  ): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.completeMerge(r, authorName, authorEmail, branch),
      );
    }

    await this.removeDeletedNewFiles(r);
    const outcome = this.gitFs.isElectron
      ? await window.fsApi.completeMerge(
          getRepoPath(r),
          branch,
          authorName,
          authorEmail,
        )
      : await finishMerge(this.pullProject(r), {
          branch,
          author: { name: authorName, email: authorEmail },
          readStatus: () => this.readStatusRows(r),
        });
    const refusal = mergeRefusal(outcome);
    if (refusal) throw new AuthorError(refusal);
  };

  /**
   * Pulls the branch and returns what happened, also when it did not go ahead.
   * @param replaceFiles Runs the part that changes the project.
   */
  gitPull = async (
    r: RepoAccessObject,
    branch: string,
    username: string,
    password: string,
    attemptMerge: boolean,
    target: RemoteTarget,
    replaceFiles = runPull,
  ): Promise<PullOutcome> => {
    const dir = getRepoPath(r);
    const { isElectron } = this.gitFs;
    const incoming = isElectron
      ? await window.fsApi.fetchIncoming(
          dir,
          branch,
          username,
          password,
          target,
        )
      : await this.gitFs.runGitWork(dir, () =>
          fetchIncoming(this.pullProject(r), this.http, {
            branch,
            username,
            password,
            target,
          }),
        );
    if ('status' in incoming) return incoming;
    // The remote may never answer, so saves are refused only from here on. The
    // project is checked in this part, also for what was saved in between.
    return replaceFiles(() =>
      isElectron
        ? window.fsApi.applyIncoming(dir, incoming, branch, attemptMerge)
        : this.applyInBrowser(r, incoming, branch, attemptMerge),
    );
  };

  /** Brings the project to a commit that was fetched before. */
  private applyInBrowser = async (
    r: RepoAccessObject,
    incoming: Incoming,
    branch: string,
    attemptMerge: boolean,
  ): Promise<PullOutcome> => {
    try {
      return await this.inOneSave(r, (scoped) => {
        const { fs, ...project } = scoped.pullProject(r);
        return applyIncoming(
          {
            ...project,
            filesOf: () => fs,
            readStatus: () => scoped.readStatusRows(r),
          },
          incoming,
          { branch, attemptMerge },
        );
      });
    } finally {
      // The pull has written an index that the cache does not know.
      this.clearCache();
    }
  };

  gitRepoStatus = async (
    r: RepoAccessObject,
    changedFiles?: string[],
  ): Promise<ModifiedFile[]> =>
    (await this.readStatusRows(r, changedFiles))
      .map(([file, HEAD, WORKDIR, STAGE]) => ({
        name: file,
        status: getFileStatus(HEAD, WORKDIR, STAGE),
      }))
      .filter(
        (file) => file.status !== 'unmodified' && file.status !== 'unknown',
      );

  /** Reads the rows of the status matrix, leaving out the Git metadata. */
  private readStatusRows = async (
    r: RepoAccessObject,
    changedFiles?: string[],
  ): Promise<[string, number, number, number][]> => {
    const dir = getRepoPath(r);
    let status;

    if (this.gitFs.isElectron) {
      status = await window.fsApi.getStatus(dir);
    } else {
      // With no paths to walk, statusMatrix returns undefined.
      if (changedFiles?.length === 0) return [];
      status = await git.statusMatrix({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        filepaths: changedFiles,
        // A read gets its own cache, so it never writes a change that is
        // still held in the cache of a change that failed.
        cache: {},
        // This is super needed, please do not remove
        // The file system access api does not allow the . operator
        // when it is the base mounted directory
        filter: (filepath) => filepath !== '.' && !isGitMetadataPath(filepath),
        // Reading the status must not write the index, so its stat cache is
        // left as it is.
        refresh: false,
      });
    }

    if (!status) throw new Error('Could not read repository status');
    if (!this.gitFs.isElectron)
      status = await markUnmerged(this.pullProject(r), status);

    // The browser writes the files of a save into a picked folder. One counts
    // only once it was committed.
    const hidesUnfinished = this.gitFs.hidesUnfinished(dir);
    return status.filter(
      ([file, head, , stage]) =>
        !isGitMetadataPath(file) &&
        !(
          hidesUnfinished &&
          isUnfinishedSave(file) &&
          head === 0 &&
          stage === 0
        ),
    );
  };

  getStashStatus = async (r: RepoAccessObject): Promise<ModifiedFile[]> => {
    try {
      const dir = getRepoPath(r);

      if (this.gitFs.isElectron) {
        return await window.fsApi.getStashStatus(dir);
      } else {
        return await git.walk({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          cache: this.cache,

          trees: [git.TREE({ ref: 'HEAD' }), git.TREE({ ref: 'refs/stash' })],

          map: async (
            filepath,
            [left, right],
          ): Promise<ModifiedFile | undefined> => {
            if (filepath === '.') return undefined;

            const [lt, rt] = await Promise.all([
              left?.type?.(),
              right?.type?.(),
            ]);

            const isBlobLeft = lt === 'blob';
            const isBlobRight = rt === 'blob';
            if (!isBlobLeft && !isBlobRight) return undefined;

            const [lOid, rOid] = await Promise.all([
              left?.oid?.(),
              right?.oid?.(),
            ]);

            if (!left && right) return { name: filepath, status: 'added' };
            if (left && !right)
              return { name: filepath, status: 'deleted_staged' };
            if (left && right && lOid !== rOid) {
              return { name: filepath, status: 'modified' };
            }
            return undefined;
          },
        });
      }
    } catch (error) {
      return [];
    }
  };

  gitResolveFile = async (
    r: RepoAccessObject,
    filepath: string,
  ): Promise<ModifiedFile> => {
    const dir = getRepoPath(r);
    let status;
    if (this.gitFs.isElectron) {
      status = await window.fsApi.gitResolveFile(dir, filepath);
    } else {
      const project = this.pullProject(r);
      status = await markUnmergedFile(
        project,
        filepath,
        await git.status({ ...project, filepath, cache: {}, refresh: false }),
      );
    }

    const res: ModifiedFile = {
      name: filepath,
      status: mapGitStatus(status),
    };
    return res;
  };

  /** Takes files out of the index with one write of it. */
  gitRemoveFromIndex = async (
    r: RepoAccessObject,
    filepaths: string[],
  ): Promise<void> => {
    if (filepaths.length === 0) return;
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.gitRemoveFromIndex(r, filepaths),
      );
    }
    await this.stage(r, { added: [], removed: filepaths });
  };

  private stage = async (
    r: RepoAccessObject,
    files: { added: string[]; removed: string[] },
  ): Promise<void> => {
    if (this.gitFs.isElectron) {
      await window.fsApi.gitStage(getRepoPath(r), files.added, files.removed);
    } else {
      await this.changeIndex(() => stageTogether(this.pullProject(r), files));
    }
  };

  gitAddAllModified = async (
    r: RepoAccessObject,
    files: ModifiedFile[],
  ): Promise<ModifiedFile[]> => {
    const browserStorage = this.savesTogether(r);
    const status = async () => {
      try {
        return await this.gitRepoStatus(
          r,
          files.map((file) => file.name),
        );
      } catch (error) {
        throw new StagingNotConfirmedError(
          browserStorage,
          error instanceof AuthorError ? error.message : undefined,
        );
      }
    };
    try {
      await this.inOneSave(r, (scoped) => scoped.stageModified(r, files));
    } catch (error) {
      if (error instanceof SaveNotConfirmedError) {
        throw new StagingNotConfirmedError(true);
      }
      console.error('Could not stage files: ', error);
      const reason = stagingFailureMessage(error);
      // A folder can report an error after replacing the index, or after
      // staging only some files. Check before saying nothing was staged.
      if (files.some((file) => stagedStatuses.includes(file.status))) {
        throw new StagingNotConfirmedError(browserStorage, reason);
      }
      if (!browserStorage) {
        const current = new Map(
          (await status()).map(({ name, status }) => [name, status]),
        );
        if (files.some((file) => current.get(file.name) !== file.status)) {
          throw new StagingNotConfirmedError(browserStorage, reason);
        }
      }
      throw reason
        ? new AuthorError(reason)
        : new Error(`Could not stage files`);
    }
    return status();
  };

  private stageModified = async (
    r: RepoAccessObject,
    files: ModifiedFile[],
  ): Promise<void> => {
    const dir = getRepoPath(r);

    const removeStatuses: FileStatus[] = [
      'deleted_unstaged',
      'added_then_deleted',
    ];
    const skipStatuses: FileStatus[] = [
      'deleted_staged',
      'deleted_unstaged',
      'added_then_deleted',
    ];

    const filesToRemove = files.filter(
      (f) => !isGitMetadataPath(f.name) && removeStatuses.includes(f.status),
    );

    const filesToAdd = files.filter(
      (f) => !isGitMetadataPath(f.name) && !skipStatuses.includes(f.status),
    );
    for (const { name } of filesToAdd)
      await this.gitFs.assertShownName(join(dir, name));

    if (filesToAdd.length + filesToRemove.length === 0) return;
    // A renamed file changes its name in the index in one step, or the next
    // commit could hold it twice or not at all.
    await this.stage(r, {
      added: filesToAdd.map((file) => file.name),
      removed: filesToRemove.map((file) => file.name),
    });
  };

  gitRemoveAllModified = async (
    r: RepoAccessObject,
    files: ModifiedFile[],
  ): Promise<ModifiedFile[]> => {
    if (!files || files.length === 0) return [];
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.gitRemoveAllModified(r, files),
      );
    }

    const dir = getRepoPath(r);
    const failed: string[] = [];

    // Resets run one after another: parallel calls share the index file, so
    // all but one of their changes would be lost.
    for (const file of files) {
      try {
        if (this.gitFs.isElectron) {
          await window.fsApi.gitResetIndex(dir, file.name);
        } else {
          await this.changeIndex(() =>
            git.resetIndex({
              fs: this.gitFs.getFs(),
              gitdir: getGitDirectory(dir, this.gitFs.isElectron),
              dir,
              cache: this.cache,
              filepath: file.name,
            }),
          );
        }
      } catch (error) {
        debugLogError(`Error unstaging ${file.name}, ${errorMessage(error)}`);
        if (isRefusedCall(error)) reportRefusal(error);
        failed.push(file.name);
      }
    }
    // The author learns which resets failed. The list of changes is read
    // again afterwards and shows what the index holds.
    if (failed.length > 0) {
      throw new AuthorError(`Could not unstage ${failed.join(', ')}.`);
    }

    return await this.gitRepoStatus(
      r,
      files.map((f) => f.name),
    );
  };

  setGitAuthor = async (
    r: RepoAccessObject,
    req: Pick<GitConfigType, 'authorName' | 'authorEmail'>,
  ): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) => scoped.setGitAuthor(r, req));
    }
    const dir = getRepoPath(r);
    if (this.gitFs.isElectron) {
      await window.fsApi.setGitConfig(dir, 'user.name', req.authorName);
      await window.fsApi.setGitConfig(dir, 'user.email', req.authorEmail);
    } else {
      const repo = {
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
      };
      await git.setConfig({
        ...repo,
        path: 'user.name',
        value: req.authorName,
      });
      await git.setConfig({
        ...repo,
        path: 'user.email',
        value: req.authorEmail,
      });
    }
  };

  setGitConfig = async (
    r: RepoAccessObject,
    req: GitConfigType,
  ): Promise<void> => {
    if (!req.remoteRepoUrl) return this.setGitAuthor(r, req);
    const changedRemote = await this.inOneSave(r, async (scoped) => {
      await scoped.setGitAuthor(r, req);
      try {
        // Project Settings displays the first remote, whatever its name.
        const [current] = await scoped.readRemotes(r);
        if (current) return current.url !== req.remoteRepoUrl;
        await scoped.gitAttachRemoteRepo(r, req.remoteRepoUrl);
        return false;
      } catch {
        // The underlying error can contain the full remote URL.
        throw new AuthorError(
          'Could not save the remote repository URL. Check the project settings.',
        );
      }
    });
    // Report an unsupported change only after the author details are stored.
    if (changedRemote) throw new RemoteChangeError();
  };

  getGitConfig = async (r: RepoAccessObject): Promise<GitConfigType> => {
    const dir = getRepoPath(r);
    let authorName;
    let authorEmail;
    let remoteRepoUrls;

    if (this.gitFs.isElectron) {
      authorName = await window.fsApi.getGitConfig(dir, 'user.name');
      authorEmail = await window.fsApi.getGitConfig(dir, 'user.email');
      remoteRepoUrls = await window.fsApi.listRepoRemotes(dir);
    } else {
      authorName = await git.getConfig({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        path: 'user.name',
      });
      authorEmail = await git.getConfig({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        path: 'user.email',
      });
      remoteRepoUrls = await this.listRepoRemotes(r);
    }

    return {
      authorName: authorName ?? '',
      authorEmail: authorEmail ?? '',
      remoteRepoUrl: remoteRepoUrls[0]?.url || '',
    };
  };

  gitStash = async (r: RepoAccessObject): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) => scoped.gitStash(r));
    }
    const dir = getRepoPath(r);

    if (this.gitFs.isElectron) {
      await window.fsApi.gitStash(dir, 'push').catch(reportRefusal);
    } else {
      await git.stash({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        message: 'Stash changes',
      });
    }
  };

  gitListStash = async (r: RepoAccessObject) => {
    const dir = getRepoPath(r);
    let stash;
    if (this.gitFs.isElectron) {
      stash = await window.fsApi.gitStash(dir, 'list');
    } else {
      stash = await git.stash({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        op: 'list',
      });
    }

    return stash as unknown as string[];
  };

  gitStashPop = async (r: RepoAccessObject): Promise<ModifiedFile[]> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) => scoped.gitStashPop(r));
    }
    try {
      // there is a bug that requires this due to not being able to delete repos
      const stashFiles = await this.getStashStatus(r);
      const dir = getRepoPath(r);
      for (const file of stashFiles) {
        if (file.status === 'deleted_staged') {
          await this.gitFs.fs.promises.unlink(`/${dir}/${file.name}`);
        }
      }

      if (this.gitFs.isElectron) {
        await window.fsApi.gitStash(dir, 'pop');
      } else {
        await git.stash({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          op: 'pop',
        });
        // await this.gitFs.copyGit(r);
      }

      return await this.gitRepoStatus(
        r,
        stashFiles.map((f) => f.name),
      );
    } catch (error) {
      throw Error(errorMessage(error, String(error)));
    }
  };

  gitStashDelete = async (r: RepoAccessObject): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) => scoped.gitStashDelete(r));
    }
    const dir = getRepoPath(r);
    await git.stash({
      fs: this.gitFs.getFs(),
      gitdir: getGitDirectory(dir, this.gitFs.isElectron),
      dir,
      op: 'drop',
    });
    // await this.gitFs.copyGit(r);
  };

  /**
   * Takes out of the index the new files that were staged and then deleted, so
   * that a commit does not bring them back. Reading the status leaves the index
   * alone, so every commit does this first.
   */
  private removeDeletedNewFiles = async (
    r: RepoAccessObject,
    rows?: [string, number, number, number][],
  ) => {
    await this.gitRemoveFromIndex(
      r,
      (rows ?? (await this.readStatusRows(r)))
        .filter(
          ([, HEAD, WORKDIR, STAGE]) =>
            getFileStatus(HEAD, WORKDIR, STAGE) === 'added_then_deleted',
        )
        .map(([file]) => file),
    );
  };

  /**
   * Makes sure that the commit holds only what the list shows. A file whose
   * staged content differs from both the last commit and the file on disk
   * would be committed in a state that the author no longer sees, so the
   * commit stops and names it.
   */
  private prepareCommit = async (r: RepoAccessObject) => {
    const rows = await this.readStatusRows(r);
    const hidden = rows
      .filter(
        ([, HEAD, WORKDIR, STAGE]) =>
          STAGE === 3 &&
          getFileStatus(HEAD, WORKDIR, STAGE) !== 'added_then_deleted',
      )
      .map(([file]) => file);
    // Every such row is unticked, and its tick stages the file on disk, which
    // is the one action that all of them offer.
    if (hidden.length === 1) {
      throw new AuthorError(
        `The staged content of ${hidden[0]} differs from the file on disk. Tick its row to stage it before committing.`,
      );
    }
    if (hidden.length > 1) {
      throw new AuthorError(
        `The staged content of ${hidden.join(', ')} differs from the files on disk. Tick their rows to stage them before committing.`,
      );
    }
    await this.removeDeletedNewFiles(r, rows);
  };

  gitCommit = async (
    r: RepoAccessObject,
    message: string,
    committerEmail: string,
    committerName: string,
  ): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.gitCommit(r, message, committerEmail, committerName),
      );
    }
    // This commit would claim only one side of the merge.
    if (await this.isInMerge(r)) throw new AuthorError(openMergeMessage);
    const dir = getRepoPath(r);
    try {
      await this.prepareCommit(r);
      if (this.gitFs.isElectron) {
        await window.fsApi.gitCommit(
          dir,
          message,
          committerName,
          committerEmail,
        );
      } else {
        await commitStaged(this.pullProject(r), {
          message,
          author: { name: committerName, email: committerEmail },
        });
      }
    } catch (error) {
      debugLog('Could not create commit');
      reportRefusal(error);
    }
  };

  gitPush = async (
    r: RepoAccessObject,
    username: string,
    password: string,
    force: boolean,
    target: RemoteTarget,
  ): Promise<void> => {
    const dir = getRepoPath(r);
    try {
      if (this.gitFs.isElectron) {
        await window.fsApi
          .pushRepo(dir, username, password, target)
          .catch(reportRefusal);
      } else {
        await this.gitFs.runGitWork(dir, () =>
          git.push({
            fs: this.gitFs.getFs(),
            gitdir: getGitDirectory(dir, this.gitFs.isElectron),
            http: this.http,
            dir,
            ...requestOptions(target),
            force,
            onAuth: () => ({ username, password }),
            cache: this.cache,
          }),
        );
      }
    } catch (error) {
      if (hasErrorCode(error, 'NotFoundError')) {
        throw Error(
          'No branch was found to push. Please ensure your course has a branch to be pushed to the remote.',
        );
      }
      const { reason, statusCode } = gitErrorData(error);
      if (reason === 'not-fast-forward') {
        throw Error(
          'Push failed because it was not a simple fast forward. Additional commits exist on the remote; please pull and try again.',
        );
      }

      if (errorMessage(error, '') === 'Failed to fetch') {
        throw Error(
          'Push failed because it could not reach the remote URL. Please check that your network connection is stable and that the remote URL is correct.',
        );
      }

      if (statusCode === 401) {
        throw Error(signInRefusedMessages[401]);
      }

      if (statusCode === 403) {
        throw Error(signInRefusedMessages[403]);
      }

      throw error;
    }
  };
  gitCheckout = async (r: RepoAccessObject, branch: string): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) => scoped.gitCheckout(r, branch));
    }
    const dir = getRepoPath(r);
    if (this.gitFs.isElectron) {
      await window.fsApi.gitCheckout(dir, branch).catch(reportRefusal);
    } else {
      await this.changeIndex(() =>
        git.checkout({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          ref: branch,
          cache: this.cache,
        }),
      );
    }
  };
  getCurrentGitBranch = async (
    r: RepoAccessObject,
  ): Promise<string | void | null> => {
    const dir = getRepoPath(r);
    try {
      if (this.gitFs.isElectron) {
        return await window.fsApi.getCurrentBranch(dir);
      } else {
        return await git.currentBranch({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
        });
      }
    } catch (error) {
      //TODO UI handle error
      debugLogError(errorMessage(error));
      return null;
    }
  };

  getAllGitBranches = async (r: RepoAccessObject): Promise<string[]> => {
    const dir = getRepoPath(r);
    try {
      if (this.gitFs.isElectron) {
        return window.fsApi.getAllGitBranches(dir);
      } else {
        return await git.listBranches({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
        });
      }
    } catch {
      return [];
    }
  };

  /**
   * Whether the open branch waits for its first commit. A history that cannot
   * be read is empty too, but its branch is there.
   */
  isBeforeFirstCommit = async (r: RepoAccessObject): Promise<boolean> => {
    const branch = await this.getCurrentGitBranch(r);
    return !!branch && !(await this.getAllGitBranches(r)).includes(branch);
  };

  // Compares the number of commits for the ref tracking origin branch compared to the ref tracking the local branch
  async getCommitsToPushCount(r: RepoAccessObject, branch: string) {
    const dir = getRepoPath(r);

    let remoteRef;
    try {
      if (this.gitFs.isElectron) {
        remoteRef = await window.fsApi.gitResolveRef(dir, branch);
      } else {
        remoteRef = await git.resolveRef({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          ref: `refs/remotes/origin/${branch}`,
        });
      }
    } catch (err) {
      if (this.gitFs.isElectron) {
        return await window.fsApi.gitLog(dir).then((log) => log.length);
      } else {
        return await git
          .log({
            fs: this.gitFs.getFs(),
            gitdir: getGitDirectory(dir, this.gitFs.isElectron),
            dir,
            ref: branch,
            cache: this.cache,
          })
          .then((log) => log.length);
      }
    }

    let localCommits;
    if (this.gitFs.isElectron) {
      localCommits = await window.fsApi.gitLog(dir);
    } else {
      localCommits = await git.log({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        ref: 'HEAD',
        cache: this.cache,
      });
    }

    let count = 0;
    for (const commit of localCommits) {
      if (commit.oid === remoteRef) break;
      count++;
    }

    return count;
  }

  async gitStageFile(r: RepoAccessObject, filepath: string): Promise<void> {
    if (isGitMetadataPath(filepath)) return;
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) => scoped.gitStageFile(r, filepath));
    }
    const dir = getRepoPath(r);

    const absPath = join(dir, filepath);
    try {
      let stat;
      // if the file does not exist, we will try to remove it from the git index, assuming its a delete
      try {
        stat = await this.gitFs.fs.promises.stat(absPath);
      } catch (error) {
        if (!hasErrorCode(error, 'ENOENT')) throw error;
      }
      if (stat) {
        if (stat.isFile()) await this.gitFs.assertShownName(absPath);
        if (this.gitFs.isElectron) {
          await window.fsApi.gitAdd(dir, filepath);
        } else {
          await this.changeIndex(() =>
            git.add({
              fs: this.gitFs.getFs(),
              gitdir: getGitDirectory(dir, this.gitFs.isElectron),
              dir,
              filepath,
              cache: this.cache,
            }),
          );
        }
      } else {
        if (this.gitFs.isElectron) {
          await window.fsApi.gitRemove(dir, filepath);
        } else {
          await this.changeIndex(() =>
            git.remove({
              fs: this.gitFs.getFs(),
              gitdir: getGitDirectory(dir, this.gitFs.isElectron),
              dir,
              filepath,
              cache: this.cache,
            }),
          );
        }
      }
    } catch (error) {
      debugLogError('Could not stage file');
      reportRefusal(error);
    }
  }

  async gitUnStageFile(r: RepoAccessObject, filepath: string): Promise<void> {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) => scoped.gitUnStageFile(r, filepath));
    }
    const dir = getRepoPath(r);

    try {
      if (this.gitFs.isElectron) {
        await window.fsApi.gitResetIndex(dir, filepath);
      } else {
        await this.changeIndex(() =>
          git.resetIndex({
            fs: this.gitFs.getFs(),
            gitdir: getGitDirectory(dir, this.gitFs.isElectron),
            dir,
            filepath,
            cache: this.cache,
          }),
        );
      }
    } catch (err) {
      debugLogError(errorMessage(err));
      if (isRefusedCall(err)) reportRefusal(err);
      throw Error('Could not unstage file');
    }
  }

  async resetBranch(
    r: RepoAccessObject,
    currentBranch: string,
    commitHash: string,
  ): Promise<void> {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.resetBranch(r, currentBranch, commitHash),
      );
    }
    const dir = getRepoPath(r);

    try {
      if (this.gitFs.isElectron) {
        await window.fsApi.gitWriteRef(dir, currentBranch, commitHash);
        await window.fsApi.gitCheckout(dir, currentBranch);
      } else {
        await git.writeRef({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          ref: `refs/heads/${currentBranch}`,
          value: commitHash,
          force: true,
        });

        await this.changeIndex(() =>
          git.checkout({
            fs: this.gitFs.getFs(),
            gitdir: getGitDirectory(dir, this.gitFs.isElectron),
            dir,
            ref: currentBranch,
            force: true,
            cache: this.cache,
          }),
        );
      }
      const gitdir = getGitDirectory(dir, this.gitFs.isElectron);
      for (const marker of ['MERGE_HEAD', 'failedMerge.txt'])
        await this.gitFs.fs.promises.rm(join(gitdir, marker), { force: true });
    } catch (error) {
      debugLogError(`Failed to reset branch to ${commitHash}`);
      reportRefusal(error);
    }
  }

  revertFileToHEAD = async (
    r: RepoAccessObject,
    filepath: string,
  ): Promise<void> => {
    if (this.savesTogether(r)) {
      return this.inOneSave(r, (scoped) =>
        scoped.revertFileToHEAD(r, filepath),
      );
    }
    const dir = getRepoPath(r);
    if (this.gitFs.isElectron) {
      await window.fsApi.revertFileToHEAD(dir, filepath).catch(reportRefusal);
    } else {
      const headOid = await git.resolveRef({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        ref: 'HEAD',
      });

      // Read the file's blob from HEAD
      const { blob } = await git.readBlob({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        oid: headOid,
        filepath,
        cache: this.cache,
      });

      await this.gitFs.createFile(r, filepath, blob);
      await this.changeIndex(() =>
        git.add({
          fs: this.gitFs.getFs(),
          gitdir: getGitDirectory(dir, this.gitFs.isElectron),
          dir,
          filepath,
          cache: this.cache,
        }),
      );
    }
  };

  private async walkTree(
    dir: string,
    treeOid: string,
    prefix = '',
  ): Promise<string[]> {
    const files: string[] = [];

    const { tree } = await git.readTree({
      fs: this.gitFs.getFs(),
      gitdir: getGitDirectory(dir, this.gitFs.isElectron),
      dir,
      oid: treeOid,
    });

    for (const entry of tree) {
      const fullPath = prefix ? `${prefix}/${entry.path}` : entry.path;

      if (entry.type === 'blob') {
        files.push(fullPath);
      } else if (entry.type === 'tree') {
        const subfiles = await this.walkTree(dir, entry.oid, fullPath);
        files.push(...subfiles);
      }
    }

    return files;
  }
  /**
   * Lists the files that are not in the index and the committed files that are
   * not in the working tree. A failed read throws, because an empty answer would
   * hide those changes from the author.
   */
  gitGetUntrackedAndDeletedFiles = async (
    r: RepoAccessObject,
    allFiles: string[],
  ): Promise<{
    untracked: string[];
    deleted: string[];
  }> => {
    const dir = getRepoPath(r);
    const repo = {
      fs: this.gitFs.getFs(),
      gitdir: getGitDirectory(dir, this.gitFs.isElectron),
      dir,
    };

    let headOid: string | undefined;
    try {
      headOid = await git.resolveRef({ ...repo, ref: 'HEAD' });
    } catch (error) {
      // A project without a commit has no committed files to miss.
      if (!hasErrorCode(error, 'NotFoundError')) throw error;
    }
    let commitFiles: string[] = [];
    if (headOid) {
      const { commit } = await git.readCommit({ ...repo, oid: headOid });
      commitFiles = await this.walkTree(dir, commit.tree);
    }

    const workingFiles = allFiles.filter((file) => !isGitMetadataPath(file));
    const workingSet = new Set(workingFiles);
    const deleted = commitFiles.filter((file) => !workingSet.has(file));

    const trackedSet = new Set(await git.listFiles(repo));
    const untracked = workingFiles.filter((file) => !trackedSet.has(file));

    return { untracked, deleted };
  };
  handleGetFileDiff = async (r: RepoAccessObject, filepath: string) => {
    const dir = getRepoPath(r);

    try {
      const headOid = await git.resolveRef({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        ref: 'HEAD',
      });

      // Read the file's blob from HEAD
      const { blob } = await git.readBlob({
        fs: this.gitFs.getFs(),
        gitdir: getGitDirectory(dir, this.gitFs.isElectron),
        dir,
        oid: headOid,
        filepath,
        cache: this.cache,
      });

      const oldFile = new TextDecoder('utf-8').decode(blob);
      const newBlob = await this.gitFs.getFileContent(r, filepath);
      if (!newBlob)
        return {
          oldFile,
          newFile: '',
        };

      const newFile = newBlob.content;

      return { oldFile, newFile };
    } catch (err) {
      throw Error(`File diff is not available for ${filepath}`);
    }
  };
}
