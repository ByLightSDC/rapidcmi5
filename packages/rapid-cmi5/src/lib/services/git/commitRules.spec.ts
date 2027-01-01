import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import {
  commitFiles,
  type CommitProject,
  type CommitRequest,
  finishBeforeStaging,
  finishLastCommit,
  readReview,
} from './commitRules';

const dir = '/course';
const gitdir = `${dir}/.git`;
const index = `${gitdir}/index`;
const branchFile = `${gitdir}/refs/heads/main`;
const commitNote = `${gitdir}/rapid-commit.json`;
const author = { name: 'Author', email: 'author@example.com' };
const colleague = { name: 'Colleague', email: 'colleague@example.com' };
const time = new Date('2026-01-01T00:00:00Z');

type Call = { method: string; path: string };

let disk: ReturnType<typeof createFsFromVolume>;
/** What another Git program uses, and what a test looks things up with. */
let repo: { fs: typeof disk; dir: string; gitdir: string };
let project: CommitProject;
/** Runs before each call of the app, and can refuse it. */
let onCall: (call: Call) => unknown;
/** Runs after each call of the app, and can report an error for it. */
let afterCall: (call: Call) => unknown;

const write = (file: string, text: string) => {
  const path = `${dir}/${file}`;
  disk.mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  disk.writeFileSync(path, text);
  disk.utimesSync(path, time, time);
};
const remove = (file: string) => disk.unlinkSync(`${dir}/${file}`);
const stage = (...filepath: string[]) =>
  git.add({ ...repo, fs: project.fs, filepath });
const start = async (files: Record<string, string>) => {
  for (const [file, text] of Object.entries(files)) write(file, text);
  await stage(...Object.keys(files));
  return git.commit({ ...repo, author, message: 'Start' });
};
const tip = (ref = 'HEAD') => git.resolveRef({ ...repo, ref });
const committed = async (filepath: string) => {
  const { blob } = await git.readBlob({
    ...repo,
    oid: await tip(),
    filepath,
  });
  return new TextDecoder().decode(blob);
};
const filesIn = (ref?: string) => git.listFiles({ ...repo, ref });
const stagedText = async (filepath: string) => {
  const ids: string[] = await git.walk({
    ...repo,
    trees: [git.STAGE()],
    map: async (file, [entry]) =>
      file === filepath ? entry?.oid() : undefined,
  });
  const { blob } = await git.readBlob({ ...repo, oid: ids.flat()[0] });
  return new TextDecoder().decode(blob);
};
const statusOf = (filepath: string) => git.status({ ...repo, filepath });
const commit = (from: CommitRequest['from'], message = 'Mine') =>
  commitFiles(project, { from, message, author });
const review = () => readReview(project);
/** Commits what Changes shows, and ends the app right before or after this call. */
const commitUntil = async (
  isAt: (call: Call) => boolean,
  end: 'before' | 'after' = 'before',
) => {
  const reviewed = await review();
  let hasEnded = false;
  let ended: () => void = () => undefined;
  const stop = (call: Call) => {
    hasEnded ||= isAt(call);
    if (!hasEnded) return undefined;
    ended();
    return new Promise(() => undefined);
  };
  if (end === 'before') onCall = stop;
  else afterCall = stop;
  await Promise.race([
    commit(reviewed),
    new Promise<void>((resolve) => {
      ended = resolve;
    }),
  ]);
  expect(hasEnded).toBe(true);
  onCall = () => undefined;
  afterCall = () => undefined;
};
const once = (isAt: (call: Call) => boolean, run: () => unknown) => {
  let isDone = false;
  return async (call: Call) => {
    if (isDone || !isAt(call)) return;
    isDone = true;
    await run();
  };
};
/** The moment in which the app stores what it commits. */
const isStoring = ({ method, path }: Call) =>
  method === 'writeFile' && path.startsWith(`${gitdir}/objects/`);
const isWriteOf =
  (file: string) =>
  ({ method, path }: Call) =>
    method === 'writeFile' && path === file;
const fail = (code: string) => () => {
  throw Object.assign(new Error(code), { code });
};

beforeEach(async () => {
  disk = createFsFromVolume(new Volume());
  // The Git library has one lock for each path in a process. Another program
  // does not wait for it, so it writes the path in another way.
  repo = { fs: disk, dir, gitdir: `${dir}/../course/.git` };
  onCall = () => undefined;
  afterCall = () => undefined;
  const promises = new Proxy(disk.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (typeof original !== 'function') return original;
      return async (...args: unknown[]) => {
        const call = { method: String(method), path: String(args[0]) };
        await onCall(call);
        const result = await Reflect.apply(original, target, args);
        await afterCall(call);
        // A browser reports the write time as the time of every change.
        return typeof result === 'object' && result && 'mtimeMs' in result
          ? Object.assign(result, { ctimeMs: result.mtimeMs, ctime: time })
          : result;
      };
    },
  });
  project = { git, fs: { promises }, dir, gitdir };
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  await git.init({ ...repo, defaultBranch: 'main' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Text that differs with the same size and time', () => {
  beforeEach(async () => {
    await start({ 'one.md': 'text 1' });
  });

  it('is committed from Changes in place of the staged text', async () => {
    write('one.md', 'text 2');
    await stage('one.md');
    write('one.md', 'text 3');

    expect(await commit(await review())).toMatchObject({ status: 'committed' });

    expect(await committed('one.md')).toBe('text 3');
    expect((await review()).files.size).toBe(0);
  });

  it.each(['sourceControl', 'save'] as const)(
    'keeps %s from committing the staged text',
    async (from) => {
      write('one.md', 'text 2');
      await stage('one.md');
      write('one.md', 'text 3');

      expect(await commit(from)).toEqual({
        status: 'refused',
        reason: 'stagedDiffers',
        files: ['one.md'],
      });
    },
  );

  it('is listed and committed from Changes when nothing is staged', async () => {
    write('one.md', 'text 2');
    const reviewed = await review();

    expect([...reviewed.files.keys()]).toEqual(['one.md']);
    await commit(reviewed);
    expect(await committed('one.md')).toBe('text 2');
  });
});

