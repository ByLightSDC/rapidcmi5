import { useContext } from 'react';
import { act, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer } from '@rapid-cmi5/ui';
import { createFsFromVolume, Volume } from 'memfs';
import * as isomorphicGit from 'isomorphic-git';
import { Provider } from 'react-redux';

import courseBuilder from '../store/courseBuilderReducer';
import repoManager, { fsType } from '../store/repoManagerReducer';
import { warningModalId } from '../dialogs/constants';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { GitFS } from '../../services/storage/fileSystem';
import {
  commitFiles,
  type CommitPlace,
  markOtherText,
  stageInCopy,
} from '../../services/git/commitRules';
import { stageTogether } from '../../services/git/gitIndex';
import { GitOperations } from '../../services/git/gitOperations';
import { createNewCourseInFs } from '../../services/course/useCourseOperationsUtils';
import { gitStatusNotReadTitle } from './constants';
import { GitContext, GitContextProvider } from './GitContext';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));
jest.mock('./usePublishActions', () => ({ usePublishActions: () => ({}) }));

const repo = { repoName: 'repo', fileSystemType: fsType.localFileSystem };
const disk = '/localFileSystem/repo/';
const index = `${disk}.rapid-git/index`;

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let operations: GitOperations;
let git: React.ContextType<typeof GitContext>;

const Probe = () => {
  git = useContext(GitContext);
  return null;
};

// The result of act is not a full promise, so it cannot be passed to expect.
const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};

const modal = () => store.getState().commonApp.modal;
const readIndex = () => Array.from(volume.readFileSync(index) as Buffer);
// A time well after the commit, so a changed file never looks unchanged.
const later = new Date(Date.now() + 60_000);

/** The status that Git itself reports, read without writing the index. */
const statusInIndex = async () =>
  (
    await isomorphicGit.statusMatrix({
      fs: fs.getFs(),
      dir: disk,
      gitdir: `${disk}.rapid-git`,
      refresh: false,
    })
  ).filter(
    ([, head, workdir, stage]) => !(head === 1 && workdir === 1 && stage === 1),
  );

/** Fails the next calls of one file system function for the index file. */
const refuseIndex = (call: 'readFile' | 'writeFile', times: number) => {
  const original = fs.fs.promises[call];
  let failures = times;
  return jest
    .spyOn(fs.fs.promises, call)
    .mockImplementation(async (...args: unknown[]) => {
      if (args[0] === index && failures > 0) {
        failures--;
        throw Object.assign(new Error('Permission denied'), {
          code: 'EACCES',
        });
      }
      return Reflect.apply(original, fs.fs.promises, args);
    });
};

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  operations = new GitOperations(fs);
  await operations.initGitRepo(repo);
  await createNewCourseInFs({
    r: repo,
    fsInstance: fs,
    courseTitle: 'Course',
    coursePath: 'course',
    courseAu: 'intro',
    courseDescription: 'Course',
    courseId: 'course',
  });
  await fs.createFile(repo, 'notes.txt', 'notes');
  await operations.gitAddAllModified(
    repo,
    await operations.gitRepoStatus(repo),
  );
  await operations.gitCommit(repo, 'First', 'author@example.com', 'Author');
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(repo);

  store = createStore();
  render(
    <Provider store={store}>
      <GitContextProvider>
        <Probe />
      </GitContextProvider>
    </Provider>,
  );
});

afterEach(() => jest.restoreAllMocks());

