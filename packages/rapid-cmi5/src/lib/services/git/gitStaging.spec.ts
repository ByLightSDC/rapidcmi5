import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import type { fsApi } from '../desktop/window';
import { fsType } from '../storage/repository';
import { AuthorError } from '../course/authorError';
import { GitFS } from '../storage/fileSystem';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath, GitOperations } from './gitOperations';
import {
  commitFiles,
  type CommitPlace,
  markOtherText,
  markOtherTextOf,
} from './commitRules';
import { SlideChangedError } from './gitErrors';
import { GitRefusedError, gitRefusals, stageTogether } from './gitIndex';
import { readOpenMerge } from './pullRules';

const repo = { repoName: 'repo', fileSystemType: fsType.localFileSystem };
const dir = getRepoPath(repo);
const filepath = 'lesson/slide.md';
const originalApi = window.fsApi;

afterEach(() => {
  window.fsApi = originalApi;
  jest.restoreAllMocks();
});

describe.each(['browser', 'desktop'])('Staging in the %s', (platform) => {
  const desktop = platform === 'desktop';
  const gitdir = getGitDirectory(dir, desktop);
  let fs: ReturnType<typeof createFsFromVolume>;
  let operations: GitOperations;

  beforeEach(async () => {
    fs = createFsFromVolume(new Volume());
    const storage = new GitFS(desktop);
    storage.fs = fs;
    operations = new GitOperations(storage);
    if (desktop) {
      window.fsApi = {
        setGitConfig: (dir: string, path: string, value: string) =>
          git.setConfig({ fs, dir, path, value }),
        getStatus: async (dir: string, written?: string[]) =>
          markOtherText(
            { git, fs, dir, gitdir },
            await git.statusMatrix({ fs, dir }),
            written,
          ),
        gitResolveFile: async (dir: string, filepath: string) =>
          markOtherTextOf(
            { git, fs, dir, gitdir },
            filepath,
            await git.status({ fs, dir, filepath }),
          ),
        gitResetIndex: (dir: string, filepath: string) =>
          git.resetIndex({ fs, dir, filepath }),
        // The main process gives the window a refusal as a plain value.
        gitStage: (
          dir: string,
          added: string[],
          removed: string[],
          texts: Record<string, string>,
        ) =>
          stageTogether(
            { git, fs, dir, gitdir },
            { added, removed, texts },
          ).catch((error: unknown) => {
            throw error instanceof GitRefusedError
              ? { status: 'refused', reason: error.reason, file: error.file }
              : error;
          }),
        isInMerge: async (dir: string) =>
          (await readOpenMerge({ git, fs, dir, gitdir })).length > 0,
        gitCommit: async (
          dir: string,
          message: string,
          name: string,
          email: string,
          from: CommitPlace,
          branch?: string,
        ) =>
          commitFiles(
            { git, fs, dir, gitdir },
            { from, message, branch, author: { name, email } },
          ),
      } as fsApi;
    }
    fs.mkdirSync(dir + '/lesson', { recursive: true });
    await git.init({ fs, dir, gitdir, defaultBranch: 'main' });
  });

  it('reports a refused project settings write', async () => {
    const write = fs.promises.writeFile;
    jest
      .spyOn(fs.promises, 'writeFile')
      .mockImplementation(async (...args: Parameters<typeof write>) => {
        if (args[0] === `${gitdir}/config`) throw new Error('Disk full');
        return Reflect.apply(write, fs.promises, args);
      });
    await expect(
      operations.setGitConfig(repo, {
        authorName: 'Author',
        authorEmail: 'author@example.com',
        remoteRepoUrl: '',
      }),
    ).rejects.toThrow();
  });

  it('does not say staging was refused after the index was replaced', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    fs.writeFileSync(`${dir}/${filepath}`, 'slide');
    const write = fs.promises.writeFile;
    jest
      .spyOn(fs.promises, 'writeFile')
      .mockImplementation(async (...args: Parameters<typeof write>) => {
        await Reflect.apply(write, fs.promises, args);
        if (args[0] === `${gitdir}/index`) throw new Error('Flush failed');
      });
    await expect(
      operations.gitAddAllModified(repo, await operations.gitRepoStatus(repo)),
    ).rejects.toThrow(/could not confirm.*staged/i);
    expect(await operations.gitRepoStatus(repo)).toContainEqual({
      name: filepath,
      status: 'added',
    });
  });

  it('removes a tracked slide from the index after a staged edit and deletion', async () => {
    const project = { fs, dir, gitdir };
    const slide = dir + '/' + filepath;
    fs.writeFileSync(slide, 'original');
    fs.writeFileSync(dir + '/keep.md', 'keep');
    await git.add({ ...project, filepath: [filepath, 'keep.md'] });
    await git.commit({
      ...project,
      author: { name: 'Author', email: 'author@example.com' },
      message: 'Add slides',
    });
    fs.writeFileSync(slide, 'new content');
    await git.add({ ...project, filepath });
    fs.unlinkSync(slide);
    expect(
      await git.statusMatrix({ ...project, filepaths: [filepath] }),
    ).toEqual([[filepath, 1, 0, 3]]);

    const changes = await operations.gitRepoStatus(repo, [filepath]);
    await operations.gitAddAllModified(repo, changes);
    expect(await git.listFiles(project)).toEqual(['keep.md']);
  });

  describe('of a slide that has to hold the text of the editor', () => {
    const slide = `${dir}/${filepath}`;
    const stagedText = async () => {
      const [entry] = await git.walk({
        fs,
        dir,
        gitdir,
        trees: [git.STAGE()],
        map: async (name, [file]) =>
          name === filepath ? file?.oid() : undefined,
      });
      const { blob } = await git.readBlob({ fs, dir, gitdir, oid: entry });
      return new TextDecoder().decode(blob);
    };
    const stage = async (texts: Record<string, string>) =>
      operations.gitAddAllModified(
        repo,
        await operations.gitRepoStatus(repo, [filepath, 'other.md']),
        texts,
      );

    beforeEach(async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      fs.writeFileSync(slide, 'staged before');
      await git.add({ fs, dir, gitdir, filepath });
      fs.writeFileSync(`${dir}/other.md`, 'other');
    });

    it('stages it when its file has that text', async () => {
      fs.writeFileSync(slide, 'editor');
      await stage({ [filepath]: 'editor' });
      expect(await stagedText()).toBe('editor');
      expect(await git.listFiles({ fs, dir, gitdir })).toContain('other.md');
    });

    it.each([
      ['has another text', () => fs.writeFileSync(slide, 'outside')],
      ['has the text that is staged', () => undefined],
      ['is gone', () => fs.unlinkSync(slide)],
    ])('stages nothing when its file %s', async (_name, change) => {
      change();
      const refused = stage({ [filepath]: 'editor' });
      await expect(refused).rejects.toBeInstanceOf(SlideChangedError);
      await expect(refused).rejects.toThrow(
        `${filepath} was changed outside the editor`,
      );
      expect(await stagedText()).toBe('staged before');
      expect(await git.listFiles({ fs, dir, gitdir })).toEqual([filepath]);
    });

    it('stages nothing when its file changes while it is staged', async () => {
      fs.writeFileSync(slide, 'editor');
      const { lstat } = fs.promises;
      const files = await operations.gitRepoStatus(repo, [filepath]);
      jest
        .spyOn(fs.promises, 'lstat')
        .mockImplementation(async (...args: Parameters<typeof lstat>) => {
          if (args[0] === slide) fs.writeFileSync(slide, 'outside');
          return Reflect.apply(lstat, fs.promises, args);
        });
      await expect(
        operations.gitAddAllModified(repo, files, { [filepath]: 'editor' }),
      ).rejects.toBeInstanceOf(SlideChangedError);
      expect(await stagedText()).toBe('staged before');
    });
  });

  it('keeps a renamed file in the next commit when it could not be read', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const project = { fs, dir, gitdir };
    const author = { name: 'Author', email: 'author@example.com' };
    fs.writeFileSync(`${dir}/lesson/photo.png`, 'image');
    fs.writeFileSync(`${dir}/${filepath}`, 'slide');
    await git.add({ ...project, filepath: ['lesson/photo.png', filepath] });
    await git.commit({ ...project, author, message: 'Add lesson' });

    fs.renameSync(`${dir}/lesson`, `${dir}/renamed`);
    const { readFile } = fs.promises;
    const read = jest
      .spyOn(fs.promises, 'readFile')
      .mockImplementation(async (...args: Parameters<typeof readFile>) => {
        if (args[0] === `${dir}/renamed/photo.png`) {
          throw new Error('Disk busy');
        }
        return Reflect.apply(readFile, fs.promises, args);
      });
    const changes = await operations.gitRepoStatus(repo);
    await expect(operations.gitAddAllModified(repo, changes)).rejects.toThrow(
      'Could not stage files',
    );
    read.mockRestore();

    await operations.gitCommit(repo, 'Next', author.email, author.name);
    const committed = await git.listFiles({ ...project, ref: 'HEAD' });
    expect(committed.filter((name) => name.endsWith('photo.png'))).toEqual([
      'lesson/photo.png',
    ]);
  });

  describe('with a committed file', () => {
    const author = { name: 'Author', email: 'author@example.com' };
    const slide = `${dir}/${filepath}`;
    const commit = (from?: CommitPlace) =>
      operations.gitCommit(repo, 'Next', author.email, author.name, from);
    const committed = async () => {
      const project = { fs, dir, gitdir };
      const oid = await git.resolveRef({ ...project, ref: 'HEAD' });
      return git.readBlob({ ...project, oid, filepath }).then(
        ({ blob }) => new TextDecoder().decode(blob),
        () => null,
      );
    };

    beforeEach(async () => {
      // Every edit of a test falls into the same moment, as one right after
      // another does on a disk that stores whole seconds.
      const { lstat } = fs.promises;
      const time = new Date('2026-01-01T00:00:00Z');
      jest
        .spyOn(fs.promises, 'lstat')
        .mockImplementation(async (...args: Parameters<typeof lstat>) =>
          Object.assign(await Reflect.apply(lstat, fs.promises, args), {
            mtime: time,
            ctime: time,
            mtimeMs: time.getTime(),
            ctimeMs: time.getTime(),
          }),
        );
      fs.writeFileSync(slide, 'text 1');
      await git.add({ fs, dir, gitdir, filepath });
      await git.commit({ fs, dir, gitdir, author, message: 'First' });
    });

    it.each([undefined, 'save'] as const)(
      'shows a staged text that was edited since, and refuses to commit it from %s',
      async (from) => {
        fs.writeFileSync(slide, 'text 2');
        await operations.gitAddAllModified(repo, [
          { name: filepath, status: 'modified' },
        ]);
        fs.writeFileSync(slide, 'text 3');

        const row = { name: filepath, status: 'staged_with_changes' };
        expect(await operations.gitRepoStatus(repo)).toEqual([row]);
        await expect(commit(from)).rejects.toThrow(
          `The staged content of ${filepath} differs from the file on disk. Tick its row in Source Control to stage it before committing.`,
        );
        expect(await committed()).toBe('text 1');

        await operations.gitAddAllModified(
          repo,
          await operations.gitRepoStatus(repo),
        );
        expect(await operations.gitResolveFile(repo, filepath)).toEqual({
          name: filepath,
          status: 'staged',
        });
        await commit(from);
        expect(await committed()).toBe('text 3');
      },
    );

    it('shows one edited file as not staged when it is looked up alone', async () => {
      fs.writeFileSync(slide, 'text 2');
      await git.add({ fs, dir, gitdir, filepath });
      fs.writeFileSync(slide, 'text 3');

      expect(await operations.gitResolveFile(repo, filepath)).toEqual({
        name: filepath,
        status: 'modified',
      });
    });

    it('stages a text that was just written', async () => {
      fs.writeFileSync(slide, 'text 2');
      const written = [filepath];

      const changes = await operations.gitRepoStatus(repo, written, written);
      expect(changes).toEqual([{ name: filepath, status: 'modified' }]);
      await operations.gitAddAllModified(repo, changes);
      await commit('save');
      expect(await committed()).toBe('text 2');
    });

    it('refuses a commit on another branch than the one shown', async () => {
      fs.writeFileSync(slide, 'text 2');
      await git.add({ fs, dir, gitdir, filepath });
      await git.branch({ fs, dir, gitdir, ref: 'other', checkout: true });
      const commitOn = (branch: string) =>
        operations.gitCommit(
          repo,
          'Next',
          author.email,
          author.name,
          'sourceControl',
          branch,
        );

      await expect(commitOn('main')).rejects.toThrow(
        'The project is on another branch now, so nothing was changed.',
      );
      expect(await committed()).toBe('text 1');

      await commitOn('other');
      expect(await committed()).toBe('text 2');
    });

    it('lists only the files that it is asked for', async () => {
      fs.writeFileSync(slide, 'a longer text');
      fs.writeFileSync(`${slide}x`, 'other');
      fs.mkdirSync(`${dir}/lesson-2`);
      fs.writeFileSync(`${dir}/lesson-2/slide.md`, 'other');
      const list = async (files?: string[]) =>
        (await operations.gitRepoStatus(repo, files)).map(({ name }) => name);

      expect(await list([filepath])).toEqual([filepath]);
      expect(await list(['lesson'])).toEqual([filepath, `${filepath}x`]);
      expect(await list([])).toEqual([]);
      expect(await list()).toHaveLength(3);
      expect(await list(['.'])).toHaveLength(3);
      expect(await list([''])).toHaveLength(3);
    });

    it('keeps a file from a save that is only staged as deleted', async () => {
      await operations.gitRemoveFromIndex(repo, [filepath]);

      await expect(commit('save')).rejects.toThrow(
        `Staged as deleted, but still in the project: ${filepath}. Nothing was committed. To keep these files, untick their rows in Source Control. To delete them, leave the rows ticked. Then commit there.`,
      );

      await operations.gitUnStageFile(repo, filepath);
      expect(await operations.gitRepoStatus(repo)).toEqual([]);
      await git.remove({ fs, dir, gitdir, filepath });
      await commit();
      expect(await committed()).toBeNull();
    });
  });

  // Electron passes only the text of an error to the window, so Git cannot tell
  // there that a file is missing.
  if (desktop)
    it('shows what the main process says about an open merge', async () => {
      jest
        .spyOn(fs.promises, 'readFile')
        .mockRejectedValue(new Error('ENOENT'));
      window.fsApi.isInMerge = async (project) => project === dir;

      window.fsApi.gitCommit = async () => ({
        status: 'refused',
        reason: 'openMerge',
      });

      expect(await operations.isInMerge(repo)).toBe(true);
      await expect(
        operations.gitCommit(repo, 'Next', 'author@example.com', 'Author'),
      ).rejects.toThrow('A merge is waiting to be finished.');
    });

  if (desktop)
    it('explains a refused commit and leaves the branch unborn', async () => {
      fs.writeFileSync(dir + '/' + filepath, 'first');
      await git.add({ fs, dir, gitdir, filepath });
      window.fsApi.gitCommit = async () => {
        return Promise.reject({
          status: 'refused',
          reason: 'gitHeld',
          file: '.git/index.lock',
        });
      };
      await expect(
        operations.gitCommit(repo, 'First', 'author@example.com', 'Author'),
      ).rejects.toThrow(
        /its lock, \.git\/index\.lock\. Wait for Git to finish and try again\.$/,
      );
      expect(await git.listBranches({ fs, dir, gitdir })).toEqual([]);
    });

  if (desktop)
    it('says why the desktop app could not stage a file', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const reason =
        'Could not stage file in project (EACCES). The folder ".git" does not allow new files, and saving needs to create one there. Allow this for your account and save again.';
      window.fsApi.gitStage = async () => {
        throw new Error(
          `Error invoking remote method 'fs:gitStage': Error: ${reason}`,
        );
      };

      const failed = operations.gitAddAllModified(repo, [
        { name: filepath, status: 'modified' },
      ]);

      await expect(failed).rejects.toBeInstanceOf(AuthorError);
      await expect(failed).rejects.toThrow(reason);
      await expect(failed).rejects.not.toThrow('remote method');
    });

  if (desktop)
    it('says why the desktop app left the index as it was', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      window.fsApi.gitStage = () =>
        Promise.reject({ status: 'refused', reason: 'indexDamaged' });

      const failed = operations.gitAddAllModified(repo, [
        { name: filepath, status: 'modified' },
      ]);

      await expect(failed).rejects.toBeInstanceOf(AuthorError);
      await expect(failed).rejects.toThrow(gitRefusals.indexDamaged);
      await expect(failed).rejects.toThrow('open them in Project Files');
    });

  it('rejects an unreadable status instead of reporting a clean tree', async () => {
    fs.writeFileSync(gitdir + '/index', 'invalid');
    await expect(operations.gitRepoStatus(repo)).rejects.toThrow();
  });

  it('allows a status refresh with no paths to inspect', async () => {
    await expect(operations.gitRepoStatus(repo, [])).resolves.toEqual([]);
  });

  it('rejects when single-file status fails', async () => {
    fs.writeFileSync(gitdir + '/index', 'invalid');
    await expect(operations.gitResolveFile(repo, filepath)).rejects.toThrow();
  });

  it.each(['modified', 'deleted_unstaged'] as const)(
    'reports a failed index update for a %s file',
    async (status) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest.spyOn(operations, 'gitRepoStatus').mockResolvedValue([]);
      fs.writeFileSync(dir + '/' + filepath, 'slide');
      fs.writeFileSync(gitdir + '/index', 'invalid');
      await expect(
        operations.gitAddAllModified(repo, [{ name: filepath, status }]),
      ).rejects.toThrow();
    },
  );
});