describe.each(['Changes', 'sourceControl', 'save'] as const)(
  'A commit from %s',
  (place) => {
    /** Asks for a commit of what the place shows now. */
    const from = async () => (place === 'Changes' ? review() : place);

    beforeEach(async () => {
      await start({ 'one.md': 'one', 'two.md': 'two' });
    });

    it('leaves a new file staged that is staged and then deleted', async () => {
      write('draft.md', 'only staged');
      write('one.md', 'one, edited');
      await stage('draft.md', 'one.md');
      remove('draft.md');

      expect(await commit(await from())).toMatchObject({
        status: 'committed',
        isIndexBehind: false,
      });

      expect(await filesIn('HEAD')).toEqual(['one.md', 'two.md']);
      expect(await stagedText('draft.md')).toBe('only staged');
    });

    it('names a file whose staged text differs from the disk', async () => {
      write('one.md', 'staged');
      await stage('one.md');
      write('one.md', 'on the disk');
      const head = await tip();

      expect(await commit(await from())).toEqual({
        status: 'refused',
        reason: 'stagedDiffers',
        files: ['one.md'],
      });
      expect(await tip()).toBe(head);
    });

    it('does not take what another program stages meanwhile', async () => {
      write('one.md', 'one, edited');
      await stage('one.md');
      const asked = await from();
      onCall = once(
        ({ path }) => path === `${dir}/one.md`,
        async () => {
          write('late.md', 'late');
          await git.add({ ...repo, filepath: 'late.md' });
        },
      );

      expect(await commit(asked)).toMatchObject({ status: 'committed' });

      expect(await filesIn('HEAD')).toEqual(['one.md', 'two.md']);
      expect(await statusOf('late.md')).toBe('added');
      expect(await statusOf('one.md')).toBe('unmodified');
    });

    it('does not follow a commit that another program makes meanwhile', async () => {
      write('one.md', 'one, edited');
      await stage('one.md');
      let theirs = '';
      onCall = once(isStoring, async () => {
        theirs = await git.commit({
          ...repo,
          author: colleague,
          message: 'Mine',
        });
      });

      expect(await commit(await from())).toEqual({
        status: 'refused',
        reason: 'otherCommit',
      });
      expect(await tip()).toBe(theirs);
    });

    it('does not take the commit of another program for its own', async () => {
      write('one.md', 'one, edited');
      await stage('one.md');
      const theirs = await git.commit({
        ...repo,
        author: colleague,
        message: 'Mine',
        noUpdateBranch: true,
      });
      // The Git library tries a write twice, so it is refused each time.
      onCall = (call) => {
        if (!isWriteOf(branchFile)(call)) return;
        disk.writeFileSync(branchFile, `${theirs}\n`);
        fail('EIO')();
      };

      await expect(commit(await from())).rejects.toThrow('EIO');
      expect(await tip()).toBe(theirs);
    });

    it.each([
      ['the branch', branchFile],
      ['an object', `${gitdir}/objects/`],
    ])(
      'changes nothing when the disk has no room for %s',
      async (_name, path) => {
        write('draft.md', 'only staged');
        write('one.md', 'one, edited');
        await stage('draft.md', 'one.md');
        remove('draft.md');
        const asked = await from();
        const [head, bytes] = [await tip(), disk.readFileSync(index)];
        onCall = (call) =>
          call.method === 'writeFile' &&
          call.path.startsWith(path) &&
          fail('ENOSPC')();

        await expect(commit(asked)).rejects.toThrow('ENOSPC');

        expect(await tip()).toBe(head);
        expect(disk.readFileSync(index)).toEqual(bytes);
        expect(disk.readdirSync(gitdir)).not.toContain('index.next');
      },
    );

    it('is made when the branch was written in spite of an error', async () => {
      write('one.md', 'one, edited');
      await stage('one.md');
      afterCall = (call) => isWriteOf(branchFile)(call) && fail('EIO')();

      const outcome = await commit(await from());

      expect(outcome).toEqual({
        status: 'committed',
        commit: await tip(),
        isIndexBehind: false,
      });
      expect(await statusOf('one.md')).toBe('unmodified');
    });

    it('is not confirmed when the branch cannot be read after an error', async () => {
      write('one.md', 'one, edited');
      await stage('one.md');
      let isBroken = false;
      onCall = ({ method, path }) => {
        if (path !== branchFile) return;
        isBroken ||= method === 'writeFile';
        if (isBroken) fail('EIO')();
      };

      expect(await commit(await from())).toMatchObject({
        status: 'notConfirmed',
      });
    });

    it('can be the first one of a branch', async () => {
      disk.writeFileSync(`${gitdir}/HEAD`, 'ref: refs/heads/new\n');

      expect(await commit(await from())).toMatchObject({ status: 'committed' });

      expect(await filesIn('new')).toEqual(['one.md', 'two.md']);
      expect(await git.log({ ...repo, ref: 'new' })).toHaveLength(1);
    });

    it('waits for an open merge', async () => {
      const theirs = await git.commit({
        ...repo,
        author,
        message: 'Theirs',
        ref: 'refs/heads/theirs',
        parent: [await tip()],
      });
      disk.writeFileSync(`${gitdir}/MERGE_HEAD`, `${theirs}\n`);

      expect(await commit(await from())).toEqual({
        status: 'refused',
        reason: 'openMerge',
      });
    });

    it('removes the note of a finished merge and commits nothing', async () => {
      const head = await tip();
      disk.writeFileSync(`${gitdir}/MERGE_HEAD`, `${head}\n`);

      expect(await commit(await from())).toEqual({ status: 'nothingToCommit' });

      expect(await tip()).toBe(head);
      expect(disk.readdirSync(gitdir)).not.toContain('MERGE_HEAD');
    });

    it('names the files with conflicts that no note tells of', async () => {
      const ours = await tip();
      const version = async (branch: string, text: string) => {
        await git.branch({ ...repo, ref: branch, object: ours });
        await git.checkout({ ...repo, ref: branch });
        disk.writeFileSync(`${dir}/one.md`, text);
        await git.add({ ...repo, filepath: 'one.md' });
        await git.commit({ ...repo, author, message: branch });
      };
      await version('theirs', 'one of theirs');
      await version('mine', 'one of mine');
      await expect(
        git.merge({
          ...repo,
          author,
          theirs: 'theirs',
          abortOnConflict: false,
        }),
      ).rejects.toThrow('conflict');

      expect(await commit(await from())).toEqual({
        status: 'refused',
        reason: 'unresolved',
        files: ['one.md'],
      });
    });

    it('does not take line ends that Git converts for a change', async () => {
      await git.setConfig({ ...repo, path: 'core.autocrlf', value: 'true' });
      write('one.md', 'one\r\n');
      write('two.md', 'two\r\n');
      await stage('one.md', 'two.md');
      await commit('sourceControl');
      write('two.md', 'two, edited\r\n');
      await stage('two.md');
      const asked = await from();

      if (typeof asked !== 'string')
        expect([...asked.files.keys()]).toEqual(['two.md']);
      expect(await commit(asked)).toMatchObject({ status: 'committed' });
      expect(await committed('two.md')).toBe('two, edited\n');
    });
  },
);

