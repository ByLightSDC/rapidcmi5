import { useContext } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { ThemeProvider } from '@mui/material';
import { commonAppReducer, lightTheme } from '@rapid-cmi5/ui';
import { NotificationsProvider } from '@toolpad/core';
import * as isomorphicGit from 'isomorphic-git';
import http from 'isomorphic-git/http/web';
import { createFsFromVolume, Volume } from 'memfs';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Provider } from 'react-redux';

import {
  getFailedMergePath,
  getGitDirectory,
} from '../services/git/gitMetadata';
import { pullFailure } from '../services/git/pullMessages';
import { getRepoPath, GitOperations } from '../services/git/gitOperations';
import RC5GitEditor from '../design-tools/rapidcmi5_mdx/editors/RC5GitEditor';
import { NavViewMenu } from '../design-tools/rapidcmi5_mdx/menu/NavViewMenu';
import {
  pullRunningMessage,
  sandBoxName,
  saveRunningMessage,
} from '../services/course/messages';
import { createNewCourseFS } from '../services/course/useCourseOperationsUtils';
import { BrowserStore } from '../services/storage/browserStore';
import { GitFS } from '../services/storage/fileSystem';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { projectsOn } from '../services/storage/test/browserProjects';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { ElectronEventsBridge } from '../app/ElectronEventBridge';
import PullForm from '../design-tools/course-builder/modals/git/PullForm';
import { RC5ContextProvider } from '../state/course/RC5Context';
import { gitPullModalId } from '../state/dialogs/constants';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import courseBuilder, {
  changeViewMode,
  saveSlideContent,
} from '../state/store/courseBuilderReducer';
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

/**
 * A folder in memory whose links give the place that they were made with, as a
 * disk does. The library gives the full path that it worked out from the
 * folder in which the tests run.
 */
class LinkVolume extends Volume {
  private readonly places = new Map<string, string>();

  override symlink(...args: unknown[]) {
    const [place, link] = args;
    const done = args.at(-1) as (error?: Error | null) => void;
    args[args.length - 1] = (error?: Error | null) => {
      if (!error) this.places.set(String(link), String(place));
      done(error);
    };
    return Reflect.apply(super.symlink, this, args);
  }

  override readlink(...args: unknown[]) {
    const place = this.places.get(String(args[0]));
    const done = args.at(-1) as (error: unknown, found?: unknown) => void;
    args[args.length - 1] = (error: unknown, found?: unknown) =>
      done(error, error ? found : (place ?? found));
    return Reflect.apply(super.readlink, this, args);
  }
}

let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let operations: GitOperations;
let git: React.ContextType<typeof GitContext>;
let store: ReturnType<typeof openEditor>;
let remote: string;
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

/** Refuses to remove a file until it is lifted. */
const refuseRemoval = (file: string) => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const files = (fs.fs as ReturnType<typeof createFsFromVolume>).promises;
  const { unlink } = files;
  const spy = jest.spyOn(files, 'unlink').mockImplementation(async (target) => {
    if (target !== file) return unlink(target);
    throw Object.assign(new Error('EACCES: permission denied'), {
      code: 'EACCES',
    });
  });
  return () => spy.mockRestore();
};

