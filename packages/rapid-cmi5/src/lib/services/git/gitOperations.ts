import {
  readGitFacts,
  pushBranch,
  pushRefusal,
  type PushReceipt,
} from './projectFacts';
import {
  errorMessage,
  gitErrorData,
  hasErrorCode,
  isSlideChanged,
  RemoteChangeError,
  SlideChangedError,
  stagingFailureMessage,
  StagingNotConfirmedError,
} from './gitErrors';
import {
  FileStatus,
  getFileStatus,
  mapGitStatus,
  stagedStatuses,
} from './StatusMatrix';
import { namingUnreachable, refusedClone } from './cloneFailure';
import { SaveNotConfirmedError } from '../storage/browserStore';
import { GitFS, statIfExists } from '../storage/fileSystem';
import {
  getFailedMergePath,
  getGitDirectory,
  isGitMetadataPath,
  isUnfinishedSave,
} from './gitMetadata';
import {
  checkProjectName,
  cloneFiles,
  makeGitProject,
  reserveRoot,
} from '../storage/reserveRoot';
import {
  AuthorError,
  CommitNotConfirmedError,
  CommitRefusedError,
} from '../course/authorError';
import { runPull } from '../course/exclusiveSave';
import {
  commitFiles,
  finishBeforeStaging,
  finishLastCommit,
  forgetCommitted,
  stageInCopy,
  type CommitOutcome,
  type CommitPlace,
  type CommitProject,
  markOtherText,
  markOtherTextOf,
  readReview,
  type Reviewed,
} from './commitRules';
import {
  commitFailure,
  mergeRefusal,
  signInRefusedMessages,
} from './pullMessages';
import {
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
  type StatusRow,
} from './pullRules';
import {
  type ApplyOutcome,
  type ApplyRequest,
  applyReview,
  type Decision,
  endReview,
  pullIncoming,
  putBack,
  readPullReview,
  type ReviewProject,
  type ReviewState,
} from './pullReview';
import {
  describeChanges,
  fileRow,
  listedSlides,
  type ProjectChanges,
} from './projectChanges';
import { manifest, safe } from './courseComparison';
import { GitRefusedError, type StagedFiles } from './gitIndex';
import type { ModifiedFile } from './types';
import * as git from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import type { GitConfigType } from './types';
import { debugLog, debugLogError } from '@rapid-cmi5/ui';
import { basename, dirname, join } from 'path-browserify';
import { fsType, getRepoPath, RepoAccessObject } from '../storage/repository';
import { slugifyPath } from '../course/useCourseOperationsUtils';
import { sandBoxName } from '../course/messages';

export { getRepoPath };

// Only the refusals defined by the app carry advice for the author.
const changedInReadMessage = 'The project changed while it was being read.';

const isRefusal = (error: unknown) =>
  isRefusedCall(error) || error instanceof GitRefusedError;