describe('A file that is staged as deleted and still on the disk', () => {
  beforeEach(async () => {
    await start({ 'one.md': 'one', 'two.md': 'two' });
    await git.remove({ ...repo, filepath: 'one.md' });
  });

  it('is deleted by a commit from Source Control', async () => {
    await commit('sourceControl');
    expect(await filesIn('HEAD')).toEqual(['two.md']);
  });

  it.each(['Changes', 'save'] as const)('stops %s', async (place) => {
    expect(await commit(place === 'save' ? place : await review())).toEqual({
      status: 'refused',
      reason: 'stagedAsDeleted',
      files: ['one.md'],
    });
  });
});

/** Stages a submodule, which Git stores as the commit that is open in it. */
const stageModule = async () => {
  const oid = await tip();
  await git.updateIndex({
    ...repo,
    filepath: 'module',
    oid,
    mode: 0o160000,
    add: true,
  });
  return oid;
};
const moduleIn = async (tree: ReturnType<typeof git.STAGE>) => {
  const ids: string[] = await git.walk({
    ...repo,
    trees: [tree],
    map: async (file, [entry]) =>
      file === 'module' ? entry?.oid() : undefined,
  });
  return ids.flat()[0];
};

describe('A commit of what is staged', () => {
  beforeEach(async () => {
    await start({ 'one.md': 'one' });
  });

  it.each(['sourceControl', 'save'] as const)(
    'stops %s on another branch than the author was shown',
    async (from) => {
      write('one.md', 'one, edited');
      await stage('one.md');
      const head = await tip();
      await git.branch({ ...repo, ref: 'other', checkout: true });
      const request = { from, message: 'Mine', author };

      expect(
        await commitFiles(project, { ...request, branch: 'main' }),
      ).toEqual({ status: 'refused', reason: 'otherBranch' });
      expect(await tip()).toBe(head);

      expect(
        await commitFiles(project, { ...request, branch: 'other' }),
      ).toMatchObject({ status: 'committed' });
      expect(await tip('main')).toBe(head);
    },
  );

  it('says that the branch was changed while the commit is made', async () => {
    write('one.md', 'one, edited');
    await stage('one.md');
    onCall = once(isStoring, () =>
      git.branch({ ...repo, ref: 'other', checkout: true }),
    );

    expect(await commit('sourceControl')).toEqual({
      status: 'refused',
      reason: 'otherBranch',
    });
  });

  it('holds a submodule, also with the note of a finished merge', async () => {
    const module = await stageModule();
    disk.writeFileSync(`${gitdir}/MERGE_HEAD`, `${module}\n`);

    expect(await commit('sourceControl')).toMatchObject({
      status: 'committed',
    });

    expect(await moduleIn(git.TREE({ ref: 'HEAD' }))).toBe(module);
  });
});

