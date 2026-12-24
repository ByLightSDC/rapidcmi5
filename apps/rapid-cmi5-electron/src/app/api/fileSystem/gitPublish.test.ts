import { ChildProcess, execFileSync, spawn } from 'child_process';
import fs from 'fs';
import git from 'isomorphic-git';
import type http from 'isomorphic-git/http/web';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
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
const branchTip = () => git.resolveRef({ ...repo, ref: 'refs/heads/main' });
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

const isObject = (file: string) =>
  file.startsWith(path.join(gitdir, 'objects') + path.sep);
/** The index, and any file that is written beside it to take its place. */
const isIndex = (file: string) =>
  path.dirname(file) === gitdir && !/^(HEAD|config)/.test(path.basename(file));

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fs.rmSync(base, { recursive: true, force: true });
  handler = new ElectronFsHandler(false);
  await handler.gitInitRepo(project, 'main');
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
    await handler.completeMerge(project, 'main', author.name, author.email),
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

/** The refusal of a change while another program holds the project's Git data. */
const heldMessage = expect.objectContaining({
  message: expect.stringContaining(
    'Another Git program is working on this project',
  ),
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
    expect(refusal).toEqual(heldMessage);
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
      path.join(gitdir, 'refs', 'heads', 'main.lock'),
      ['update-ref', '--stdin'],
      `start\nupdate refs/heads/main ${before} ${before}\nprepare\n`,
    );
    try {
      refusal = await failureOf(commit);
      after = await branchTip();
    } finally {
      await release();
    }
  });

  it('is refused with the reason', () => {
    expect(refusal).toEqual(heldMessage);
  });

  it('leaves the branch as it was', () => {
    expect(after).toBe(before);
  });
});

it('does not offer a lock left by an interrupted commit as a branch', async () => {
  const lock = path.join(gitdir, 'refs', 'heads', 'main.lock');
  fs.writeFileSync(lock, 'held');
  expect(await handler.getAllGitBranches(project)).toEqual(['main']);
  expect(fs.readFileSync(lock, 'utf8')).toBe('held');
});

it('keeps an existing HEAD lock and leaves HEAD alone', async () => {
  const head = path.join(gitdir, 'HEAD');
  const before = fs.readFileSync(head);
  await git.branch({ ...repo, ref: 'other' });
  fs.writeFileSync(head + '.lock', 'held');
  await expect(handler.gitCheckout(project, 'other')).rejects.toMatchObject({
    reason: 'gitHeld',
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
    'refs/heads/main',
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

describe('pulling on desktop', () => {
  const remote = path.join(mockUserData, 'remote');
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
    const incoming = await handler.fetchIncoming(project, 'main', '', '');
    return 'status' in incoming
      ? incoming
      : handler.applyIncoming(project, incoming, 'main', attemptMerge);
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
      url: 'https://fixture.test/course.git',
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
    await git.init({ ...repo, defaultBranch: 'main' });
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
    await handler.completeMerge(project, 'main', author.name, author.email);

    expect(await git.listFiles({ ...repo, ref: 'main' })).toEqual([
      'added.md',
      slide,
    ]);
    expect(await handler.getStatus(project)).toEqual([
      ['added.md', 1, 1, 1],
      [slide, 1, 1, 1],
    ]);
  });

  describe('that stops at a conflict', () => {
    let own: string;
    let merged: string;
    const finish = () =>
      handler.completeMerge(project, 'main', author.name, author.email);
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

    it('joins the two commits that were merged', async () => {
      await resolve();

      expect(await handler.isInMerge(project)).toBe(true);
      expect(await finish()).toEqual({ status: 'merged' });
      expect(await handler.isInMerge(project)).toBe(false);
      expect(await parentsOfTheBranch()).toEqual([own, merged]);
      expect(await readBlob(await branchTip(), slide)).toBe('Both texts');
    });

    it('still does after a fetch brought a later commit', async () => {
      commitRemote('later.md', 'later');
      await git.fetch({ ...repo, http: { request: serveRemote }, ref: 'main' });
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
    ['no branch', [project, undefined, '', '']],
    ['a password that is no text', [project, 'main', '', {}]],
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
    ['a branch for a commit', { commit: 'main', description: '' }, true],
    [
      'a merge option that is no choice',
      { commit: 'a'.repeat(40), description: '' },
      'yes',
    ],
  ])('refuses to go to a commit with %s', async (_name, incoming, merge) => {
    const args = [project, incoming, 'main', merge];
    await expect(
      Reflect.apply(handler.applyIncoming, handler, args),
    ).rejects.toThrow('The window sent a request that cannot be understood.');
  });

  it('refuses what was saved between the fetch and the change', async () => {
    commitRemote(slide, 'remote');
    const before = await branchTip();
    const incoming = await handler.fetchIncoming(project, 'main', '', '');
    if ('status' in incoming) throw new Error('Nothing was fetched');
    await write(slide, savedText);

    expect(
      await handler.applyIncoming(project, incoming, 'main', false),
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
});