function reportRefusal(error: unknown): never {
  if (isRefusal(error)) throw new AuthorError(errorMessage(error));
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
    const names = await this.gitFs.fs.promises.readdir('/' + fileSystem);
    return names.map(String);
  };

  checkSandBox = async (): Promise<boolean> =>
    (await this.listRepos(fsType.inBrowser)).includes(sandBoxName);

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

    checkProjectName([], cleanedName);
    if (this.gitFs.isElectron) {
      const refusal = await window.fsApi.cloneRepo(
        dir,
        repoRemoteUrl,
        branch,
        shallowClone,
        username,
        password,
      );
      if (refusal) throw refusedClone(refusal);
      return r;
    }

    const source = {
      http: namingUnreachable(this.http),
      url: repoRemoteUrl,
      // Without a name, Git takes the default branch of the repository.
      ref: branch || undefined,
      depth: shallowClone ? 1 : undefined,
      singleBranch: true,
      // With an empty sign-in, Git would ask the server the same thing twice.
      onAuth: username || password ? () => ({ username, password }) : undefined,
    };
    if (this.savesTogether(r)) {
      checkProjectName(await this.listRepos(fileSystemType), cleanedName);
      await this.cloneInOneSave(r, source);
      return r;
    }

    const gitdir = getGitDirectory(dir);
    const clone = async (fs: git.PromiseFsClient) => {
      await git.clone({ ...source, fs, gitdir, dir, cache: this.cache });
      await this.gitFs.ignoreBrowserGitDirectory(dir);
    };
    if (this.gitFs.isCreatingPickedProject(r)) {
      await clone(cloneFiles(this.gitFs.getFs()));
    } else {
      await makeGitProject(
        this.gitFs.fs.promises,
        dir,
        gitdir,
        this.gitFs.getFs(),
        clone,
      );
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
        await reserveRoot(
          r.repoName,
          () => files.fs.promises.readdir(dirname(dir)),
          () => files.fs.promises.mkdir(dir),
        );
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
      return this.inOneSave(r, async (scoped, files) => {
        const dir = getRepoPath(r);
        await reserveRoot(
          r.repoName,
          () => files.fs.promises.readdir(dirname(dir)),
          () => files.fs.promises.mkdir(dir),
        );
        await scoped.initGitRepo(r, defaultBranch);
      });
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
      if (hasErrorCode(error, 'NotFoundError') || this.gitFs.isElectron) {
        const { committed } = await this.gitFacts(r);
        if (committed.kind === 'known' && committed.value === null) return [];
      }
      throw error;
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

  private commitProject = (r: RepoAccessObject): CommitProject => {
    const hidesUnfinished = this.gitFs.hidesUnfinished(getRepoPath(r));
    return {
      ...this.pullProject(r),
      // Only the app writes to browser storage. Other programs reach a folder.
      isStagingNoted: r.fileSystemType === fsType.localFileSystem,
      isHidden: (file, isTracked) =>
        isGitMetadataPath(file) ||
        (hidesUnfinished && !isTracked && isUnfinishedSave(file)),
    };
  };

  private reviewProject = (r: RepoAccessObject): ReviewProject => ({
    ...this.commitProject(r),
    git,
    fs: this.gitFs.getFs(),
    readStatus: () => this.readStatusRows(r),
  });

  /** Says what the author has to decide after a pull. */
  readPullReview = async (
    r: RepoAccessObject,
    decisions: readonly Decision[],
  ): Promise<ReviewState> =>
    this.gitFs.isElectron
      ? window.fsApi.readPullReview(getRepoPath(r), decisions)
      : readPullReview(this.reviewProject(r), decisions);

  /** Writes and commits what the decisions make of both versions. */
  applyReview = async (
    r: RepoAccessObject,
    { commits, decisions, author }: Required<ApplyRequest>,
  ): Promise<ApplyOutcome> => {
    const { name, email } = author;
    if (this.gitFs.isElectron)
      return window.fsApi.applyReview(
        getRepoPath(r),
        commits,
        decisions,
        name,
        email,
      );
    try {
      return await this.inOneSave(r, (scoped) =>
        applyReview(scoped.reviewProject(r), { commits, decisions, author }),
      );
    } finally {
      this.clearCache();
    }
  };

  /** Takes back the files of a review that was not applied to its end. */
  putBackReview = async (r: RepoAccessObject): Promise<string[]> =>
    this.gitFs.isElectron
      ? window.fsApi.putBackReview(getRepoPath(r))
      : this.inOneSave(r, (scoped) => putBack(scoped.reviewProject(r)));

  /** Ends a pull that waits for decisions, and changes no file. */
  endReview = async (r: RepoAccessObject): Promise<void> =>
    this.gitFs.isElectron
      ? window.fsApi.endReview(getRepoPath(r))
      : this.inOneSave(r, (scoped) => endReview(scoped.reviewProject(r)));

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
    if (!this.gitFs.isElectron) await forgetCommitted(this.commitProject(r));
  };

  /**
   * Pulls the branch and returns what happened, also when it did not go ahead.
   * @param replaceFiles Runs the part that changes the project.
   * @param onFetched Gets the commit that the remote holds once it is fetched.
   */
  gitPull = async (
    r: RepoAccessObject,
    branch: string,
    username: string,
    password: string,
    attemptMerge: boolean,
    target: RemoteTarget,
    replaceFiles = runPull,
    onFetched?: (commit: string) => void,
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
    onFetched?.(incoming.commit);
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
        const project = scoped.reviewProject(r);
        return pullIncoming(
          { ...project, filesOf: () => project.fs },
          incoming,
          { branch, attemptMerge },
        );
      });
    } finally {
      // The pull has written an index that the cache does not know.
      this.clearCache();
    }
  };

  /**
   * Reads what differs from the last commit.
   * @param changedFiles The only files and folders to list, or all without it.
   * @param written Files that were just written. Their text is compared, because
   * an edit can keep the size and the time.
   */
  gitRepoStatus = async (
    r: RepoAccessObject,
    changedFiles?: string[],
    written?: string[],
  ): Promise<ModifiedFile[]> =>
    (await this.readStatusRows(r, changedFiles, written))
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
    written?: string[],
  ): Promise<StatusRow[]> => {
    // With no paths to walk, statusMatrix returns undefined.
    if (changedFiles?.length === 0) return [];
    const dir = getRepoPath(r);
    let status;

    if (this.gitFs.isElectron) {
      status = await window.fsApi.getStatus(dir, written);
    } else {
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
      status = await markUnmerged(
        this.pullProject(r),
        await markOtherText(this.commitProject(r), status, written),
      );

    // The browser writes the files of a save into a picked folder. One counts
    // only once it was committed.
    const hidesUnfinished = this.gitFs.hidesUnfinished(dir);
    // The desktop app reads every file, and Git also takes a longer name that
    // starts like a wanted one. Staging either would change what the author
    // staged.
    const isWanted = (file: string) =>
      !changedFiles ||
      changedFiles.some(
        (wanted) =>
          ['', '.', file].includes(wanted) || file.startsWith(`${wanted}/`),
      );
    return status.filter(
      ([file, head, , stage]) =>
        isWanted(file) &&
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
        await markOtherTextOf(
          this.commitProject(r),
          filepath,
          await git.status({ ...project, filepath, cache: {}, refresh: false }),
        ),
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

  /** Changes files in the index and notes that the app has staged them. */
  private changeNoted = (
    r: RepoAccessObject,
    files: string[],
    change: (project: CommitProject & { cache?: object }) => Promise<void>,
  ): Promise<void> =>
    this.changeIndex(async () => {
      const project = this.commitProject(r);
      if (!project.isStagingNoted)
        return change({ ...project, cache: this.cache });
      await finishBeforeStaging(project);
      const staged = await stageInCopy(project, files, change);
      if (!staged) return;
      try {
        await staged.note();
        await this.gitFs
          .getFs()
          .promises.writeFile(`${project.gitdir}/index`, staged.bytes);
      } catch (error) {
        await staged.takeBackNote(error);
        throw error;
      }
    });

  private stage = async (
    r: RepoAccessObject,
    files: StagedFiles,
  ): Promise<void> => {
    if (this.gitFs.isElectron) {
      await window.fsApi.gitStage(
        getRepoPath(r),
        files.added,
        files.removed,
        files.texts ?? {},
      );
    } else {
      await this.changeNoted(r, [...files.added, ...files.removed], (project) =>
        stageTogether(project, files),
      );
    }
  };

  /**
   * Stages the changes of the files.
   * @param texts The texts that some files have to hold, by their path. If one
   * of them holds another text or is gone, nothing is staged.
   */
  gitAddAllModified = async (
    r: RepoAccessObject,
    files: ModifiedFile[],
    texts: Record<string, string> = {},
    developerTools = true,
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
      await this.inOneSave(r, (scoped) =>
        scoped.stageModified(r, files, texts),
      );
    } catch (error) {
      if (isSlideChanged(error))
        throw new SlideChangedError(
          stagingFailureMessage(error, developerTools) ?? errorMessage(error),
        );
      if (error instanceof SaveNotConfirmedError) {
        throw new StagingNotConfirmedError(true);
      }
      console.error('Could not stage files: ', error);
      const reason = stagingFailureMessage(error, developerTools);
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
    texts: Record<string, string>,
  ): Promise<void> => {
    const dir = getRepoPath(r);

    const removeStatuses: FileStatus[] = [
      'deleted_unstaged',
      // Record the deletion even when another program staged it first.
      'deleted_staged',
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

    // A file with a set text is always read, because its change can be gone or
    // the file itself, and the commit would then not hold that text.
    const checked = new Set(Object.keys(texts));
    const added = [
      ...new Set([...filesToAdd.map(({ name }) => name), ...checked]),
    ];
    const removed = filesToRemove
      .map(({ name }) => name)
      .filter((name) => !checked.has(name));
    if (added.length + removed.length === 0) return;
    // A renamed file changes its name in the index in one step, or the next
    // commit could hold it twice or not at all.
    await this.stage(r, { added, removed, texts });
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
          await this.changeNoted(r, [file.name], ({ fs, gitdir, cache }) =>
            git.resetIndex({ fs, gitdir, dir, filepath: file.name, cache }),
          );
        }
      } catch (error) {
        debugLogError(`Error unstaging ${file.name}, ${errorMessage(error)}`);
        if (isRefusal(error)) reportRefusal(error);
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
   * that they do not stop a pull and a merge does not bring them back.
   * @param folder The only folder to do this in, or the project without it.
   */
  removeDeletedNewFiles = async (r: RepoAccessObject, folder?: string) => {
    await this.gitRemoveFromIndex(
      r,
      (await this.readStatusRows(r, folder === undefined ? folder : [folder]))
        .filter(
          ([, HEAD, WORKDIR, STAGE]) =>
            getFileStatus(HEAD, WORKDIR, STAGE) === 'added_then_deleted',
        )
        .map(([file]) => file),
    );
  };

  /**
   * Commits what the author was shown, or what is staged, or fails with the
   * reason for the author.
   * @param from The place that commits, which decides what it refuses.
   * @param branch The branch that the author was shown, when there is one.
   * @returns The commit that was made, or that there was nothing to commit.
   */
  gitCommit = async (
    r: RepoAccessObject,
    message: string,
    committerEmail: string,
    committerName: string,
    from: CommitPlace | Reviewed = 'sourceControl',
    branch?: string,
    developerTools = true,
  ): Promise<CommitOutcome> => {
    let outcome: CommitOutcome;
    try {
      outcome = this.gitFs.isElectron
        ? await window.fsApi.gitCommit(
            getRepoPath(r),
            message,
            committerName,
            committerEmail,
            from,
            branch,
          )
        : await this.inOneSave(r, (scoped) =>
            commitFiles(scoped.commitProject(r), {
              from,
              branch,
              message,
              author: { name: committerName, email: committerEmail },
            }),
          );
    } catch (error) {
      debugLog('Could not create commit');
      reportRefusal(error);
    }
    const failure = commitFailure(outcome, developerTools);
    if (!failure) return outcome;
    throw outcome.status === 'refused'
      ? new CommitRefusedError(
          failure,
          outcome.reason === 'changed' ? outcome.files : undefined,
        )
      : new CommitNotConfirmedError(failure);
  };

  /**
   * Stages the files of a commit that was interrupted.
   * @returns The files that only the author can stage.
   */
  finishCommit = async (r: RepoAccessObject): Promise<string[]> => {
    if (this.gitFs.isElectron) return window.fsApi.finishCommit(getRepoPath(r));
    // Browser storage keeps all of a commit or nothing.
    if (this.savesTogether(r)) return [];
    return this.changeIndex(() => finishLastCommit(this.commitProject(r)));
  };

  gitPush = async (
    r: RepoAccessObject,
    username: string,
    password: string,
    force: boolean,
    target: RemoteTarget,
  ): Promise<PushReceipt> => {
    const dir = getRepoPath(r);
    try {
      if (this.gitFs.isElectron) {
        return await window.fsApi
          .pushRepo(dir, username, password, target)
          .catch(reportRefusal);
      } else {
        return await this.gitFs.runGitWork(dir, () =>
          pushBranch(this.pullProject(r), {
            http: this.http,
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
          "Couldn't confirm the push. Check the network connection and the remote URL.",
        );
      }

      if (statusCode === 401) {
        throw Error(signInRefusedMessages[401]);
      }

      if (statusCode === 403) {
        throw Error(signInRefusedMessages[403]);
      }

      if (error instanceof git.Errors.GitPushError)
        throw Error(pushRefusal(error.data.result));
      if (this.gitFs.isElectron || error instanceof AuthorError) throw error;
      throw Error(
        "Couldn't confirm the push. Check the remote before trying again.",
      );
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

  gitFacts(r: RepoAccessObject) {
    return this.gitFs.isElectron
      ? window.fsApi.gitFacts(getRepoPath(r))
      : readGitFacts(this.pullProject(r));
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
          await this.changeNoted(r, [filepath], ({ fs, gitdir, cache }) =>
            git.add({ fs, gitdir, dir, filepath, cache }),
          );
        }
      } else {
        if (this.gitFs.isElectron) {
          await window.fsApi.gitRemove(dir, filepath);
        } else {
          await this.changeNoted(r, [filepath], ({ fs, gitdir, cache }) =>
            git.remove({ fs, gitdir, dir, filepath, cache }),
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
        await this.changeNoted(r, [filepath], ({ fs, gitdir, cache }) =>
          git.resetIndex({ fs, gitdir, dir, filepath, cache }),
        );
      }
    } catch (err) {
      debugLogError(errorMessage(err));
      if (isRefusal(err)) reportRefusal(err);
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
      await this.changeNoted(r, [filepath], ({ fs, gitdir, cache }) =>
        git.add({ fs, gitdir, dir, filepath, cache }),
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
   * Lists the files that are neither committed nor staged, and the committed or
   * staged files that are not in the working tree. A failed read throws,
   * because an empty answer would hide those changes from the author.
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
    const knownFiles = new Set([
      ...commitFiles,
      ...(await git.listFiles(repo)),
    ]);
    const deleted = [...knownFiles].filter((file) => !workingSet.has(file));
    const untracked = workingFiles.filter((file) => !knownFiles.has(file));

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

  /** Reads a file of the project as it is now, or null when none is there. */
  private readCurrent = async (r: RepoAccessObject, path: string) => {
    const { promises } = this.gitFs.fs;
    const fullPath = join(getRepoPath(r), path);
    try {
      if ((await promises.lstat(fullPath)).isSymbolicLink()) return null;
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) return null;
      throw error;
    }
    if (this.gitFs.isElectron) {
      // The desktop looks through a link. Only the list of its folder tells
      // that the entry is not a file, and a link can lead out of the project.
      const entries = await this.gitFs.listEntries(dirname(fullPath));
      if (entries.some((e) => e.name === basename(path) && !e.isFile))
        return null;
    }
    return new Uint8Array(await promises.readFile(fullPath));
  };

  /**
   * Compares the project with its last commit, each file by its content. Only
   * course files and the slides they name are kept to show them.
   * @param onCompared Is told how many files are done. It can throw to stop.
   */
  readChanges = async (
    r: RepoAccessObject,
    onCompared?: (count: number) => void,
  ): Promise<ProjectChanges> => {
    const { committed } = await this.gitFacts(r);
    if (committed.kind === 'unknown') throw new AuthorError(committed.reason);
    const commit = committed.value;
    const reviewed = this.gitFs.isElectron
      ? await window.fsApi
          .readReview(getRepoPath(r), onCompared)
          .catch(reportRefusal)
      : await readReview(this.commitProject(r), onCompared);
    if (reviewed.commit !== commit) throw new AuthorError(changedInReadMessage);

    const project = this.pullProject(r);
    const inCommit = new Set(
      commit ? await git.listFiles({ ...project, ref: commit }) : [],
    );
    const changed = [...reviewed.files.keys()];
    const status = new Map(
      [...new Set([...inCommit, ...changed])].map((path) => {
        const id = reviewed.files.get(path);
        // These are the numbers of Git for no file, the same file and another one.
        const workdir = id === undefined ? 1 : id === null ? 0 : 2;
        return [path, { head: inCommit.has(path) ? 1 : 0, workdir }];
      }),
    );

    const before = new Map<string, Uint8Array>();
    const current = new Map<string, Uint8Array>();
    const cache = {};
    const load = async (path: string) => {
      const file = status.get(path);
      if (!file || before.has(path) || current.has(path)) return;
      if (commit && file.head) {
        const { blob } = await git.readBlob({
          ...project,
          oid: commit,
          filepath: path,
          cache,
        });
        before.set(path, blob);
        // Git calls the file unchanged, also when only its line endings differ.
        if (file.workdir === 1) current.set(path, blob);
      }
      if (file.workdir > 1) {
        const bytes = await this.readCurrent(r, path);
        if (bytes) current.set(path, bytes);
      }
    };

    const courseFiles = [...status.keys()].filter(manifest);
    // Only then can a course have a new folder. The ID that tells must not be
    // the ID of a course without changes too.
    const canHaveMoved =
      courseFiles.some((path) => !status.get(path)?.head) &&
      courseFiles.some((path) => !status.get(path)?.workdir);
    for (const path of courseFiles) {
      const folder = path.slice(0, path.lastIndexOf('/') + 1);
      const isChanged = changed.some((file) => file.startsWith(folder));
      if (isChanged || canHaveMoved) await load(path);
      if (!isChanged) continue;
      for (const bytes of [before.get(path), current.get(path)])
        for (const slide of (bytes && listedSlides(bytes)) ?? [])
          if (slide.startsWith(folder)) await load(slide);
    }

    const { committed: end } = await this.gitFacts(r);
    if (end.kind === 'unknown' || end.value !== commit)
      throw new AuthorError(changedInReadMessage);

    const { files, ...described } = describeChanges(before, current);
    const listed = new Set([
      ...files.map(({ path }) => path),
      ...changed.filter((path) => !before.has(path) && !current.has(path)),
    ]);
    return {
      ...described,
      commit,
      reviewed,
      files: [...listed].sort().map((path) => {
        const file = status.get(path);
        return fileRow(path, !!file?.head, !!file?.workdir);
      }),
    };
  };

  /** Reads a file of a commit, or of the project when the version is 'current'. */
  readVersion = async (
    r: RepoAccessObject,
    version: string,
    path: string,
  ): Promise<Uint8Array | null> => {
    if (!safe(path)) return null;
    try {
      if (version === 'current') return await this.readCurrent(r, path);
      const { blob } = await git.readBlob({
        ...this.pullProject(r),
        oid: version,
        filepath: path,
      });
      return blob;
    } catch (error) {
      // A commit that is itself missing must not read as a missing file.
      if (
        error instanceof git.Errors.NotFoundError &&
        error.data.what.endsWith(`:${path}"`)
      )
        return null;
      throw error;
    }
  };
}