describe('reading the status', () => {
  const changes: [string, () => Promise<unknown>, object[]][] = [
    [
      'a staged edit',
      async () => {
        await fs.createFile(repo, 'notes.txt', 'staged');
        await operations.gitStageFile(repo, 'notes.txt');
      },
      [{ name: 'notes.txt', status: 'staged' }],
    ],
    [
      'a deleted file',
      () => fs.deleteFile(repo, 'notes.txt'),
      [{ name: 'notes.txt', status: 'deleted_unstaged' }],
    ],
    [
      'an untracked file',
      () => fs.createFile(repo, 'new.txt', 'new'),
      [{ name: 'new.txt', status: 'untracked' }],
    ],
    [
      'a new file that was staged and then deleted',
      async () => {
        await fs.createFile(repo, 'new.txt', 'new');
        await operations.gitStageFile(repo, 'new.txt');
        await fs.deleteFile(repo, 'new.txt');
      },
      [{ name: 'new.txt', status: 'added_then_deleted' }],
    ],
    [
      'an edit of equal size',
      async () => {
        await fs.createFile(repo, 'notes.txt', 'NOTES');
        volume.utimesSync(`${disk}notes.txt`, later, later);
      },
      [{ name: 'notes.txt', status: 'modified' }],
    ],
    [
      'a changed timestamp',
      async () => volume.utimesSync(`${disk}notes.txt`, later, later),
      [],
    ],
  ];

  it.each(changes)(
    'leaves the index as it was after %s',
    async (_change, change, listed) => {
      await change();
      const before = readIndex();

      await run(() => git.openLocalRepo());

      expect(git.modifiedFiles).toEqual(listed);
      expect(readIndex()).toEqual(before);
    },
  );

  it('leaves the index as it was when a staged new file is deleted from the list', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'new.txt', 'new');
    await run(() => git.handleStageFile('new.txt'));
    expect(git.modifiedFiles).toEqual([{ name: 'new.txt', status: 'added' }]);
    const before = readIndex();

    await run(() => git.handleRemoveFile('new.txt'));

    expect(git.modifiedFiles).toEqual([
      { name: 'new.txt', status: 'added_then_deleted' },
    ]);
    expect(git.canCommit).toBe(false);
    expect(readIndex()).toEqual(before);

    // The tick of its row takes it out of the index.
    await run(() => git.handleStageAll(true));
    expect(git.modifiedFiles).toEqual([]);
    expect(await statusInIndex()).toEqual([]);
  });

  it('lists the changes when the index cannot be written', async () => {
    await fs.createFile(repo, 'new.txt', 'new');
    await operations.gitStageFile(repo, 'new.txt');
    await fs.deleteFile(repo, 'new.txt');
    await fs.deleteFile(repo, 'notes.txt');
    volume.utimesSync(`${disk}course/RC5.yaml`, later, later);
    refuseIndex('writeFile', Infinity);

    await run(() => git.openLocalRepo());

    expect(modal().type).toBe('');
    expect(git.modifiedFiles).toEqual([
      { name: 'new.txt', status: 'added_then_deleted' },
      { name: 'notes.txt', status: 'deleted_unstaged' },
    ]);
  });

  it('warns instead of listing too little when the index cannot be read', async () => {
    await fs.deleteFile(repo, 'notes.txt');
    refuseIndex('readFile', Infinity);

    await run(() => git.openLocalRepo());

    expect(modal()).toMatchObject({
      type: warningModalId,
      meta: { title: gitStatusNotReadTitle },
    });
  });
});

describe('committing', () => {
  it('leaves a new file staged that was staged and then deleted', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'new.txt', 'new');
    await fs.createFile(repo, 'notes.txt', 'changed');
    await run(() => git.handleStageFile('new.txt'));
    await run(() => git.handleStageFile('notes.txt'));
    await fs.deleteFile(repo, 'new.txt');

    await run(() =>
      git.handleCommit({
        authorEmail: 'author@example.com',
        authorName: 'Author',
        commitMessage: 'Notes',
      }),
    );

    const options = { fs: fs.getFs(), dir: disk, gitdir: `${disk}.rapid-git` };
    const committed = await isomorphicGit.listFiles({
      ...options,
      ref: 'HEAD',
    });
    expect(committed).toContain('notes.txt');
    expect(committed).not.toContain('new.txt');
    expect(await isomorphicGit.listFiles(options)).toContain('new.txt');
    expect(git.modifiedFiles).toEqual([
      { name: 'new.txt', status: 'added_then_deleted' },
    ]);
  });
});

const options = (dir: string) => ({
  fs: fs.getFs(),
  dir,
  gitdir: `${dir}/.rapid-git`,
});

