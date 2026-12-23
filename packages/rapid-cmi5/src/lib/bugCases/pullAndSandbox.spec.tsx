import { useContext } from 'react';
import { act, render, screen } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer } from '@rapid-cmi5/ui';
import * as isomorphicGit from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import { createFsFromVolume, Volume } from 'memfs';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Provider } from 'react-redux';

import {
  getFailedMergePath,
  getGitDirectory,
} from '../services/git/gitMetadata';
import { getRepoPath, GitOperations } from '../services/git/gitOperations';
import RC5GitEditor from '../design-tools/rapidcmi5_mdx/editors/RC5GitEditor';
import { sandBoxName } from '../services/course/messages';
import { BrowserStore } from '../services/storage/browserStore';
import { GitFS } from '../services/storage/fileSystem';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { projectsOn } from '../services/storage/test/browserProjects';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import courseBuilder from '../state/store/courseBuilderReducer';
import repoManager, { fsType } from '../state/store/repoManagerReducer';

jest.mock('../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

// The author works in the real session on a folder in memory. The remote is a
// real Git repository behind the editor's own network calls.

const project = { repoName: 'course', fileSystemType: fsType.localFileSystem };
const dir = getRepoPath(project);
const gitdir = getGitDirectory(dir);
const author = { name: 'Author', email: 'author@example.com' };
const remoteUrl = 'https://fixture.test/course.git';
const slide = 'slide.md';
const ownText = 'The text of the author';

let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let operations: GitOperations;
let git: React.ContextType<typeof GitContext>;
let remote: string;
/** Called with each request the editor sends to the remote. */
let onRequest: (method: string) => void;
/** What the remote answers with instead of its content. */
let httpStatus: number;

const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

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

/** Runs what an author does and gives its error, or null when it succeeds. */
const failureOf = async (work: () => Promise<unknown>) => {
  let failure: unknown = null;
  await run(() =>
    work().catch((error: unknown) => {
      failure = error;
    }),
  );
  return failure;
};

const remoteGit = (...args: string[]) =>
  execFileSync('git', ['-C', remote, ...args], {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();

const commitRemote = (file: string, text: string) => {
  mkdirSync(dirname(join(remote, file)), { recursive: true });
  writeFileSync(join(remote, file), text);
  remoteGit('add', '--force', '.');
  remoteGit('commit', '-m', 'Remote change');
  return remoteGit('rev-parse', 'HEAD');
};

/** Answers the editor's network calls from the remote, as a Git server does. */
const serveRemote = async (
  input: RequestInfo | URL,
  { method = 'GET', body }: RequestInit = {},
) => {
  onRequest(method);
  const url = new URL(String(input));
  const service =
    url.searchParams.get('service') ?? url.pathname.split('/').pop() ?? '';
  const isListing = method === 'GET';
  const output = execFileSync(
    'git',
    [
      service.replace('git-', ''),
      '--stateless-rpc',
      ...(isListing ? ['--advertise-refs'] : []),
      remote,
    ],
    { input: body instanceof Uint8Array ? body : '' },
  );
  const line = `# service=${service}\n`;
  const prefix = isListing
    ? `${(line.length + 4).toString(16).padStart(4, '0')}${line}0000`
    : '';
  const type = `application/x-${service}-${isListing ? 'advertisement' : 'result'}`;
  return {
    url: String(url),
    status: httpStatus,
    statusText: 'Answer',
    headers: new Map([['content-type', type]]),
    arrayBuffer: async () =>
      Uint8Array.from(Buffer.concat([Buffer.from(prefix), output])).buffer,
  };
};

const repo = () => ({ fs: fs.getFs(), dir, gitdir });
const branchTip = () =>
  isomorphicGit.resolveRef({ ...repo(), ref: 'refs/heads/main' });
const readProjectFile = (file: string) =>
  volume.readFileSync(`${dir}/${file}`, 'utf8');
const readIndex = () =>
  Buffer.from(volume.readFileSync(`${gitdir}/index`)).toString('hex');
const commitOwn = async (file: string, text: string) => {
  await fs.createFile(project, file, text);
  await operations.gitStageFile(project, file);
  await operations.gitCommit(project, 'Own', author.email, author.name);
};
const pull = (allowConflicts = false) =>
  failureOf(() =>
    git.handlePull({ repoUsername: '', repoPassword: '', allowConflicts }),
  );

const openEditor = () => {
  const store = configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  render(
    <Provider store={store}>
      <GitContextProvider>
        <>
          <Probe />
          <RC5GitEditor />
        </>
      </GitContextProvider>
    </Provider>,
  );
};

const openProject = async () => {
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(project.repoName);
  openEditor();
  await run(() => git.openLocalRepo());
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  onRequest = () => undefined;
  httpStatus = 200;
  Object.defineProperty(globalThis, 'fetch', {
    value: serveRemote,
    configurable: true,
    writable: true,
  });
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  operations = new GitOperations(fs);
  remote = mkdtempSync(join(tmpdir(), 'rc5-remote-'));
  remoteGit('init', '-b', 'main');
  remoteGit('config', 'user.name', author.name);
  remoteGit('config', 'user.email', author.email);
  commitRemote(slide, 'The first text');
});

afterEach(() => {
  jest.restoreAllMocks();
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else Reflect.deleteProperty(globalThis, 'fetch');
  rmSync(remote, { recursive: true, force: true });
});

/** A case of the pull rules that both hosts follow. */
interface PullCase {
  name: string;
  /** What the remote has gained, and what the author has committed, changed or staged. */
  remote: Record<string, string>;
  committed: Record<string, string>;
  changed: Record<string, string>;
  staged: Record<string, string>;
  attemptMerge: boolean;
  httpStatus: number;
  /** What the pull returns, and what it leaves behind. */
  outcome: Record<string, unknown>;
  branch: 'remote' | 'same' | 'merged';
  files: Record<string, string>;
  /** Why a host does not leave that behind yet. */
  effectsFail: { browser?: string; desktop?: string };
}

const pullCases: PullCase[] = JSON.parse(
  readFileSync(
    join(
      __dirname,
      '../../../../../libs/storage-contract/src/lib/pull-cases.json',
    ),
    'utf8',
  ),
);

/** Where an untracked file of the author stands in the way of an incoming one. */
const inTheWay = [
  ['at the path of an incoming file', 'notes.md', 'notes.md'],
  ['where an incoming folder goes', 'notes', 'notes/remote.md'],
  ['in a folder where an incoming file goes', 'notes/own.md', 'notes'],
] as const;

describe('pulling into a cloned project', () => {
  beforeEach(async () => {
    await operations.cloneRepo(
      project.repoName,
      project.fileSystemType,
      remoteUrl,
      'main',
      '',
      '',
      false,
    );
    await operations.setGitConfig(project, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: '',
    });
  });

  it('moves a clean branch that is only behind to the remote commit', async () => {
    const tip = commitRemote('remote.md', 'remote');
    await openProject();

    expect(await pull()).toBeNull();

    expect(await branchTip()).toBe(tip);
    expect(readProjectFile('remote.md')).toBe('remote');
  });

  describe('with a staged change', () => {
    let before: string;
    let refusal: unknown;

    beforeEach(async () => {
      commitRemote('remote.md', 'remote');
      await fs.createFile(project, slide, ownText);
      await operations.gitStageFile(project, slide);
      before = await branchTip();
      await openProject();
      expect(git.canCommit).toBe(true);
      refusal = await pull();
    });

    it('keeps the text of the author', () => {
      expect(readProjectFile(slide)).toBe(ownText);
    });

    // The pull commits what the author had only staged.
    it.failing('commits nothing', async () => {
      expect(await branchTip()).toBe(before);
    });

    // The author is not asked to commit or put away the staged change first.
    it.failing('is refused', () => {
      expect(refusal).toBeInstanceOf(Error);
    });
  });

  describe('with an unstaged change of a file the remote changed', () => {
    let before: string;

    beforeEach(async () => {
      commitRemote(slide, 'The text of the remote');
      await fs.createFile(project, slide, ownText);
      before = await branchTip();
      await openProject();
      expect(await pull()).toBeInstanceOf(Error);
    });

    it('keeps the text of the author', () => {
      expect(readProjectFile(slide)).toBe(ownText);
    });

    // The refused pull has already moved the branch, so the next commit takes
    // back what the remote changed.
    it.failing('leaves the branch as it was', async () => {
      expect(await branchTip()).toBe(before);
    });
  });

  describe('with a tracked file that the remote did not change', () => {
    beforeEach(() => {
      commitRemote('remote.md', 'remote');
    });

    // The pull goes ahead although the author has a change that no commit holds.
    it.failing('is refused after an edit', async () => {
      await fs.createFile(project, slide, ownText);
      await openProject();

      expect(await pull()).toBeInstanceOf(Error);
    });

    // The pull goes ahead although the author has deleted a file.
    it.failing('is refused after a deletion', async () => {
      await fs.deleteFile(project, slide);
      await openProject();

      expect(await pull()).toBeInstanceOf(Error);
    });
  });

  it('goes ahead beside an untracked file and leaves it as it was', async () => {
    const tip = commitRemote('remote.md', 'remote');
    await fs.createFile(project, 'notes.md', ownText);
    await openProject();

    expect(await pull()).toBeNull();

    expect(await branchTip()).toBe(tip);
    expect(readProjectFile('notes.md')).toBe(ownText);
    expect(git.modifiedFiles).toEqual([
      { name: 'notes.md', status: 'untracked' },
    ]);
  });

  describe.each(inTheWay)(
    'with an untracked file %s',
    (_place, own, theirs) => {
      let before: string;
      let index: string;
      let refusal: unknown;

      beforeEach(async () => {
        commitRemote(theirs, 'remote');
        await fs.createFile(project, own, ownText);
        before = await branchTip();
        index = readIndex();
        await openProject();
        refusal = await pull();
      });

      it('keeps the file and the index as they were', () => {
        expect(refusal).toBeInstanceOf(Error);
        expect(readProjectFile(own)).toBe(ownText);
        expect(readIndex()).toBe(index);
      });

      // The refused pull has already moved the branch, so the next commit takes
      // the files of the remote out again.
      it.failing('leaves the branch as it was', async () => {
        expect(await branchTip()).toBe(before);
      });

      // The author is not told what to do with the file.
      it.failing('names the file and says to move or commit it', () => {
        expect(refusal).toMatchObject({
          message: expect.stringContaining(own),
        });
        expect(refusal).toMatchObject({
          message: expect.stringMatching(/move or commit/i),
        });
      });
    },
  );

  describe('with an ignored file at the path of an incoming file', () => {
    let before: string;

    beforeEach(async () => {
      commitRemote('.gitignore', 'build.log');
      await operations.gitPull(project, 'main', '', '', false);
      commitRemote('build.log', 'remote');
      await fs.createFile(project, 'build.log', ownText);
      before = await branchTip();
      await openProject();
      // The status Git reads leaves the file out, so it cannot warn of it.
      expect(await operations.gitRepoStatus(project)).toEqual([]);
      expect(await pull()).toBeInstanceOf(Error);
    });

    it('keeps the file as it was', () => {
      expect(readProjectFile('build.log')).toBe(ownText);
    });

    // The refused pull has already moved the branch.
    it.failing('leaves the branch as it was', async () => {
      expect(await branchTip()).toBe(before);
    });
  });

  describe('with commits on both sides', () => {
    let before: string;
    let refusal: unknown;

    beforeEach(async () => {
      commitRemote('remote.md', 'remote');
      await commitOwn(slide, ownText);
      before = await branchTip();
      await openProject();
      refusal = await pull();
    });

    // The two histories are merged without a question.
    it.failing('is refused', () => {
      expect(refusal).toBeInstanceOf(Error);
    });

    // The author is not told how to bring the two sides together.
    it.failing('names the option that merges', () => {
      expect(refusal).toMatchObject({
        message: expect.stringContaining('Attempt Merge with Conflicts'),
      });
    });

    // The branch gets a merge commit that the author did not ask for.
    it.failing('leaves the branch as it was', async () => {
      expect(await branchTip()).toBe(before);
    });
  });

  describe('with commits on both sides and the merge option on', () => {
    it('merges changes that do not conflict', async () => {
      commitRemote('remote.md', 'remote');
      await commitOwn(slide, ownText);
      await openProject();

      expect(await pull(true)).toBeNull();

      expect(readProjectFile(slide)).toBe(ownText);
      expect(readProjectFile('remote.md')).toBe('remote');
      expect(git.isInMerge).toBe(false);
    });

    it('shows a real conflict and offers to finish the merge', async () => {
      commitRemote(slide, 'The text of the remote');
      await commitOwn(slide, ownText);
      const before = await branchTip();
      await openProject();

      expect(await pull(true)).toMatchObject({
        message: expect.stringContaining('merge conflicts will be displayed'),
      });

      expect(await branchTip()).toBe(before);
      expect(readProjectFile(slide)).toContain('<<<<<<<');
      expect(git.isInMerge).toBe(true);
    });

    // The pull commits the half finished merge as a plain change.
    it.failing('is refused while a merge waits to be finished', async () => {
      commitRemote(slide, 'The text of the remote');
      await commitOwn(slide, ownText);
      const before = await branchTip();
      await openProject();
      await pull(true);
      await fs.createFile(project, slide, 'Both texts');
      await run(() => git.handleStageFile(slide));
      commitRemote('later.md', 'later');

      expect(await pull(true)).toBeInstanceOf(Error);
      expect(await branchTip()).toBe(before);
    });
  });

  describe('when the merge of a conflict cannot read a Git object', () => {
    let before: string;
    let refusal: unknown;

    beforeEach(async () => {
      commitRemote(slide, 'The text of the remote');
      await commitOwn(slide, ownText);
      before = await branchTip();
      await openProject();

      // The first request looks for the conflict, and the second one starts
      // the merge. Only the merge's first read is refused, so that the status
      // can be read after it.
      let listings = 0;
      let isRefused = false;
      const { readFile } = fs.fs.promises;
      const read = jest
        .spyOn(fs.fs.promises, 'readFile')
        .mockImplementation(async (...args: unknown[]) => {
          const isObject = String(args[0]).includes('/objects/');
          if (listings > 1 && !isRefused && isObject) {
            isRefused = true;
            throw Object.assign(new Error('EIO: i/o error, read'), {
              code: 'EIO',
            });
          }
          return Reflect.apply(readFile, fs.fs.promises, args);
        });
      onRequest = (method) => {
        if (method === 'GET') listings++;
      };
      refusal = await pull(true);
      expect(isRefused).toBe(true);
      read.mockRestore();
      await run(() => git.handleReadStatus());
    });

    it('leaves the branch as it was', async () => {
      expect(refusal).toBeInstanceOf(Error);
      expect(await branchTip()).toBe(before);
    });

    // Merge Changes would then make a merge commit without the remote's work.
    it.failing('does not offer to finish a merge', () => {
      expect(git.isInMerge).toBe(false);
    });

    // The author is sent to look for conflicts that are not there.
    it.failing('does not promise conflicts to fix', () => {
      expect(refusal).not.toMatchObject({
        message: expect.stringContaining('merge conflicts will be displayed'),
      });
    });
  });
});

describe('pulling a remote that shares no commit with the project', () => {
  let before: string;
  let refusal: unknown;

  beforeEach(async () => {
    await operations.initGitRepo(project);
    await operations.setGitConfig(project, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: remoteUrl,
    });
    await commitOwn('own.md', ownText);
    before = await branchTip();
    await openProject();
    refusal = await pull(true);
  });

  it('leaves the branch as it was', async () => {
    expect(refusal).toBeInstanceOf(Error);
    expect(await branchTip()).toBe(before);
  });

  // Merge Changes would then make a merge commit without the remote's files.
  it.failing('does not offer to finish a merge', () => {
    expect(git.isInMerge).toBe(false);
  });

  // The author is sent to look for conflicts that are not there.
  it.failing('does not promise conflicts to fix', () => {
    expect(refusal).not.toMatchObject({
      message: expect.stringContaining('merge conflicts will be displayed'),
    });
  });
});