describe('A commit of what Changes has shown', () => {
  beforeEach(async () => {
    await start({ 'one.md': 'one', 'two.md': 'two', 'three.md': 'three' });
  });

  it('holds every listed file and leaves nothing to list', async () => {
    write('one.md', 'one, edited');
    write('lesson/new.md', 'new');
    remove('two.md');

    expect(await commit(await review())).toMatchObject({ status: 'committed' });

    expect(await filesIn('HEAD')).toEqual([
      'lesson/new.md',
      'one.md',
      'three.md',
    ]);
    expect(await committed('one.md')).toBe('one, edited');
    expect((await review()).files.size).toBe(0);
    expect(await filesIn()).toEqual(await filesIn('HEAD'));
  });

  it.each([
    ['is edited', () => write('one.md', 'one, edited twice')],
    ['is put back', () => write('one.md', 'one')],
    ['is removed', () => remove('one.md')],
    ['is removed and comes back', () => write('two.md', 'two')],
  ])('stops when a listed file %s afterwards', async (_name, change) => {
    write('one.md', 'one, edited');
    remove('two.md');
    const reviewed = await review();
    change();

    expect(await commit(reviewed)).toMatchObject({
      status: 'refused',
      reason: 'changed',
      files: [expect.stringMatching(/^(one|two)\.md$/)],
    });
  });

  it('stops when a listed file is written while it is staged', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    let reads = 0;
    onCall = ({ method, path }) => {
      if (method !== 'readFile' || path !== `${dir}/one.md`) return;
      if (++reads === 2) write('one.md', 'one, edited twice');
    };

    expect(await commit(reviewed)).toEqual({
      status: 'refused',
      reason: 'changed',
      files: ['one.md'],
    });
  });

  it('leaves out what was not listed, and reads none of it', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    write('three.md', 'three, edited');
    write('new.md', 'new');
    const read: string[] = [];
    onCall = ({ method, path }) => {
      if (method === 'readFile' && !path.startsWith(gitdir)) read.push(path);
    };

    expect(await commit(reviewed)).toMatchObject({ status: 'committed' });

    expect(read.filter((path) => path.endsWith('.md'))).toEqual([
      `${dir}/one.md`,
      `${dir}/one.md`,
    ]);
    expect(await committed('three.md')).toBe('three');
    expect([...(await review()).files.keys()].sort()).toEqual([
      'new.md',
      'three.md',
    ]);
  });

  it('keeps newer text that another program stages meanwhile', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    onCall = once(isStoring, async () => {
      write('one.md', 'one of another program');
      await git.add({ ...repo, filepath: 'one.md' });
    });

    expect(await commit(reviewed)).toMatchObject({ status: 'committed' });

    expect(await committed('one.md')).toBe('one, edited');
    expect(await stagedText('one.md')).toBe('one of another program');
  });

  it('keeps text that another program stages while the branch moves', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    afterCall = once(isWriteOf(`${index}.next`), async () => {
      write('two.md', 'two of another program');
      await git.add({ ...repo, filepath: 'two.md' });
    });

    expect(await commit(reviewed)).toMatchObject({
      status: 'committed',
      isIndexBehind: false,
    });

    expect(await committed('two.md')).toBe('two');
    expect(await stagedText('two.md')).toBe('two of another program');
    expect(await statusOf('one.md')).toBe('unmodified');
  });

  it('keeps a submodule that another program stages under the name of a listed file', async () => {
    write('module', 'an ordinary file');
    const reviewed = await review();
    onCall = once(isStoring, () => stageModule());

    expect(await commit(reviewed)).toMatchObject({ status: 'committed' });

    expect(await committed('module')).toBe('an ordinary file');
    expect(await moduleIn(git.STAGE())).toBe(reviewed.commit);
  });

  it.each<[string, () => unknown]>([
    ['nothing else', () => undefined],
    ['another file', () => stage('late.md')],
  ])(
    'keeps a submodule that was staged in place of a listed file, when %s is staged meanwhile',
    async (_name, stageLate) => {
      write('module', 'an ordinary file');
      await stage('module');
      await git.commit({ ...repo, author, message: 'File' });
      remove('module');
      const module = await stageModule();
      write('one.md', 'one, edited');
      const reviewed = await review();
      expect(reviewed.files.get('module')).toBeNull();
      write('late.md', 'late');
      onCall = once(isStoring, stageLate);

      expect(await commit(reviewed)).toMatchObject({ status: 'committed' });

      expect(await filesIn('HEAD')).toEqual(['one.md', 'three.md', 'two.md']);
      expect(await moduleIn(git.STAGE())).toBe(module);
    },
  );

  it('leaves out a submodule that it does not list, and keeps it staged', async () => {
    const module = await stageModule();
    write('one.md', 'one, edited');

    expect(await commit(await review())).toMatchObject({
      status: 'committed',
    });

    expect(await filesIn('HEAD')).not.toContain('module');
    expect(await filesIn()).toContain('module');
    expect(await moduleIn(git.STAGE())).toBe(module);
  });

  it('leaves out a submodule that is staged as deleted', async () => {
    const module = await stageModule();
    await git.commit({ ...repo, author, message: 'Module' });
    await git.remove({ ...repo, filepath: 'module' });
    write('one.md', 'one, edited');

    expect(await commit(await review())).toMatchObject({
      status: 'committed',
    });

    expect(await moduleIn(git.TREE({ ref: 'HEAD' }))).toBe(module);
    expect(await filesIn()).not.toContain('module');
  });

  it('stops on another branch, also at the same commit', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    await git.branch({ ...repo, ref: 'other', checkout: true });

    expect(await commit(reviewed)).toEqual({
      status: 'refused',
      reason: 'otherBranch',
    });
  });

  it('stops when the branch changes while the commit is made', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    onCall = once(isStoring, () =>
      git.branch({ ...repo, ref: 'other', checkout: true }),
    );

    expect(await commit(reviewed)).toMatchObject({ status: 'refused' });
    expect(await tip('main')).toBe(reviewed.commit);
  });

  it('needs a branch, which the other places do not', async () => {
    disk.writeFileSync(`${gitdir}/HEAD`, `${await tip()}\n`);
    write('one.md', 'one, edited');

    expect(await commit(await review())).toEqual({
      status: 'refused',
      reason: 'noBranch',
    });

    await stage('one.md');
    expect(await commit('sourceControl')).toMatchObject({
      commit: await tip(),
    });
    expect(await committed('one.md')).toBe('one, edited');
  });

  it('tells when the index could not follow', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    onCall = (call) => isWriteOf(index)(call) && fail('ENOSPC')();

    expect(await commit(reviewed)).toEqual({
      status: 'committed',
      commit: await tip(),
      isIndexBehind: true,
    });

    onCall = () => undefined;
    expect(disk.readFileSync(`${dir}/one.md`, 'utf8')).toBe('one, edited');
    await stage('one.md');
    expect(await statusOf('one.md')).toBe('unmodified');
  });

  it('says nothing when the index follows at the second attempt', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    onCall = once(isWriteOf(index), fail('ENOSPC'));

    expect(await commit(reviewed)).toMatchObject({ isIndexBehind: false });

    expect(await statusOf('one.md')).toBe('unmodified');
    expect(disk.existsSync(commitNote)).toBe(false);
  });

  it('says nothing when the index already holds all files of the commit', async () => {
    write('one.md', 'one, edited');
    await stage('one.md');
    const reviewed = await review();
    onCall = (call) => isWriteOf(index)(call) && fail('ENOSPC')();

    expect(await commit(reviewed)).toMatchObject({ isIndexBehind: false });

    expect(await statusOf('one.md')).toBe('unmodified');
  });

  it('changes nothing when the new index has no room', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    const bytes = disk.readFileSync(index);
    onCall = once(isWriteOf(`${index}.next`), fail('ENOSPC'));

    await expect(commit(reviewed)).rejects.toThrow('ENOSPC');

    expect(await tip()).toBe(reviewed.commit);
    expect(disk.readFileSync(index)).toEqual(bytes);
  });

  it('holds a tracked file that the project ignores', async () => {
    write('.gitignore', 'one.md\nsecret.md\n');
    write('one.md', 'one, edited');
    write('secret.md', 'not in Git');
    const reviewed = await review();

    expect([...reviewed.files.keys()].sort()).toEqual(['.gitignore', 'one.md']);
    expect(await commit(reviewed)).toMatchObject({ status: 'committed' });
    expect(await committed('one.md')).toBe('one, edited');
  });

  it('keeps the permission of a script that it leaves out', async () => {
    const setScript = async (text: string) =>
      git.updateIndex({
        ...repo,
        filepath: 'run.sh',
        oid: await git.writeBlob({ ...repo, blob: Buffer.from(text) }),
        mode: 0o100755,
        add: true,
      });
    write('run.sh', 'run');
    await setScript('run');
    await git.commit({ ...repo, author, message: 'Script' });
    write('one.md', 'one, edited');
    const reviewed = await review();
    write('run.sh', 'run again');
    await setScript('run again');

    expect(await commit(reviewed)).toMatchObject({ status: 'committed' });

    const { tree } = await git.readTree({ ...repo, oid: await tip() });
    expect(tree.find(({ path }) => path === 'run.sh')?.mode).toBe('100755');
    expect(await committed('run.sh')).toBe('run');
    expect(await stagedText('run.sh')).toBe('run again');
  });
});

