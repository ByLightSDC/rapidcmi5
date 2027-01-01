import { ChildProcess, execFileSync, spawn, spawnSync } from 'child_process';
import fs from 'fs';
import git from 'isomorphic-git';
import type http from 'isomorphic-git/http/web';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import type { Reviewed } from '@rapid-cmi5/react-editor/commit-rules';
import {
  cloneRefusal,
  type RemoteTarget,
} from '@rapid-cmi5/react-editor/pull-rules';
import { ElectronFsHandler } from './fileSystem';

type Request = typeof http.request;

const mockUserData = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-publish-')),
);
let mockRequest: Request;

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  sortProjectMetas: (metas: unknown[]) => metas,
}));
jest.mock('isomorphic-git/http/web', () => ({
  __esModule: true,
  default: { request: (...args: Parameters<Request>) => mockRequest(...args) },
}));
jest.mock('../cmi5Builder/build', () => ({ getAssetPath: jest.fn() }));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
  addRecentProject: jest.fn(),
  removeRecentProject: jest.fn(),
}));

// Every case starts from a new installation, on a real disk, and the app makes
// every folder itself. A failed write is refused at Node's file
// system after the file was opened, as a full disk refuses it, and another Git
// program is a real one.

const author = { name: 'Author', email: 'author@example.com' };
const id = 'course-project';
const project = `/localFileSystem/${id}`;
const base = path.join(mockUserData, 'RapidCMI5');
const dir = path.join(base, 'localFileSystem', id);
const gitdir = path.join(dir, '.git');
const repo = { fs, dir };
const slide = 'slide.md';
const savedText = 'The text the author saved';
const index = path.join(gitdir, 'index');
let handler: ElectronFsHandler;

const inProject = (file: string) => path.join(dir, file);
const write = (file: string, text: string) =>
  handler.writeFile(`${project}/${file}`, text);
const branchTip = () => git.resolveRef({ ...repo, ref: 'refs/heads/work' });
const commit = () =>
  handler.gitCommit(project, 'Save', author.name, author.email);

/** Runs a call and gives its error, or null when it succeeds. */
const failureOf = (run: () => Promise<unknown>) =>
  run().then(
    () => null,
    (error: unknown) => error,
  );

/** Reads a stored file, or gives the reason it cannot be read. */
const readBlob = (oid: string, filepath?: string) =>
  git.readBlob({ ...repo, oid, filepath }).then(
    ({ blob }) => Buffer.from(blob).toString('utf8'),
    (error: unknown) => error,
  );

/**
 * Refuses the bytes of every file under a place in the project until it is
 * lifted. The file is opened first, so what opening it does stays done.
 */
function refuseWrites(isRefused: (file: string) => boolean) {
  const { open, writeFile } = fs.promises;
  const refusal = (file: string) =>
    Object.assign(new Error(`ENOSPC: no space left on device, '${file}'`), {
      code: 'ENOSPC',
    });
  const write = jest
    .spyOn(fs.promises, 'writeFile')
    .mockImplementation(async (...args) => {
      const [target, , options] = args;
      if (typeof target !== 'string' || !isRefused(target))
        return writeFile(...args);
      const flag =
        typeof options === 'object' && options ? options.flag : undefined;
      const handle = await open(target, flag ?? 'w');
      await handle.close();
      throw refusal(target);
    });
  const opened = jest
    .spyOn(fs.promises, 'open')
    .mockImplementation(async (...args) => {
      const handle = await open(...args);
      const target = String(args[0]);
      if (isRefused(target)) {
        jest.spyOn(handle, 'write').mockRejectedValue(refusal(target));
        jest.spyOn(handle, 'writeFile').mockRejectedValue(refusal(target));
      }
      return handle;
    });
  return () => {
    write.mockRestore();
    opened.mockRestore();
  };
}

/** Refuses to move a file to its place, as Windows does while a program has that open. */
function refuseMove(
  from: string,
  meanwhile: () => Promise<unknown> = async () => undefined,
  code = 'EPERM',
) {
  const { rename } = fs.promises;
  const spy = jest
    .spyOn(fs.promises, 'rename')
    .mockImplementation(async (...args) => {
      if (args[0] !== from) return rename(...args);
      await meanwhile();
      throw Object.assign(new Error(`${code}: operation not permitted`), {
        code,
      });
    });
  return () => spy.mockRestore();
}

/** Refuses to remove a file until it is lifted. */
function refuseRemoval(file: string) {
  const { unlink } = fs.promises;
  const spy = jest
    .spyOn(fs.promises, 'unlink')
    .mockImplementation(async (target) => {
      if (target !== file) return unlink(target);
      throw Object.assign(new Error('EACCES: permission denied'), {
        code: 'EACCES',
      });
    });
  return () => spy.mockRestore();
}

const isObject = (file: string) =>
  file.startsWith(path.join(gitdir, 'objects') + path.sep);
/** The index, and any file that is written beside it to take its place. */
const isIndex = (file: string) =>
  path.dirname(file) === gitdir && !/^(HEAD|config)/.test(path.basename(file));

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fs.rmSync(base, { recursive: true, force: true });
  handler = new ElectronFsHandler(false);
  await handler.makeProjectsFolder();
  await handler.gitInitRepo(project, 'work');
  await handler.setGitConfig(project, 'user.name', author.name);
  await handler.setGitConfig(project, 'user.email', author.email);
  await write(slide, 'The first text');
  await handler.gitAdd(project, slide);
  await commit();
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => fs.rmSync(mockUserData, { recursive: true, force: true }));

it('saves and commits the first project of a new installation', async () => {
  await write(slide, savedText);
  await handler.gitAdd(project, slide);
  await commit();

  expect(await handler.getProjectLocation(id)).toEqual({ name: id, path: dir });
  expect(await readBlob(await branchTip(), slide)).toBe(savedText);
  expect(await handler.gitLog(project)).toHaveLength(2);
});

describe('staging a file whose Git object is damaged', () => {
  const damage: [string, (whole: Buffer) => Buffer][] = [
    ['is empty', () => Buffer.alloc(0)],
    ['was cut short', (whole) => whole.subarray(0, whole.length - 8)],
    ['holds other bytes', () => zlib.deflateSync('blob 5\0other')],
  ];
  let object: string;
  let oid: string;
  let whole: Buffer;

  beforeEach(async () => {
    // The file is staged and taken back, which leaves its object behind.
    await write(slide, savedText);
    await handler.gitAdd(project, slide);
    await handler.gitResetIndex(project, slide);
    ({ oid } = await git.hashBlob({ object: savedText }));
    object = path.join(gitdir, 'objects', oid.slice(0, 2), oid.slice(2));
    whole = fs.readFileSync(object);
  });

  it('keeps an object that is whole', async () => {
    await handler.gitAdd(project, slide);

    expect(fs.readFileSync(object)).toEqual(whole);
    expect(await readBlob(oid)).toBe(savedText);
  });

  it.each(damage)(
    'stores the file again when the object %s',
    async (_name, damaged) => {
      // Git can keep its objects read-only, so the damaged one is a new file.
      fs.rmSync(object);
      fs.writeFileSync(object, damaged(whole));

      await handler.gitAdd(project, slide);

      expect(await readBlob(oid)).toBe(savedText);
    },
  );
});

describe('a commit after the disk refused a Git object', () => {
  let refusal: unknown;
  let stored: unknown;

  beforeEach(async () => {
    await write(slide, savedText);
    const allow = refuseWrites(isObject);
    refusal = await failureOf(() => handler.gitAdd(project, slide));
    allow();
    await handler.gitAdd(project, slide);
    await commit();
    stored = await readBlob(await branchTip(), slide);
  });

  it('reported the refused object', () => {
    expect(refusal).toMatchObject({ message: expect.stringMatching(/ENOSPC/) });
  });

  it('holds the saved file', () => {
    expect(stored).toBe(savedText);
  });
});

it('refuses a merge from an old note and keeps it until a commit succeeds', async () => {
  const note = path.join(gitdir, 'failedMerge.txt');
  fs.writeFileSync(note, 'An old merge');
  await write(slide, savedText);
  await handler.gitAdd(project, slide);
  const before = await branchTip();
  expect(
    await handler.completeMerge(project, 'work', author.name, author.email),
  ).toEqual({ status: 'refused', reason: 'olderMerge' });
  expect(await branchTip()).toBe(before);
  expect(fs.readFileSync(note, 'utf8')).toBe('An old merge');
  await commit();
  expect(fs.existsSync(note)).toBe(false);
  const { commit: saved } = await git.readCommit({
    ...repo,
    oid: await branchTip(),
  });
  expect(saved.parent).toEqual([before]);
});

it('reports a commit as done when the note of an old merge stays', async () => {
  const note = path.join(gitdir, 'failedMerge.txt');
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fs.writeFileSync(note, 'An old merge');
  await write(slide, savedText);
  await handler.gitAdd(project, slide);
  const allow = refuseRemoval(note);

  expect(await failureOf(commit)).toBeNull();

  const saved = await branchTip();
  expect(await readBlob(saved, slide)).toBe(savedText);
  // The author saves again without a change, and then once the note can go.
  await commit();
  expect(await branchTip()).toBe(saved);
  allow();
  await commit();
  expect(await branchTip()).toBe(saved);
  expect(fs.existsSync(note)).toBe(false);
});

it('commits a permission while the note of an old merge is there', async () => {
  fs.chmodSync(inProject(slide), 0o755);
  await handler.gitAdd(project, slide);
  fs.writeFileSync(path.join(gitdir, 'failedMerge.txt'), 'An old merge');
  const before = await branchTip();

  await commit();

  expect(await branchTip()).not.toBe(before);
  expect(gitStatus()).toBe('');
});

describe('a disk that keeps refusing the index', () => {
  let before: Buffer;
  let refusal: unknown;
  let after: Buffer;
  let retry: unknown;

  beforeEach(async () => {
    before = fs.readFileSync(index);
    await write(slide, savedText);
    const allow = refuseWrites(isIndex);
    refusal = await failureOf(() => handler.gitAdd(project, slide));
    allow();
    after = fs.readFileSync(index);
    retry = await failureOf(() => handler.gitAdd(project, slide));
  });

  it('reports the refused index', () => {
    expect(refusal).toMatchObject({ message: expect.stringMatching(/ENOSPC/) });
  });

  it('leaves the index as it was', () => {
    expect(after.equals(before)).toBe(true);
  });

  it('stages the file once the disk has room', () => {
    expect(retry).toBeNull();
  });
});

describe('an index that cannot be read', () => {
  let refusal: unknown;

  beforeEach(async () => {
    fs.writeFileSync(index, 'damaged');
    await write(slide, savedText);
    refusal = await failureOf(() => handler.gitAdd(project, slide));
  });

  it('leaves the file and the index as they were', () => {
    expect(fs.readFileSync(inProject(slide), 'utf8')).toBe(savedText);
    expect(fs.readFileSync(index, 'utf8')).toBe('damaged');
  });

  it('is the reason that the window gets', () => {
    expect(refusal).toMatchObject({ reason: 'indexDamaged' });
  });
});

/** The refusal of a change while a lock is on the project's Git data. */
const heldBy = (file: string) =>
  expect.objectContaining({
    message: `Another Git program is working on this project, or an interrupted save left its lock, ${file}. Wait for Git to finish and try again.`,
    reason: 'gitHeld',
    file,
  });

/**
 * Starts a real Git command that takes a lock and then waits for its input,
 * and gives a way to end it once the lock is there.
 */