/** Gives the operations of the desktop host, over the same files. */
const desktopOperations = () => {
  // The desktop host runs these Git calls in its main process.
  Object.defineProperty(window, 'fsApi', {
    configurable: true,
    value: {
      getStatus: async (dir: string, written?: string[]) =>
        markOtherText(
          { git: isomorphicGit, ...options(dir) },
          await isomorphicGit.statusMatrix({
            ...options(dir),
            refresh: false,
          }),
          written,
        ),
      gitStage: async (dir: string, added: string[], removed: string[]) => {
        const host = { git: isomorphicGit, ...options(dir) };
        const staged = await stageInCopy(host, [...added, ...removed], (copy) =>
          stageTogether(copy, { added, removed }),
        );
        if (!staged) return;
        await staged.note();
        await host.fs.promises.writeFile(`${host.gitdir}/index`, staged.bytes);
      },
      setGitConfig: (dir: string, path: string, value: string) =>
        isomorphicGit.setConfig({ ...options(dir), path, value }),
      gitCommit: (
        dir: string,
        message: string,
        name: string,
        email: string,
        from: CommitPlace,
        branch?: string,
      ) =>
        commitFiles(
          { git: isomorphicGit, ...options(dir), isStagingNoted: true },
          { from, message, branch, author: { name, email } },
        ),
    },
  });
  const desktop = createNewFsInstance(false);
  desktop.fs = fs.fs;
  desktop.isElectron = true;
  return new GitOperations(desktop);
};

describe('committing on desktop', () => {
  afterEach(() => Reflect.deleteProperty(window, 'fsApi'));

  it('leaves a new file staged that was staged and then deleted', async () => {
    await fs.createFile(repo, 'new.txt', 'new');
    await fs.createFile(repo, 'notes.txt', 'changed');
    await operations.gitStageFile(repo, 'new.txt');
    await operations.gitStageFile(repo, 'notes.txt');
    await fs.deleteFile(repo, 'new.txt');

    await desktopOperations().gitCommit(
      repo,
      'Notes',
      'author@example.com',
      'Author',
    );

    const committed = await isomorphicGit.listFiles({
      ...options(disk),
      ref: 'HEAD',
    });
    expect(committed).toContain('notes.txt');
    expect(committed).not.toContain('new.txt');
    expect(await isomorphicGit.listFiles(options(disk))).toContain('new.txt');
  });

  it('stops for a staged edit of a file that was then deleted', async () => {
    await fs.createFile(repo, 'notes.txt', 'staged edit');
    await operations.gitStageFile(repo, 'notes.txt');
    await fs.deleteFile(repo, 'notes.txt');
    await fs.createFile(repo, 'other.txt', 'other');
    await operations.gitStageFile(repo, 'other.txt');

    await expect(
      desktopOperations().gitCommit(
        repo,
        'Other',
        'author@example.com',
        'Author',
      ),
    ).rejects.toThrow('notes.txt');

    expect(await readCommitted('notes.txt')).toBe('notes');
    expect(await readCommitted('other.txt')).toBeNull();
  });
});

describe('unstaging all files', () => {
  it('names a file that stays staged and lists what the index holds', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'a.txt', 'a');
    await fs.createFile(repo, 'b.txt', 'b');
    await run(() => git.handleStageFile('a.txt'));
    await run(() => git.handleStageFile('b.txt'));
    const [first, second] = git.modifiedFiles.map(({ name }) => name);
    refuseIndex('writeFile', 1);

    await expect(run(() => git.handleUnstageAll())).rejects.toThrow(
      `Could not unstage ${first}.`,
    );
    // A rejected act leaves the last state update unrendered.
    await run(() => undefined);

    expect(git.modifiedFiles).toEqual(
      expect.arrayContaining([
        { name: first, status: 'added' },
        { name: second, status: 'untracked' },
      ]),
    );
    expect(git.modifiedFiles).toHaveLength(2);
    expect(await statusInIndex()).toEqual(
      expect.arrayContaining([
        [first, 0, 2, 2],
        [second, 0, 2, 0],
      ]),
    );
  });
});

const author = { authorEmail: 'author@example.com', authorName: 'Author' };
const commit = () => git.handleCommit({ ...author, commitMessage: 'Next' });
const gitOptions = () => ({
  fs: fs.getFs(),
  dir: disk,
  gitdir: `${disk}.rapid-git`,
});
/** Reads a file of the last commit as text, or null if it holds none. */
const readCommitted = async (filepath: string) => {
  const oid = await isomorphicGit.resolveRef({ ...gitOptions(), ref: 'HEAD' });
  return isomorphicGit.readBlob({ ...gitOptions(), oid, filepath }).then(
    ({ blob }) => new TextDecoder().decode(blob),
    () => null,
  );
};