describe('pulling in the browser', () => {
  beforeEach(() =>
    operations.cloneRepo(
      project.repoName,
      project.fileSystemType,
      remoteUrl,
      'main',
      '',
      '',
      false,
    ),
  );

  describe.each(pullCases)('with $name', (rules) => {
    let before: string;
    let remoteTip: string;
    let outcome: unknown;

    beforeEach(async () => {
      await operations.setGitConfig(project, {
        authorName: author.name,
        authorEmail: author.email,
        remoteRepoUrl: '',
      });
      remoteTip = remoteGit('rev-parse', 'HEAD');
      for (const [file, text] of Object.entries(rules.remote))
        remoteTip = commitRemote(file, text);
      for (const [file, text] of Object.entries(rules.committed))
        await commitOwn(file, text);
      for (const [file, text] of Object.entries(rules.changed))
        await fs.createFile(project, file, text);
      for (const [file, text] of Object.entries(rules.staged)) {
        await fs.createFile(project, file, text);
        await operations.gitStageFile(project, file);
      }
      before = await branchTip();
      httpStatus = rules.httpStatus;
      outcome = await operations
        .gitPull(project, 'main', '', '', rules.attemptMerge)
        .catch((error: unknown) => error);
    });

    // The pull gives an error to search in, or nothing at all.
    it.failing('returns what happened as data', () => {
      expect(outcome).toEqual(rules.outcome);
    });

    const leaves = rules.effectsFail.browser ? it.failing : it;
    leaves('leaves the branch and the files as the rules say', async () => {
      const tip = await branchTip();
      const { commit } = await isomorphicGit.readCommit({
        ...repo(),
        oid: tip,
      });
      if (rules.branch === 'merged')
        expect(commit.parent).toEqual([before, remoteTip]);
      else expect(tip).toBe(rules.branch === 'same' ? before : remoteTip);
      for (const [file, text] of Object.entries(rules.files))
        expect(readProjectFile(file)).toContain(text);
    });
  });
});