async function holdLock(lock: string, args: string[], input = '') {
  const child: ChildProcess = spawn('git', ['-C', dir, ...args], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  const ended = new Promise<void>((resolve) => {
    child.once('close', () => resolve());
  });
  child.stdin?.write(input);
  const deadline = Date.now() + 5_000;
  while (!fs.existsSync(lock)) {
    if (Date.now() > deadline || child.exitCode !== null) {
      child.kill('SIGKILL');
      throw new Error(`Git did not take ${path.basename(lock)}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return async () => {
    child.stdin?.end();
    await ended;
  };
}

describe('staging while another Git program holds the index', () => {
  const lock = `${index}.lock`;
  let before: Buffer;
  let after: Buffer;
  let refusal: unknown;
  let isStillHeld: boolean;

  beforeEach(async () => {
    before = fs.readFileSync(index);
    await write(slide, savedText);
    const release = await holdLock(lock, ['update-index', '--stdin']);
    try {
      refusal = await failureOf(() => handler.gitAdd(project, slide));
      after = fs.readFileSync(index);
      isStillHeld = fs.existsSync(lock);
    } finally {
      await release();
    }
  });

  it('leaves the lock to the program that made it', () => {
    expect(isStillHeld).toBe(true);
  });

  it('is refused with the reason', () => {
    expect(refusal).toEqual(heldBy('.git/index.lock'));
  });

  it('leaves the index as it was', () => {
    expect(after.equals(before)).toBe(true);
  });
});

describe('committing while another Git program holds the branch', () => {
  let before: string;
  let after: string;
  let refusal: unknown;

  beforeEach(async () => {
    await write(slide, savedText);
    await handler.gitAdd(project, slide);
    before = await branchTip();
    const release = await holdLock(
      path.join(gitdir, 'refs', 'heads', 'work.lock'),
      ['update-ref', '--stdin'],
      `start\nupdate refs/heads/work ${before} ${before}\nprepare\n`,
    );
    try {
      refusal = await failureOf(commit);
      after = await branchTip();
    } finally {
      await release();
    }
  });

  it('is refused with the reason', () => {
    // Git holds HEAD too while it changes the branch that is open.
    expect(refusal).toEqual(heldBy('.git/HEAD.lock'));
  });

  it('leaves the branch as it was', () => {
    expect(after).toBe(before);
  });
});

describe('committing while a real Git program commits too', () => {
  const runGit = (...args: string[]) =>
    spawnSync('git', [
      '-C',
      dir,
      '-c',
      'user.name=Other',
      '-c',
      'user.email=other@example.com',
      ...args,
    ]).status;
  const lock = path.join(gitdir, 'refs', 'heads', 'work.lock');
  let before: string;

  /** Runs a Git command once, right before or after the app takes a lock. */
  const runAtLock = (
    held: string,
    when: 'before' | 'after',
    ...args: string[]
  ) => {
    const { open } = fs.promises;
    const statuses: unknown[] = [];
    jest.spyOn(fs.promises, 'open').mockImplementation(async (...opened) => {
      const isLock = opened[0] === held && !statuses.length;
      if (isLock && when === 'before') statuses.push(runGit(...args));
      const file = await open(...opened);
      if (isLock && when === 'after') statuses.push(runGit(...args));
      return file;
    });
    return statuses;
  };
  const headLock = path.join(gitdir, 'HEAD.lock');
  const indexLock = `${index}.lock`;
  const openBranch = () => git.currentBranch(repo);
  const theirCommit = ['commit', '--allow-empty', '-m', 'Theirs'];

  beforeEach(async () => {
    before = await branchTip();
    await write(slide, savedText);
    await handler.gitAdd(project, slide);
  });

  it('is refused when the other commit was first, and keeps that one', async () => {
    const statuses = runAtLock(headLock, 'before', ...theirCommit);

    expect(await commit()).toEqual({
      status: 'refused',
      reason: 'otherCommit',
    });

    expect(statuses).toEqual([0]);
    const [last, first] = await handler.gitLog(project);
    expect(last.commit.message).toBe('Theirs\n');
    expect(first.oid).toBe(before);
  });

  it('keeps the other one out once it holds the branch', async () => {
    const statuses = runAtLock(lock, 'after', ...theirCommit);

    expect(await commit()).toMatchObject({
      status: 'committed',
      commit: await branchTip(),
    });

    expect(statuses).toEqual([128]);
    expect(await readBlob(await branchTip(), slide)).toBe(savedText);
    expect(runGit('fsck', '--strict')).toBe(0);
    expect(fs.existsSync(lock)).toBe(false);
  });

  it('is refused when another program opened another branch first', async () => {
    expect(runGit('branch', 'other')).toBe(0);
    const statuses = runAtLock(headLock, 'before', 'switch', 'other');

    expect(await commit()).toEqual({
      status: 'refused',
      reason: 'otherBranch',
    });

    expect(statuses).toEqual([0]);
    expect(await branchTip()).toBe(before);
    expect(fs.readdirSync(gitdir)).not.toContain('HEAD.lock');
  });

  it.each([
    ['HEAD', headLock],
    ['branch', lock],
  ])('keeps the branch open once it holds the %s', async (_name, held) => {
    expect(runGit('branch', 'other')).toBe(0);
    const statuses = runAtLock(held, 'after', 'switch', 'other');

    expect(await commit()).toMatchObject({ status: 'committed' });

    expect(statuses).toEqual([128]);
    expect(await openBranch()).toBe('work');
    expect(await readBlob(await branchTip(), slide)).toBe(savedText);
    expect(await handler.getStatus(project)).toEqual([[slide, 1, 1, 1]]);
    for (const file of [headLock, lock])
      expect(fs.existsSync(file)).toBe(false);
  });

  it.each([
    ['HEAD', headLock],
    ['branch', lock],
  ])(
    'loses no text when it stops a switch to other files at the %s, and the switch can be repeated',
    async (_name, held) => {
      const [changed, removed, added] = [
        'changed.md',
        'removed.md',
        'added.md',
      ];
      const [edited, untracked] = ['edited.md', 'untracked.md'];
      const put = (file: string, text: string) =>
        fs.writeFileSync(inProject(file), text);
      const read = (file: string) => fs.readFileSync(inProject(file), 'utf8');
      const readIn = async (branch: string, file: string) =>
        readBlob(
          await git.resolveRef({ ...repo, ref: `refs/heads/${branch}` }),
          file,
        );
      // Both branches get their own files, and the slide stays staged.
      for (const file of [changed, removed, edited]) put(file, `Work ${file}`);
      const ours = [changed, removed, edited];
      expect(runGit('add', ...ours)).toBe(0);
      expect(runGit('commit', '-m', 'Work', '--', ...ours)).toBe(0);
      expect(runGit('switch', '-c', 'other')).toBe(0);
      put(changed, 'Other changed.md');
      put(added, 'Other added.md');
      expect(runGit('rm', '-q', removed)).toBe(0);
      expect(runGit('add', changed, added)).toBe(0);
      const theirs = [changed, removed, added];
      expect(runGit('commit', '-m', 'Other', '--', ...theirs)).toBe(0);
      expect(runGit('switch', 'work')).toBe(0);
      put(edited, 'An edit that is not staged');
      put(untracked, 'A new file');
      const statuses = runAtLock(held, 'after', 'switch', 'other');

      expect(await commit()).toMatchObject({ status: 'committed' });

      // Git replaces the files before it finds that it cannot open the branch.
      expect(statuses).toEqual([128]);
      expect(await openBranch()).toBe('work');
      expect(read(changed)).toBe('Other changed.md');
      // Every text is still on the disk or in its branch.
      const expectAllText = async () => {
        expect(read(edited)).toBe('An edit that is not staged');
        expect(read(untracked)).toBe('A new file');
        expect(await readIn('work', slide)).toBe(savedText);
        for (const file of ours)
          expect(await readIn('work', file)).toBe(`Work ${file}`);
        for (const file of [changed, added])
          expect(await readIn('other', file)).toBe(`Other ${file}`);
      };
      await expectAllText();
      expect(read(slide)).toBe(savedText);
      // Source Control lists these rows, so the author sees what is staged.
      expect(await handler.getStatus(project)).toEqual([
        [added, 0, 2, 2],
        [changed, 1, 2, 2],
        [edited, 1, 2, 1],
        [removed, 1, 0, 0],
        [slide, 1, 1, 1],
        [untracked, 0, 2, 0],
      ]);
      for (const file of [headLock, lock, indexLock])
        expect(fs.existsSync(file)).toBe(false);

      expect(runGit('switch', 'other')).toBe(0);
      expect(await openBranch()).toBe('other');
      await expectAllText();
      expect(read(changed)).toBe('Other changed.md');
      expect(read(added)).toBe('Other added.md');
      expect(fs.existsSync(inProject(removed))).toBe(false);
      expect(read(slide)).toBe('The first text');
      expect(gitStatus()).toBe(` M ${edited}\n?? ${untracked}\n`);
    },
  );

  it('is refused while another program holds the branch only', async () => {
    fs.writeFileSync(lock, 'held');

    expect(await failureOf(commit)).toEqual(
      heldBy('.git/refs/heads/work.lock'),
    );

    expect(await branchTip()).toBe(before);
    expect(fs.readFileSync(lock, 'utf8')).toBe('held');
    expect(fs.existsSync(headLock)).toBe(false);
  });

  it('leaves the index free while it holds the branch', async () => {
    fs.writeFileSync(inProject('second.md'), 'Theirs');
    const statuses = runAtLock(lock, 'after', 'add', 'second.md');

    expect(await commit()).toMatchObject({ status: 'committed' });

    expect(statuses).toEqual([0]);
    expect(await handler.getStatus(project)).toEqual([
      ['second.md', 0, 2, 2],
      [slide, 1, 1, 1],
    ]);
  });

  it('leaves no lock when another program has it open for a moment', async () => {
    const { unlink } = fs.promises;
    let tries = 0;
    jest.spyOn(fs.promises, 'unlink').mockImplementation(async (target) => {
      if (target === headLock && ++tries === 1)
        throw Object.assign(new Error('EBUSY: file is busy'), {
          code: 'EBUSY',
        });
      return unlink(target);
    });

    expect(await commit()).toMatchObject({ status: 'committed' });

    expect(tries).toBe(2);
    expect(fs.existsSync(headLock)).toBe(false);
  });

  it('can be made without a branch', async () => {
    expect(runGit('checkout', '--detach')).toBe(0);

    expect(await commit()).toEqual({
      status: 'committed',
      commit: await git.resolveRef({ ...repo, ref: 'HEAD' }),
      isIndexBehind: false,
    });

    expect(await branchTip()).toBe(before);
    expect(await openBranch()).toBeUndefined();
    expect(fs.existsSync(headLock)).toBe(false);
  });

  it('is refused on another branch than the author was shown', async () => {
    const commitOn = (branch: unknown) =>
      Reflect.apply(handler.gitCommit, handler, [
        project,
        'Save',
        author.name,
        author.email,
        'sourceControl',
        branch,
      ]);

    expect(await commitOn('other')).toEqual({
      status: 'refused',
      reason: 'otherBranch',
    });
    await expect(commitOn(['work'])).rejects.toThrow(TypeError);
    expect(await branchTip()).toBe(before);
    expect(await commitOn('work')).toMatchObject({ status: 'committed' });
  });

  describe('with what the author was shown', () => {
    const second = 'second.md';
    let shown: Reviewed;
    const commitShown = (from: unknown = shown) =>
      handler.gitCommit(project, 'Save', author.name, author.email, from);

    beforeEach(async () => {
      shown = await handler.readReview(project);
      fs.writeFileSync(inProject(second), 'Theirs');
    });

    it.each<[string, (from: Reviewed) => unknown]>([
      ['no files', ({ files: _files, ...from }) => from],
      ['files in a list', (from) => ({ ...from, files: [...from.files] })],
      ['no branch', ({ branch: _branch, ...from }) => from],
      ['a commit that is a name', (from) => ({ ...from, commit: 'HEAD' })],
      [
        'a file with other content than an ID',
        (from) => ({ ...from, files: new Map([[slide, 'text']]) }),
      ],
      ['another place', () => 'changes'],
    ])('takes no review with %s', async (_name, change) => {
      await expect(commitShown(change(shown))).rejects.toThrow(TypeError);
      expect(await branchTip()).toBe(before);
    });

    it('takes no file from outside the project', async () => {
      const outside = path.join(base, 'outside.md');
      fs.writeFileSync(outside, savedText);
      const id = shown.files.get(slide) ?? null;

      expect(
        await commitShown({
          ...shown,
          files: new Map([['../../outside.md', id]]),
        }),
      ).toMatchObject({ status: 'refused', reason: 'changed' });

      expect(await branchTip()).toBe(before);
    });

    it('is compared until it is stopped or done again', async () => {
      const counts: number[] = [];
      await handler.readReview(project, (count) => counts.push(count));
      expect(counts).toEqual([1, 2]);

      const stopped = handler.readReview(project, () => handler.stopReview());
      await expect(stopped).rejects.toThrow('The comparison was stopped.');

      const earlier = failureOf(() => handler.readReview(project));
      expect((await handler.readReview(project)).files.has(second)).toBe(true);
      expect(await earlier).toEqual(new Error('The comparison was stopped.'));

      // The window can ask late to stop a comparison that it has replaced.
      const next = handler.readReview(project, () => handler.stopReview(1), 2);
      expect((await next).files.has(second)).toBe(true);
    });

    it('keeps another program out of the index until it is replaced', async () => {
      const statuses = runAtLock(lock, 'after', 'add', second);

      expect(await commitShown()).toMatchObject({
        status: 'committed',
        isIndexBehind: false,
      });

      expect(statuses).toEqual([128]);
      expect(runGit('add', second)).toBe(0);
      expect(await handler.getStatus(project)).toEqual([
        [second, 0, 2, 2],
        [slide, 1, 1, 1],
      ]);
    });

    it('keeps what another program staged before it held the index', async () => {
      const statuses = runAtLock(indexLock, 'before', 'add', second);

      expect(await commitShown()).toMatchObject({ status: 'committed' });

      expect(statuses).toEqual([0]);
      expect(await handler.getStatus(project)).toEqual([
        [second, 0, 2, 2],
        [slide, 1, 1, 1],
      ]);
    });

    it.each(['EPERM', 'EIO'])(
      'is made once when the index cannot take its place (%s)',
      async (code) => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        shown = await handler.readReview(project);
        const allow = refuseMove(indexLock, undefined, code);

        expect(await commitShown()).toEqual({
          status: 'committed',
          commit: await branchTip(),
          isIndexBehind: true,
        });
        allow();

        const [last, first] = await handler.gitLog(project);
        expect(last.commit.message).toBe('Save\n');
        expect(first.oid).toBe(before);
        expect(fs.existsSync(indexLock)).toBe(false);
      },
    );

    describe('whose index was not replaced', () => {
      const clean = [
        [second, 1, 1, 1],
        [slide, 1, 1, 1],
      ];

      beforeEach(async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        shown = await handler.readReview(project);
        const allow = refuseMove(indexLock);
        expect(await commitShown()).toMatchObject({ isIndexBehind: true });
        allow();
        expect(runGit('diff', '--cached', '--quiet')).toBe(1);
      });

      it('gets its files staged when the project is opened again', async () => {
        handler = new ElectronFsHandler(false);

        expect(await handler.finishCommit(project)).toEqual([]);

        expect(await handler.getStatus(project)).toEqual(clean);
        expect(runGit('diff', '--cached', '--quiet')).toBe(0);
      });

      it.each<[string, () => Promise<unknown>]>([
        ['staged', () => handler.gitAdd(project, 'later.md')],
        ['unstaged', () => handler.gitResetIndex(project, slide)],
      ])('gets its files staged when a file is %s', async (_name, change) => {
        await write('later.md', 'Later');

        await change();

        expect(await handler.getStatus(project)).toEqual(
          expect.arrayContaining(clean),
        );
      });

      it('keeps its files when the next commit takes what is staged', async () => {
        await commit();

        expect(runGit('cat-file', '-e', `HEAD:${second}`)).toBe(0);
        expect(await handler.getStatus(project)).toEqual(clean);
      });

      it('waits while another program holds the index', async () => {
        const made = await branchTip();
        fs.writeFileSync(indexLock, '');

        await expect(handler.finishCommit(project)).rejects.toThrow(
          '.git/index.lock',
        );
        await expect(commit()).rejects.toThrow('.git/index.lock');
        expect(await branchTip()).toBe(made);
        expect(fs.existsSync(indexLock)).toBe(true);

        fs.unlinkSync(indexLock);
        expect(await handler.finishCommit(project)).toEqual([]);
        expect(await handler.getStatus(project)).toEqual(clean);
      });
    });
  });

  describe('with the note of a merge', () => {
    const note = path.join(gitdir, 'MERGE_HEAD');
    const bytes = () => fs.readFileSync(index);
    let staged: Buffer;

    beforeEach(() => {
      staged = bytes();
    });

    it('waits for an open merge, and changes nothing', async () => {
      const theirs = await git.commit({
        ...repo,
        author,
        message: 'Theirs',
        parent: [before],
        ref: 'refs/heads/theirs',
      });
      fs.writeFileSync(note, `${theirs}\n`);

      expect(await commit()).toEqual({
        status: 'refused',
        reason: 'openMerge',
      });

      expect(await branchTip()).toBe(before);
      expect(bytes()).toEqual(staged);
      expect(fs.readFileSync(note, 'utf8')).toBe(`${theirs}\n`);
    });

    it('fails when it cannot be read, and changes nothing', async () => {
      fs.mkdirSync(note);

      await expect(commit()).rejects.toThrow('EISDIR');

      expect(await branchTip()).toBe(before);
      expect(bytes()).toEqual(staged);
      expect(fs.existsSync(note)).toBe(true);
    });
  });

  it('finds a branch in a folder that Git has packed away', async () => {
    expect(runGit('checkout', '-b', 'team/lesson')).toBe(0);
    expect(runGit('pack-refs', '--all')).toBe(0);
    fs.rmSync(path.join(gitdir, 'refs', 'heads', 'team'), {
      recursive: true,
      force: true,
    });

    expect(await commit()).toMatchObject({ status: 'committed' });

    const [last, first] = await handler.gitLog(project);
    expect(last.commit.message).toBe('Save\n');
    expect(first.oid).toBe(before);
    expect(await branchTip()).toBe(before);
  });
});

it('refuses a commit from a place that it does not know', async () => {
  const before = await branchTip();
  await expect(
    handler.gitCommit(project, 'Save', author.name, author.email, 'other'),
  ).rejects.toThrow(TypeError);
  expect(await branchTip()).toBe(before);
});

it('does not offer a lock left by an interrupted commit as a branch', async () => {
  const lock = path.join(gitdir, 'refs', 'heads', 'work.lock');
  fs.writeFileSync(lock, 'held');
  expect(await handler.getAllGitBranches(project)).toEqual(['work']);
  expect(fs.readFileSync(lock, 'utf8')).toBe('held');
});

it('keeps an existing HEAD lock and leaves HEAD alone', async () => {
  const head = path.join(gitdir, 'HEAD');
  const before = fs.readFileSync(head);
  await git.branch({ ...repo, ref: 'other' });
  fs.writeFileSync(head + '.lock', 'held');
  await expect(handler.gitCheckout(project, 'other')).rejects.toMatchObject({
    reason: 'gitHeld',
    file: '.git/HEAD.lock',
  });
  expect(fs.readFileSync(head)).toEqual(before);
  expect(fs.readFileSync(head + '.lock', 'utf8')).toBe('held');
});

it('holds the index while reading it and queues two changes', async () => {
  await write(slide, savedText);
  await write('second.md', 'second');
  const { readFile } = fs.promises;
  const held: boolean[] = [];
  jest.spyOn(fs.promises, 'readFile').mockImplementation(async (...args) => {
    if (args[0] === index) held.push(fs.existsSync(index + '.lock'));
    return readFile(...args);
  });
  await Promise.all([
    handler.gitAdd(project, slide),
    handler.gitAdd(project, 'second.md'),
  ]);
  expect(held).toEqual([true, true]);
  expect(fs.existsSync(index + '.lock')).toBe(false);
  await commit();
  expect(await readBlob(await branchTip(), slide)).toBe(savedText);
  expect(await readBlob(await branchTip(), 'second.md')).toBe('second');
});

describe('opening a project with a link deeper in its Git data', () => {
  const outside = path.join(mockUserData, 'outside');

  beforeEach(async () => {
    fs.rmSync(outside, { recursive: true, force: true });
    // Git makes the logs with the first stash.
    await write(slide, savedText);
    await handler.gitAdd(project, slide);
    await handler.gitStash(project, 'push');
  });

  it('opens a project that holds all its Git data', async () => {
    await expect(handler.getProjectLocation(id)).resolves.toEqual({
      name: id,
      path: dir,
    });
  });

  it.each([
    'refs/heads',
    'refs/heads/work',
    'refs/tags',
    'objects/pack',
    'logs',
    'config',
  ])('is refused when %s is a link', async (part) => {
    const target = path.join(outside, 'moved');
    fs.mkdirSync(outside, { recursive: true });
    fs.renameSync(path.join(gitdir, part), target);
    fs.symlinkSync(target, path.join(gitdir, part));

    expect(await failureOf(() => handler.getProjectLocation(id))).toMatchObject(
      {
        name: 'ProjectRefusedError',
        message: `The project folder "${id}" has a link inside its ".git" folder, at ".git/${part}". Nothing was changed. Open a normal clone of the repository instead.`,
      },
    );
  });
});

/** A case of the pull rules that both hosts follow. */
interface PullCase {
  name: string;
  /** What both sides hold before they part. */
  shared?: Record<string, string>;
  /**
   * What the remote has gained, where null is a file it has deleted, and what
   * the author has committed, changed or staged.
   */
  remote: Record<string, string | null>;
  committed: Record<string, string>;
  changed: Record<string, string>;
  staged: Record<string, string>;
  attemptMerge: boolean;
  httpStatus: number;
  /** What the pull returns, and what it leaves behind. */
  outcome: Record<string, unknown>;
  branch: 'remote' | 'same' | 'merged';
  files: Record<string, string>;
}

const pullCases: PullCase[] = JSON.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      '../../../../../../libs/storage-contract/src/lib/pull-cases.json',
    ),
    'utf8',
  ),
);

/** Everything a pull or a revert can change: the files and links, the index and the branches. */
const everything = () => {
  const found: Record<string, string> = {};
  const look = (folder: string) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      // An object or a fetched branch that nothing uses yet changes nothing.
      if (/\.git\/(objects|refs\/remotes|FETCH_HEAD|shallow)/.test(full))
        continue;
      const nameWith = ({ mode }: fs.Stats) =>
        `${path.relative(dir, full)} ${mode.toString(8)}`;
      if (entry.isDirectory()) {
        found[nameWith(fs.lstatSync(full))] = '';
        look(full);
      } else if (entry.isSymbolicLink())
        found[nameWith(fs.lstatSync(full))] = fs.readlinkSync(full);
      else {
        // One handle gives the mode and the content of the same file, never of a link's target.
        const { O_RDONLY, O_NOFOLLOW } = fs.constants;
        const handle = fs.openSync(full, O_RDONLY | O_NOFOLLOW);
        try {
          found[nameWith(fs.fstatSync(handle))] = fs.readFileSync(
            handle,
            'hex',
          );
        } finally {
          fs.closeSync(handle);
        }
      }
    }
  };
  look(dir);
  return found;
};
const gitStatus = () =>
  execFileSync('git', ['-C', dir, 'status', '--porcelain'], {
    encoding: 'utf8',
  });

// The window names a file as Git does, from the folder of the project.
describe('reverting a file on desktop', () => {
  const file = 'lesson/slide.md';
  const statusOf = async (name: string) =>
    (await handler.getStatus(project)).find(([found]) => found === name);

  beforeEach(async () => {
    await write(file, 'The committed text');
    await handler.gitAdd(project, file);
    await commit();
  });

  const changes: [string, () => Promise<unknown>][] = [
    ['a change', () => write(file, savedText)],
    [
      'a staged change',
      async () => {
        await write(file, savedText);
        await handler.gitAdd(project, file);
      },
    ],
    ['a deletion', async () => fs.rmSync(inProject(file))],
    [
      'the deletion of its folder',
      async () => fs.rmSync(inProject('lesson'), { recursive: true }),
    ],
    [
      'a staged deletion',
      async () => {
        fs.rmSync(inProject(file));
        await handler.gitRemove(project, file);
      },
    ],
  ];

  /** The ways in which the index can refuse a change, and what the author reads. */
  const indexRefusals: [string, () => () => void, string][] = [
    [
      'the new index cannot be written',
      () => refuseWrites((target) => target === `${index}.lock`),
      'Could not stage file in project (ENOSPC).',
    ],
    [
      'the new index cannot take its place',
      () => refuseMove(`${index}.lock`),
      'Git could not update its list of changes.',
    ],
  ];

  it.each(changes)('takes back %s', async (_name, change) => {
    await change();
    await write(slide, savedText);

    expect(
      await failureOf(() => handler.revertFileToHEAD(project, file)),
    ).toBeNull();

    expect(fs.readFileSync(inProject(file), 'utf8')).toBe('The committed text');
    expect(await statusOf(file)).toEqual([file, 1, 1, 1]);
    expect(fs.readFileSync(inProject(slide), 'utf8')).toBe(savedText);
  });

  it('leaves a file that no commit holds as it is', async () => {
    await write('new.md', savedText);

    expect(
      await failureOf(() => handler.revertFileToHEAD(project, 'new.md')),
    ).not.toBeNull();
    expect(fs.readFileSync(inProject('new.md'), 'utf8')).toBe(savedText);
  });

  it('changes nothing in another project', async () => {
    const other = path.join(base, 'localFileSystem', 'other');
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, slide), savedText);

    expect(
      await failureOf(() =>
        handler.revertFileToHEAD(project, `../other/${slide}`),
      ),
    ).not.toBeNull();
    expect(fs.readFileSync(path.join(other, slide), 'utf8')).toBe(savedText);
  });

  /** The ways in which a committed file can be gone. */
  const removals = (name: string): [string, () => Promise<unknown>][] => [
    ['deleted', async () => fs.rmSync(inProject(name))],
    [
      'staged as deleted',
      async () => {
        fs.rmSync(inProject(name));
        await handler.gitRemove(project, name);
      },
    ],
  ];

  describe('that is a link in the last commit', () => {
    const link = 'lesson/link.md';

    beforeEach(async () => {
      fs.symlinkSync('slide.md', inProject(link));
      await handler.gitAdd(project, link);
      await commit();
    });

    it.each([
      ...removals(link),
      [
        'replaced by a file',
        async () => {
          fs.rmSync(inProject(link));
          await write(link, savedText);
        },
      ],
      [
        'replaced by a staged file',
        async () => {
          fs.rmSync(inProject(link));
          await write(link, savedText);
          await handler.gitAdd(project, link);
        },
      ],
      [
        'changed',
        async () => {
          fs.rmSync(inProject(link));
          fs.symlinkSync('elsewhere.md', inProject(link));
        },
      ],
    ] as [string, () => Promise<unknown>][])(
      'changes nothing when it was %s',
      async (_name, change) => {
        await change();
        const before = everything();

        expect(
          await failureOf(() => handler.revertFileToHEAD(project, link)),
        ).toMatchObject({
          name: 'ProjectPathError',
          message: `"${link}" is a link to another place, so it cannot be changed here.`,
        });
        expect(everything()).toEqual(before);
      },
    );
  });

  describe('with permissions', () => {
    const script = 'lesson/run.sh';
    const modeOf = (name: string) => fs.statSync(inProject(name)).mode & 0o777;

    beforeEach(async () => {
      await write(script, 'echo committed');
      fs.chmodSync(inProject(script), 0o750);
      await handler.gitAdd(project, script);
      await commit();
      expect(gitStatus()).toBe('');
    });

    it.each([
      ...removals(script),
      ['changed', () => write(script, savedText)],
      [
        'made an ordinary file',
        async () => fs.chmodSync(inProject(script), 0o640),
      ],
      [
        'staged as an ordinary file',
        async () => {
          fs.chmodSync(inProject(script), 0o640);
          await handler.gitAdd(project, script);
        },
      ],
    ] as [string, () => Promise<unknown>][])(
      'gives back a script that was %s',
      async (name, change) => {
        await change();

        await handler.revertFileToHEAD(project, script);

        expect(fs.readFileSync(inProject(script), 'utf8')).toBe(
          'echo committed',
        );
        expect(modeOf(script) & 0o100).toBe(0o100);
        // A file that is still there keeps who can read it.
        if (!name.includes('deleted')) expect(modeOf(script)).toBe(0o750);
        expect(gitStatus()).toBe('');
      },
    );

    it('takes back that an ordinary file was made a script', async () => {
      fs.chmodSync(inProject(file), 0o750);
      await handler.gitAdd(project, file);

      await handler.revertFileToHEAD(project, file);

      expect(modeOf(file)).toBe(0o640);
      expect(gitStatus()).toBe('');
    });
  });

  it.each(removals('ignored.md'))(
    'gives back an ignored file of the last commit that was %s',
    async (_name, remove) => {
      await write('ignored.md', 'The committed text');
      await handler.gitAdd(project, 'ignored.md');
      await write('.gitignore', 'ignored.md');
      await handler.gitAdd(project, '.gitignore');
      await commit();
      await remove();

      await handler.revertFileToHEAD(project, 'ignored.md');

      expect(fs.readFileSync(inProject('ignored.md'), 'utf8')).toBe(
        'The committed text',
      );
      expect(gitStatus()).toBe('');
    },
  );

  it.each(changes)(
    'does not take back %s while another Git program holds the index',
    async (_name, change) => {
      await change();
      const release = await holdLock(`${index}.lock`, [
        'update-index',
        '--stdin',
      ]);
      try {
        const before = everything();

        expect(
          await failureOf(() => handler.revertFileToHEAD(project, file)),
        ).toMatchObject({ name: 'GitRefusedError', reason: 'gitHeld' });
        expect(everything()).toEqual(before);
      } finally {
        await release();
      }
    },
  );

  it('takes back a file with a conflict of an open merge', async () => {
    const run = (...args: string[]) =>
      spawnSync('git', ['-C', dir, ...args], { stdio: 'ignore' }).status;
    expect(run('checkout', '-b', 'other')).toBe(0);
    await write(file, 'The other text');
    expect(run('commit', '-am', 'Other')).toBe(0);
    expect(run('checkout', 'work')).toBe(0);
    await write(file, savedText);
    expect(run('commit', '-am', 'Own')).toBe(0);
    expect(run('merge', 'other')).toBe(1);
    expect(gitStatus()).toBe(`UU ${file}\n`);

    await handler.revertFileToHEAD(project, file);

    expect(fs.readFileSync(inProject(file), 'utf8')).toBe(savedText);
    expect(gitStatus()).toBe('');
  });

  it('names a file that it cannot write, and leaves the index as it was', async () => {
    await write(file, savedText);
    await handler.gitAdd(project, file);
    fs.chmodSync(inProject(file), 0o444);
    const before = everything();

    expect(
      await failureOf(() => handler.revertFileToHEAD(project, file)),
    ).toMatchObject({ message: 'Could not write "slide.md" (EACCES).' });
    expect(everything()).toEqual(before);
  });

  describe.each(changes)('that has %s', (_name, change) => {
    it.each(indexRefusals)(
      'leaves the file and the index as they were when %s',
      async (_refusal, refuse, message) => {
        await change();
        const before = everything();
        const allow = refuse();

        const refusal = await failureOf(() =>
          handler.revertFileToHEAD(project, file),
        );
        allow();

        expect(refusal).toMatchObject({
          message: expect.stringContaining(message),
        });
        expect(everything()).toEqual(before);
        await handler.revertFileToHEAD(project, file);
        expect(gitStatus()).toBe('');
      },
    );
  });

  it('gives back the permissions of a script when the index cannot be moved', async () => {
    fs.chmodSync(inProject(file), 0o750);
    const before = everything();
    const allow = refuseMove(`${index}.lock`);

    const refusal = await failureOf(() =>
      handler.revertFileToHEAD(project, file),
    );
    allow();

    expect(refusal).toMatchObject({ reason: 'indexBusy' });
    expect(everything()).toEqual(before);
  });

  it('keeps a text that was saved while the index could not be moved', async () => {
    await write(file, savedText);
    const allow = refuseMove(`${index}.lock`, () =>
      write(file, 'A later text'),
    );

    const refusal = await failureOf(() =>
      handler.revertFileToHEAD(project, file),
    );
    allow();

    expect(refusal).toMatchObject({ reason: 'indexBusy' });
    expect(fs.readFileSync(inProject(file), 'utf8')).toBe('A later text');
  });

  it('says so when the text is taken back and the index is not', async () => {
    await write(file, savedText);
    let stays: (() => void) | undefined;
    const allow = refuseMove(`${index}.lock`, async () => {
      stays ??= refuseWrites((target) =>
        target.startsWith(inProject('lesson')),
      );
    });

    const refusal = await failureOf(() =>
      handler.revertFileToHEAD(project, file),
    );
    stays?.();
    allow();

    expect(refusal).toMatchObject({
      message: `"${file}" has the text of the last commit again, but Git could not update its list of changes. Close other programs that use the project and revert the file again.`,
    });
    expect(fs.readFileSync(inProject(file), 'utf8')).toBe('The committed text');
  });
});

describe('pulling on desktop', () => {
  const remote = path.join(mockUserData, 'remote');
  const target = { url: 'https://fixture.test/course.git' };
  /** What the remote answers with instead of its content. */
  let httpStatus: number;
  const remoteGit = (...args: string[]) =>
    execFileSync('git', ['-C', remote, ...args], { encoding: 'utf8' }).trim();
  const commitRemote = (file: string, text: string | null) => {
    const target = path.join(remote, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (text === null) fs.rmSync(target);
    else fs.writeFileSync(target, text);
    remoteGit('add', '.');
    remoteGit('commit', '-m', 'Remote change');
    return remoteGit('rev-parse', 'HEAD');
  };

  /** Answers Git requests from the remote repository, as a Git server does. */
  const serveRemote: Request = async ({ url, method = 'GET', body }) => {
    const { searchParams, pathname } = new URL(url);
    const service = searchParams.get('service') ?? path.basename(pathname);
    const isListing = method === 'GET';
    const chunks: Uint8Array[] = [];
    if (body) for await (const chunk of body) chunks.push(chunk);
    const output = execFileSync(
      'git',
      [
        service.replace('git-', ''),
        '--stateless-rpc',
        ...(isListing ? ['--advertise-refs'] : []),
        remote,
      ],
      { input: Buffer.concat(chunks) },
    );
    const line = `# service=${service}\n`;
    const prefix = isListing
      ? `${(line.length + 4).toString(16).padStart(4, '0')}${line}0000`
      : '';
    return {
      url,
      method,
      statusCode: httpStatus,
      statusMessage: 'Answer',
      headers: {
        'content-type': `application/x-${service}-${isListing ? 'advertisement' : 'result'}`,
      },
      body: (async function* () {
        yield new Uint8Array(Buffer.concat([Buffer.from(prefix), output]));
      })(),
    };
  };

  const pull = async (attemptMerge = false) => {
    const incoming = await handler.fetchIncoming(
      project,
      'work',
      '',
      '',
      target,
    );
    return 'status' in incoming
      ? incoming
      : handler.applyIncoming(project, incoming, 'work', attemptMerge);
  };

  beforeEach(async () => {
    mockRequest = serveRemote;
    httpStatus = 200;
    fs.rmSync(remote, { recursive: true, force: true });
    // The remote starts with the project's first commit and has no remote itself.
    fs.cpSync(gitdir, path.join(remote, '.git'), { recursive: true });
    remoteGit('reset', '--hard', 'HEAD');
    remoteGit('config', 'user.name', author.name);
    remoteGit('config', 'user.email', author.email);
    await git.addRemote({
      ...repo,
      remote: 'origin',
      url: target.url,
    });
  });

  describe.each([
    [
      'push',
      'git-receive-pack',
      (to: RemoteTarget) => handler.pushRepo(project, 'ada', 'made-up', to),
    ],
    [
      'fetch',
      'git-upload-pack',
      (to: RemoteTarget) =>
        handler.fetchIncoming(project, 'work', 'ada', 'made-up', to),
    ],
  ])('the requests of a %s', (_name, service, send) => {
    const signIn = `Basic ${Buffer.from('ada:made-up').toString('base64')}`;
    const proxy = 'https://proxy.example.com';
    let requests: { url: string; signIn?: string }[];

    beforeEach(() => {
      requests = [];
      // It asks for a sign-in as a Git server does, and then refuses it.
      mockRequest = async ({ url, method = 'GET', headers = {} }) => {
        requests.push({ url, signIn: headers['Authorization'] });
        return {
          url,
          method,
          statusCode: headers['Authorization'] ? 403 : 401,
          statusMessage: 'Answer',
          headers: {},
        };
      };
    });

    const expectRequests = (address: string) => {
      const url = `${address}/info/refs?service=${service}`;
      expect(requests).toEqual([
        { url, signIn: undefined },
        { url, signIn },
      ]);
    };

    it.each([
      ['remote.origin.url', 'https://other.example.com/course.git'],
      ['remote.origin.pushurl', 'https://other.example.com/course.git'],
      ['http.corsProxy', proxy],
    ])(
      'keep to the given address when %s is another one',
      async (setting, value) => {
        await git.setConfig({ ...repo, path: setting, value });
        await failureOf(() => send(target));
        expectRequests(target.url);
      },
    );

    it('go through the given proxy', async () => {
      await failureOf(() => send({ ...target, proxy }));
      expectRequests(`${proxy}/fixture.test/course.git`);
    });

    it.each([
      ['no address', undefined],
      ['an empty address', { url: '' }],
      ['a proxy that is no text', { ...target, proxy: {} }],
    ])('are not made with %s', async (_what, to) => {
      const args = service.includes('receive')
        ? [project, 'ada', 'made-up', to]
        : [project, 'work', 'ada', 'made-up', to];
      const call = service.includes('receive')
        ? handler.pushRepo
        : handler.fetchIncoming;
      await expect(Reflect.apply(call, handler, args)).rejects.toThrow(
        'The window sent a request that cannot be understood.',
      );
      expect(requests).toEqual([]);
    });
  });

  describe('where a pull and a push go', () => {
    const upstream = 'https://upstream.example.com/course.git';
    const write = 'https://write.example.com/course.git';
    const proxy = 'https://proxy.example.com';

    beforeEach(async () => {
      for (const [setting, value] of [
        ['remote.origin.pushurl', write],
        ['remote.upstream.url', upstream],
        ['branch.work.remote', 'upstream'],
        ['http.corsProxy', proxy],
      ])
        await git.setConfig({ ...repo, path: setting, value });
    });

    afterEach(() => jest.restoreAllMocks());

    it.each([450, 2_100])(
      'is known after one read that takes %i ms',
      async (delay) => {
        let reads = 0;
        const { readFile } = fs.promises;
        jest
          .spyOn(fs.promises, 'readFile')
          .mockImplementation(async (...args) => {
            if (args[0] === path.join(gitdir, 'config')) {
              reads++;
              await new Promise((resolve) => setTimeout(resolve, delay));
            }
            return Reflect.apply(readFile, fs.promises, args);
          });

        expect(await handler.getRemoteTarget(project, 'pull', 'work')).toEqual({
          url: upstream,
          proxy,
        });
        expect(reads).toBe(1);
        expect(await handler.getRemoteTarget(project, 'push', 'work')).toEqual({
          url: write,
          proxy,
        });
        expect(reads).toBe(2);
      },
      15_000,
    );

    it('is not looked up for another action', async () => {
      await expect(
        Reflect.apply(handler.getRemoteTarget, handler, [
          project,
          'clone',
          'work',
        ]),
      ).rejects.toThrow('The window sent a request that cannot be understood.');
    });
  });

  it('gives the reason of the remote for a refused push', async () => {
    await write(slide, savedText);
    await handler.gitAdd(project, slide);
    await commit();

    expect(
      await failureOf(() => handler.pushRepo(project, '', '', target)),
    ).toMatchObject({
      message: 'The remote refused the push: branch is currently checked out',
    });
  });

  it.each([
    [
      'the reason of a hook',
      'unpack ok',
      'Changes to this branch need a review.',
      'The remote refused the push: Changes to this branch need a review.',
    ],
    [
      'a reason without its credentials',
      'unpack ok',
      'See https://ann:hidden@example.com/a?access_token=hidden with Bearer hidden',
      'The remote refused the push: See https://example.com/a with Bearer [removed]',
    ],
    [
      'no text of a failed unpack',
      'unpack https://ann:hidden@example.com/a?access_token=hidden Bearer hidden',
      '',
      'The remote refused the push.',
    ],
  ])('shows %s', async (_name, unpack, reason, message) => {
    await write(slide, savedText);
    await handler.gitAdd(project, slide);
    await commit();
    const line = (text: string) =>
      (Buffer.byteLength(text) + 4).toString(16).padStart(4, '0') + text;
    const report = [unpack, ...(reason ? [`ng refs/heads/work ${reason}`] : [])]
      .map((text) => line(`${text}\n`))
      .join('');
    const answer = Buffer.from(`${line(`\u0001${report}0000`)}0000`);
    mockRequest = async (request) => {
      const reply = await serveRemote(request);
      return request.body
        ? {
            ...reply,
            body: (async function* () {
              yield new Uint8Array(answer);
            })(),
          }
        : reply;
    };

    expect(
      await failureOf(() => handler.pushRepo(project, '', '', target)),
    ).toMatchObject({ message });
  });

  describe('making a copy in a new folder', () => {
    const destination = path.join(base, 'localFileSystem', 'copy');
    const clone = ({ branch = 'work', user = '', password = '' } = {}) =>
      handler.cloneRepo(
        '/localFileSystem/copy',
        'https://example.com/project.git',
        branch,
        false,
        user,
        password,
      );

    test('takes the default branch when no branch is given', async () => {
      await clone({ branch: '' });
      expect(fs.readFileSync(path.join(destination, '.git/HEAD'), 'utf8')).toBe(
        'ref: refs/heads/work\n',
      );
      expect(fs.readFileSync(path.join(destination, slide), 'utf8')).toBe(
        'The first text',
      );
    });

    test('signs in only when the author gave a sign-in', async () => {
      const sent: (string | undefined)[] = [];
      mockRequest = async (request) => {
        sent.push(request.headers?.['Authorization']);
        return request.headers?.['Authorization']
          ? serveRemote(request)
          : {
              url: request.url,
              statusCode: 401,
              statusMessage: 'Sign in',
              headers: {},
            };
      };
      expect(cloneRefusal(await failureOf(() => clone()))).toEqual({
        failure: { reason: 'sign-in' },
        leftAt: undefined,
      });
      expect(sent).toStrictEqual([undefined]);

      await clone({ user: 'ada', password: 'made-up' });
      expect(
        fs.readFileSync(path.join(destination, '.git/config'), 'utf8'),
      ).not.toContain('made-up');
    });

    test('tells the window what the author can do', async () => {
      mockRequest = async () => {
        throw new TypeError('fetch failed');
      };
      expect(cloneRefusal(await failureOf(() => clone()))).toEqual({
        failure: { reason: 'unreachable' },
        leftAt: undefined,
      });

      mockRequest = serveRemote;
      const allow = refuseWrites(
        (file) =>
          file.startsWith(destination + path.sep) &&
          !file.startsWith(path.join(destination, '.git') + path.sep),
      );
      try {
        expect(cloneRefusal(await failureOf(() => clone()))).toEqual({
          failure: {
            reason: 'other',
            message: expect.stringMatching(
              /^Could not write "[^/]+" \(ENOSPC\)/,
            ),
          },
          leftAt: 'copy',
        });
      } finally {
        allow();
      }

      expect(cloneRefusal(await failureOf(() => clone()))).toEqual({
        failure: { reason: 'name-in-use' },
        leftAt: undefined,
      });
    });

    const failures: [string, Request][] = [
      [
        'offline',
        async () => {
          throw new Error('Offline');
        },
      ],
      [
        'sign-in',
        async ({ url }) => ({
          url,
          statusCode: 401,
          statusMessage: 'Unauthorized',
          headers: {},
        }),
      ],
    ];
    for (const [reason, request] of failures)
      test(`can retry the same name after ${reason}`, async () => {
        mockRequest = request;
        await expect(clone()).rejects.toThrow();
        expect(fs.existsSync(destination)).toBe(false);
        mockRequest = serveRemote;
        await clone();
        expect(fs.readFileSync(path.join(destination, slide), 'utf8')).toBe(
          'The first text',
        );
      });

    for (const name of ['notes.md', '.git/notes', '.git/config'])
      test(`keeps ${name} added or changed during the request`, async () => {
        const file = path.join(destination, name);
        mockRequest = async () => {
          fs.writeFileSync(file, 'Keep this');
          throw new Error('Offline');
        };
        await expect(clone()).rejects.toThrow(/Offline.*copy/);
        expect(fs.readFileSync(file, 'utf8')).toBe('Keep this');
      });

    test('keeps the new folder and names it when checkout stops', async () => {
      const allow = refuseWrites(
        (file) =>
          file.startsWith(destination + path.sep) &&
          !file.startsWith(path.join(destination, '.git') + path.sep),
      );
      try {
        await expect(clone()).rejects.toThrow(/"copy"/);
        expect(fs.existsSync(path.join(destination, '.git', 'HEAD'))).toBe(
          true,
        );
        expect(fs.readFileSync(inProject(slide), 'utf8')).toBe(
          'The first text',
        );
      } finally {
        allow();
      }
    });

    test('reports the folder if cleanup is refused', async () => {
      mockRequest = async () => {
        throw new Error('Offline');
      };
      const allow = refuseRemoval(path.join(destination, '.git', 'HEAD'));
      try {
        await expect(clone()).rejects.toThrow(/Offline.*copy/);
        expect(fs.existsSync(destination)).toBe(true);
      } finally {
        allow();
      }
    });
  });

  describe('a branch that is only behind', () => {
    let remoteTip: string;

    beforeEach(async () => {
      remoteTip = commitRemote('remote.md', 'remote');
      await pull();
    });

    it('brings the remote file in', () => {
      expect(fs.readFileSync(inProject('remote.md'), 'utf8')).toBe('remote');
    });

    it('ends on the commit of the remote', async () => {
      expect(await branchTip()).toBe(remoteTip);
    });
  });

  it('goes ahead beside an untracked file and leaves it as it was', async () => {
    commitRemote('remote.md', 'remote');
    await write('notes.md', savedText);

    await pull();

    expect(fs.readFileSync(inProject('remote.md'), 'utf8')).toBe('remote');
    expect(fs.readFileSync(inProject('notes.md'), 'utf8')).toBe(savedText);
  });

  describe.each([
    ['at the path of an incoming file', 'notes.md', 'notes.md'],
    ['where an incoming folder goes', 'notes', 'notes/remote.md'],
    ['in a folder where an incoming file goes', 'notes/own.md', 'notes'],
  ])('with an untracked file %s', (_place, own, theirs) => {
    let before: string;
    let indexBefore: Buffer;
    let outcome: unknown;

    beforeEach(async () => {
      commitRemote(theirs, 'remote');
      await write(own, savedText);
      before = await branchTip();
      indexBefore = fs.readFileSync(index);
      outcome = await pull();
    });

    it('is refused and keeps the file and the index as they were', () => {
      expect(outcome).toEqual({
        status: 'refused',
        reason: 'filesInTheWay',
        files: [own],
      });
      expect(fs.readFileSync(inProject(own), 'utf8')).toBe(savedText);
      expect(fs.readFileSync(index).equals(indexBefore)).toBe(true);
    });

    it('leaves the branch as it was', async () => {
      expect(await branchTip()).toBe(before);
    });
  });

  it('keeps a staged addition after its working copy was deleted', async () => {
    commitRemote('remote.md', 'remote');
    await write('draft.md', savedText);
    await handler.gitAdd(project, 'draft.md');
    await handler.rm(`${project}/draft.md`);
    const before = await branchTip();
    const staged = fs.readFileSync(index);

    expect(await pull()).toEqual({
      status: 'refused',
      reason: 'deletedAdditions',
      files: ['draft.md'],
    });
    expect(await branchTip()).toBe(before);
    expect(fs.readFileSync(index)).toEqual(staged);
  });

  describe('with a tracked file that no commit holds as it is', () => {
    beforeEach(() => {
      commitRemote('remote.md', 'remote');
    });

    const changes: [string, () => Promise<unknown>][] = [
      ['an edit', () => write(slide, savedText)],
      [
        'a staged edit',
        async () => {
          await write(slide, savedText);
          await handler.gitAdd(project, slide);
        },
      ],
      ['a deletion', () => handler.rm(`${project}/${slide}`)],
    ];

    it.each(changes)('is refused after %s', async (_name, change) => {
      await change();

      expect(await pull()).toEqual({
        status: 'refused',
        reason: 'changedFiles',
        files: [slide],
      });
    });
  });

  it('brings a project without a commit to the commit of the remote', async () => {
    const tip = commitRemote('remote.md', 'remote');
    fs.rmSync(gitdir, { recursive: true });
    await git.init({ ...repo, defaultBranch: 'work' });
    await git.addRemote({
      ...repo,
      remote: 'origin',
      url: 'https://fixture.test/course.git',
    });

    expect(await pull()).toEqual({
      status: 'refused',
      reason: 'filesInTheWay',
      files: [slide],
    });
    fs.rmSync(inProject(slide));
    expect(await pull()).toEqual({ status: 'pulled' });
    expect(await branchTip()).toBe(tip);
    expect(fs.readFileSync(inProject('remote.md'), 'utf8')).toBe('remote');
  });

  it('keeps the other work of the remote in a merge with a conflict', async () => {
    commitRemote('closing.md', 'The first text');
    await pull();
    commitRemote('added.md', 'added');
    commitRemote('closing.md', null);
    commitRemote(slide, 'The text of the remote');
    await write(slide, savedText);
    await handler.gitAdd(project, slide);
    await commit();
    expect(await pull(true)).toEqual({ status: 'conflicts', files: [slide] });

    await write(slide, 'Both texts');
    await handler.gitAdd(project, slide);
    await handler.completeMerge(project, 'work', author.name, author.email);

    expect(await git.listFiles({ ...repo, ref: 'work' })).toEqual([
      'added.md',
      slide,
    ]);
    expect(await handler.getStatus(project)).toEqual([
      ['added.md', 1, 1, 1],
      [slide, 1, 1, 1],
    ]);
  });

  it('does not wait for a file that the author deletes again after the pull', async () => {
    const extra = 'extra.md';
    commitRemote(extra, 'Base');
    expect(await pull()).toEqual({ status: 'pulled' });
    commitRemote(extra, 'Remote text');
    fs.unlinkSync(path.join(dir, extra));
    await handler.gitRemove(project, extra);
    await commit();
    expect(await pull(true)).toMatchObject({ status: 'conflicts' });
    expect(await handler.findUnresolved(project)).toEqual([extra]);

    fs.unlinkSync(path.join(dir, extra));

    expect(await handler.findUnresolved(project)).toEqual([]);
  });

  it('shows a file that both sides added as changed until it is staged', async () => {
    const added = 'added.md';
    const rowOf = async () =>
      (await handler.getStatus(project)).find(([file]) => file === added);
    commitRemote(added, 'Remote text');
    await write(added, savedText);
    await handler.gitAdd(project, added);
    await commit();
    expect(await pull(true)).toMatchObject({ status: 'conflicts' });
    await write(added, savedText);

    expect(await rowOf()).toEqual([added, 1, 1, 3]);
    expect(await handler.gitResolveFile(project, added)).toBe('*unmodified');

    await handler.gitAdd(project, added);
    expect(await rowOf()).toEqual([added, 1, 1, 1]);
    expect(await handler.gitResolveFile(project, added)).toBe('unmodified');
  });

  describe('that stops at a conflict', () => {
    let own: string;
    let merged: string;
    const finish = () =>
      handler.completeMerge(project, 'work', author.name, author.email);
    const resolve = async () => {
      await write(slide, 'Both texts');
      await handler.gitAdd(project, slide);
    };
    const parentsOfTheBranch = async () =>
      (await git.readCommit({ ...repo, oid: await branchTip() })).commit.parent;

    beforeEach(async () => {
      merged = commitRemote(slide, 'The text of the remote');
      await write(slide, savedText);
      await handler.gitAdd(project, slide);
      await commit();
      own = await branchTip();
      expect(await pull(true)).toEqual({ status: 'conflicts', files: [slide] });
    });

    it.each([
      ['with its conflict', undefined],
      ['with the text from before both changes', 'The first text'],
    ])('waits for a file %s until it is staged', async (_name, text) => {
      if (text) await write(slide, text);
      expect(await handler.findUnresolved(project)).toEqual([slide]);
      expect(await finish()).toMatchObject({ files: [slide] });
      await handler.gitAdd(project, slide);
      expect(await handler.findUnresolved(project)).toEqual([]);
      expect(await finish()).toEqual({ status: 'merged' });
      await write(slide, 'A later text');
      expect(await handler.findUnresolved(project)).toEqual([]);
    });

    it('still names the file when nothing notes the merge', async () => {
      fs.unlinkSync(path.join(gitdir, 'MERGE_HEAD'));

      expect(await handler.findUnresolved(project)).toEqual([slide]);
      await resolve();
      expect(await handler.findUnresolved(project)).toEqual([]);
    });

    it.each(['MERGE_HEAD', 'index'])(
      'names no file when %s cannot be read',
      async (name) => {
        const file = path.join(gitdir, name);
        fs.unlinkSync(file);
        fs.mkdirSync(file);

        await expect(handler.findUnresolved(project)).rejects.toThrow();
      },
    );

    it('joins the two commits that were merged', async () => {
      await resolve();

      expect(await handler.isInMerge(project)).toBe(true);
      expect(await finish()).toEqual({ status: 'merged' });
      expect(await handler.isInMerge(project)).toBe(false);
      expect(await parentsOfTheBranch()).toEqual([own, merged]);
      expect(await readBlob(await branchTip(), slide)).toBe('Both texts');
    });

    it('counts no more as staged by the app when another program undoes it', async () => {
      await resolve();
      expect(await finish()).toEqual({ status: 'merged' });
      const runGit = (...args: string[]) =>
        execFileSync('git', ['-C', dir, ...args]);
      runGit('checkout', '--quiet', own, '--', slide);
      runGit('commit', '--quiet', '--no-gpg-sign', '-m', 'Theirs');
      fs.writeFileSync(path.join(dir, slide), 'Both texts');
      runGit('add', slide);

      expect(
        await handler.gitCommit(
          project,
          'Save',
          author.name,
          author.email,
          'save',
        ),
      ).toMatchObject({ leftOut: [slide] });
    });

    it('is finished when its own note cannot be removed', async () => {
      const note = path.join(gitdir, 'MERGE_HEAD');
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      await resolve();
      const allow = refuseRemoval(note);

      expect(await finish()).toEqual({ status: 'merged' });

      const joined = await branchTip();
      expect(await parentsOfTheBranch()).toEqual([own, merged]);
      expect(await handler.isInMerge(project)).toBe(false);
      expect(await finish()).toEqual({ status: 'refused', reason: 'noMerge' });
      // The author saves again without a change, and then with one.
      await commit();
      expect(await branchTip()).toBe(joined);
      allow();
      await write(slide, savedText);
      await handler.gitAdd(project, slide);
      await commit();
      expect(await parentsOfTheBranch()).toEqual([joined]);
      expect(fs.existsSync(note)).toBe(false);
    });

    it('still does after a fetch brought a later commit', async () => {
      commitRemote('later.md', 'later');
      await git.fetch({ ...repo, http: { request: serveRemote }, ref: 'work' });
      await resolve();
      await finish();

      expect(await parentsOfTheBranch()).toEqual([own, merged]);
    });

    it('is not finished while a file has a conflict', async () => {
      expect(await finish()).toEqual({
        status: 'refused',
        reason: 'unresolved',
        files: [slide],
      });
      expect(await branchTip()).toBe(own);
    });

    it('is not finished while a staged file was changed again', async () => {
      await resolve();
      await write(slide, 'Both texts, once more');

      expect(await finish()).toEqual({
        status: 'refused',
        reason: 'unresolved',
        files: [slide],
      });
      expect(await branchTip()).toBe(own);
    });

    it('is finished only once', async () => {
      await resolve();
      await finish();
      const tip = await branchTip();

      expect(await finish()).toEqual({ status: 'refused', reason: 'noMerge' });
      expect(await branchTip()).toBe(tip);
    });

    it('is not finished on another branch', async () => {
      await resolve();
      execFileSync('git', ['-C', dir, 'symbolic-ref', 'HEAD', 'refs/heads/x']);

      expect(await finish()).toEqual({
        status: 'refused',
        reason: 'otherBranch',
      });
    });
  });

  // The window is the only one that calls this, but its page shows content
  // from other people.
  it.each([
    ['no branch', [project, undefined, '', '', target]],
    ['a password that is no text', [project, 'work', '', {}, target]],
  ])('refuses to fetch with %s', async (_name, args) => {
    const request = jest.fn(serveRemote);
    mockRequest = request;

    await expect(
      Reflect.apply(handler.fetchIncoming, handler, args),
    ).rejects.toThrow('The window sent a request that cannot be understood.');
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ['no commit', undefined, true],
    ['a branch for a commit', { commit: 'work', description: '' }, true],
    [
      'a merge option that is no choice',
      { commit: 'a'.repeat(40), description: '' },
      'yes',
    ],
  ])('refuses to go to a commit with %s', async (_name, incoming, merge) => {
    const args = [project, incoming, 'work', merge];
    await expect(
      Reflect.apply(handler.applyIncoming, handler, args),
    ).rejects.toThrow('The window sent a request that cannot be understood.');
  });

  it('refuses what was saved between the fetch and the change', async () => {
    commitRemote(slide, 'remote');
    const before = await branchTip();
    const incoming = await handler.fetchIncoming(
      project,
      'work',
      '',
      '',
      target,
    );
    if ('status' in incoming) throw new Error('Nothing was fetched');
    await write(slide, savedText);

    expect(
      await handler.applyIncoming(project, incoming, 'work', false),
    ).toEqual({ status: 'refused', reason: 'changedFiles', files: [slide] });
    expect(await branchTip()).toBe(before);
    expect(fs.readFileSync(inProject(slide), 'utf8')).toBe(savedText);
  });

  describe.each(pullCases)('with $name', (rules) => {
    let before: string;
    let remoteTip: string;
    let outcome: unknown;

    beforeEach(async () => {
      for (const [file, text] of Object.entries(rules.shared ?? {}))
        commitRemote(file, text);
      if (rules.shared) await pull();
      remoteTip = remoteGit('rev-parse', 'HEAD');
      for (const [file, text] of Object.entries(rules.remote))
        remoteTip = commitRemote(file, text);
      for (const [file, text] of Object.entries(rules.committed)) {
        await write(file, text);
        await handler.gitAdd(project, file);
        await commit();
      }
      for (const [file, text] of Object.entries(rules.changed))
        await write(file, text);
      for (const [file, text] of Object.entries(rules.staged)) {
        await write(file, text);
        await handler.gitAdd(project, file);
      }
      before = await branchTip();
      httpStatus = rules.httpStatus;
      outcome = await pull(rules.attemptMerge).catch((error: unknown) => error);
    });

    it('returns what happened as data', () => {
      expect(outcome).toEqual(rules.outcome);
    });

    it('leaves the branch and the files as the rules say', async () => {
      const tip = await branchTip();
      const { commit } = await git.readCommit({ ...repo, oid: tip });
      if (rules.branch === 'merged')
        expect(commit.parent).toEqual([before, remoteTip]);
      else expect(tip).toBe(rules.branch === 'same' ? before : remoteTip);
      for (const [file, text] of Object.entries(rules.files))
        expect(fs.readFileSync(inProject(file), 'utf8')).toContain(text);
      // A merge leaves only the files with conflicts to stage.
      if (rules.branch === 'merged' || rules.outcome.status === 'conflicts')
        expect(
          (await handler.getStatus(project))
            .filter(([, , disk, index]) => disk !== index)
            .map(([file]) => file),
        ).toEqual(rules.outcome.files ?? []);
    });
  });

  /**
   * Makes a commit of the remote with several files, where null removes one and
   * a text that starts with an arrow is a link.
   */
  const commitRemoteFiles = (files: Record<string, string | null>) => {
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(remote, file);
      fs.rmSync(target, { recursive: true, force: true });
      if (text === null) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (text.startsWith('-> ')) fs.symlinkSync(text.slice(3), target);
      else fs.writeFileSync(target, text);
    }
    remoteGit('add', '-A');
    remoteGit('commit', '-m', 'Remote change');
  };
  const commitOwn = async (file: string, text: string) => {
    await write(file, text);
    await handler.gitAdd(project, file);
    await commit();
  };
  /** What the author has committed, and so how the pull goes on. */
  const ways: [string, () => Promise<void>, Record<string, string>][] = [
    ['a pull without own commits', async () => undefined, {}],
    ['a merge', () => commitOwn('own.md', savedText), {}],
    [
      'a merge with a conflict',
      () => commitOwn(slide, savedText),
      { [slide]: 'The text of the remote' },
    ],
  ];

  describe('into a project with a link', () => {
    beforeEach(async () => {
      commitRemoteFiles({ 'link.md': `-> ${slide}`, 'other.md': 'other' });
      await pull();
      expect(fs.readlinkSync(inProject('link.md'))).toBe(slide);
    });

    it.each(ways)('finishes %s that leaves the link', async (...way) => {
      const [name, prepare, remoteFiles] = way;
      await prepare();
      commitRemoteFiles({ 'other.md': 'changed', ...remoteFiles });

      const outcome = await pull(true);

      if (name === 'a merge with a conflict') {
        expect(outcome).toEqual({ status: 'conflicts', files: [slide] });
        expect(gitStatus()).toBe(`M  other.md\nUU ${slide}\n`);
        await write(slide, 'Both texts');
        await handler.gitAdd(project, slide);
        expect(
          await handler.completeMerge(
            project,
            'work',
            author.name,
            author.email,
          ),
        ).toEqual({ status: 'merged' });
      } else expect(outcome).toEqual({ status: 'pulled' });
      expect(fs.readlinkSync(inProject('link.md'))).toBe(slide);
      expect(fs.readFileSync(inProject('other.md'), 'utf8')).toBe('changed');
      expect(gitStatus()).toBe('');
    });

    it.each(ways)('takes the link away in %s', async (...way) => {
      const [, prepare, remoteFiles] = way;
      await prepare();
      commitRemoteFiles({ 'link.md': null, ...remoteFiles });

      expect(await pull(true)).not.toHaveProperty('reason');
      expect(fs.readdirSync(dir)).not.toContain('link.md');
    });

    const changes = [
      ['leads elsewhere', '-> other.md'],
      ['becomes a file', 'A file'],
    ];
    describe.each(ways)('in %s', (_name, prepare, remoteFiles) => {
      it.each(changes)('changes nothing when it %s', async (_change, link) => {
        await prepare();
        commitRemoteFiles({
          'link.md': link,
          'other.md': 'changed',
          ...remoteFiles,
        });
        const before = everything();

        expect(await pull(true)).toEqual({
          status: 'refused',
          reason: 'cannotMerge',
        });
        expect(everything()).toEqual(before);
      });
    });

    it('changes nothing when both sides changed the link', async () => {
      fs.rmSync(inProject('link.md'));
      fs.symlinkSync('other.md', inProject('link.md'));
      await handler.gitAdd(project, 'link.md');
      await commit();
      commitRemoteFiles({ 'link.md': '-> third.md', 'other.md': 'changed' });
      const before = everything();

      expect(await pull(true)).toEqual({
        status: 'refused',
        reason: 'cannotMerge',
      });
      expect(everything()).toEqual(before);
    });
  });

  it.each(ways)(
    'makes a new link, or changes nothing, in %s',
    async (...way) => {
      const [name, prepare, remoteFiles] = way;
      await prepare();
      commitRemoteFiles({ 'link.md': `-> ${slide}`, ...remoteFiles });
      const before = everything();

      const outcome = await pull(true);

      if (name === 'a merge with a conflict') {
        expect(outcome).toEqual({ status: 'refused', reason: 'cannotMerge' });
        expect(everything()).toEqual(before);
      } else {
        expect(outcome).toEqual({ status: 'pulled' });
        expect(fs.readlinkSync(inProject('link.md'))).toBe(slide);
      }
    },
  );

  /** The result of a pull that has to create a file where none may be created. */
  const refusedBy = (folder: string) => ({
    status: 'refused',
    reason: 'folderRefuses',
    folder,
  });

  /**
   * What makes the app refuse a write or a removal of a pull, with the result
   * or the error that the author is told about.
   */
  const obstacles: [string, () => void, object][] = [
    [
      'the list of staged files is locked',
      () => fs.writeFileSync(`${index}.lock`, ''),
      { name: 'GitRefusedError', reason: 'gitHeld' },
    ],
    [
      'the branch is locked',
      () => fs.writeFileSync(path.join(gitdir, 'refs/heads/work.lock'), ''),
      { name: 'GitRefusedError', reason: 'gitHeld' },
    ],
    [
      'the open branch is locked',
      () => fs.writeFileSync(path.join(gitdir, 'HEAD.lock'), ''),
      { name: 'GitRefusedError', reason: 'gitHeld' },
    ],
    [
      'the branches are in another place',
      () => {
        const heads = path.join(gitdir, 'refs', 'heads');
        fs.renameSync(heads, path.join(gitdir, 'heads'));
        fs.symlinkSync('../heads', heads);
      },
      { name: 'ProjectRefusedError' },
    ],
    [
      'a file cannot be written',
      () => fs.chmodSync(inProject('open/last.md'), 0o444),
      { name: 'ReplaceError', code: 'EACCES' },
    ],
    [
      'a folder does not allow new files',
      () => fs.chmodSync(inProject('open'), 0o555),
      refusedBy('open'),
    ],
    [
      'the folder of the branches does not allow new files',
      () => fs.chmodSync(path.join(gitdir, 'refs', 'heads'), 0o555),
      refusedBy('heads'),
    ],
    [
      'the folder of Git does not allow new files',
      () => fs.chmodSync(gitdir, 0o555),
      refusedBy('.git'),
    ],
    [
      'a folder does not let its files go',
      () => fs.chmodSync(inProject('closed/inner'), 0o555),
      { name: 'ReplaceError', code: 'EACCES' },
    ],
    [
      'a folder does not let its folders go',
      () => fs.chmodSync(inProject('closed'), 0o555),
      { name: 'ReplaceError', code: 'EACCES' },
    ],
    [
      'an empty folder has the name of a new file',
      () => fs.mkdirSync(inProject('added.md')),
      { status: 'refused', reason: 'cannotMerge' },
    ],
    [
      'a link to nowhere has the name of a new file',
      () => fs.symlinkSync('nowhere', inProject('added.md')),
      { status: 'refused', reason: 'filesInTheWay', files: ['added.md'] },
    ],
    [
      'a link to a folder has the name of a new folder',
      () => fs.symlinkSync('open', inProject('new')),
      { status: 'refused', reason: 'filesInTheWay', files: ['new'] },
    ],
    [
      'a link has taken the place of a folder',
      () => {
        fs.renameSync(inProject('open'), path.join(mockUserData, 'moved'));
        fs.symlinkSync(path.join(mockUserData, 'moved'), inProject('open'));
      },
      {
        status: 'refused',
        reason: 'changedFiles',
        files: ['open/last.md'],
      },
    ],
  ];

  describe.each(ways)(
    'changes nothing in %s',
    (_name, prepare, remoteFiles) => {
      beforeEach(async () => {
        commitRemoteFiles({ 'open/last.md': 'last', 'closed/inner/a.md': 'a' });
        await pull();
        await prepare();
        commitRemoteFiles({
          'added.md': 'added',
          'closed/inner/a.md': null,
          'new/added.md': 'added',
          'open/last.md': 'changed',
          ...remoteFiles,
        });
      });

      afterEach(() => {
        for (const folder of ['open', 'closed', 'closed/inner'])
          if (fs.existsSync(inProject(folder)))
            fs.chmodSync(inProject(folder), 0o755);
        fs.chmodSync(gitdir, 0o755);
        if (fs.existsSync(path.join(gitdir, 'refs', 'heads')))
          fs.chmodSync(path.join(gitdir, 'refs', 'heads'), 0o755);
        fs.rmSync(path.join(mockUserData, 'moved'), {
          recursive: true,
          force: true,
        });
      });

      it.each(obstacles)('when %s', async (_obstacle, make, expected) => {
        make();
        const before = everything();

        expect(await pull(true).catch((error: unknown) => error)).toMatchObject(
          expected,
        );
        expect(everything()).toEqual(before);
      });

      it('is not claimed when a folder closes after the first change', async () => {
        const { open } = fs.promises;
        jest.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
          const file = path.relative(dir, String(args[0]));
          if (!/^(\.\.|\.git)/.test(file))
            fs.chmodSync(inProject('open'), 0o555);
          return open(...args);
        });

        expect(await failureOf(() => pull(true))).toMatchObject({
          name: 'ReplaceError',
          code: 'EACCES',
        });
      });

      it('unless nothing is in its way', async () => {
        expect(await pull(true)).not.toHaveProperty('reason');
        expect(fs.readFileSync(inProject('new/added.md'), 'utf8')).toBe(
          'added',
        );
        expect(fs.existsSync(inProject('closed/inner/a.md'))).toBe(false);
      });
    },
  );

  describe('into a project whose Git folders do not allow new files', () => {
    const closed: string[] = [];
    const close = (folder: string) => {
      fs.chmodSync(folder, 0o555);
      closed.push(folder);
    };
    const inGit = (folder: string) => path.join(gitdir, folder);
    /** What the project holds, and the commits that its branches name. */
    const state = () => ({
      files: everything(),
      branches: execFileSync('git', ['-C', dir, 'for-each-ref'], {
        encoding: 'utf8',
      }),
    });

    afterEach(() => {
      for (const folder of closed.splice(0)) fs.chmodSync(folder, 0o755);
    });

    const fetches: [string, () => void, string][] = [
      [
        'the folder of the fetched commits',
        () => close(inGit('objects/pack')),
        'pack',
      ],
      [
        'the folder in which that folder is missing',
        () => {
          // Nothing was fetched yet, so the folder is empty.
          fs.rmdirSync(inGit('objects/pack'));
          close(inGit('objects'));
        },
        'objects',
      ],
      [
        'the folder of the fetched branches',
        () => {
          fs.mkdirSync(inGit('refs/remotes/origin'), { recursive: true });
          close(inGit('refs/remotes/origin'));
        },
        'origin',
      ],
    ];
    describe.each(ways)('while %s fetches', (_name, prepare, remoteFiles) => {
      it.each(fetches)('changes nothing at %s', async (...refusal) => {
        const [, refuse, folder] = refusal;
        await prepare();
        commitRemoteFiles({ 'added.md': 'added', ...remoteFiles });
        refuse();
        const before = state();

        const outcome = await pull(true).catch((error: unknown) => error);

        expect(outcome).toEqual(refusedBy(folder));
        expect(state()).toEqual(before);
      });
    });

    describe.each(ways.slice(1))(
      'while %s stores its files',
      (_name, prepare, remoteFiles) => {
        it.each([
          ['no new object', true],
          ['no new folder for an object', false],
        ])('changes nothing when they take %s', async (_what, isThere) => {
          await prepare();
          commitRemoteFiles({ 'added.md': 'new', ...remoteFiles });
          const incoming = await handler.fetchIncoming(
            project,
            'work',
            '',
            '',
            target,
          );
          if ('status' in incoming) throw new Error('Nothing was fetched');
          // The names of the objects that a merge makes change with the time of
          // the commits, so either every folder for them is there or none is.
          if (!isThere) execFileSync('git', ['-C', dir, 'repack', '-adq']);
          for (let number = 0; number < 256; number++) {
            const folder = inGit(
              `objects/${number.toString(16).padStart(2, '0')}`,
            );
            if (isThere) {
              fs.mkdirSync(folder, { recursive: true });
              close(folder);
            } else expect(fs.existsSync(folder)).toBe(false);
          }
          close(inGit('objects'));
          const before = state();

          const outcome = await handler
            .applyIncoming(project, incoming, 'work', true)
            .catch((error: unknown) => error);

          expect(outcome).toEqual({
            ...refusedBy('objects'),
            ...(isThere && { folder: expect.stringMatching(/^[0-9a-f]{2}$/) }),
          });
          expect(state()).toEqual(before);
        });
      },
    );
  });

  it('changes nothing when a merge with a conflict cannot store a file in Git', async () => {
    await commitOwn(slide, savedText);
    commitRemoteFiles({ [slide]: 'The text of the remote', 'added.md': 'new' });
    const oid = remoteGit('rev-parse', 'HEAD:added.md');
    const name = oid.slice(0, 2);
    const folder = path.join(gitdir, 'objects', name);
    fs.mkdirSync(folder, { recursive: true });
    fs.chmodSync(folder, 0o555);
    const before = everything();

    const outcome = await pull(true)
      .catch((error: unknown) => error)
      .finally(() => fs.chmodSync(folder, 0o755));

    expect(outcome).toEqual(refusedBy(name));
    expect(everything()).toEqual(before);
  });

  describe.each(ways)('with another repository inside in %s', (...way) => {
    const [name, prepare, remoteFiles] = way;
    const point = (commit: string) =>
      remoteGit('update-index', '--add', '--cacheinfo', `160000,${commit},sub`);

    it.each([
      ['a new one', null, 'a'.repeat(40)],
      ['a changed one', 'a'.repeat(40), 'b'.repeat(40)],
      ['a removed one', 'a'.repeat(40), null],
    ])('ends whole for %s', async (_change, first, second) => {
      if (first) {
        point(first);
        remoteGit('commit', '-m', 'Inner');
      }
      await pull();
      await prepare();
      for (const [file, text] of Object.entries(remoteFiles))
        fs.writeFileSync(path.join(remote, file), text);
      remoteGit('add', ...Object.keys(remoteFiles), slide);
      if (second) point(second);
      else remoteGit('rm', '--cached', 'sub');
      remoteGit('commit', '-m', 'Inner again');
      const before = everything();

      const outcome = await pull(true);

      if (name === 'a merge with a conflict')
        expect(outcome).toEqual({ status: 'refused', reason: 'cannotMerge' });
      if ('reason' in outcome) expect(everything()).toEqual(before);
      else expect(outcome).toEqual({ status: 'pulled' });
    });
  });

  describe('that fails while other changes are under way', () => {
    /** Files that the remote has changed and that the disk is slow to replace. */
    const slow = ['late-1.md', 'late-2.md', 'late-3.md'];
    const refused = 'refused.md';
    afterEach(() => jest.useRealTimers());

    const files = [
      ...slow,
      refused,
      ...Array.from({ length: 30 }, (_, at) => `many/${at}.md`),
    ];
    const pause = (time: number) =>
      new Promise((resolve) => setTimeout(resolve, time));
    const ioError = (text: string) =>
      Object.assign(new Error(text), { code: 'EIO' });

    /**
     * Holds one kind of call for some paths of the project until the test lets
     * them go on, and refuses it for another path once all of them have started.
     */
    const holdCalls = (
      name: 'rename' | 'unlink' | 'mkdir',
      held: string[],
      refusedPath: string,
      { failsLater = false } = {},
    ) => {
      const missing = new Set(held.map(inProject));
      const calls: Promise<unknown>[] = [];
      let release = () => undefined as void;
      const released = new Promise<void>((resolve) => (release = resolve));
      let reach = () => undefined as void;
      const reached = new Promise<void>((resolve) => (reach = resolve));
      const hold = async <T>(target: unknown, run: () => Promise<T>) => {
        if (target === inProject(refusedPath)) {
          await reached;
          throw ioError('the first failure');
        }
        if (!held.map(inProject).includes(String(target))) return run();
        missing.delete(String(target));
        if (!missing.size) reach();
        const call = released.then(() => {
          if (failsLater) throw ioError('a later failure');
          return run();
        });
        calls.push(call);
        return call;
      };
      const { rename, unlink, mkdir } = fs.promises;
      const spy = {
        rename: () =>
          jest
            .spyOn(fs.promises, 'rename')
            .mockImplementation((from, to) => hold(to, () => rename(from, to))),
        unlink: () =>
          jest
            .spyOn(fs.promises, 'unlink')
            .mockImplementation((file) => hold(file, () => unlink(file))),
        mkdir: () =>
          jest
            .spyOn(fs.promises, 'mkdir')
            .mockImplementation((made, options) =>
              hold(made, () => mkdir(made, options)),
            ),
      };
      spy[name]();
      return {
        reached,
        release,
        /** Ends when nothing that the pull has asked for can change the disk. */
        landed: async () => {
          await Promise.allSettled(calls);
          await pause(200);
        },
      };
    };

    /** Pulls, and lets the held calls go on when a failure had time to show. */
    const failPull = async (held: ReturnType<typeof holdCalls>) => {
      const pulling = pull(true).catch((error: unknown) => error);
      await held.reached;
      setTimeout(held.release, 300);
      return pulling;
    };
    const firstFailure = {
      code: 'EIO',
      original: { message: 'the first failure' },
    };

    describe('in a merge with a conflict', () => {
      const all = (text: string) =>
        Object.fromEntries(files.map((file) => [file, text]));

      beforeEach(async () => {
        commitRemoteFiles(all('shared'));
        await pull();
        await commitOwn(slide, savedText);
        commitRemoteFiles({ ...all('changed'), [slide]: 'Of the remote' });
      });

      it('changes no file once it has reported the one that was refused', async () => {
        const held = holdCalls('rename', slow, refused);

        expect(await failPull(held)).toMatchObject(firstFailure);
        const reported = everything();
        await held.landed();

        expect(everything()).toEqual(reported);
      });

      it('leaves a file deleted that the author deletes right after', async () => {
        const held = holdCalls('rename', slow, refused);

        await failPull(held);
        await handler.rm(`${project}/${slow[0]}`);
        await held.landed();

        expect(fs.readdirSync(dir)).not.toContain(slow[0]);
      });

      it('leaves only the new name of a file that is renamed right after', async () => {
        const held = holdCalls('rename', slow, refused);

        await failPull(held);
        await handler.rename(`${project}/${slow[0]}`, `${project}/own.md`);
        await held.landed();

        expect(fs.readdirSync(dir)).not.toContain(slow[0]);
        expect(fs.readdirSync(dir)).toContain('own.md');
      });

      // The page refuses saves for as long as this call of the app goes on.
      it('goes on until its last write has ended', async () => {
        const held = holdCalls('rename', slow, refused);
        let isOver = false;
        const pulling = failureOf(() => pull(true)).finally(() => {
          isOver = true;
        });

        await held.reached;
        await pause(300);
        const wasOver = isOver;
        held.release();
        await held.landed();

        expect(await pulling).toMatchObject(firstFailure);
        expect(wasOver).toBe(false);
      });

      it('reports the first failure when a later write fails too', async () => {
        const held = holdCalls('rename', slow, refused, { failsLater: true });

        const failure = await failPull(held);
        await held.landed();

        expect(failure).toMatchObject(firstFailure);
      });

      it('waits a minute at most for a write that never answers', async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const held = holdCalls('rename', slow.slice(0, 1), refused);
        const { setTimeout: startTimer } = globalThis;
        /** Gives the real disk time for all that it does answer. */
        const settle = () => new Promise((resolve) => startTimer(resolve, 300));
        jest.useFakeTimers({
          doNotFake: [
            'Date',
            'hrtime',
            'nextTick',
            'queueMicrotask',
            'setImmediate',
            'clearImmediate',
          ],
        });
        try {
          let isOver = false;
          const pulling = failureOf(() => pull(true)).finally(() => {
            isOver = true;
          });
          await held.reached;
          await settle();
          await jest.advanceTimersByTimeAsync(59_000);
          await settle();
          const wasOver = isOver;
          await jest.advanceTimersByTimeAsync(1_000);
          await settle();

          expect([wasOver, isOver]).toEqual([false, true]);
          expect(await pulling).toMatchObject(firstFailure);
        } finally {
          jest.useRealTimers();
          held.release();
          await held.landed();
        }
      }, 20_000);
    });

    const checkouts = ways.slice(0, 2);
    it.each(checkouts)(
      'removes no file once it has reported a failure in %s',
      async (_name, prepare) => {
        commitRemoteFiles({ 'gone-1.md': 'a', 'gone-2.md': 'b' });
        await pull();
        await prepare();
        commitRemoteFiles({ 'gone-1.md': null, 'gone-2.md': null });
        const held = holdCalls('unlink', ['gone-2.md'], 'gone-1.md');

        expect(await failPull(held)).toMatchObject({
          message: 'the first failure',
        });
        const reported = everything();
        await held.landed();

        expect(everything()).toEqual(reported);
      },
    );

    it.each(checkouts)(
      'makes no folder once it has reported a failure in %s',
      async (_name, prepare) => {
        await prepare();
        commitRemoteFiles({ 'new-1/a.md': 'a', 'new-2/a.md': 'b' });
        const held = holdCalls('mkdir', ['new-2'], 'new-1');

        expect(await failPull(held)).toMatchObject({
          message: 'the first failure',
        });
        const reported = everything();
        await held.landed();

        expect(everything()).toEqual(reported);
      },
    );
  });
});