describe('desktop commits limited to files staged by the editor', () => {
  const save = () =>
    git.handleCommit({ ...author, commitMessage: 'Save' }, 'save');
  const draft = ['draft.txt', 0, 0, 3];

  beforeEach(async () => {
    await fs.createFile(repo, 'old.txt', 'slide');
    await operations.gitStageFile(repo, 'old.txt');
    await operations.gitCommit(repo, 'Slide', author.authorEmail, 'Author');
    await run(() => git.openLocalRepo());
    // The slide is renamed by the save, and the rest was staged before it.
    await fs.createFile(repo, 'new.txt', 'slide');
    await fs.deleteFile(repo, 'old.txt');
    await fs.createFile(repo, 'draft.txt', 'the only copy');
    await operations.gitStageFile(repo, 'draft.txt');
    await fs.deleteFile(repo, 'draft.txt');
    desktopOperations();
    fs.isElectron = true;
  });

  afterEach(() => Reflect.deleteProperty(window, 'fsApi'));

  it('stages both names of a renamed slide and nothing else', async () => {
    await fs.createFile(repo, 'part.txt', 'a part');
    await isomorphicGit.add({ ...gitOptions(), filepath: 'part.txt' });
    await fs.createFile(repo, 'part.txt', 'a part and more');
    await isomorphicGit.remove({ ...gitOptions(), filepath: 'notes.txt' });
    const others = [draft, ['notes.txt', 1, 1, 0], ['part.txt', 0, 2, 3]];

    await run(() => git.handleStageAll(false, []));
    expect(await statusInIndex()).toEqual(
      expect.arrayContaining([
        ...others,
        ['new.txt', 0, 2, 0],
        ['old.txt', 1, 0, 1],
      ]),
    );

    await run(() => git.handleStageAll(false, ['new.txt', 'old.txt']));
    expect(await statusInIndex()).toEqual(
      expect.arrayContaining([
        ...others,
        ['new.txt', 0, 2, 2],
        ['old.txt', 1, 0, 0],
      ]),
    );

    // What another program has staged stays as it is, and out of the commit.
    await run(save);
    const after = await statusInIndex();
    expect(after).toHaveLength(others.length);
    expect(after).toEqual(expect.arrayContaining(others));
    expect(await readCommitted('new.txt')).toBe('slide');
    expect(await readCommitted('old.txt')).toBeNull();
    expect(await readCommitted('notes.txt')).toBe('notes');
    expect(await readCommitted('part.txt')).toBeNull();
  });

  it('keeps the staged copy of a deleted draft when the branch refuses, and when it does not', async () => {
    const { writeFile } = fs.fs.promises;
    const refusal = jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (String(args[0]).endsWith('refs/heads/main'))
          throw Object.assign(new Error('Disk full'), { code: 'ENOSPC' });
        return Reflect.apply(writeFile, fs.fs.promises, args);
      });
    await run(() => git.handleStageAll(false, ['new.txt', 'old.txt']));

    await expect(run(save)).rejects.toThrow();
    expect(await statusInIndex()).toContainEqual(draft);

    refusal.mockRestore();
    await run(save);
    expect(await statusInIndex()).toEqual([draft]);
    expect(await readCommitted('new.txt')).toBe('slide');
    expect(await readCommitted('old.txt')).toBeNull();
  });
});