describe('A commit that joins the commit of the remote', () => {
  let theirs: string;
  const merge = async () =>
    commitFiles(project, {
      from: await review(),
      message: 'Merge',
      author,
      merge: theirs,
    });
  const parents = async () => {
    const { commit } = await git.readCommit({ ...repo, oid: await tip() });
    return commit.parent;
  };

  beforeEach(async () => {
    const mine = await start({ 'one.md': 'one', '.gitignore': '*.log' });
    theirs = await git.commit({
      ...repo,
      author: colleague,
      message: 'Theirs',
      parent: [mine],
      noUpdateBranch: true,
    });
  });

  it('has both as its parents, the own one first', async () => {
    const mine = await tip();
    write('one.md', 'both');
    expect(await merge()).toMatchObject({ status: 'committed' });
    expect(await parents()).toEqual([mine, theirs]);
    expect(await committed('one.md')).toBe('both');
  });

  it('is made when no file changes', async () => {
    expect(await merge()).toMatchObject({ status: 'committed' });
    expect(await parents()).toHaveLength(2);
  });

  it('holds a new file that the project ignores', async () => {
    write('run.log', 'theirs');
    const reviewed = await review();
    const { oid } = await git.hashBlob({ object: 'theirs' });
    reviewed.files.set('run.log', oid);
    expect(
      await commitFiles(project, {
        from: reviewed,
        message: 'Merge',
        author,
        merge: theirs,
      }),
    ).toMatchObject({ status: 'committed' });
    expect(await committed('run.log')).toBe('theirs');
  });

  describe('while the pull waits for decisions', () => {
    beforeEach(async () => {
      const mine = await tip();
      disk.writeFileSync(
        `${gitdir}/rapid-review.json`,
        JSON.stringify({
          version: 1,
          branch: 'main',
          commits: { base: mine, mine, theirs },
          description: 'main',
        }),
      );
      write('one.md', 'edited');
      await stage('one.md');
    });

    it.each(['Changes', 'sourceControl', 'save'] as const)(
      'is the only one that is made, and none from %s',
      async (place) => {
        const mine = await tip();
        expect(
          await commit(place === 'Changes' ? await review() : place),
        ).toEqual({ status: 'refused', reason: 'openReview' });
        expect(await tip()).toBe(mine);
        expect(await merge()).toMatchObject({ status: 'committed' });
      },
    );

    it('lets others commit on another branch', async () => {
      await git.branch({ ...repo, ref: 'other', checkout: true });
      expect(await commit('save')).toMatchObject({ status: 'committed' });
    });
  });
});