describe('A commit of a save beside another program', () => {
  const start = async (fileSystemType: fsType) => {
    const project = { repoName: 'repo', fileSystemType };
    const dir = getRepoPath(project);
    const gitdir = getGitDirectory(dir, false);
    const fs = createFsFromVolume(new Volume());
    /** The app as it is after it was closed and opened again. */
    const open = () => {
      const storage = new GitFS(false);
      storage.fs = fs;
      jest.spyOn(storage, 'savesTogether').mockReturnValue(false);
      return new GitOperations(storage);
    };
    const write = (file: string, text: string) => {
      fs.mkdirSync(`${dir}/course`, { recursive: true });
      fs.writeFileSync(`${dir}/${file}`, text);
    };
    const files = ['course/one.md', 'course/two.md', 'whole.md', 'part.md'];
    fs.mkdirSync(dir, { recursive: true });
    await git.init({ fs, dir, gitdir, defaultBranch: 'main' });
    for (const file of files) write(file, 'First');
    await git.add({ fs, dir, gitdir, filepath: files });
    const author = { name: 'Author', email: 'author@example.com' };
    await git.commit({ fs, dir, gitdir, message: 'First', author });
    return {
      open,
      write,
      /** The disk refuses the next index, and takes every other file. */
      refuseIndex: (andTheNote = false) => {
        const { writeFile } = fs.promises;
        let isRefused = false;
        const refusal = jest
          .spyOn(fs.promises, 'writeFile')
          .mockImplementation(async (file, ...rest) => {
            const isNote = file === `${gitdir}/rapid-staged.json`;
            if (file === `${gitdir}/index` || (isNote && isRefused)) {
              isRefused = andTheNote;
              throw new Error('The disk is full');
            }
            return writeFile.call(fs.promises, file, ...rest);
          });
        return () => refusal.mockRestore();
      },
      remove: (file: string) => fs.unlinkSync(`${dir}/${file}`),
      stageAsOther: (file: string) =>
        git.add({ fs, dir, gitdir, filepath: file }),
      removeAsOther: (file: string) =>
        git.remove({ fs, dir, gitdir, filepath: file }),
      save: async (operations: GitOperations, names: string[]) =>
        operations.gitAddAllModified(
          project,
          await operations.gitRepoStatus(project, names),
        ),
      stageFile: (operations: GitOperations, file: string) =>
        operations.gitStageFile(project, file),
      unstageFile: (operations: GitOperations, file: string) =>
        operations.gitUnStageFile(project, file),
      readLeftOut: (operations: GitOperations) =>
        operations.readLeftOut(project),
      commit: (operations: GitOperations) =>
        operations.gitCommit(
          project,
          'Save',
          author.email,
          author.name,
          'save',
        ),
      textOf: async (filepath: string) => {
        const [{ oid }] = await git.log({ fs, dir, gitdir, depth: 1 });
        const read = { fs, dir, gitdir, oid, filepath };
        return git.readBlob(read).then(
          ({ blob }) => Buffer.from(blob).toString(),
          () => null,
        );
      },
      /** Another program leads the branch back by one commit. */
      goBack: async () => {
        const [, { oid }] = await git.log({ fs, dir, gitdir, depth: 2 });
        const ref = 'refs/heads/main';
        await git.writeRef({ fs, dir, gitdir, ref, value: oid, force: true });
      },
      stagedOf: async (filepath: string) =>
        (await git.statusMatrix({ fs, dir, gitdir })).find(
          ([file]) => file === filepath,
        )?.[3],
    };
  };

  it('leaves out and names what that program staged in a picked folder', async () => {
    const at = await start(fsType.localFileSystem);
    const app = at.open();
    at.write('whole.md', 'Theirs');
    at.write('part.md', 'Theirs');
    await at.stageAsOther('whole.md');
    await at.stageAsOther('part.md');
    at.write('part.md', 'Theirs and more');
    at.write('course/one.md', 'Saved');
    await at.save(app, ['course/one.md']);

    expect(await at.readLeftOut(app)).toEqual({
      leftOut: ['part.md', 'whole.md'],
    });
    expect(await at.commit(app)).toMatchObject({
      status: 'committed',
      leftOut: ['part.md', 'whole.md'],
    });

    expect(await at.textOf('course/one.md')).toBe('Saved');
    expect(await at.textOf('whole.md')).toBe('First');
    expect(await at.textOf('part.md')).toBe('First');
    expect(await at.stagedOf('whole.md')).toBe(2);
    expect(await at.stagedOf('part.md')).toBe(3);
  });

  it('holds all that the app staged in a picked folder before a restart', async () => {
    const at = await start(fsType.localFileSystem);
    const before = at.open();
    at.write('course/one.md', 'Saved earlier');
    await at.save(before, ['course/one.md']);
    at.write('course/picture.png', 'Picture');
    await at.stageFile(before, 'course/picture.png');
    at.remove('course/two.md');
    await at.stageFile(before, 'course/two.md');
    at.write('whole.md', 'Ticked, then unticked');
    await at.stageFile(before, 'whole.md');
    await at.unstageFile(before, 'whole.md');
    await at.stageAsOther('whole.md');

    const app = at.open();
    expect(await at.readLeftOut(app)).toEqual({ leftOut: ['whole.md'] });
    expect(await at.commit(app)).toMatchObject({ leftOut: ['whole.md'] });

    expect(await at.textOf('course/one.md')).toBe('Saved earlier');
    expect(await at.textOf('course/picture.png')).toBe('Picture');
    expect(await at.textOf('course/two.md')).toBeNull();
    expect(await at.textOf('whole.md')).toBe('First');
  });

  it('still holds an earlier save when a later one could not be staged', async () => {
    const at = await start(fsType.localFileSystem);
    const app = at.open();
    at.write('course/one.md', 'Saved');
    await at.save(app, ['course/one.md']);
    at.write('course/one.md', 'First');
    const accept = at.refuseIndex();
    await expect(at.stageFile(app, 'course/one.md')).rejects.toThrow();
    accept();
    at.write('course/one.md', 'Saved');

    expect(await at.readLeftOut(app)).toEqual({});
    expect(await at.commit(app)).toMatchObject({ status: 'committed' });
    expect(await at.textOf('course/one.md')).toBe('Saved');
  });

  it.each(['stageFile', 'unstageFile', 'save'] as const)(
    'says that the note of an earlier save is wrong when %s and the way back fail',
    async (action) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const at = await start(fsType.localFileSystem);
      const app = at.open();
      at.write('course/one.md', 'Saved');
      at.write('course/two.md', 'Saved');
      await at.save(app, ['course/one.md', 'course/two.md']);
      at.write('course/one.md', 'Saved again');
      const accept = at.refuseIndex(true);

      const failed =
        action === 'save'
          ? at.save(app, ['course/one.md'])
          : at[action](app, 'course/one.md');

      await expect(failed).rejects.toBeInstanceOf(AuthorError);
      await expect(failed).rejects.toThrow(gitRefusals.noteKept);
      accept();
    },
  );

  describe.each(['before it', 'while the first try failed'])(
    'when that program staged a deletion of a save %s',
    (moment) => {
      it.each([
        ['a deletion', []],
        ['a move', ['course/moved.md']],
      ])('holds all of %s', async (_name, added: string[]) => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const at = await start(fsType.localFileSystem);
        const app = at.open();
        const saved = [...added, 'course/one.md'];
        for (const file of added) at.write(file, 'First');
        at.remove('course/one.md');
        if (moment !== 'before it') {
          const accept = at.refuseIndex();
          await expect(at.save(app, saved)).rejects.toThrow();
          accept();
        }
        for (const file of added) await at.stageAsOther(file);
        await at.removeAsOther('course/one.md');
        await at.save(app, saved);

        expect(await at.readLeftOut(app)).toEqual({});
        expect(await at.commit(app)).not.toHaveProperty('leftOut');

        expect(await at.textOf('course/one.md')).toBeNull();
        for (const file of added) expect(await at.textOf(file)).toBe('First');
      });
    },
  );

  it('makes no commit of a new file that is gone, and names it', async () => {
    const at = await start(fsType.localFileSystem);
    const app = at.open();
    at.write('gone.md', 'Theirs');
    await at.stageAsOther('gone.md');
    at.remove('gone.md');

    expect(await at.readLeftOut(app)).toEqual({ gone: ['gone.md'] });
    expect(await at.commit(app)).toEqual({
      status: 'nothingToCommit',
      gone: ['gone.md'],
    });
    expect(await at.stagedOf('gone.md')).toBe(3);
  });

  it('counts a committed save no more when the branch goes back', async () => {
    const at = await start(fsType.localFileSystem);
    const app = at.open();
    at.write('course/one.md', 'Saved');
    await at.save(app, ['course/one.md']);
    await at.commit(app);
    await at.goBack();
    await at.stageAsOther('course/one.md');

    expect(await at.commit(app)).toEqual({
      status: 'nothingToCommit',
      leftOut: ['course/one.md'],
    });
  });

  it('takes all that is staged in browser storage', async () => {
    const at = await start(fsType.inBrowser);
    const app = at.open();
    at.write('whole.md', 'Staged');
    await at.stageAsOther('whole.md');

    expect(await at.readLeftOut(app)).toEqual({});
    expect(await at.commit(app)).not.toHaveProperty('leftOut');
    expect(await at.textOf('whole.md')).toBe('Staged');
  });
});