describe('a committed file that is only staged as deleted', () => {
  it.each([
    ['notes', 'deleted_staged_with_rename'],
    ['later text', 'deleted_staged_with_changes'],
  ] as const)(
    'has a ticked row that a refused save can point to, with the text "%s"',
    async (text, status) => {
      await fs.createFile(repo, 'notes.txt', text);
      await operations.gitRemoveFromIndex(repo, ['notes.txt']);
      await fs.createFile(repo, 'other.txt', 'other');
      await fs.createFile(repo, 'new.txt', 'new');
      await run(() => git.openLocalRepo());
      await run(() => git.handleStageFile('other.txt'));
      const save = () =>
        git.handleCommit({ ...author, commitMessage: 'Save' }, 'save');
      const row = { name: 'notes.txt', status };
      expect(git.modifiedFiles).toContainEqual(row);
      expect(git.modifiedFiles).toContainEqual({
        name: 'new.txt',
        status: 'untracked',
      });

      await expect(run(save)).rejects.toThrow('notes.txt');
      await run(() => git.handleReadStatus());
      expect(git.modifiedFiles).toContainEqual(row);
      expect(git.numStaged).toBe(2);

      await run(() => git.handleUnStageFile('notes.txt'));
      expect(git.numStaged).toBe(1);
      await run(save);
      expect(await readCommitted('notes.txt')).toBe('notes');
      expect(await readCommitted('other.txt')).toBe('other');
    },
  );
});

describe('a commit that is refused after the list was read', () => {
  const editAfterStaging = async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'notes.txt', 'text 1');
    await run(() => git.handleStageFile('notes.txt'));
    await fs.createFile(repo, 'notes.txt', 'text 2');
    expect(git.modifiedFiles).toEqual([
      { name: 'notes.txt', status: 'staged' },
    ]);
  };

  it('shows the row as it is now', async () => {
    await editAfterStaging();

    await run(() =>
      expect(commit()).rejects.toThrow('The staged content of notes.txt'),
    );

    expect(git.modifiedFiles).toEqual([
      { name: 'notes.txt', status: 'staged_with_changes' },
    ]);
  });

  it('marks the list as out of date when it cannot be read', async () => {
    await editAfterStaging();
    jest
      .spyOn(fs, 'getFolderStructureWithMtime')
      .mockRejectedValue(new Error('Cannot read'));

    await run(() =>
      expect(commit()).rejects.toThrow('The staged content of notes.txt'),
    );

    expect(git.isStatusStale).toBe(true);
    expect(git.canCommit).toBe(false);
  });

  it('is not made on another branch than the dialog shows', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'notes.txt', 'text 1');
    await run(() => git.handleStageFile('notes.txt'));
    await isomorphicGit.branch({
      ...gitOptions(),
      ref: 'other',
      checkout: true,
    });

    await expect(
      run(() =>
        git.handleCommit({ ...author, commitMessage: 'Next', branch: 'main' }),
      ),
    ).rejects.toThrow('The project is on another branch now');

    expect(await readCommitted('notes.txt')).toBe('notes');
  });
});

describe('committing after a stage that failed', () => {
  it('leaves the refused change out of the index and the commit', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'other.txt', 'other');
    await run(() => git.handleStageFile('other.txt'));
    await fs.createFile(repo, 'notes.txt', 'refused edit');
    const stored = readIndex();
    const refusal = refuseIndex('writeFile', 1);
    await expect(run(() => git.handleStageFile('notes.txt'))).rejects.toThrow();
    refusal.mockRestore();
    await run(() => undefined);
    expect(readIndex()).toEqual(stored);

    await run(commit);

    expect(await readCommitted('other.txt')).toBe('other');
    expect(await readCommitted('notes.txt')).toBe('notes');
    expect(git.modifiedFiles).toEqual([
      { name: 'notes.txt', status: 'modified' },
    ]);
  });
});

describe('committing files that changed after they were staged', () => {
  it('stops for a staged edit of a file that was then deleted', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'notes.txt', 'staged edit');
    await run(() => git.handleStageFile('notes.txt'));
    await fs.deleteFile(repo, 'notes.txt');
    await run(() => git.openLocalRepo());
    expect(git.modifiedFiles).toEqual([
      { name: 'notes.txt', status: 'deleted_unstaged' },
    ]);
    await fs.createFile(repo, 'other.txt', 'other');
    await run(() => git.handleStageFile('other.txt'));

    await expect(run(commit)).rejects.toThrow('notes.txt');

    expect(await readCommitted('notes.txt')).toBe('notes');
    expect(await readCommitted('other.txt')).toBeNull();
  });

  it('commits the deletion once the author stages it', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'notes.txt', 'staged edit');
    await run(() => git.handleStageFile('notes.txt'));
    await fs.deleteFile(repo, 'notes.txt');
    await run(() => git.handleStageFile('notes.txt'));

    await run(commit);

    expect(await readCommitted('notes.txt')).toBeNull();
  });

  it('stops for a removed new file that was created again', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'temp.txt', 'discarded');
    await run(() => git.handleStageFile('temp.txt'));
    await run(() => git.handleRemoveFile('temp.txt'));
    await run(() => git.handleCreateFile('temp.txt', false, 'kept'));
    await fs.createFile(repo, 'other.txt', 'other');
    await run(() => git.handleStageFile('other.txt'));

    await expect(run(commit)).rejects.toThrow('temp.txt');
    expect(await readCommitted('temp.txt')).toBeNull();

    await run(() => git.handleStageFile('temp.txt'));
    await run(commit);
    expect(await readCommitted('temp.txt')).toBe('kept');
  });
});