// Desktop still tries and finishes a merge in the window, with the same code
// as the browser and the folder that Git itself uses.
describe.each([
  { host: 'the browser', isElectron: false },
  { host: 'the desktop window', isElectron: true },
])('finishing a merge in $host', ({ isElectron }) => {
  const at = { dir, gitdir: getGitDirectory(dir, isElectron) };
  const window: { fsApi?: Partial<Window['fsApi']> } = globalThis.window;
  const { fsApi } = window;
  let own: string;
  let merged: string;

  const commitHere = async (file: string, text: string) => {
    volume.writeFileSync(`${dir}/${file}`, text);
    await isomorphicGit.add({ fs: fs.fs, ...at, filepath: file });
    return isomorphicGit.commit({ fs: fs.fs, ...at, message: 'Own', author });
  };
  /** Brings the remote's commits in as another Git program would. */
  const fetchElsewhere = () =>
    isomorphicGit.fetch({ fs: fs.fs, ...at, http, ref: 'main' });

  beforeEach(async () => {
    fs.isElectron = isElectron;
    window.fsApi = {
      getStatus: () => isomorphicGit.statusMatrix({ fs: fs.fs, ...at }),
    };
    volume.mkdirSync(dir, { recursive: true });
    await isomorphicGit.clone({ fs: fs.fs, ...at, http, url: remoteUrl });
    await isomorphicGit.setConfig({
      fs: fs.fs,
      ...at,
      path: 'user.name',
      value: author.name,
    });
    await isomorphicGit.setConfig({
      fs: fs.fs,
      ...at,
      path: 'user.email',
      value: author.email,
    });
    own = await commitHere(slide, ownText);
    merged = commitRemote(slide, 'The text of the remote');
    await operations
      .gitAttemptConflictedMerge(project, 'main', '', '')
      .catch(() => undefined);
    expect(readProjectFile(slide)).toContain('<<<<<<<');
    volume.writeFileSync(`${dir}/${slide}`, 'Both texts');
    await isomorphicGit.add({ fs: fs.fs, ...at, filepath: slide });
  });

  afterEach(() => {
    window.fsApi = fsApi;
  });

  const parentsOfTheMerge = async () => {
    await operations.completeMerge(project, author.name, author.email, 'main');
    const [{ commit }] = await isomorphicGit.log({
      fs: fs.fs,
      ...at,
      depth: 1,
    });
    return commit.parent;
  };

  it('joins the two commits that were merged', async () => {
    expect(await parentsOfTheMerge()).toEqual([own, merged]);
  });

  // The merge commit claims a commit nobody merged, so the next push takes
  // that work out of the remote.
  it.failing('still does after a fetch brought a later commit', async () => {
    commitRemote('later.md', 'later');
    await fetchElsewhere();

    expect(await parentsOfTheMerge()).toEqual([own, merged]);
  });
});