describe('Reading the list for Changes', () => {
  it('tells how many files are compared, and stops when asked', async () => {
    await start({ 'one.md': 'one', 'two.md': 'two', 'three.md': 'three' });
    const counts: number[] = [];
    await readReview(project, (count) => counts.push(count));
    expect(counts).toEqual([1, 2, 3]);

    const read: string[] = [];
    onCall = ({ method, path }) => {
      if (method === 'readFile' && path.endsWith('.md')) read.push(path);
    };
    await expect(
      readReview(project, () => {
        throw new Error('The author left');
      }),
    ).rejects.toThrow('The author left');
    expect(read).toHaveLength(1);
  });

  it('leaves out what the host hides', async () => {
    await start({ 'one.md': 'one' });
    write('one.md.crswap', 'half of a save');
    project.isHidden = (file, isTracked) =>
      !isTracked && file.endsWith('.crswap');
    const read: string[] = [];
    onCall = ({ method, path }) => {
      if (method === 'readFile' && path.endsWith('.crswap')) read.push(path);
    };

    expect((await review()).files.size).toBe(0);
    expect(read).toEqual([]);
  });
});

describe('A commit from Changes that stopped', () => {
  /** The files that differ from the last commit in the index or on the disk. */
  const changes = async () =>
    (await git.statusMatrix(repo))
      .filter(([, ...states]) => states.join() !== '1,1,1')
      .map(([file, ...states]) => `${file} ${states.join('')}`);
  const isIndexStep = isWriteOf(index);

  beforeEach(async () => {
    await start({ 'one.md': 'one', 'two.md': 'two', 'three.md': 'three' });
  });

  describe('after the branch moved and before the index was replaced', () => {
    it.each<[string, () => unknown]>([
      ['a new file', () => write('new.md', 'new')],
      ['an edited file', () => write('one.md', 'one, edited')],
      ['a deleted file', () => remove('one.md')],
      [
        'a renamed file',
        () => {
          remove('one.md');
          write('renamed.md', 'one');
        },
      ],
      [
        'a file that became a folder',
        () => {
          remove('one.md');
          write('one.md/inside.md', 'one');
        },
      ],
      [
        'several files, one of them staged by a save',
        async () => {
          write('new.md', 'new');
          write('one.md', 'one, edited');
          remove('two.md');
          write('three.md', 'three, edited');
          await stage('three.md');
        },
      ],
    ])('is finished with %s', async (_name, change) => {
      await change();
      await commitUntil(isIndexStep);
      const made = await tip();
      expect(await changes()).not.toEqual([]);

      expect(await finishLastCommit(project)).toEqual([]);

      expect(await tip()).toBe(made);
      expect(await changes()).toEqual([]);
      expect(disk.existsSync(commitNote)).toBe(false);
    });

    it.each(['sourceControl', 'save'] as const)(
      'is finished before %s commits, which keeps the new file',
      async (from) => {
        write('new.md', 'new');
        await commitUntil(isIndexStep);
        const made = await tip();

        await commit(from);

        const { commit: next } = await git.readCommit({
          ...repo,
          oid: await tip(),
        });
        expect((await tip()) === made || next.parent[0] === made).toBe(true);
        expect(await committed('new.md')).toBe('new');
        expect(await changes()).toEqual([]);
      },
    );

    it('is finished before Changes commits', async () => {
      write('one.md', 'one, edited');
      await commitUntil(isIndexStep);
      write('two.md', 'two, edited');

      expect(await commit(await review())).toMatchObject({
        status: 'committed',
        isIndexBehind: false,
      });

      expect(await changes()).toEqual([]);
    });

    it('leaves what the author wrote since then as an ordinary change', async () => {
      write('one.md', 'one, edited');
      await commitUntil(isIndexStep);
      write('one.md', 'one, edited once more');

      expect(await finishLastCommit(project)).toEqual([]);

      expect(await changes()).toEqual(['one.md 121']);
      expect(disk.readFileSync(`${dir}/one.md`, 'utf8')).toBe(
        'one, edited once more',
      );
    });

    it('keeps a submodule that is staged in place of a committed file', async () => {
      write('new.md', 'new');
      write('one.md', 'one, edited');
      const module = await tip();
      afterCall = once(isStoring, () =>
        git.updateIndex({
          ...repo,
          filepath: 'new.md',
          oid: module,
          mode: 0o160000,
          add: true,
        }),
      );
      await commitUntil(isIndexStep);
      expect(await committed('new.md')).toBe('new');

      expect(await finishLastCommit(project)).toEqual([]);

      const [found] = await git.walk({
        ...repo,
        trees: [git.STAGE()],
        map: async (file, [entry]) =>
          file === 'new.md' ? entry?.oid() : undefined,
      });
      expect(found).toBe(module);
      expect(await stagedText('one.md')).toBe('one, edited');
    });

    it('is finished on a new branch at the same commit', async () => {
      write('new.md', 'new');
      await commitUntil(isIndexStep);
      disk.writeFileSync(`${gitdir}/refs/heads/next`, `${await tip()}\n`);
      disk.writeFileSync(`${gitdir}/HEAD`, 'ref: refs/heads/next\n');

      expect(await finishLastCommit(project)).toEqual([]);

      expect(await changes()).toEqual([]);
    });

    it('keeps the index when another program staged a file, and names what is left', async () => {
      write('new.md', 'new');
      write('one.md', 'one, edited');
      await commitUntil(isIndexStep);
      write('two.md', 'two, edited');
      await git.add({ ...repo, filepath: 'two.md' });
      const bytes = disk.readFileSync(index);
      const made = await tip();

      expect(await finishLastCommit(project)).toEqual(['new.md', 'one.md']);
      for (const from of ['sourceControl', 'save'] as const)
        expect(await commit(from)).toEqual({
          status: 'refused',
          reason: 'indexBehind',
          files: ['new.md', 'one.md'],
        });
      expect(disk.readFileSync(index)).toEqual(bytes);
      expect(await tip()).toBe(made);

      await git.resetIndex({ ...repo, filepath: 'new.md' });
      await git.add({ ...repo, filepath: 'one.md' });
      expect(await commit('sourceControl')).toMatchObject({
        status: 'committed',
      });
      expect(await committed('new.md')).toBe('new');
      expect(await committed('two.md')).toBe('two, edited');
      expect(disk.existsSync(commitNote)).toBe(false);
    });

    it('says nothing when another program staged the files of the commit', async () => {
      write('new.md', 'new');
      await commitUntil(isIndexStep);
      await git.add({ ...repo, filepath: 'new.md' });

      expect(await finishLastCommit(project)).toEqual([]);

      expect(await changes()).toEqual([]);
      expect(disk.existsSync(commitNote)).toBe(false);
    });

    it('keeps the earlier text that another program staged and wrote on purpose', async () => {
      write('one.md', 'one, edited');
      await commitUntil(isIndexStep);
      write('one.md', 'one');
      await git.add({ ...repo, filepath: ['one.md', 'two.md'] });
      write('two.md', 'two, edited');
      await git.add({ ...repo, filepath: 'two.md' });
      const bytes = disk.readFileSync(index);

      expect(await finishLastCommit(project)).toEqual([]);

      expect(disk.readFileSync(index)).toEqual(bytes);
    });

    it('is left alone when another program made a commit', async () => {
      write('one.md', 'one, edited');
      await commitUntil(isIndexStep);
      await git.commit({ ...repo, author: colleague, message: 'Theirs' });
      const bytes = disk.readFileSync(index);

      expect(await finishLastCommit(project)).toEqual([]);

      expect(disk.readFileSync(index)).toEqual(bytes);
      expect(disk.existsSync(commitNote)).toBe(false);
    });

    it('is tried again when the index is refused', async () => {
      write('new.md', 'new');
      await commitUntil(isIndexStep);
      onCall = once(isIndexStep, fail('EACCES'));
      await expect(finishLastCommit(project)).rejects.toThrow('EACCES');

      expect(await finishLastCommit(project)).toEqual([]);

      expect(await changes()).toEqual([]);
    });

    it('stops the next commit when the index is refused', async () => {
      write('new.md', 'new');
      await commitUntil(isIndexStep);
      const made = await tip();
      onCall = once(isIndexStep, fail('EACCES'));

      await expect(commit('sourceControl')).rejects.toThrow('EACCES');

      expect(await tip()).toBe(made);
      expect(await committed('new.md')).toBe('new');
    });
  });

  it('is finished when it was the first one of a branch', async () => {
    disk.writeFileSync(`${gitdir}/HEAD`, 'ref: refs/heads/first\n');
    await git.remove({ ...repo, filepath: ['one.md', 'two.md', 'three.md'] });
    await commitUntil(isIndexStep);

    expect(await finishLastCommit(project)).toEqual([]);

    expect(await filesIn('HEAD')).toEqual(['one.md', 'three.md', 'two.md']);
    expect(await changes()).toEqual([]);
  });

  it('keeps the index of the commit before when the branch had not moved', async () => {
    write('one.md', 'one, edited');
    const bytes = disk.readFileSync(index);
    const head = await tip();
    await commitUntil(isWriteOf(commitNote), 'after');
    expect(await tip()).toBe(head);

    expect(await finishLastCommit(project)).toEqual([]);

    expect(disk.readFileSync(index)).toEqual(bytes);
    expect(disk.existsSync(commitNote)).toBe(false);
    expect(await commit(await review())).toMatchObject({ status: 'committed' });
    expect(await changes()).toEqual([]);
  });

  it('keeps its note while files are staged before the branch moves', async () => {
    write('one.md', 'one, edited');
    await commitUntil(isWriteOf(commitNote), 'after');
    const note = disk.readFileSync(commitNote);

    await finishBeforeStaging(project);
    expect(disk.readFileSync(commitNote)).toEqual(note);
    disk.writeFileSync(commitNote, '');
    await finishBeforeStaging(project);

    expect(disk.existsSync(commitNote)).toBe(true);
  });

  it('keeps a text that is staged after the index was replaced', async () => {
    write('one.md', 'one, edited');
    await commitUntil(
      ({ method, path }) => method === 'unlink' && path === commitNote,
    );
    expect(await changes()).toEqual([]);
    write('one.md', 'one');
    await git.add({ ...repo, filepath: 'one.md' });
    const bytes = disk.readFileSync(index);

    expect(await finishLastCommit(project)).toEqual([]);

    expect(disk.readFileSync(index)).toEqual(bytes);
  });

  it.each<[string, () => unknown, string[]]>([
    ['with its file', () => remove('new.md'), []],
    ['and its file stays', () => undefined, ['new.md']],
  ])(
    'keeps a deletion that is staged after the index was replaced, %s',
    async (_name, change, left) => {
      write('new.md', 'new');
      const before = disk.readFileSync(index);
      await commitUntil(
        ({ method, path }) => method === 'unlink' && path === commitNote,
      );
      // Git gives the index without the new file the same bytes as before.
      disk.writeFileSync(index, before);
      const later = new Date(Date.now() + 60_000);
      disk.utimesSync(index, later, later);
      await change();

      expect(await finishLastCommit(project)).toEqual(left);

      expect(disk.readFileSync(index)).toEqual(before);
    },
  );

  it('is not made when its note is refused', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    const bytes = disk.readFileSync(index);
    onCall = once(isWriteOf(commitNote), fail('ENOSPC'));

    await expect(commit(reviewed)).rejects.toThrow('ENOSPC');

    expect(await tip()).toBe(reviewed.commit);
    expect(disk.readFileSync(index)).toEqual(bytes);
  });

  it('leaves no note when the branch is refused', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    onCall = (call) => isWriteOf(branchFile)(call) && fail('EACCES')();

    await expect(commit(reviewed)).rejects.toThrow('EACCES');

    expect(await tip()).toBe(reviewed.commit);
    expect(disk.existsSync(commitNote)).toBe(false);
  });

  it('is made when its note cannot be removed', async () => {
    write('one.md', 'one, edited');
    const reviewed = await review();
    onCall = once(
      ({ method, path }) => method === 'unlink' && path === commitNote,
      fail('EACCES'),
    );

    expect(await commit(reviewed)).toMatchObject({
      status: 'committed',
      isIndexBehind: false,
    });
    expect(await finishLastCommit(project)).toEqual([]);

    expect(disk.existsSync(commitNote)).toBe(false);
  });

  it('writes no note when the index already holds its files', async () => {
    write('one.md', 'one, edited');
    await stage('one.md');
    const reviewed = await review();
    const written: string[] = [];
    onCall = ({ method, path }) => method === 'writeFile' && written.push(path);

    await commit(reviewed);

    expect(written).toContain(index);
    expect(written).not.toContain(commitNote);
  });

  it.each([
    ['empty', ''],
    ['cut off', '{"version":1,"earl'],
    ['of another version', '{"version":2}'],
    ['without a commit', '{"version":1,"earlier":null,"made":{"commit":"x"}}'],
  ])('is not looked for in a note that is %s', async (_name, text) => {
    write('one.md', 'one, edited');
    await stage('one.md');
    disk.writeFileSync(commitNote, text);
    const bytes = disk.readFileSync(index);

    expect(await finishLastCommit(project)).toEqual([]);

    expect(disk.readFileSync(index)).toEqual(bytes);
    expect(disk.existsSync(commitNote)).toBe(false);
  });

  describe('with a note that cannot be used', () => {
    const noteOf = (earlier: string | null, made: string) =>
      JSON.stringify({
        version: 1,
        earlier,
        made: { commit: made, index: null },
        time: null,
      });
    const putFile = (text: string) => disk.writeFileSync(commitNote, text);

    it.each<[string, (made: string) => unknown]>([
      [
        'a folder',
        () => disk.mkdirSync(`${commitNote}/inside`, { recursive: true }),
      ],
      ['a link to nothing', () => disk.symlinkSync('/nothing', commitNote)],
      [
        'a large file',
        (made) => {
          putFile(noteOf(null, made).padEnd(100_000, ' '));
          onCall = ({ method, path }) =>
            method === 'readFile' && path === commitNote && fail('EFBIG')();
        },
      ],
      [
        'the note of a missing commit',
        (made) => putFile(noteOf('a'.repeat(40), made)),
      ],
      ['the note of another commit', (made) => putFile(noteOf(made, made))],
    ])('goes on beside %s', async (_name, make) => {
      write('one.md', 'one, edited');
      await commit(await review());
      await make(await tip());
      const bytes = disk.readFileSync(index);

      expect(await finishLastCommit(project)).toEqual([]);
      expect(disk.readFileSync(index)).toEqual(bytes);

      write('two.md', 'two, edited');
      expect(await commit(await review())).toMatchObject({
        status: 'committed',
        isIndexBehind: false,
      });
      expect(await changes()).toEqual([]);
    });

    it.each<[string, () => Promise<unknown>]>([
      [
        'the disk does not give it',
        async () => {
          onCall = ({ method, path }) =>
            method === 'readFile' && path === commitNote && fail('EACCES')();
        },
      ],
      [
        'the files of the commit before cannot be read',
        async () => {
          const { commit: made } = await git.readCommit({
            ...repo,
            oid: await tip(),
          });
          const { commit: before } = await git.readCommit({
            ...repo,
            oid: made.parent[0],
          });
          const { tree } = before;
          disk.unlinkSync(
            `${gitdir}/objects/${tree.slice(0, 2)}/${tree.slice(2)}`,
          );
        },
      ],
    ])('stops one commit and says so when %s', async (_name, damage) => {
      write('new.md', 'new');
      await commitUntil(isIndexStep);
      await damage();
      const made = await tip();

      expect(await commit('sourceControl')).toEqual({
        status: 'refused',
        reason: 'indexUnknown',
      });
      expect(await tip()).toBe(made);

      // The author follows the advice and looks at what is staged.
      await git.resetIndex({ ...repo, filepath: 'new.md' });
      write('two.md', 'two, edited');
      await git.add({ ...repo, filepath: 'two.md' });
      expect(await commit('sourceControl')).toMatchObject({
        status: 'committed',
      });
      expect(await committed('new.md')).toBe('new');
    });
  });

  it('does not take a copy of the index without a note for its own', async () => {
    write('one.md', 'one, edited');
    const bytes = disk.readFileSync(index);
    disk.writeFileSync(`${index}.next`, 'damaged');

    expect(await finishLastCommit(project)).toEqual([]);
    expect(disk.readFileSync(index)).toEqual(bytes);

    expect(await commit(await review())).toMatchObject({ status: 'committed' });
    expect(await changes()).toEqual([]);
    expect(disk.existsSync(`${index}.next`)).toBe(false);
  });
});