describe('a staged edit whose file is back to its last commit', () => {
  /** Stages an edit of notes.txt, then puts its committed text back on disk. */
  const stageThenRestore = async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'notes.txt', 'staged edit');
    await run(() => git.handleStageFile('notes.txt'));
    await fs.createFile(repo, 'notes.txt', 'notes');
    await fs.createFile(repo, 'other.txt', 'other');
    await run(() => git.handleStageFile('other.txt'));
  };

  it.each([
    ['a full read', () => git.openLocalRepo()],
    ['a read of the file', () => git.handleUpdateFile('notes.txt', 'notes')],
  ])('has a row whose tick clears the stop, after %s', async (_, read) => {
    await stageThenRestore();
    await run(read);

    expect(git.modifiedFiles).toContainEqual({
      name: 'notes.txt',
      status: 'staged_with_changes',
    });
    await expect(run(commit)).rejects.toThrow('notes.txt');

    await run(() => git.handleStageFile('notes.txt'));
    await run(commit);

    expect(await readCommitted('notes.txt')).toBe('notes');
    expect(await readCommitted('other.txt')).toBe('other');
    expect(git.modifiedFiles).toEqual([]);
  });

  it('has a row whose revert clears the stop', async () => {
    await stageThenRestore();
    await run(() => git.openLocalRepo());
    expect(git.modifiedFiles).toContainEqual({
      name: 'notes.txt',
      status: 'staged_with_changes',
    });
    await expect(run(commit)).rejects.toThrow('notes.txt');

    await run(() => git.handleRevertFile('notes.txt'));
    await run(commit);

    expect(await readCommitted('notes.txt')).toBe('notes');
    expect(await readCommitted('other.txt')).toBe('other');
  });
});

describe('the message of a commit that stops', () => {
  const stageEdit = async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'notes.txt', 'staged edit');
    await run(() => git.handleStageFile('notes.txt'));
  };

  it.each([
    {
      state: 'a staged edit of a deleted file',
      name: 'notes.txt',
      change: async () => {
        await stageEdit();
        await fs.deleteFile(repo, 'notes.txt');
      },
      status: 'deleted_unstaged',
      committed: null,
    },
    {
      state: 'a staged edit that was edited again',
      name: 'notes.txt',
      change: async () => {
        await stageEdit();
        await fs.createFile(repo, 'notes.txt', 'later edit');
      },
      status: 'staged_with_changes',
      committed: 'later edit',
    },
    {
      state: 'a staged edit whose file is back to its last commit',
      name: 'notes.txt',
      change: async () => {
        await stageEdit();
        await fs.createFile(repo, 'notes.txt', 'notes');
      },
      status: 'staged_with_changes',
      committed: 'notes',
    },
    {
      state: 'a removed new file that was created again',
      name: 'temp.txt',
      change: async () => {
        await run(() => git.openLocalRepo());
        await fs.createFile(repo, 'temp.txt', 'discarded');
        await run(() => git.handleStageFile('temp.txt'));
        await run(() => git.handleRemoveFile('temp.txt'));
        await run(() => git.handleCreateFile('temp.txt', false, 'kept'));
      },
      status: 'added_with_changes',
      committed: 'kept',
    },
  ])(
    'names an action that the row offers, for $state',
    async ({ name, change, status, committed }) => {
      await change();
      await fs.createFile(repo, 'other.txt', 'other');
      await run(() => git.handleStageFile('other.txt'));
      await run(() => git.openLocalRepo());

      await expect(run(commit)).rejects.toThrow(
        `The staged content of ${name} differs from the file on disk. Tick its row in Source Control to stage it before committing.`,
      );

      // GitFileStatus.test.tsx checks that a row with this status stages the
      // file when it is ticked.
      expect(git.modifiedFiles).toContainEqual({ name, status });

      await run(() => git.handleStageFile(name));
      await run(commit);
      expect(await readCommitted(name)).toBe(committed);
    },
  );
});