describe('opening a project in which an older version left a failed merge', () => {
  const openWithMarker = async (message: string) => {
    await operations.initGitRepo(project);
    await commitOwn(slide, ownText);
    await fs.createFile(project, getFailedMergePath(), message);
    await openProject();
  };

  describe('without a conflict', () => {
    beforeEach(() =>
      openWithMarker('Merges with conflicts are not supported yet.'),
    );

    // Merge Changes would then make a merge commit without the remote's files.
    it.failing('does not offer to finish a merge', () => {
      expect(git.isInMerge).toBe(false);
    });
  });
});

// A merge of an older version stopped at conflicts. Nothing says which commit
// was merged, so it is an ordinary change to commit before the next pull.
describe('opening a merge that an older version left at conflicts', () => {
  const closing = 'closing.md';
  const marker = getFailedMergePath();
  const firstAttempt = [ownText, 'The text of the remote', 'Written to join'];
  let before: string;
  let remoteTip: string;

  const parentsOf = async (oid: string) =>
    (await isomorphicGit.readCommit({ ...repo(), oid })).commit.parent;
  const conflicts = () =>
    git.modifiedFiles
      .filter(({ hasMergeConflict }) => hasMergeConflict)
      .map(({ name }) => name);
  const resolve = async (file: string, lines: string[]) => {
    await fs.createFile(project, file, `${lines.join('\n')}\n`);
    await run(() => git.handleStageFile(file));
  };
  const resolveBoth = async () => {
    await resolve(slide, firstAttempt);
    await resolve(closing, firstAttempt);
  };
  const commitChanges = () =>
    failureOf(() =>
      git.handleCommit({
        authorName: author.name,
        authorEmail: author.email,
        commitMessage: 'My files',
      }),
    );
  /** Commits the files, and pulls and merges the remote again. */
  const commitPullAndMerge = async () => {
    await resolveBoth();
    expect(await commitChanges()).toBeNull();
    const committed = await branchTip();
    expect(await parentsOf(committed)).toEqual([before]);

    expect(await pull(true)).toBeInstanceOf(Error);
    for (const file of [slide, closing])
      for (const line of firstAttempt)
        expect(readProjectFile(file)).toContain(line);

    await resolveBoth();
    expect(await failureOf(() => git.handleResolveMerge())).toBeNull();
    const oid = await branchTip();
    expect(await parentsOf(oid)).toEqual([committed, remoteTip]);
    for (const filepath of [slide, closing]) {
      const { blob } = await isomorphicGit.readBlob({
        ...repo(),
        oid,
        filepath,
      });
      expect(new TextDecoder().decode(blob).trim().split('\n')).toEqual(
        firstAttempt,
      );
    }
  };

  beforeEach(async () => {
    commitRemote(closing, 'The first text');
    await operations.cloneRepo(
      project.repoName,
      project.fileSystemType,
      remoteUrl,
      'main',
      '',
      '',
      false,
    );
    await operations.setGitConfig(project, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: '',
    });
    await commitOwn(slide, `${ownText}\n`);
    await commitOwn(closing, `${ownText}\n`);
    before = await branchTip();
    commitRemote(slide, 'The text of the remote\n');
    remoteTip = commitRemote(closing, 'The text of the remote\n');
    await operations
      .gitPull(project, 'main', '', '', true)
      .catch(() => undefined);
    // An older version left only this file, with the message of the merge.
    volume.rmSync(`${gitdir}/MERGE_HEAD`, { force: true });
    await fs.createFile(
      project,
      marker,
      'Automatic merge failed with one or more merge conflicts in the following files: closing.md, slide.md. Fix conflicts then commit the result.',
    );
    await openProject();
  });

  it('still points to the files with conflicts', () => {
    expect(conflicts()).toEqual([closing, slide]);
  });

  // The author is only offered to finish the merge.
  it.failing('offers Commit Changes and says what to do', () => {
    expect(screen.queryByText('Merge Changes')).toBeNull();
    expect(screen.queryByText('Commit Changes')).not.toBeNull();
    expect(
      screen.queryByText(
        /older version.*commit your files.*pull again.*Attempt Merge with Conflicts/i,
      ),
    ).not.toBeNull();
  });

  // Merge Changes joins whatever the remote branch holds by now.
  it.failing(
    'refuses Merge Changes and leaves the branch as it was',
    async () => {
      await resolveBoth();

      expect(await failureOf(() => git.handleResolveMerge())).toMatchObject({
        message: expect.stringMatching(/older version/i),
      });
      expect(await branchTip()).toBe(before);
    },
  );

  it('keeps the old marker and the hint when the commit is refused', async () => {
    await resolve(slide, firstAttempt);

    expect(await commitChanges()).toBeInstanceOf(Error);

    expect(await branchTip()).toBe(before);
    expect(volume.existsSync(`${dir}/${marker}`)).toBe(true);
    expect(conflicts()).toEqual([closing]);
  });

  // The project would go on asking to finish a merge that is committed.
  it.failing('drops the old marker once the files are committed', async () => {
    await resolveBoth();

    expect(await commitChanges()).toBeNull();

    expect(volume.existsSync(`${dir}/${marker}`)).toBe(false);
  });

  it('keeps every line of the first attempt through a second merge', async () => {
    await commitPullAndMerge();
  });

  // The first step already makes the merge commit that should be refused.
  it.failing(
    'leads from the refusal to a merge that joins both sides',
    async () => {
      await resolveBoth();
      expect(await failureOf(() => git.handleResolveMerge())).toBeInstanceOf(
        Error,
      );

      await commitPullAndMerge();
    },
  );
});

describe('a new sandbox', () => {
  const sandbox = { repoName: sandBoxName, fileSystemType: fsType.inBrowser };
  const sandboxDir = getRepoPath(sandbox);

  beforeEach(async () => {
    // This stands in for the browser storage, so opening it mounts nothing.
    jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => fs.fs));
    openEditor();
    await run(() => git.openSandbox());
  });

  it('holds its course on the branch main', async () => {
    expect(volume.existsSync(`${sandboxDir}/sandbox/RC5.yaml`)).toBe(true);
    expect(await operations.getCurrentGitBranch(sandbox)).toBe('main');
  });

  // The sandbox starts with a commit that the author did not ask for.
  it.failing('has no commit', async () => {
    expect(await operations.gitCommits(sandbox)).toEqual([]);
  });

  // The author's first commit leaves out the files the sandbox came with.
  it.failing('shows its files as waiting for the first commit', () => {
    expect(git.modifiedFiles).toContainEqual({
      name: 'sandbox/RC5.yaml',
      status: 'added',
    });
  });
});