const remoteGit = (...args: string[]) =>
  execFileSync('git', ['-C', remote, ...args], {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();

const commitRemote = (file: string, text: string | null) => {
  const target = join(remote, file);
  mkdirSync(dirname(target), { recursive: true });
  if (text === null) rmSync(target);
  else writeFileSync(target, text);
  remoteGit('add', '--force', '.');
  remoteGit('commit', '-m', 'Remote change');
  return remoteGit('rev-parse', 'HEAD');
};

/** Answers the editor's network calls from the remote, as a Git server does. */
const serveRemote = async (
  input: RequestInfo | URL,
  { method = 'GET', body }: RequestInit = {},
) => {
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
  isomorphicGit.resolveRef({ ...repo(), ref: 'refs/heads/work' });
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

const openEditor = (rail?: React.ReactNode) => {
  const store = configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  render(
    <Provider store={store}>
      <NotificationsProvider>
        <GitContextProvider>
          <>
            <Probe />
            <RC5GitEditor />
            {rail}
          </>
        </GitContextProvider>
      </NotificationsProvider>
    </Provider>,
  );
  return store;
};

const openProject = async (rail?: React.ReactNode) => {
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(project);
  store = openEditor(rail);
  await run(() => git.openLocalRepo());
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  httpStatus = 200;
  Object.defineProperty(globalThis, 'fetch', {
    value: serveRemote,
    configurable: true,
    writable: true,
  });
  volume = new LinkVolume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  operations = new GitOperations(fs);
  remote = mkdtempSync(join(tmpdir(), 'rc5-remote-'));
  remoteGit('init', '-b', 'work');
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
      'work',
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

  describe('into a project with a link', () => {
    const linkRemote = (place: string) => {
      rmSync(join(remote, 'link.md'), { force: true });
      symlinkSync(place, join(remote, 'link.md'));
    };

    const linkedFile = () =>
      fs.getFs().promises.readlink(`${dir}/link.md`, { encoding: 'utf8' });

    beforeEach(async () => {
      linkRemote('other.md');
      commitRemote('other.md', 'The other text');
      await openProject();
      expect(await pull()).toBeNull();
      await commitOwn(slide, ownText);
    });

    it('opens a merge with a conflict and leaves the link and its file', async () => {
      const tip = commitRemote(slide, 'The text of the remote');

      await pull(true);

      expect(await linkedFile()).toBe('other.md');
      expect(readProjectFile('other.md')).toBe('The other text');
      expect(readProjectFile(slide)).toContain(ownText);
      expect(volume.readFileSync(`${gitdir}/MERGE_HEAD`, 'utf8')).toBe(
        `${tip}\n`,
      );
    });

    it('changes nothing when a merge with a conflict changes the link', async () => {
      linkRemote(slide);
      commitRemote(slide, 'The text of the remote');
      const before = [await branchTip(), readIndex()];

      expect(await pull(true)).toMatchObject({
        message: expect.stringContaining('Nothing was pulled'),
      });

      expect(await linkedFile()).toBe('other.md');
      expect(readProjectFile(slide)).toBe(ownText);
      expect([await branchTip(), readIndex()]).toEqual(before);
      expect(volume.existsSync(`${gitdir}/MERGE_HEAD`)).toBe(false);
    });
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

    it('commits nothing', async () => {
      expect(await branchTip()).toBe(before);
    });

    it('is refused with the name of the file', () => {
      expect(refusal).toMatchObject({
        message: expect.stringContaining(slide),
      });
    });
  });

  // The desktop assistant can ask for a save while the pull dialog is open.
  describe('while the course is saved', () => {
    const incomingText = 'The text of the remote';
    let courseSlide: string;

    const saveCourse = () =>
      git.syncCurrentCourseWithGit(store.getState().courseBuilder.courseData);
    /** Runs other work just before each write of a text to the slide. */
    const beforeWriting = (text: string, work: () => Promise<unknown>) => {
      const { promises } = fs.fs;
      const { writeFile } = promises;
      jest
        .spyOn(promises, 'writeFile')
        .mockImplementation(async (...args: Parameters<typeof writeFile>) => {
          const [file, data] = args;
          // The bytes can come from another realm, so their class differs.
          const isText =
            String(file) === `${dir}/${courseSlide}` &&
            new TextDecoder().decode(Buffer.from(data as Uint8Array)) === text;
          if (isText) await work();
          return Reflect.apply(writeFile, promises, args);
        });
    };

    beforeEach(async () => {
      const course: CourseData = {
        courseTitle: 'Course',
        courseId: 'https://example.com/course',
        blocks: [
          {
            blockName: 'course',
            aus: [
              {
                auName: 'Lesson',
                dirPath: '',
                slides: [
                  { slideTitle: 'Slide', filepath: '', content: 'First' },
                ],
              },
            ],
          },
        ],
      };
      await createNewCourseFS({ course, r: project, fsInstance: fs });
      courseSlide = course.blocks[0].aus[0].slides[0].filepath;
      for (const file of [courseSlide, 'course/RC5.yaml']) {
        commitRemote(file, `${readProjectFile(file)}`);
        await fs.deleteFile(project, file);
      }
      await openProject();
      expect(await pull()).toBeNull();
      await run(() => store.dispatch(changeViewMode(ViewModeEnum.Designer)));
      await run(() => git.handleLoadCourse('course'));
      await run(() =>
        store.dispatch(saveSlideContent({ position: 0, content: ownText })),
      );
    });

    /** Gives a save as the desktop assistant asks for it, with its answer. */
    const openAssistant = () => {
      const send = jest.fn();
      const on = jest.fn();
      window.electronEvents = { send, on };
      render(
        <Provider store={store}>
          <GitContext.Provider value={git}>
            <RC5ContextProvider>
              <ElectronEventsBridge />
            </RC5ContextProvider>
          </GitContext.Provider>
        </Provider>,
      );
      return async () => {
        const saves = on.mock.calls.filter(
          ([name]) => name === 'course:saveCourse',
        );
        await saves[saves.length - 1][1]({ requestId: 'id' });
        return send.mock.calls;
      };
    };
    const originalEvents = window.electronEvents;
    afterEach(() => (window.electronEvents = originalEvents));

    it('refuses the save of the assistant, and keeps the course as unsaved', async () => {
      const tip = commitRemote(courseSlide, incomingText);
      const unsaved = store.getState().courseBuilder;
      const saveAsAssistant = openAssistant();
      let answer: unknown = 'not started';
      beforeWriting(incomingText, async () => {
        answer = await saveAsAssistant();
      });

      expect(await pull()).toBeNull();

      expect(answer).toEqual([
        [
          'course:saveCourse:done',
          { requestId: 'id', ok: false, error: pullRunningMessage },
        ],
      ]);
      expect(await branchTip()).toBe(tip);
      expect(readProjectFile(courseSlide)).toBe(incomingText);
      const { courseData, courseOperations } = store.getState().courseBuilder;
      expect(courseData.blocks[0].aus[0].slides[0].content).toBe(ownText);
      expect(courseOperations).toEqual(unsaved.courseOperations);
      expect(Object.keys(courseOperations)).not.toHaveLength(0);
      expect(await failureOf(saveCourse)).toBeNull();
      expect(readProjectFile(courseSlide)).toBe(ownText);
    });

    it('stores a save while the remote does not answer, and keeps it', async () => {
      commitRemote(courseSlide, incomingText);
      const before = await branchTip();
      let answer: () => void = () => undefined;
      const answered = new Promise<void>((resolve) => (answer = resolve));
      const request = jest.fn(
        async (...args: Parameters<typeof serveRemote>) => {
          await answered;
          return serveRemote(...args);
        },
      );
      Object.defineProperty(globalThis, 'fetch', {
        value: request,
        configurable: true,
        writable: true,
      });
      const pulled = git
        .handlePull({
          repoUsername: '',
          repoPassword: '',
          allowConflicts: false,
        })
        .catch((error: unknown) => error);
      await waitFor(() => expect(request).toHaveBeenCalled());

      expect(await failureOf(saveCourse)).toBeNull();
      expect(readProjectFile(courseSlide)).toBe(ownText);

      await run(answer);
      let refusal: unknown;
      await run(async () => (refusal = await pulled));
      expect(refusal).toMatchObject({
        message: expect.stringContaining(courseSlide),
      });
      expect(await branchTip()).toBe(before);
      expect(readProjectFile(courseSlide)).toBe(ownText);
    });

    const ends: [string, () => Promise<unknown>, unknown][] = [
      ['is done', () => pull(), null],
      [
        'stops at a conflict',
        async () => {
          await commitOwn(courseSlide, 'Another text');
          return pull(true);
        },
        { message: expect.stringContaining('changes on both sides') },
      ],
      [
        'is refused',
        async () => {
          await fs.createFile(project, slide, ownText);
          return pull();
        },
        { message: expect.stringContaining('not committed') },
      ],
      [
        'fails',
        () => {
          beforeWriting(incomingText, () =>
            Promise.reject(new Error('The disk is full')),
          );
          return pull();
        },
        { message: expect.stringContaining('multiple errors') },
      ],
      [
        'ends after its dialog was closed',
        async () => {
          let pulled: Promise<unknown> | undefined;
          const handlePull: typeof git.handlePull = (request) => {
            const pulling = git.handlePull(request);
            pulled = pulling;
            return pulling;
          };
          const { unmount } = render(
            <Provider store={store}>
              <NotificationsProvider>
                <GitContext.Provider value={{ ...git, handlePull }}>
                  <PullForm
                    defaultData={{
                      repoUsername: 'a',
                      repoPassword: 'b',
                      allowConflicts: false,
                    }}
                    modalObj={{ type: gitPullModalId } as never}
                    handleCloseModal={() => undefined}
                    handleModalAction={() => undefined}
                  />
                </GitContext.Provider>
              </NotificationsProvider>
            </Provider>,
          );
          let duringPull: unknown = 'not started';
          beforeWriting(incomingText, async () => {
            unmount();
            duringPull = await saveCourse().catch((error: unknown) => error);
          });
          const button = await screen.findByRole('button', { name: 'Pull' });
          await waitFor(() => expect(button).toHaveProperty('disabled', false));
          await run(() => fireEvent.click(button));
          await run(async () => void (await pulled));
          expect(readProjectFile(courseSlide)).toBe(incomingText);
          return duringPull;
        },
        { message: pullRunningMessage },
      ],
    ];

    it.each(ends)(
      'saves again after a pull that %s',
      async (_end, end, result) => {
        commitRemote(courseSlide, incomingText);

        const outcome = await end();
        if (result === null) expect(outcome).toBeNull();
        else expect(outcome).toMatchObject(result as object);

        expect(await failureOf(saveCourse)).toBeNull();
        expect(readProjectFile(courseSlide)).toBe(ownText);
      },
    );

    it('refuses a pull that starts during the save', async () => {
      commitRemote('remote.md', 'remote');
      const before = await branchTip();
      let result: unknown = 'not started';
      beforeWriting(ownText, () =>
        git
          .handlePull({
            repoUsername: '',
            repoPassword: '',
            allowConflicts: false,
          })
          .then(
            () => (result = 'pulled'),
            (error: unknown) => (result = error),
          ),
      );

      expect(await failureOf(saveCourse)).toBeNull();

      expect(result).toMatchObject({ message: saveRunningMessage });
      expect(await branchTip()).toBe(before);
      expect(readProjectFile(courseSlide)).toBe(ownText);
    });
  });

  it('keeps a staged addition after its working copy was deleted', async () => {
    const tip = commitRemote('remote.md', 'remote');
    await fs.createFile(project, 'draft.md', ownText);
    await operations.gitStageFile(project, 'draft.md');
    await fs.deleteFile(project, 'draft.md');
    await openProject();
    const before = await branchTip();
    const staged = readIndex();

    expect(await pull()).toMatchObject({
      message: expect.stringMatching(/draft.md.*nothing was pulled.*commit/i),
    });
    expect(await branchTip()).toBe(before);
    expect(readIndex()).toEqual(staged);

    // Committing another change clears the deleted addition.
    await commitOwn(slide, 'Next edit');
    expect(await pull(true)).toBeNull();
    expect(await isomorphicGit.listFiles(repo())).toEqual(['remote.md', slide]);
    expect(
      (await isomorphicGit.readCommit({ ...repo(), oid: await branchTip() }))
        .commit.parent,
    ).toContain(tip);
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

    it('leaves the branch as it was', async () => {
      expect(await branchTip()).toBe(before);
    });
  });

  describe('with a tracked file that the remote did not change', () => {
    beforeEach(() => {
      commitRemote('remote.md', 'remote');
    });

    it('is refused after an edit', async () => {
      await fs.createFile(project, slide, ownText);
      await openProject();

      expect(await pull()).toBeInstanceOf(Error);
    });

    it('is refused after a deletion', async () => {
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

      it('leaves the branch as it was', async () => {
        expect(await branchTip()).toBe(before);
      });

      it('names the file and says to move or commit it', () => {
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
      await operations.gitPull(project, 'work', '', '', false);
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

    it('leaves the branch as it was', async () => {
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

    it('names the option that merges', () => {
      expect(refusal).toMatchObject({
        message: expect.stringContaining('Attempt Merge with Conflicts'),
      });
    });

    it('leaves the branch as it was', async () => {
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

    // Such a file is as the last commit has it, so nothing is staged.
    it('finishes a merge that keeps the text of the author', async () => {
      const merged = commitRemote(slide, 'The text of the remote');
      await commitOwn(slide, ownText);
      const before = await branchTip();
      await openProject();
      await pull(true);
      await fs.createFile(project, slide, ownText);
      await run(() => git.handleStageFile(slide));
      expect(git.modifiedFiles).toEqual([]);

      const button = screen.getByRole('button', { name: 'Merge Changes' });
      expect(button).toHaveProperty('disabled', false);
      await run(() => fireEvent.click(button));

      await waitFor(() => expect(git.isInMerge).toBe(false));
      const { commit } = await isomorphicGit.readCommit({
        ...repo(),
        oid: await branchTip(),
      });
      expect(commit.parent).toEqual([before, merged]);
      expect(readProjectFile(slide)).toBe(ownText);
    });

    it('is refused while a merge waits to be finished', async () => {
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
      expect(readProjectFile(slide)).toBe('Both texts');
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

      // The remote's commits arrive in one pack. Only its first read is refused,
      // so that the status can be read after it.
      let isRefused = false;
      const { readFile } = fs.fs.promises;
      const read = jest
        .spyOn(fs.fs.promises, 'readFile')
        .mockImplementation(async (...args: unknown[]) => {
          if (!isRefused && String(args[0]).endsWith('.pack')) {
            isRefused = true;
            throw Object.assign(new Error('EIO: i/o error, read'), {
              code: 'EIO',
            });
          }
          return Reflect.apply(readFile, fs.fs.promises, args);
        });
      refusal = await pull(true);
      expect(isRefused).toBe(true);
      read.mockRestore();
      await run(() => git.handleReadStatus());
    });

    it('leaves the branch as it was', async () => {
      expect(refusal).toBeInstanceOf(Error);
      expect(await branchTip()).toBe(before);
    });

    it('does not offer to finish a merge', () => {
      expect(git.isInMerge).toBe(false);
    });

    it('does not promise conflicts to fix', () => {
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
    await operations.initGitRepo(project, 'work');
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

  it('does not offer to finish a merge', () => {
    expect(git.isInMerge).toBe(false);
  });

  it('does not promise conflicts to fix', () => {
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
      'work',
      '',
      '',
      false,
    ),
  );

  it('keeps the original file while cloning the new folder under a different project name', async () => {
    commitRemote(slide, null);
    commitRemote(slide + '/part.md', 'remote');
    await openProject();
    expect(await pull()).toMatchObject({
      message: expect.stringMatching(
        /nothing was pulled.*clone.*new folder.*keep.*original/i,
      ),
    });
    const copy = await operations.cloneRepo(
      'copy',
      project.fileSystemType,
      remoteUrl,
      'work',
      '',
      '',
      false,
    );
    expect(
      volume.readFileSync(getRepoPath(copy) + '/slide.md/part.md', 'utf8'),
    ).toBe('remote');
    expect(readProjectFile(slide)).toBe('The first text');
  });

  it('names the folder that does not allow the new files of a pull', () => {
    expect(
      pullFailure(
        { status: 'refused', reason: 'folderRefuses', folder: 'lesson' },
        true,
      ),
    ).toBe(
      'The folder "lesson" does not allow new files, and the pull needs to create one there. Nothing was pulled. Allow this for your account and pull again.',
    );
  });

  it('directs desktop users to the Git repository on disk', () => {
    expect(
      pullFailure({ status: 'refused', reason: 'cannotMerge' }, true),
    ).toMatch(/nothing was pulled.*project folder.*another Git program/i);
  });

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
      for (const [file, text] of Object.entries(rules.shared ?? {}))
        commitRemote(file, text);
      if (rules.shared)
        await operations.gitPull(project, 'work', '', '', false);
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
        .gitPull(project, 'work', '', '', rules.attemptMerge)
        .catch((error: unknown) => error);
    });

    it('returns what happened as data', () => {
      expect(outcome).toEqual(rules.outcome);
    });

    it('leaves the branch and the files as the rules say', async () => {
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
      // A merge leaves only the files with conflicts to stage.
      if (rules.branch === 'merged' || rules.outcome.status === 'conflicts')
        expect(
          (await isomorphicGit.statusMatrix({ ...repo(), refresh: false }))
            .filter(([, , disk, index]) => disk !== index)
            .map(([file]) => file),
        ).toEqual(rules.outcome.files ?? []);
    });
  });
});

it('brings a project without a commit to the commit of the remote', async () => {
  const tip = commitRemote('remote.md', 'remote');
  await fs.createFile(project, slide, ownText);
  await isomorphicGit.init({ ...repo(), defaultBranch: 'work' });
  await isomorphicGit.addRemote({
    ...repo(),
    remote: 'origin',
    url: remoteUrl,
  });
  const pullRemote = () => operations.gitPull(project, 'work', '', '', false);

  expect(await pullRemote()).toEqual({
    status: 'refused',
    reason: 'filesInTheWay',
    files: [slide],
  });
  await fs.deleteFile(project, slide);
  expect(await pullRemote()).toEqual({ status: 'pulled' });
  expect(await branchTip()).toBe(tip);
  expect(readProjectFile('remote.md')).toBe('remote');
});

describe('finishing a merge', () => {
  let own: string;
  let merged: string;

  beforeEach(async () => {
    commitRemote('other.md', 'other');
    await operations.cloneRepo(
      project.repoName,
      project.fileSystemType,
      remoteUrl,
      'work',
      '',
      '',
      false,
    );
    await operations.setGitConfig(project, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: '',
    });
    await commitOwn(slide, ownText);
    own = await branchTip();
    merged = commitRemote(slide, 'The text of the remote');
    expect(await operations.gitPull(project, 'work', '', '', true)).toEqual({
      status: 'conflicts',
      files: [slide],
    });
  });

  const finish = async () => {
    await fs.createFile(project, slide, 'Both texts');
    await operations.gitStageFile(project, slide);
    await operations.completeMerge(project, author.name, author.email, 'work');
    const oid = await branchTip();
    return (await isomorphicGit.readCommit({ ...repo(), oid })).commit.parent;
  };

  it('keeps the other work of the remote', async () => {
    await finish();
    commitRemote('closing.md', 'The first text');
    expect(await operations.gitPull(project, 'work', '', '', true)).toEqual({
      status: 'pulled',
    });
    commitRemote('added.md', 'added');
    commitRemote('closing.md', null);
    commitRemote(slide, 'The later text of the remote');
    await commitOwn(slide, 'The later text of the author');
    expect(await operations.gitPull(project, 'work', '', '', true)).toEqual({
      status: 'conflicts',
      files: [slide],
    });

    await finish();

    expect(await isomorphicGit.listFiles({ ...repo(), ref: 'work' })).toEqual([
      'added.md',
      'other.md',
      slide,
    ]);
    expect(await operations.gitRepoStatus(project)).toEqual([]);
  });

  it('joins the two commits that were merged', async () => {
    expect(await finish()).toEqual([own, merged]);
    expect(await operations.isInMerge(project)).toBe(false);
  });

  it('still does after a fetch brought a later commit', async () => {
    commitRemote('later.md', 'later');
    await isomorphicGit.fetch({ ...repo(), http, ref: 'work' });

    expect(await finish()).toEqual([own, merged]);
  });

  it('is refused while a file has a conflict', async () => {
    await expect(
      operations.completeMerge(project, author.name, author.email, 'work'),
    ).rejects.toThrow(`Fix and stage these files first: ${slide}.`);

    expect(await branchTip()).toBe(own);
    expect(await operations.isInMerge(project)).toBe(true);
  });

  // The commit would hold the staged text, which the author no longer sees.
  it.each([
    ['a conflict was changed after staging', slide, 'Both texts, once more'],
    ['another file was changed', 'other.md', 'The later text'],
    ['another file was deleted', 'other.md', null],
  ])('is refused while %s', async (_name, file, text) => {
    await fs.createFile(project, slide, 'Both texts');
    await operations.gitStageFile(project, slide);
    if (text === null) await fs.deleteFile(project, file);
    else await fs.createFile(project, file, text);

    await expect(
      operations.completeMerge(project, author.name, author.email, 'work'),
    ).rejects.toThrow(`Fix and stage these files first: ${file}.`);

    expect(await branchTip()).toBe(own);
    expect(await operations.isInMerge(project)).toBe(true);
  });

  it('leaves out a new file that is not staged', async () => {
    await fs.createFile(project, 'draft.md', 'A draft');
    expect(await finish()).toEqual([own, merged]);
    expect(readProjectFile('draft.md')).toBe('A draft');
  });

  // Saving a course can commit too, and that commit would hold one side only.
  it('cannot be left out by an ordinary commit', async () => {
    await fs.createFile(project, slide, 'Both texts');
    await operations.gitStageFile(project, slide);

    await expect(
      operations.gitCommit(project, 'Own', author.email, author.name),
    ).rejects.toThrow(/click "Merge Changes"/);

    expect(await branchTip()).toBe(own);
  });

  it('clears the merge when the author resets the branch', async () => {
    await operations.resetBranch(project, 'work', own);
    expect(await operations.isInMerge(project)).toBe(false);
    expect(volume.existsSync(`${gitdir}/MERGE_HEAD`)).toBe(false);
    expect(await branchTip()).toBe(own);
  });

  it('is finished when its own note cannot be removed', async () => {
    const note = `${gitdir}/MERGE_HEAD`;
    const allow = refuseRemoval(note);

    expect(await finish()).toEqual([own, merged]);

    const joined = await branchTip();
    expect(await operations.isInMerge(project)).toBe(false);
    await expect(
      operations.completeMerge(project, author.name, author.email, 'work'),
    ).rejects.toThrow('There is no merge to finish.');
    // The author saves again without a change, and then with one.
    await operations.gitCommit(project, 'Save', author.email, author.name);
    expect(await branchTip()).toBe(joined);
    allow();
    await commitOwn(slide, ownText);
    const oid = await branchTip();
    const { commit } = await isomorphicGit.readCommit({ ...repo(), oid });
    expect(commit.parent).toEqual([joined]);
    expect(volume.existsSync(note)).toBe(false);
  });

  it('is over when only its note was left behind', async () => {
    await finish();
    volume.writeFileSync(`${gitdir}/MERGE_HEAD`, `${merged}\n`);

    expect(await operations.isInMerge(project)).toBe(false);
  });
});

describe('opening a project in which an older version left a failed merge', () => {
  const openWithMarker = async (message: string) => {
    await operations.initGitRepo(project, 'work');
    await commitOwn(slide, ownText);
    await fs.createFile(project, getFailedMergePath(), message);
    await openProject();
  };

  it('reports a commit as done when the note stays', async () => {
    await openWithMarker('An old merge');
    const note = `${dir}/${getFailedMergePath()}`;
    const allow = refuseRemoval(note);
    await fs.createFile(project, slide, 'A later text');
    await operations.gitStageFile(project, slide);
    const save = () =>
      operations.gitCommit(project, 'Save', author.email, author.name);

    await save();

    const saved = await branchTip();
    expect((await operations.gitCommits(project))[0].commit.message).toBe(
      'Save\n',
    );
    // The author saves again without a change, and then once the note can go.
    await save();
    expect(await branchTip()).toBe(saved);
    allow();
    await save();
    expect(await branchTip()).toBe(saved);
    expect(volume.existsSync(note)).toBe(false);
  });

  describe('without a conflict', () => {
    beforeEach(() =>
      openWithMarker('Merges with conflicts are not supported yet.'),
    );

    it('does not offer to finish a merge', () => {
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
      'work',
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
      .gitPull(project, 'work', '', '', true)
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

  it('offers Commit Changes and says what to do', () => {
    expect(screen.queryByText('Merge Changes')).toBeNull();
    expect(screen.queryByText('Commit Changes')).not.toBeNull();
    expect(
      screen.queryByText(
        /older version.*commit your files.*pull again.*Attempt Merge with Conflicts/i,
      ),
    ).not.toBeNull();
  });

  it('refuses Merge Changes and leaves the branch as it was', async () => {
    await resolveBoth();

    expect(await failureOf(() => git.handleResolveMerge())).toMatchObject({
      message: expect.stringMatching(/older version/i),
    });
    expect(await branchTip()).toBe(before);
  });

  it('keeps the old marker and the hint when the commit is refused', async () => {
    await resolve(slide, firstAttempt);

    expect(await commitChanges()).toBeInstanceOf(Error);

    expect(await branchTip()).toBe(before);
    expect(volume.existsSync(`${dir}/${marker}`)).toBe(true);
    expect(conflicts()).toEqual([closing]);
  });

  it('drops the old marker once the files are committed', async () => {
    await resolveBoth();

    expect(await commitChanges()).toBeNull();

    expect(volume.existsSync(`${dir}/${marker}`)).toBe(false);
  });

  it('keeps every line of the first attempt through a second merge', async () => {
    await commitPullAndMerge();
  });

  it('leads from the refusal to a merge that joins both sides', async () => {
    await resolveBoth();
    expect(await failureOf(() => git.handleResolveMerge())).toBeInstanceOf(
      Error,
    );

    await commitPullAndMerge();
  });
});

// The history needs every older commit, and the stashed files need none of them.
it('offers the stashed files of a project whose history cannot be read', async () => {
  await operations.initGitRepo(project, 'work');
  await operations.setGitConfig(project, {
    authorName: author.name,
    authorEmail: author.email,
    remoteRepoUrl: '',
  });
  await commitOwn(slide, 'The first text');
  const first = await branchTip();
  await commitOwn(slide, 'The second text');
  await fs.createFile(project, slide, ownText);
  await operations.gitStash(project);
  volume.unlinkSync(`${gitdir}/objects/${first.slice(0, 2)}/${first.slice(2)}`);

  await openProject();

  expect(git.gitRepoCommits).toEqual([]);
  expect(git.canPop).toBe(true);
  expect(git.stashFiles).toEqual([{ name: slide, status: 'modified' }]);
});

describe('what the Git view says about the remote', () => {
  const tracking = `${gitdir}/refs/remotes/origin/work`;
  const credentials = { repoUsername: '', repoPassword: '' };
  const push = () =>
    failureOf(() => git.handlePushRepo({ ...credentials, force: false }));
  const pushButton = () =>
    screen.getByRole('button', { name: 'Push to Remote' });
  const emptyRemote = () => {
    rmSync(remote, { recursive: true });
    mkdirSync(remote);
    remoteGit('init', '--bare', '-b', 'work');
  };
  const cloneProject = () =>
    operations.cloneRepo(
      project.repoName,
      project.fileSystemType,
      remoteUrl,
      'work',
      '',
      '',
      false,
    );

  /** Opens a project with one commit whose remote is new and empty. */
  const openNewProject = async () => {
    emptyRemote();
    await operations.initGitRepo(project, 'work');
    await operations.setGitConfig(project, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: remoteUrl,
    });
    await commitOwn(slide, ownText);
    await openProject(
      <ThemeProvider theme={lightTheme}>
        <NavViewMenu />
      </ThemeProvider>,
    );
  };
  const expectNoPushConfirmed = () => {
    expect(screen.queryByText(/Couldn't check Git status/)).toBeNull();
    expect(screen.queryByLabelText(/Couldn't check Git status/)).toBeNull();
    expect(screen.getByText('No push confirmed yet')).toBeTruthy();
    expect(
      screen.getByLabelText('Version Control. No push confirmed yet.'),
    ).toBeTruthy();
    expect(pushButton()).toHaveProperty('disabled', false);
    expect(git.readProjectFacts().unpushed).toMatchObject({
      kind: 'unknown',
      code: 'noPushConfirmed',
      reason: 'No push of this branch has been confirmed yet.',
    });
  };

  it('says that no push to a new remote is confirmed yet', async () => {
    await openNewProject();

    expectNoPushConfirmed();

    expect(await push()).toBeNull();
    expect(remoteGit('rev-parse', 'work')).toBe(await branchTip());
    expect(git.noPushConfirmed).toBe(false);
    expect(git.unpushedCommits).toBe(0);
  });

  it('claims no more than it knows when the reply to the first push is lost', async () => {
    await openNewProject();
    Object.defineProperty(globalThis, 'fetch', {
      value: async (...args: Parameters<typeof serveRemote>) => {
        const reply = await serveRemote(...args);
        if (args[1]?.body) throw new TypeError('Failed to fetch');
        return reply;
      },
      configurable: true,
    });

    expect(await push()).toMatchObject({
      message: expect.stringContaining("Couldn't confirm the push"),
    });
    expect(remoteGit('rev-parse', 'work')).toBe(await branchTip());
    expectNoPushConfirmed();
    await run(() => git.handleReadStatus());
    expectNoPushConfirmed();

    Object.defineProperty(globalThis, 'fetch', {
      value: serveRemote,
      configurable: true,
    });
    expect(await push()).toBeNull();
    expect(screen.queryByLabelText(/No push confirmed yet/)).toBeNull();
    expect(git.noPushConfirmed).toBe(false);
    expect(git.unpushedCommits).toBe(0);
  });

  it('gives the reason of the remote for a refused push', async () => {
    await cloneProject();
    await commitOwn(slide, ownText);
    await openProject();

    expect(await push()).toMatchObject({
      message: 'The remote refused the push: branch is currently checked out',
    });
    expect(git.unpushedCommits).toBe(1);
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
    await cloneProject();
    await commitOwn(slide, ownText);
    await openProject();
    const line = (text: string) =>
      (Buffer.byteLength(text) + 4).toString(16).padStart(4, '0') + text;
    const report = [unpack, ...(reason ? [`ng refs/heads/work ${reason}`] : [])]
      .map((text) => line(`${text}\n`))
      .join('');
    const answer = Buffer.from(`${line(`\u0001${report}0000`)}0000`);
    Object.defineProperty(globalThis, 'fetch', {
      value: async (...args: Parameters<typeof serveRemote>) => {
        const reply = await serveRemote(...args);
        return args[1]?.body
          ? {
              ...reply,
              arrayBuffer: async () => Uint8Array.from(answer).buffer,
            }
          : reply;
      },
      configurable: true,
    });

    expect(await push()).toMatchObject({ message });
  });

  it('allows a push while the remote branch cannot be compared', async () => {
    remoteGit('config', 'receive.denyCurrentBranch', 'ignore');
    await cloneProject();
    await commitOwn(slide, ownText);
    volume.writeFileSync(tracking, 'broken');
    await openProject();

    expect(git.checkError).toMatch(/could not be read/);
    expect(pushButton()).toHaveProperty('disabled', false);
    expect(await push()).toBeNull();
    expect(remoteGit('rev-parse', 'work')).toBe(await branchTip());
    expect(git.unpushedCommits).toBe(0);
  });

  it('allows the next push after an accepted one could not be noted', async () => {
    remoteGit('config', 'receive.denyCurrentBranch', 'ignore');
    await cloneProject();
    await commitOwn(slide, ownText);
    await openProject();
    const { promises } = fs.fs;
    const { writeFile } = promises;
    jest
      .spyOn(promises, 'writeFile')
      .mockImplementation(async (...args: Parameters<typeof writeFile>) => {
        if (args[0] === tracking) throw new Error('Write denied');
        return Reflect.apply(writeFile, promises, args);
      });

    expect(await push()).toBeNull();
    expect(remoteGit('rev-parse', 'work')).toBe(await branchTip());
    expect(pushButton()).toHaveProperty('disabled', true);

    await commitOwn(slide, 'The next text');
    await run(() => git.handleReadStatus());
    expect(pushButton()).toHaveProperty('disabled', false);
  });

  it('does not call the project pushed after a pull from an emptied remote', async () => {
    await cloneProject();
    await openProject();
    emptyRemote();

    expect(await pull()).toBeNull();

    expect(git.readProjectFacts().pushed).toMatchObject({ kind: 'unknown' });
  });

  it('keeps the time of a fetch whose commits were not taken over', async () => {
    await cloneProject();
    await commitOwn(slide, ownText);
    await openProject();
    commitRemote('remote.md', 'remote');
    const before = Date.now();

    expect(await pull()).toMatchObject({
      message: expect.stringContaining('nothing was pulled'),
    });

    const { pushed } = git.readProjectFacts();
    expect(pushed).toMatchObject({ kind: 'known', value: false });
    expect(pushed.kind === 'known' && pushed.at).toBeGreaterThanOrEqual(before);
  });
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

  it('has no commit', async () => {
    expect(await operations.gitCommits(sandbox)).toEqual([]);
  });

  it('makes the first requested commit available to push', async () => {
    expect(git.canStash).toBe(false);
    expect(git.canPush).toBe(false);
    await operations.gitCommit(sandbox, 'First', author.email, author.name);
    const commits = await operations.gitCommits(sandbox);
    expect(commits).toHaveLength(1);
    expect(commits[0].commit.parent).toEqual([]);
    expect((await operations.gitFacts(sandbox)).unpushed).toMatchObject({
      value: 1,
    });
  });

  it('makes the first commit under the name that the author fills in', async () => {
    await run(() =>
      git.handleCommit({
        commitMessage: 'First',
        authorName: author.name,
        authorEmail: author.email,
        branch: 'main',
      }),
    );

    const [{ commit }] = await operations.gitCommits(sandbox);
    expect(commit.author).toMatchObject(author);
    expect(commit.committer).toMatchObject(author);
  });

  it('puts no other name on the first commit of an author without one', async () => {
    const { authorName, authorEmail } = git.currentGitConfig;
    expect([authorName, authorEmail]).toEqual(['', '']);

    await run(() =>
      git.handleCommit({
        commitMessage: 'First',
        authorName,
        authorEmail,
        branch: 'main',
      }),
    );

    const [{ commit }] = await operations.gitCommits(sandbox);
    expect(commit.author).toMatchObject({ name: '', email: '' });
    expect(commit.committer).toMatchObject({ name: '', email: '' });
  });

  it('shows its files as waiting for the first commit', () => {
    expect(git.modifiedFiles).toContainEqual({
      name: 'sandbox/RC5.yaml',
      status: 'added',
    });
  });
});