it('disables stale Git actions after an unconfirmed staging until the next read', async () => {
  await run(() => git.openLocalRepo());
  await fs.createFile(repo, 'other.txt', 'other');
  await run(() => git.handleStageFile('other.txt'));
  expect(git.canCommit).toBe(true);
  const { readFile } = fs.fs.promises;
  const refusal = jest
    .spyOn(fs.fs.promises, 'readFile')
    .mockImplementation(async (...args: unknown[]) => {
      if (args[0] === index)
        throw Object.assign(new Error('Cannot read'), { code: 'EACCES' });
      return Reflect.apply(readFile, fs.fs.promises, args);
    });
  await run(() =>
    expect(git.handleStageAll()).rejects.toThrow(/could not confirm/i),
  );
  refusal.mockRestore();
  expect(git.isStatusStale).toBe(true);
  expect(git.canCommit).toBe(false);
  await run(() => git.handleReadStatus());
  expect(git.isStatusStale).toBe(false);
  expect(git.canCommit).toBe(true);
});

describe('a commit whose status cannot be read again', () => {
  /** Refuses the first read of the index after the branch moves. */
  const refuseReadAfterCommit = () => {
    const { writeFile } = fs.fs.promises;
    let hasMoved = false;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (String(args[0]).endsWith('refs/heads/main')) hasMoved = true;
        return Reflect.apply(writeFile, fs.fs.promises, args);
      });
    const { readFile } = fs.fs.promises;
    let failures = 1;
    jest
      .spyOn(fs.fs.promises, 'readFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === index && hasMoved && failures > 0) {
          failures--;
          throw Object.assign(new Error('Permission denied'), {
            code: 'EACCES',
          });
        }
        return Reflect.apply(readFile, fs.fs.promises, args);
      });
  };

  it('keeps the commit, warns and disables actions until the status is read', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'other.txt', 'other');
    await run(() => git.handleStageFile('other.txt'));
    expect(git.canCommit).toBe(true);
    refuseReadAfterCommit();

    await run(commit);

    expect(await readCommitted('other.txt')).toBe('other');
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'warning' }),
    );
    expect(git.isStatusStale).toBe(true);
    expect(git.canCommit).toBe(false);

    await run(() => git.handleReadStatus());
    expect(git.isStatusStale).toBe(false);
    expect(git.modifiedFiles).toEqual([]);
  });
});

describe('unstaging all files when the list cannot be read again', () => {
  it('names the file that stays staged and warns about the list', async () => {
    await run(() => git.openLocalRepo());
    await fs.createFile(repo, 'a.txt', 'a');
    await fs.createFile(repo, 'b.txt', 'b');
    await run(() => git.handleStageFile('a.txt'));
    await run(() => git.handleStageFile('b.txt'));
    const [first] = git.modifiedFiles.map(({ name }) => name);
    // The first reset fails, and so does the read of the list after the second.
    const { writeFile, readFile } = fs.fs.promises;
    let writes = 0;
    let isRefreshing = false;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === index && ++writes <= 1) {
          throw Object.assign(new Error('Permission denied'), {
            code: 'EACCES',
          });
        }
        await Reflect.apply(writeFile, fs.fs.promises, args);
        if (args[0] === index) isRefreshing = true;
      });
    jest
      .spyOn(fs.fs.promises, 'readFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === index && isRefreshing) {
          isRefreshing = false;
          throw Object.assign(new Error('Permission denied'), {
            code: 'EACCES',
          });
        }
        return Reflect.apply(readFile, fs.fs.promises, args);
      });

    const unstage = run(() => git.handleUnstageAll());

    await expect(unstage).rejects.toThrow(`Could not unstage ${first}.`);
    await expect(unstage).rejects.toThrow('could not be read again');
  });
});
