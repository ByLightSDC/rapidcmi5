import { type ReactNode, useContext } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import {
  type CourseAU,
  type CourseData,
  parseCourseDataYaml,
} from '@rapid-cmi5/cmi5-build-common';
import { ThemeProvider } from '@mui/material';
import {
  commonAppReducer,
  commonAppTransReducer,
  lightTheme,
} from '@rapid-cmi5/ui';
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
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import YAML from 'yaml';

import {
  getFailedMergePath,
  getGitDirectory,
} from '../services/git/gitMetadata';
import { openReviewMessage, pullFailure } from '../services/git/pullMessages';
import { getRepoPath, GitOperations } from '../services/git/gitOperations';
import RC5GitEditor from '../design-tools/rapidcmi5_mdx/editors/RC5GitEditor';
import RC5VisualEditor from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
import { AuthorError } from '../services/course/authorError';
import {
  courseConflictsMessage,
  courseUncheckedMessage,
  courseRemovedMessage,
  courseUnreadableMessage,
  filesChangingMessage,
  pullRunningMessage,
  sandBoxName,
  saveRunningMessage,
  slideGoneMessage,
  unsavedInReviewMessage,
  unsavedFileMessage,
  unsavedTextMessage,
} from '../services/course/messages';
import { createNewCourseFS } from '../services/course/useCourseOperationsUtils';
import { BrowserStore } from '../services/storage/browserStore';
import { GitFS } from '../services/storage/fileSystem';
import { StalledReadError } from '../services/storage/folderStore';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { projectsOn } from '../services/storage/test/browserProjects';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { gitIndicator, Rail } from '../app/Rail';
import { useFixtureHost } from '../app/test/hostFixture';
import { availableTools } from '../app/workspaceTools';
import PullForm from '../design-tools/course-builder/modals/git/PullForm';
import { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
import { gitPullModalId } from '../state/dialogs/constants';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import courseBuilder, {
  changeViewMode,
  navigateSlide,
  saveSlideContent,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager, { fsType } from '../state/store/repoManagerReducer';
import {
  courseNotReadMessage,
  otherCourseOpenMessage,
  unfinishedSaveMessage,
} from '../state/session/constants';
import { registerUnsavedText } from '../services/storage/unsavedText';
import ViewFile from '../design-tools/course-builder/GitViewer/Components/SelectedRepo/ViewFile';

jest.mock('../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

jest.mock('monaco-editor', () => ({}));
// The code editor cannot be drawn here, so a text field takes its place.
jest.mock('@monaco-editor/react', () => ({
  Editor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (text: string) => void;
  }) => (
    <textarea
      aria-label="open file"
      value={value}
      onChange={({ target }) => onChange(target.value)}
    />
  ),
}));

// The author works in the real session on a folder in memory. The remote is a
// real Git repository behind the editor's own network calls.

let project = { repoName: 'course', fileSystemType: fsType.localFileSystem };
let dir = getRepoPath(project);
let gitdir = getGitDirectory(dir);
const author = { name: 'Author', email: 'author@example.com' };
const remoteUrl = 'https://fixture.test/course.git';
const target = { url: remoteUrl };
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

const openEditor = (inEditor: ReactNode = null) => {
  const store = configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  render(
    <Provider store={store}>
      <NotificationsProvider>
        <GitContextProvider>
          <>
            <Probe />
            <RC5GitEditor />
            {inEditor}
          </>
        </GitContextProvider>
      </NotificationsProvider>
    </Provider>,
  );
  return store;
};

const openProject = async (inEditor: ReactNode = null) => {
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(project);
  store = openEditor(inEditor);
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
  volume.mkdirSync('/localFileSystem');
  volume.mkdirSync('/inBrowser');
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
      // The link always looks just written, so Git compares its text and never
      // only its times. Otherwise this depends on the millisecond.
      const { promises } = fs.fs;
      const { lstat } = promises;
      jest
        .spyOn(promises, 'lstat')
        .mockImplementation(async (...args: Parameters<typeof lstat>) => {
          const stats = await Reflect.apply(lstat, promises, args);
          if (String(args[0]) === `${dir}/link.md`)
            stats.mtimeMs = stats.ctimeMs = Date.now();
          return stats;
        });
      await openProject();
      expect(await pull()).toBeNull();
      await commitOwn(slide, ownText);
    });

    it('opens a merge with a conflict and leaves the link and its file', async () => {
      const tip = commitRemote(slide, 'The text of the remote');

      expect(await pull(true)).toMatchObject({
        message: expect.stringContaining('merge conflicts will be displayed'),
      });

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
        message: expect.stringContaining('The app cannot combine'),
      });

      expect(await linkedFile()).toBe('other.md');
      expect(readProjectFile(slide)).toBe(ownText);
      expect([await branchTip(), readIndex()]).toEqual(before);
      expect(volume.existsSync(`${gitdir}/MERGE_HEAD`)).toBe(false);
    });
  });

  it('says in plain words that a pull did not reach the server', async () => {
    await openProject();
    Object.defineProperty(globalThis, 'fetch', {
      value: () => Promise.reject(new TypeError('Failed to fetch')),
      configurable: true,
      writable: true,
    });

    expect(await pull()).toMatchObject({
      message: expect.stringMatching(/^The server could not be reached/),
    });
  });

  it('says why a pull failed also when the project cannot be read again', async () => {
    await openProject();
    httpStatus = 500;
    const reason = await pull();
    expect(reason).toBeInstanceOf(Error);
    expect(git.isStatusStale).toBe(false);
    const { promises } = fs.fs;
    const { readdir } = promises;
    let isAnswered = false;
    Object.defineProperty(globalThis, 'fetch', {
      value: (...args: Parameters<typeof serveRemote>) => {
        isAnswered = true;
        return serveRemote(...args);
      },
      configurable: true,
      writable: true,
    });
    jest
      .spyOn(promises, 'readdir')
      .mockImplementation(async (...args: Parameters<typeof readdir>) => {
        if (isAnswered) throw new Error('Not readable');
        return Reflect.apply(readdir, promises, args);
      });

    expect(await pull()).toEqual(reason);

    expect(git.isStatusStale).toBe(true);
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

  // A save can start in another way while the pull dialog is open.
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

    it('refuses another save, and shows the text of the remote', async () => {
      const tip = commitRemote(courseSlide, incomingText);
      let refusal: unknown = 'not started';
      beforeWriting(incomingText, async () => {
        refusal = await saveCourse().catch((error: unknown) => error);
      });

      expect(await pull()).toBeNull();

      expect(refusal).toEqual(new AuthorError(pullRunningMessage));
      expect(await branchTip()).toBe(tip);
      expect(readProjectFile(courseSlide)).toBe(incomingText);
      const { courseData } = store.getState().courseBuilder;
      expect(courseData.blocks[0].aus[0].slides[0].content).toBe(incomingText);
      expect(await failureOf(saveCourse)).toBeNull();
      expect(readProjectFile(courseSlide)).toBe(incomingText);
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
                    destination={{ id: new URL(remoteUrl).origin }}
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
      'saves on top of the files after a pull that %s',
      async (_end, end, result) => {
        commitRemote(courseSlide, incomingText);

        const outcome = await end();
        if (result === null) expect(outcome).toBeNull();
        else expect(outcome).toMatchObject(result as object);

        const text = String(readProjectFile(courseSlide));
        const isInConflict = text.includes('<<<<<<<');
        const content = `${text} and more`;
        await run(() =>
          store.dispatch(saveSlideContent({ position: 0, content })),
        );
        expect(await failureOf(saveCourse)).toEqual(
          isInConflict ? new AuthorError(otherCourseOpenMessage) : null,
        );
        expect(readProjectFile(courseSlide)).toBe(
          isInConflict ? text : content,
        );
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
      message: expect.stringMatching(/draft.md.*nothing was pulled.*tick/i),
    });
    expect(await branchTip()).toBe(before);
    expect(readIndex()).toEqual(staged);

    // A commit of another change leaves it staged, and the tick clears it.
    await commitOwn(slide, 'Next edit');
    expect(await isomorphicGit.listFiles(repo())).toContain('draft.md');
    await run(() => git.handleStageAll(true));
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
      await operations.gitPull(project, 'work', '', '', false, target);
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

  describe('with one file that both sides changed', () => {
    let before: string;

    beforeEach(async () => {
      commitRemote(slide, 'The text of the remote');
      await commitOwn(slide, ownText);
      before = await branchTip();
      await openProject();
      expect(await pull()).toBeNull();
    });

    it('opens Changes and leaves the branch and the file as they were', async () => {
      expect(store.getState().courseBuilder.viewMode).toBe(
        ViewModeEnum.Changes,
      );
      expect(git.pullReview).toMatchObject({ status: 'open' });
      expect(await branchTip()).toBe(before);
      expect(readProjectFile(slide)).toBe(ownText);
      expect(git.isInMerge).toBe(false);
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

describe.each([
  ['a picked folder', fsType.localFileSystem],
  ['the browser', fsType.inBrowser],
])('changing the files of the open course in %s', (_place, fileSystemType) => {
  const pickedFolder = project;
  const useProject = (used: typeof project) => {
    project = used;
    dir = getRepoPath(project);
    gitdir = getGitDirectory(dir);
  };
  afterAll(() => useProject(pickedFolder));
  const incomingText = 'The text of the remote';
  const added = ' and more of the author';
  let slides: string[];
  let lessons: React.ContextType<typeof RC5Context>;

  /** Shows what else of the editor a case looks at. */
  const Editor = () => {
    lessons = useContext(RC5Context);
    return null;
  };
  const openCourseProject = async () => {
    const inEditor = (
      <RC5ContextProvider>
        <Editor />
        <ViewFile />
      </RC5ContextProvider>
    );
    if (fileSystemType === fsType.localFileSystem) {
      return openProject(inEditor);
    }
    jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => fs.fs));
    store = openEditor(inEditor);
    await run(() => git.openSandbox());
  };
  const selected = () =>
    store.getState().repoManager.fileState.selectedCourse?.basePath;

  const editor = () => store.getState().courseBuilder;
  const openSlide = () => {
    const { courseData, currentBlockIndex, currentAuIndex, currentSlideIndex } =
      editor();
    return courseData.blocks[currentBlockIndex].aus[currentAuIndex].slides[
      currentSlideIndex
    ];
  };
  /** Types at the end of the slide on screen and saves, as an author does. */
  const editAndSave = async () => {
    const content = `${openSlide().content}${added}`;
    const position = editor().currentSlideIndex;
    await run(() => store.dispatch(saveSlideContent({ position, content })));
    return failureOf(() => git.syncCurrentCourseWithGit(editor().courseData));
  };
  const retitle = (title: string) =>
    String(readProjectFile('course/RC5.yaml')).replace(
      'courseTitle: Course',
      `courseTitle: ${title}`,
    );

  /** Gives the course file of the project with a change to its lessons. */
  const outline = (change: (lessons: CourseAU[]) => void) => {
    const course: CourseData = YAML.parse(
      String(readProjectFile('course/RC5.yaml')),
    );
    change(course.blocks[0].aus);
    return YAML.stringify(course);
  };
  /** Runs work once, just after a file with this text was read from disk. */
  const afterReading = (
    file: string,
    text: string,
    work: () => Promise<unknown>,
  ) => {
    const { promises } = fs.fs;
    const { readFile } = promises;
    let isDone = false;
    jest
      .spyOn(promises, 'readFile')
      .mockImplementation(async (...args: Parameters<typeof readFile>) => {
        const data = await Reflect.apply(readFile, promises, args);
        if (isDone || String(args[0]) !== `${dir}/${file}`) return data;
        if (String(readProjectFile(file)) !== text) return data;
        isDone = true;
        await work();
        return data;
      });
    return () => isDone;
  };
  /** Fails each write of a file, as a disk with an error does. */
  const failWritesOf = (path: string) => {
    const { promises } = fs.fs;
    const { writeFile } = promises;
    return jest
      .spyOn(promises, 'writeFile')
      .mockImplementation((...args: Parameters<typeof writeFile>) =>
        String(args[0]) === path
          ? Promise.reject(new Error('The disk failed.'))
          : Reflect.apply(writeFile, promises, args),
      );
  };
  /**
   * Fails the reads of a file or folder once this holds, as a disk with an
   * error does. Returns what ends that.
   */
  const failReadsOf = (
    path: string,
    method: 'readFile' | 'readdir' = 'readFile',
    isFailing = () => true,
    error = new Error('The disk failed.'),
  ) => {
    const { promises } = fs.fs;
    const read = promises[method];
    const failing = jest
      .spyOn(promises, method)
      .mockImplementation((...args: Parameters<typeof read>) =>
        String(args[0]) === path && isFailing()
          ? Promise.reject(error)
          : Reflect.apply(read, promises, args),
      );
    return () => failing.mockRestore();
  };
  const openSecondSlide = () => run(() => store.dispatch(navigateSlide(1)));

  const makeCourse = async (courseTitle: string) => {
    const makeSlide = (slideTitle: string, content: string) => ({
      slideTitle,
      filepath: '',
      content,
    });
    const course: CourseData = {
      courseTitle,
      courseId: 'https://example.com/course',
      blocks: [
        {
          blockName: 'course',
          aus: [
            {
              auName: 'Lesson',
              dirPath: '',
              slides: [makeSlide('One', 'First'), makeSlide('Two', 'Second')],
            },
            {
              auName: 'Next',
              dirPath: '',
              slides: [makeSlide('Three', 'Third'), makeSlide('Four', 'Last')],
            },
          ],
        },
      ],
    };
    await createNewCourseFS({ course, r: project, fsInstance: fs });
    const files = course.blocks[0].aus.flatMap((au) =>
      au.slides.map(({ filepath }) => filepath),
    );
    for (const file of files) {
      mkdirSync(dirname(join(remote, file)), { recursive: true });
      writeFileSync(join(remote, file), `${readProjectFile(file)}`);
      await fs.deleteFile(project, file);
    }
    const courseFile = `${courseTitle.toLowerCase()}/RC5.yaml`;
    commitRemote(courseFile, `${readProjectFile(courseFile)}`);
    await fs.deleteFile(project, courseFile);
    return files;
  };

  beforeEach(async () => {
    useProject({ repoName: sandBoxName, fileSystemType });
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
    slides = await makeCourse('Course');
    await makeCourse('Other');
    await openCourseProject();
    expect(await pull()).toBeNull();
    // Only one message is on the screen at a time.
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await run(() => store.dispatch(changeViewMode(ViewModeEnum.Designer)));
    await run(() => git.handleLoadCourse('course'));
  });

  it('keeps the text and the title of the remote in a save after a pull', async () => {
    commitRemote(slides[0], incomingText);
    commitRemote('course/RC5.yaml', retitle('Remote title'));

    expect(await pull()).toBeNull();
    expect(await editAndSave()).toBeNull();

    expect(readProjectFile(slides[0])).toBe(`${incomingText}${added}`);
    expect(readProjectFile('course/RC5.yaml')).toContain('Remote title');
  });

  it('pulls after a course that was never committed is deleted', async () => {
    await run(() =>
      git.handleCreateCourse({
        courseName: 'extra',
        courseDescription: '',
        courseId: 'https://example.com/extra',
        firstAuName: 'Intro',
      }),
    );
    // A file that the author deleted elsewhere stays for the author to tick.
    await fs.createFile(project, 'draft.md', ownText);
    await operations.gitStageFile(project, 'draft.md');
    await fs.deleteFile(project, 'draft.md');
    expect(await isomorphicGit.listFiles(repo())).toContain('extra/RC5.yaml');

    await run(() => git.handleDeleteCourse('extra'));

    const staged = await isomorphicGit.listFiles(repo());
    expect(staged.filter((file) => file.startsWith('extra/'))).toEqual([]);
    expect(staged).toContain('draft.md');
    await run(() => git.handleStageAll(false, ['draft.md']));
    const tip = commitRemote('remote.md', 'remote');
    expect(await pull()).toBeNull();
    expect(await branchTip()).toBe(tip);

    // A course with a commit is deleted for the next commit to tell.
    await run(() => git.handleDeleteCourse('other'));
    expect(await isomorphicGit.listFiles(repo())).toContain('other/RC5.yaml');
  });

  it('checks what is pushed after the course was read again', async () => {
    commitRemote(slides[0], incomingText);
    const { gitFacts } = GitOperations.prototype;
    const shown: unknown[] = [];
    jest
      .spyOn(GitOperations.prototype, 'gitFacts')
      .mockImplementation(function (this: GitOperations, r) {
        shown.push([openSlide().content, editor().isChangingFiles]);
        return gitFacts.call(this, r);
      });
    const before = Date.now();

    expect(await pull()).toBeNull();

    expect(shown.length).toBeGreaterThan(0);
    expect(shown).toEqual(shown.map(() => [incomingText, false]));
    const { committed, pushed } = git.readProjectFacts();
    expect(committed).toMatchObject({ value: remoteGit('rev-parse', 'work') });
    expect(pushed).toMatchObject({ kind: 'known', value: true });
    expect(pushed.kind === 'known' && pushed.at).toBeGreaterThanOrEqual(before);
  });

  it('leaves the conflicts of a pull alone in a save', async () => {
    commitRemote(slides[0], incomingText);
    await run(() => commitOwn(slides[0], ownText));

    expect(await pull(true)).not.toBeNull();
    expect(readProjectFile(slides[0])).toContain('<<<<<<<');
    const conflicts = readProjectFile(slides[0]);
    await editAndSave();

    expect(readProjectFile(slides[0])).toBe(conflicts);
  });

  it('refuses a save during a review, and shows the result once it is applied', async () => {
    commitRemote(slides[0], incomingText);
    await run(() => commitOwn(slides[0], ownText));
    expect(await pull()).toBeNull();
    expect(editor().viewMode).toBe(ViewModeEnum.Changes);
    const { pullReview } = git;
    if (pullReview.status !== 'open') throw new Error('No review is open');

    const closeWindow = () =>
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(closeWindow()).toBe(true);

    // The editor marks its text as unsaved with the first key.
    await run(() => store.dispatch(updateDirtyDisplay({ reason: 'slide' })));
    // Changes shows no text of the slide, but closing the window asks about it.
    expect(closeWindow()).toBe(false);
    expect(await editAndSave()).toEqual(new AuthorError(openReviewMessage));
    expect(openSlide().content).toContain(added);
    expect(readProjectFile(slides[0])).toBe(ownText);
    const { commits, items } = pullReview;
    const decisions = items.map(({ id }) => ({
      id,
      choice: 'theirs' as const,
    }));
    const applyAll = () =>
      failureOf(() => git.handleApplyReview({ commits, decisions, author }));
    expect(await applyAll()).toEqual(new AuthorError(unsavedInReviewMessage));

    await run(() => store.dispatch(updateDirtyDisplay({ counter: 0 })));
    await run(() => git.handleLoadCourse('course'));
    expect(await applyAll()).toBeNull();

    expect(readProjectFile(slides[0])).toBe(incomingText);
    expect(openSlide().content).toBe(incomingText);
    expect(git.pullReview.status).toBe('none');
    expect(await editAndSave()).toBeNull();
  });

  it('says what a review did also when the project cannot be read again', async () => {
    commitRemote(slides[0], incomingText);
    await run(() => commitOwn(slides[0], ownText));
    expect(await pull()).toBeNull();
    const { pullReview } = git;
    if (pullReview.status !== 'open') throw new Error('No review is open');
    const { commits, items } = pullReview;
    const decisions = items.map(({ id }) => ({
      id,
      choice: 'theirs' as const,
    }));
    const status = jest
      .spyOn(fs, 'getFolderStructureWithMtime')
      .mockRejectedValue(new Error('Not readable'));

    // Apply was stopped, and the author wrote something else since.
    const note = `${gitdir}/rapid-review.json`;
    const { oid } = await isomorphicGit.hashBlob({
      object: Buffer.from(incomingText),
    });
    const begun = {
      ...JSON.parse(String(volume.readFileSync(note))),
      applying: { decisions, files: { [slides[0]]: oid } },
    };
    volume.writeFileSync(note, JSON.stringify(begun));
    volume.writeFileSync(`${dir}/${slides[0]}`, 'By hand');
    expect(await failureOf(() => git.handlePutBackReview())).toBeNull();
    expect(readProjectFile(slides[0])).toBe('By hand');
    expect(
      await screen.findByText(/stay as they are: course\/.*\.md/),
    ).toBeTruthy();

    volume.writeFileSync(`${dir}/${slides[0]}`, ownText);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const request = { commits, decisions, author };
    expect(await failureOf(() => git.handleApplyReview(request))).toBeNull();
    expect(await screen.findByText(/applied and committed/)).toBeTruthy();
    expect(status).toHaveBeenCalled();
  });

  it('starts the slide editor again, so an undo brings nothing back', async () => {
    commitRemote(slides[0], incomingText);
    const before = lessons.editorRevision;

    expect(await pull()).toBeNull();

    expect(openSlide().content).toBe(incomingText);
    expect(lessons.editorRevision).not.toBe(before);
  });

  it('puts the text of the remote in the editor in every view', async () => {
    await run(() => store.dispatch(changeViewMode(ViewModeEnum.GitEditor)));
    commitRemote(slides[0], incomingText);

    expect(await pull()).toBeNull();
    await run(() => store.dispatch(changeViewMode(ViewModeEnum.Designer)));

    expect(openSlide().content).toBe(incomingText);
  });

  it('shows the new text of the file that is open in Project Files', async () => {
    await run(() => git.handleNavToFile(slides[0]));
    commitRemote(slides[0], incomingText);

    expect(await pull()).toBeNull();

    expect(store.getState().repoManager.fileState.fileContent).toBe(
      incomingText,
    );
  });

  it('stays on the open slide when the remote moves it', async () => {
    await openSecondSlide();
    commitRemote(slides[1], incomingText);
    commitRemote(
      'course/RC5.yaml',
      outline((lessons) => {
        lessons[0].slides.reverse();
        lessons.reverse();
      }),
    );

    expect(await pull()).toBeNull();

    expect(openSlide()).toMatchObject({
      filepath: slides[1],
      content: incomingText,
    });
    expect(await editAndSave()).toBeNull();
    expect(readProjectFile(slides[1])).toBe(`${incomingText}${added}`);
    expect(readProjectFile(slides[0])).toBe('First');
  });

  it('opens the first slide of the lesson when the open slide is gone', async () => {
    await openSecondSlide();
    commitRemote(
      'course/RC5.yaml',
      outline((lessons) => lessons[0].slides.pop()),
    );

    expect(await pull()).toBeNull();

    expect(openSlide().filepath).toBe(slides[0]);
    expect(await screen.findByText(slideGoneMessage)).toBeTruthy();
  });

  it('opens the first lesson when the open lesson is gone', async () => {
    await openSecondSlide();
    commitRemote(
      'course/RC5.yaml',
      outline((lessons) => lessons.shift()),
    );

    expect(await pull()).toBeNull();

    expect(openSlide().filepath).toBe(slides[2]);
    expect(await screen.findByText(slideGoneMessage)).toBeTruthy();
  });

  it('opens another course when the open course is gone', async () => {
    [...slides, 'course/RC5.yaml'].forEach((file) => commitRemote(file, null));

    expect(await pull()).toBeNull();

    expect(selected()).toBe('other');
    expect(
      await screen.findByText(courseRemovedMessage('course', 'other')),
    ).toBeTruthy();
    expect(await editAndSave()).toBeNull();
    expect(readProjectFile(slides[0].replace('course/', 'other/'))).toBe(
      `First${added}`,
    );
    expect(volume.existsSync(`${dir}/${slides[0]}`)).toBe(false);
  });

  it.each([
    ['is damaged', () => 'blocks: ['],
    [
      'has a number as its id',
      (file: string) => file.replace(/^courseId: .*$/m, 'courseId: 1234'),
    ],
  ])(
    'counts a pull as done and closes the course when its file %s',
    async (_name, change) => {
      const courseFile = String(readProjectFile('course/RC5.yaml'));
      const incomingFile = change(courseFile);
      expect(incomingFile).not.toBe(courseFile);
      commitRemote(slides[0], incomingText);
      const tip = commitRemote('course/RC5.yaml', incomingFile);

      expect(await pull()).toBeNull();

      expect(await branchTip()).toBe(tip);
      expect(editor().closedMessage).toBe(courseUnreadableMessage('course'));
      expect(
        await screen.findByText(courseUnreadableMessage('course')),
      ).toBeTruthy();
      expect(
        await failureOf(() =>
          git.syncCurrentCourseWithGit(editor().courseData),
        ),
      ).toEqual(new AuthorError(otherCourseOpenMessage));
      expect(readProjectFile(slides[0])).toBe(incomingText);

      // The author corrects the file and chooses the course again.
      await run(() => git.handleUpdateFile('course/RC5.yaml', courseFile));
      await run(() => git.handleLoadCourse('course'));
      expect(openSlide().content).toBe(incomingText);
    },
  );

  it.each([
    ['has no id', ''],
    ['has an id without a value', 'courseId:'],
    ['has an empty id', "courseId: ''"],
    ['has an id of spaces', "courseId: '  '"],
  ])(
    'opens a pulled course that %s, and the first save gives it one',
    async (_name, idLine) => {
      const savedId = () =>
        parseCourseDataYaml(String(readProjectFile('course/RC5.yaml')))
          .courseId;
      const incomingFile = String(readProjectFile('course/RC5.yaml')).replace(
        `courseId: ${savedId()}`,
        idLine,
      );
      expect(incomingFile).not.toBe(readProjectFile('course/RC5.yaml'));
      commitRemote(slides[0], incomingText);
      commitRemote('course/RC5.yaml', incomingFile);

      expect(await pull()).toBeNull();
      expect(editor().closedMessage).toBeUndefined();
      expect(openSlide().content).toBe(incomingText);
      expect(readProjectFile('course/RC5.yaml')).toBe(incomingFile);

      const save = async (content: string) => {
        const position = editor().currentSlideIndex;
        await run(() =>
          store.dispatch(saveSlideContent({ position, content })),
        );
        expect(await failureOf(() => lessons.saveCourseFile())).toBeNull();
        expect(readProjectFile(slides[0])).toBe(content);
      };
      await save('first text');
      const id = savedId();
      expect(id).toMatch(/^\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
      await save('second text');
      expect(savedId()).toBe(id);
    },
  );

  if (fileSystemType === fsType.localFileSystem) {
    it('closes the course when the picked folder stalls during the reread', async () => {
      const stale = editor().courseData;
      commitRemote(slides[0], incomingText);
      const stalled = new StalledReadError(slides[0]);
      const resume = failReadsOf(
        `${dir}/${slides[0]}`,
        'readFile',
        () => readProjectFile(slides[0]) === incomingText,
        stalled,
      );

      await pull();
      resume();

      expect(editor().closedMessage).toContain(stalled.message);
      expect(
        await failureOf(() => git.syncCurrentCourseWithGit(stale)),
      ).toEqual(new AuthorError(otherCourseOpenMessage));
      expect(readProjectFile(slides[0])).toBe(incomingText);
      await run(() => git.handleLoadCourse('course'));
      expect(openSlide().content).toBe(incomingText);
    });
  }

  it('closes the course when one of its files could not be read', async () => {
    commitRemote(slides[0], incomingText);
    const endFailing = failReadsOf(
      `${dir}/${slides[0]}`,
      'readFile',
      () => readProjectFile(slides[0]) === incomingText,
    );

    await pull();
    endFailing();

    expect(editor().closedMessage).toBe(courseUnreadableMessage('course'));
    expect(
      await failureOf(() => git.syncCurrentCourseWithGit(editor().courseData)),
    ).toEqual(new AuthorError(otherCourseOpenMessage));
    expect(readProjectFile(slides[0])).toBe(incomingText);

    await run(() => git.handleLoadCourse('course'));
    expect(openSlide().content).toBe(incomingText);
    expect(await editAndSave()).toBeNull();
    expect(readProjectFile(slides[0])).toBe(`${incomingText}${added}`);
  });

  it.each([
    [
      'a file',
      (): string => slides[0].replace('course/', 'other/'),
      'readFile',
    ],
    ['the folder', (): string => 'other', 'readdir'],
  ] as const)(
    'keeps the open course when %s of the chosen one cannot be read',
    async (_part, partOf, method) => {
      const endFailing = failReadsOf(`${dir}/${partOf()}`, method);

      expect(
        await failureOf(async () => git.handleLoadCourse('other')),
      ).toEqual(new AuthorError(courseNotReadMessage));
      endFailing();

      expect(selected()).toBe('course');
      expect(openSlide()).toMatchObject({
        filepath: slides[0],
        content: 'First',
      });
    },
  );

  it('refuses a save while the course is read again', async () => {
    commitRemote(slides[0], incomingText);
    let refusal: unknown;
    const stale = editor().courseData;
    const isDone = afterReading(slides[0], incomingText, async () => {
      refusal = await git
        .syncCurrentCourseWithGit(stale)
        .catch((error: unknown) => error);
    });

    expect(await pull()).toBeNull();

    expect(isDone()).toBe(true);
    expect(refusal).toEqual(new AuthorError(pullRunningMessage));
    expect(readProjectFile(slides[0])).toBe(incomingText);
  });

  it('opens a course with its new text when a pull ran while it was read', async () => {
    const file = slides[0].replace('course/', 'other/');
    commitRemote(file, incomingText);
    let failure: unknown = 'not started';
    afterReading(file, 'First', async () => {
      failure = await git
        .handlePull({
          repoUsername: '',
          repoPassword: '',
          allowConflicts: false,
        })
        .then(
          () => null,
          (error: unknown) => error,
        );
    });

    await run(() => git.handleLoadCourse('other'));

    expect(failure).toBeNull();
    expect(selected()).toBe('other');
    expect(openSlide()).toMatchObject({
      filepath: file,
      content: incomingText,
    });
  });

  describe('when another course is changed while it is read', () => {
    const other = () => slides[0].replace('course/', 'other/');
    /** Every text of the other course that the Designer had, in order. */
    let shown: unknown[];
    let stopWatching: () => void;

    beforeEach(() => {
      shown = [];
      stopWatching = store.subscribe(() => {
        const { courseSource, isChangingFiles } = editor();
        if (courseSource?.basePath !== 'other' || isChangingFiles) return;
        const { content } = openSlide();
        if (shown.at(-1) !== content) shown.push(content);
      });
    });
    afterEach(() => stopWatching());

    /** Opens the other course, and saves it with more text of the author. */
    const openAndSave = async (text: string) => {
      await run(() => git.handleLoadCourse('other'));
      expect(selected()).toBe('other');
      expect(shown).toEqual([text]);
      expect(await editAndSave()).toBeNull();
      expect(readProjectFile(other())).toBe(`${text}${added}`);
    };

    it('shows only the text of a save in Project Files', async () => {
      const isDone = afterReading(other(), 'First', () =>
        git.handleUpdateFile(other(), ownText),
      );

      await openAndSave(ownText);

      expect(isDone()).toBe(true);
    });

    it('waits for a save in Project Files that is still being written', async () => {
      const { promises } = fs.fs;
      const { writeFile } = promises;
      let write: () => void = () => undefined;
      const written = new Promise<void>((resolve) => (write = resolve));
      jest
        .spyOn(promises, 'writeFile')
        .mockImplementation(async (...args: Parameters<typeof writeFile>) => {
          if (String(args[0]) === `${dir}/${other()}`) await written;
          return Reflect.apply(writeFile, promises, args);
        });
      let saving: Promise<void> | undefined;
      afterReading(other(), 'First', async () => {
        saving = git.handleUpdateFile(other(), ownText);
        // The read ends long before the write does.
        setTimeout(write, 200);
      });

      await run(() => git.handleLoadCourse('other'));
      await run(() => saving);

      expect(saving).toBeDefined();
      expect(readProjectFile(other())).toBe(ownText);
      expect(shown).toEqual([ownText]);
    });

    it('waits for a save that starts while another one is being written', async () => {
      const { promises } = fs.fs;
      const { writeFile } = promises;
      const release = new Map<string, () => void>();
      jest
        .spyOn(promises, 'writeFile')
        .mockImplementation(async (...args: Parameters<typeof writeFile>) => {
          if (String(args[0]) === `${dir}/${other()}`) {
            await new Promise<void>((resolve) =>
              release.set(String(args[1]), resolve),
            );
          }
          return Reflect.apply(writeFile, promises, args);
        });
      const saves: Promise<void>[] = [];
      const save = (text: string) =>
        saves.push(git.handleUpdateFile(other(), text));
      afterReading(other(), 'First', async () => {
        save('Saved first');
        setTimeout(() => {
          save(ownText);
          release.get('Saved first')?.();
        }, 200);
        // A read after the first save ends long before this write does.
        setTimeout(() => release.get(ownText)?.(), 600);
      });

      await run(() => git.handleLoadCourse('other'));
      await run(() => Promise.all(saves));

      expect(saves).toHaveLength(2);
      expect(readProjectFile(other())).toBe(ownText);
      expect(shown).toEqual([ownText]);
    });

    it('shows only the text of a revert', async () => {
      await run(() => fs.updateFile(project, other(), ownText));
      const isDone = afterReading(other(), ownText, async () =>
        git.handleRevertFile(other()),
      );

      await openAndSave('First');

      expect(isDone()).toBe(true);
    });

    it('shows only the text of a pull', async () => {
      commitRemote(other(), incomingText);
      const isDone = afterReading(other(), 'First', () =>
        git.handlePull({
          repoUsername: '',
          repoPassword: '',
          allowConflicts: false,
        }),
      );

      await openAndSave(incomingText);

      expect(isDone()).toBe(true);
    });
  });

  it('refuses a change in Project Files while a reset replaces the files', async () => {
    const target = await branchTip();
    await run(() => commitOwn(slides[0], ownText));
    await run(() => git.handleLoadCourse('course'));
    let refusal: unknown;
    const isDone = afterReading(slides[0], 'First', async () => {
      refusal = await git
        .handleUpdateFile(slides[0], ownText)
        .catch((error: unknown) => error);
    });

    expect(await failureOf(() => git.handleGitCommitReset(target))).toBeNull();

    expect(isDone()).toBe(true);
    expect(refusal).toEqual(new AuthorError(filesChangingMessage));
    expect(readProjectFile(slides[0])).toBe('First');
  });

  describe('with text that is not saved', () => {
    const typed = 'Typed by the author';
    let isUnsaved: boolean;
    let forget: () => void;
    let before: string;

    beforeEach(async () => {
      isUnsaved = true;
      forget = registerUnsavedText({
        isUnsaved: () => isUnsaved,
        texts: () => [{ name: slides[0], text: typed }],
      });
      before = await branchTip();
      commitRemote(slides[0], incomingText);
    });
    afterEach(() => forget());

    it('stops a pull before it asks the remote', async () => {
      const answer = jest.fn(serveRemote);
      Object.defineProperty(globalThis, 'fetch', {
        value: answer,
        configurable: true,
      });

      expect(await pull()).toEqual(new AuthorError(unsavedTextMessage));

      expect(answer).not.toHaveBeenCalled();
      expect(await branchTip()).toBe(before);
    });

    it('stops a pull when the author types before the remote answers', async () => {
      isUnsaved = false;
      Object.defineProperty(globalThis, 'fetch', {
        value: (...args: Parameters<typeof serveRemote>) => {
          isUnsaved = true;
          return serveRemote(...args);
        },
        configurable: true,
      });
      const revision = lessons.editorRevision;

      expect(await pull()).toEqual(new AuthorError(unsavedTextMessage));

      expect(await branchTip()).toBe(before);
      expect(readProjectFile(slides[0])).toBe('First');
      expect(lessons.editorRevision).toBe(revision);
    });

    it('stops a reset', async () => {
      await run(() => commitOwn(slides[0], ownText));

      expect(await failureOf(() => git.handleGitCommitReset(before))).toEqual(
        new AuthorError(unsavedTextMessage),
      );

      expect(readProjectFile(slides[0])).toBe(ownText);
    });
  });

  it.each([
    ['a pull', () => pull()],
    ['a revert', () => failureOf(async () => git.handleRevertFile(slides[1]))],
    [
      'a reset',
      async () => {
        const [, first] = await isomorphicGit.log({ ...repo(), depth: 2 });
        return failureOf(() => git.handleGitCommitReset(first.oid));
      },
    ],
  ])('stops %s while the open file has unsaved text', async (_action, act) => {
    await run(() => git.handleNavToFile(slides[0]));
    await run(() => fs.updateFile(project, slides[1], ownText));
    const field = screen.getByLabelText('open file');
    expect(field).toHaveProperty('value', 'First');
    fireEvent.change(field, { target: { value: 'Typed in the file' } });
    commitRemote(slides[0], incomingText);
    const before = await branchTip();

    expect(await act()).toEqual(new AuthorError(unsavedFileMessage));

    expect(field).toHaveProperty('value', 'Typed in the file');
    expect(await branchTip()).toBe(before);
    expect(readProjectFile(slides[0])).toBe('First');
    expect(readProjectFile(slides[1])).toBe(ownText);
  });

  describe('with text in the course that is not saved', () => {
    const answer = 'Written by the author';

    beforeEach(() =>
      run(() => {
        store.dispatch(saveSlideContent({ position: 0, content: answer }));
        store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
      }),
    );

    it.each([
      ['a pull', () => pull()],
      ['a remove', () => failureOf(() => git.handleRemoveFile(slide))],
    ])('stops %s, and saves the text after that', async (_action, act) => {
      commitRemote('notes.md', incomingText);

      expect(await act()).toEqual(new AuthorError(unsavedTextMessage));

      expect(readProjectFile(slide)).toBe('The first text');
      expect(openSlide().content).toBe(answer);
      expect(
        await failureOf(() =>
          git.syncCurrentCourseWithGit(editor().courseData),
        ),
      ).toBeNull();
      expect(readProjectFile(slides[0])).toBe(answer);
      expect(editor().dirtyDisplay).toBe(0);
    });
  });

  it('stops a pull for text typed before a save that left it out', async () => {
    commitRemote(slides[0], incomingText);
    await run(() => {
      lessons.addEditor({
        current: { getMarkdown: () => ownText } as never,
        hasEdit: () => true,
      });
      store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
    });

    // This saves without the text on the screen. The menu stores that
    // text before it shows Version Control.
    expect(await failureOf(() => lessons.saveCourseFile())).toBeNull();
    expect(readProjectFile(slides[0])).toBe('First');
    await run(() => {
      expect(lessons.saveSlide()).toBe(true);
    });
    // A pull refuses changed files, so the author commits that save first.
    await operations.gitStageFile(project, 'course/RC5.yaml');
    await operations.gitCommit(project, 'Own', author.email, author.name);

    const failure = await pull();
    expect(openSlide().content).toBe(ownText);
    expect(failure).toEqual(new AuthorError(unsavedTextMessage));
    expect(readProjectFile(slides[0])).toBe('First');

    expect(await failureOf(() => lessons.saveCourseFile())).toBeNull();
    expect(readProjectFile(slides[0])).toBe(ownText);
    expect(editor().dirtyDisplay).toBe(0);
  });

  it('hides the Designer and refuses a new slide text during a pull', async () => {
    commitRemote(slides[0], incomingText);
    let refusal: unknown;
    const replaceText = jest.fn();
    let shown: string | null = null;
    const isDone = afterReading(slides[0], incomingText, async () => {
      const page = document.createElement('div');
      const root = createRoot(page);
      // The pull runs inside act, which would show the page only after it.
      flushSync(() =>
        root.render(
          <Provider store={store}>
            <GitContext.Provider value={git}>
              <RC5VisualEditor />
            </GitContext.Provider>
          </Provider>,
        ),
      );
      shown = page.textContent;
      root.unmount();
      lessons.addEditor({ current: {} as never, replaceText });
      refusal = await lessons.replaceSlideText(ownText);
      lessons.removeEditor();
    });

    expect(await pull()).toBeNull();

    expect(isDone()).toBe(true);
    expect(shown).toBe(filesChangingMessage);
    expect(refusal).toEqual({ status: 'refused', reason: pullRunningMessage });
    expect(replaceText).not.toHaveBeenCalled();
    expect(openSlide().content).toBe(incomingText);
  });

  it('stops a pull while the last save is not finished', async () => {
    commitRemote(slides[0], incomingText);
    const failure = failWritesOf(`${dir}/course/RC5.yaml`);
    expect(await editAndSave()).not.toBeNull();
    failure.mockRestore();

    // The browser takes back a failed save, so only the text is unsaved there.
    expect(await pull()).toEqual(
      new AuthorError(
        fileSystemType === fsType.inBrowser
          ? unsavedTextMessage
          : unfinishedSaveMessage,
      ),
    );

    expect(readProjectFile(slides[0])).toBe(`First${added}`);
    expect(openSlide().content).toBe(`First${added}`);
  });

  describe.each([
    ['a slide', () => slides[0], () => [ownText, incomingText]],
    [
      'the course file',
      () => 'course/RC5.yaml',
      () => [retitle('Own title'), retitle('Remote title')],
    ],
  ])('after a pull that left conflicts in %s', (_part, fileOf, textsOf) => {
    let file: string;
    let own: string;
    let tip: string;
    let conflicts: ReturnType<typeof readProjectFile>;
    const message = courseConflictsMessage('course');

    beforeEach(async () => {
      file = fileOf();
      const [ownVersion, remoteVersion] = textsOf();
      own = ownVersion;
      commitRemote(file, remoteVersion);
      await run(() => commitOwn(file, own));
      tip = await branchTip();
      expect(await pull(true)).toBeInstanceOf(Error);
      conflicts = readProjectFile(file);
      expect(conflicts).toContain('<<<<<<<');
    });

    it('closes the course and says why', async () => {
      expect(editor().closedMessage).toBe(message);
      expect(await screen.findByText(message)).toBeTruthy();
      expect(selected()).toBe('course');
      expect(git.availableCourses).toContainEqual(
        expect.objectContaining({ basePath: 'course' }),
      );
    });

    it('refuses a save and leaves the conflicts', async () => {
      expect(
        await failureOf(() =>
          git.syncCurrentCourseWithGit(editor().courseData),
        ),
      ).toEqual(new AuthorError(otherCourseOpenMessage));
      expect(readProjectFile(file)).toBe(conflicts);
    });

    it('says why again when the author chooses the course', async () => {
      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toEqual(new AuthorError(message));
      expect(editor().closedMessage).toBe(message);
    });

    it('opens another course that the author chooses', async () => {
      await run(() => git.handleLoadCourse('other'));
      expect(selected()).toBe('other');
      expect(openSlide().content).toBe('First');
      expect(editor().closedMessage).toBeUndefined();

      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toEqual(new AuthorError(message));
      expect(selected()).toBe('other');
      expect(openSlide().content).toBe('First');
    });

    it('keeps the course closed when the project is opened again', async () => {
      cleanup();
      await openCourseProject();
      await run(() => store.dispatch(changeViewMode(ViewModeEnum.Designer)));

      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toEqual(new AuthorError(message));
      await failureOf(() => git.syncCurrentCourseWithGit(editor().courseData));
      expect(readProjectFile(file)).toBe(conflicts);
    });

    it('opens the course again after Merge Changes', async () => {
      await run(() => git.handleUpdateFile(file, own));
      await run(() => git.handleStageFile(file));
      expect(editor().closedMessage).toBe(message);

      expect(await failureOf(() => git.handleResolveMerge())).toBeNull();

      expect(editor().closedMessage).toBeUndefined();
      expect(await editAndSave()).toBeNull();
      expect(readProjectFile(slides[0])).toBe(
        `${file === slides[0] ? own : 'First'}${added}`,
      );
    });

    it('opens the course again after the merge is left', async () => {
      expect(await failureOf(() => git.handleGitCommitReset(tip))).toBeNull();

      expect(editor().closedMessage).toBeUndefined();
      expect(readProjectFile(file)).toBe(own);
      expect(await editAndSave()).toBeNull();
      expect(readProjectFile(slides[0])).toBe(
        `${file === slides[0] ? own : 'First'}${added}`,
      );
    });
  });

  describe('after a pull that left conflicts in a slide that both sides added', () => {
    const file = 'course/lesson/added.md';
    const listed = () =>
      git.modifiedFiles.filter(({ name }) => name === file).length;

    beforeEach(async () => {
      commitRemote(file, incomingText);
      await run(() => commitOwn(file, ownText));
      expect(await pull(true)).toBeInstanceOf(Error);
      expect(readProjectFile(file)).toContain('<<<<<<<');
    });

    it.each([
      ['their own version', ownText],
      ['the version of the remote', incomingText],
      ['both texts', `${ownText}\n${incomingText}`],
    ])('lists it until the author has staged %s', async (_kept, text) => {
      await run(() => git.handleUpdateFile(file, text));
      expect(listed()).toBe(1);
      expect(git.canStage).toBe(true);
      await run(() => git.handleReadStatus());
      expect(listed()).toBe(1);
      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toEqual(new AuthorError(courseConflictsMessage('course')));

      expect(await failureOf(() => git.handleStageAll(true))).toBeNull();
      expect(git.canStage).toBe(false);
      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toBeNull();
      expect(await failureOf(() => git.handleResolveMerge())).toBeNull();

      expect(await editAndSave()).toBeNull();
      expect(readProjectFile(slides[0])).toBe(`First${added}`);
      expect(readProjectFile(file)).toBe(text);
    });

    it('lists their own version until its row is staged', async () => {
      await run(() => git.handleUpdateFile(file, ownText));
      await run(() => git.handleStageFile(file));

      expect(listed()).toBe(0);
      await run(() => git.handleReadStatus());
      expect(listed()).toBe(0);
      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toBeNull();
    });
  });

  it('lists a slide with the text from before both changes until it is staged', async () => {
    commitRemote(slides[0], incomingText);
    await run(() => commitOwn(slides[0], ownText));
    expect(await pull(true)).toBeInstanceOf(Error);

    await run(() => git.handleUpdateFile(slides[0], 'First'));
    expect(git.canStage).toBe(true);
    await run(() => git.handleReadStatus());
    expect(git.canStage).toBe(true);

    expect(await failureOf(() => git.handleStageAll(true))).toBeNull();
    expect(
      await failureOf(async () => git.handleLoadCourse('course')),
    ).toBeNull();
  });

  it('opens the course once the author deletes a file again that the remote changed', async () => {
    const file = 'course/lesson/extra.md';
    commitRemote(file, 'Base');
    expect(await pull()).toBeNull();
    commitRemote(file, incomingText);
    await run(() => git.handleRemoveFile(file));
    await run(() => git.handleStageAll(true));
    await run(() =>
      operations.gitCommit(project, 'Own', author.email, author.name),
    );
    expect(await pull(true)).toBeInstanceOf(Error);
    expect(await failureOf(async () => git.handleLoadCourse('course'))).toEqual(
      new AuthorError(courseConflictsMessage('course')),
    );

    expect(await failureOf(() => git.handleRemoveFile(file))).toBeNull();

    // Git still holds the text of the remote until the merge is finished.
    expect(git.modifiedFiles).toEqual([
      { name: file, status: 'added_then_deleted' },
    ]);
    expect(
      await failureOf(async () => git.handleLoadCourse('course')),
    ).toBeNull();
    expect(await failureOf(() => git.handleResolveMerge())).toBeNull();
    const { commit } = await isomorphicGit.readCommit({
      ...repo(),
      oid: await branchTip(),
    });
    expect(commit.parent).toHaveLength(2);
    expect(
      await isomorphicGit.listFiles({ ...repo(), ref: 'HEAD' }),
    ).not.toContain(file);
    expect(volume.existsSync(`${dir}/${file}`)).toBe(false);
    expect(git.modifiedFiles).toEqual([]);
  });

  it('opens a course with a link to a file that is not there', async () => {
    volume.symlinkSync('missing.md', `${dir}/course/lesson/link.md`);

    expect(
      await failureOf(async () => git.handleLoadCourse('course')),
    ).toBeNull();

    expect(editor().closedMessage).toBeUndefined();
    expect(await editAndSave()).toBeNull();
    expect(readProjectFile(slides[0])).toBe(`First${added}`);
  });

  it.each([
    ['is gone', false],
    ['is gone for a moment', true],
  ])(
    'closes a course of which a listed slide %s when it is looked up',
    async (_what, isBackAtOnce) => {
      const path = `${dir}/${slides[1]}`;
      const text = readProjectFile(slides[1]);
      // Discovery reads the manifest before the course is read in full.
      const manifest = 'course/RC5.yaml';
      const discovered = afterReading(
        manifest,
        String(readProjectFile(manifest)),
        async () => undefined,
      );
      const { promises } = fs.fs;
      const { stat, lstat } = promises;
      let removed = false;
      const remove = jest
        .spyOn(promises, 'stat')
        .mockImplementation((...args: Parameters<typeof stat>) => {
          if (!removed && discovered() && String(args[0]) === path) {
            volume.rmSync(path);
            removed = true;
          }
          return Reflect.apply(stat, promises, args);
        });
      const lookup = jest
        .spyOn(promises, 'lstat')
        .mockImplementation((...args: Parameters<typeof lstat>) => {
          if (isBackAtOnce && String(args[0]) === path) {
            volume.writeFileSync(path, text);
          }
          return Reflect.apply(lstat, promises, args);
        });

      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toEqual(new AuthorError(courseUnreadableMessage('course')));

      expect(editor().closedMessage).toBe(courseUnreadableMessage('course'));
      expect(
        await failureOf(() =>
          git.syncCurrentCourseWithGit(editor().courseData),
        ),
      ).toBeInstanceOf(AuthorError);
      lookup.mockRestore();
      remove.mockRestore();
      expect(removed).toBe(true);
      expect(volume.existsSync(path)).toBe(isBackAtOnce);

      volume.writeFileSync(path, text);
      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toBeNull();
      expect(await editAndSave()).toBeNull();
      expect(readProjectFile(slides[0])).toBe(`First${added}`);
    },
  );

  describe('after a pull with conflicts of which the check fails', () => {
    const message = courseUncheckedMessage('course', 'The disk failed');
    let conflicts: ReturnType<typeof readProjectFile>;
    const pullConflicts = async () => {
      commitRemote(slides[0], incomingText);
      await run(() => commitOwn(slides[0], ownText));
      expect(await pull(true)).toBeInstanceOf(Error);
      conflicts = readProjectFile(slides[0]);
      expect(conflicts).toContain('<<<<<<<');
    };

    it.each(['MERGE_HEAD', 'index'])(
      'keeps the course closed while %s cannot be read',
      async (name) => {
        let isPulled = false;
        const endFailure = failReadsOf(
          `${gitdir}/${name}`,
          'readFile',
          // The pull needs the index before it has written the conflicts.
          () => {
            isPulled ||= String(readProjectFile(slides[0])).includes('<<<<<<<');
            return isPulled && volume.existsSync(`${gitdir}/MERGE_HEAD`);
          },
        );
        await pullConflicts();

        expect(editor().closedMessage).toBe(message);
        expect(
          await failureOf(() =>
            git.syncCurrentCourseWithGit(editor().courseData),
          ),
        ).toEqual(new AuthorError(otherCourseOpenMessage));
        expect(readProjectFile(slides[0])).toBe(conflicts);

        expect(
          await failureOf(async () => git.handleLoadCourse('course')),
        ).toEqual(new AuthorError(message));
        endFailure();
        expect(
          await failureOf(async () => git.handleLoadCourse('course')),
        ).toEqual(new AuthorError(courseConflictsMessage('course')));
      },
    );

    it('keeps the course closed when nothing notes the merge', async () => {
      await pullConflicts();
      volume.unlinkSync(`${gitdir}/MERGE_HEAD`);

      const refusal = new AuthorError(courseConflictsMessage('course'));
      expect(
        await failureOf(async () => git.handleLoadCourse('course')),
      ).toEqual(refusal);
      cleanup();
      await openCourseProject();
      await run(() => store.dispatch(changeViewMode(ViewModeEnum.Designer)));
      expect(editor().closedMessage).toBe(refusal.message);

      await run(() => git.handleUpdateFile(slides[0], ownText));
      await run(() => git.handleStageFile(slides[0]));
      await run(() => git.handleLoadCourse('course'));
      expect(await editAndSave()).toBeNull();
      expect(readProjectFile(slides[0])).toBe(`${ownText}${added}`);
    });
  });

  it('says why a course with a Git index that cannot be read is closed, and advises no repair', async () => {
    const good = volume.readFileSync(`${gitdir}/index`);
    volume.writeFileSync(`${gitdir}/index`, 'no index');

    const refusal = await failureOf(async () => git.handleLoadCourse('course'));

    expect(refusal).toBeInstanceOf(AuthorError);
    const { message } = refusal as AuthorError;
    expect(message).toBe(editor().closedMessage);
    expect(message).toContain(
      'The check changed no file. Its reason: Invalid dircache magic file number',
    );
    expect(message).toContain('in Project Files');
    expect(message).toContain('in Changes');
    expect(message).toContain('course menu at the top');
    expect(message).not.toMatch(/delet|remov|reset|\.rapid-git|\/index/i);

    volume.writeFileSync(`${gitdir}/index`, good);
    expect(
      await failureOf(async () => git.handleLoadCourse('course')),
    ).toBeNull();
    expect(await editAndSave()).toBeNull();
    expect(readProjectFile(slides[0])).toBe(`First${added}`);
  });

  it('saves nothing over the files of a pull that could not note its merge', async () => {
    commitRemote(slides[0], incomingText);
    await run(() => commitOwn(slides[0], ownText));
    const failure = failWritesOf(`${gitdir}/MERGE_HEAD`);
    expect(await pull(true)).toBeInstanceOf(Error);
    failure.mockRestore();
    const pulled = readProjectFile(slides[0]);

    expect(pulled).toContain('<<<<<<<');
    expect(editor().closedMessage).toBe(courseConflictsMessage('course'));

    expect(await editAndSave().catch((error: unknown) => error)).not.toBeNull();

    expect(readProjectFile(slides[0])).toBe(pulled);
  });

  const actions: [string, string, () => Promise<unknown>][] = [
    [
      'a reset to a commit',
      'First',
      async () => {
        const target = await branchTip();
        await run(() => commitOwn(slides[0], ownText));
        await run(() => git.handleLoadCourse('course'));
        return failureOf(() => git.handleGitCommitReset(target));
      },
    ],
    [
      'a revert of the slide',
      'First',
      async () => {
        await run(() => git.handleUpdateFile(slides[0], ownText));
        await run(() => git.handleLoadCourse('course'));
        return failureOf(async () => git.handleRevertFile(slides[0]));
      },
    ],
    [
      'applying a stash',
      ownText,
      async () => {
        await run(() => git.handleUpdateFile(slides[0], ownText));
        await run(() => git.handleGitStashChanges());
        await run(() => git.handleLoadCourse('course'));
        return failureOf(() => git.handleGitStashPopChanges());
      },
    ],
  ];

  it.each(actions)(
    'keeps the result of %s in a save',
    async (_action, text, act) => {
      expect(await act()).toBeNull();
      expect(readProjectFile(slides[0])).toBe(text);

      expect(await editAndSave()).toBeNull();

      expect(readProjectFile(slides[0])).toBe(`${text}${added}`);
    },
  );

  it('does not write the text of a removed slide back in a save', async () => {
    expect(await failureOf(() => git.handleRemoveFile(slides[0]))).toBeNull();
    expect(volume.existsSync(`${dir}/${slides[0]}`)).toBe(false);

    expect(await editAndSave()).toBeNull();

    expect(readProjectFile(slides[0])).toBe(added);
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
        await operations.gitPull(project, 'work', '', '', false, target);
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
        .gitPull(project, 'work', '', '', rules.attemptMerge, target)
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
  const pullRemote = () =>
    operations.gitPull(project, 'work', '', '', false, target);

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
    expect(
      await operations.gitPull(project, 'work', '', '', true, target),
    ).toEqual({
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
    expect(
      await operations.gitPull(project, 'work', '', '', true, target),
    ).toEqual({
      status: 'pulled',
    });
    commitRemote('added.md', 'added');
    commitRemote('closing.md', null);
    commitRemote(slide, 'The later text of the remote');
    await commitOwn(slide, 'The later text of the author');
    expect(
      await operations.gitPull(project, 'work', '', '', true, target),
    ).toEqual({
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

  it('counts no more as staged by the app when another program undoes it', async () => {
    await finish();
    const ref = 'refs/heads/work';
    await isomorphicGit.writeRef({ ...repo(), ref, value: own, force: true });

    expect(
      await operations.gitCommit(
        project,
        'Save',
        author.email,
        author.name,
        'save',
      ),
    ).toMatchObject({ leftOut: expect.arrayContaining([slide]) });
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

  // An ordinary commit would hold one side only.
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
      .gitPull(project, 'work', '', '', true, target)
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
      screen.queryByText(/older version.*commit your files.*pull again/i),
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

  /** The rail of the frame, with what it says about the open project. */
  const ToolRail = () => (
    <Rail
      tools={availableTools(
        ['source-control'],
        useFixtureHost({ desktop: false }),
      )}
      isPressed={() => false}
      onTool={() => undefined}
      onSettings={() => undefined}
      onShortcuts={() => undefined}
      git={gitIndicator(useContext(GitContext))}
    />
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
        <ToolRail />
      </ThemeProvider>,
    );
  };
  const expectNoPushConfirmed = () => {
    expect(screen.queryByText(/Couldn't check Git status/)).toBeNull();
    expect(screen.queryByLabelText(/status unavailable/)).toBeNull();
    expect(screen.getByText('No push confirmed yet')).toBeTruthy();
    expect(
      screen.getByLabelText('Source Control, no push confirmed yet'),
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
    expect(screen.queryByLabelText(/No push confirmed yet/i)).toBeNull();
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

  it('does not take a pull as contact with a separate push address', async () => {
    await cloneProject();
    await openProject();
    expect(await pull()).toBeNull();
    expect(git.readProjectFacts().pushed).toMatchObject({ value: true });

    await isomorphicGit.setConfig({
      ...repo(),
      path: 'remote.origin.pushurl',
      value: 'https://fixture.test/review.git',
    });
    const expectUnknown = () => {
      expect(git.readProjectFacts()).toMatchObject({
        unpushed: { kind: 'unknown' },
        pushed: { kind: 'unknown' },
      });
      expect(screen.queryByText(/Couldn't check Git status/)).toBeNull();
      expect(pushButton()).toHaveProperty('disabled', false);
    };
    await run(() => git.handleReadStatus());
    expectUnknown();
    expect(await pull()).toBeNull();
    expectUnknown();
  });

  it.each([
    ['another address', 'https://fixture.test/other.git', null],
    ['an unclear address', 'https://fixture.test/review.git?to=other', null],
    ['a user name', 'https://author@fixture.test/review.git', 0],
  ])(
    'keeps a push as proof only for its own address: %s',
    async (_name, value, count) => {
      const setPushAddress = (address: string) =>
        isomorphicGit.setConfig({
          ...repo(),
          path: 'remote.origin.pushurl',
          value: address,
        });
      remoteGit('config', 'receive.denyCurrentBranch', 'ignore');
      const before = remoteGit('rev-parse', 'work');
      await cloneProject();
      await setPushAddress('https://fixture.test/review.git');
      await commitOwn(slide, ownText);
      await openProject();
      expect(await push()).toBeNull();
      expect(remoteGit('rev-parse', 'work')).toBe(await branchTip());
      expect(git.unpushedCommits).toBe(0);

      // The address that a pull reads never got the commit.
      remoteGit('update-ref', 'refs/heads/work', before);
      await setPushAddress(value);
      const expectCount = () => {
        expect(git.unpushedCommits).toBe(count);
        expect(git.readProjectFacts().pushed.kind).toBe(
          count === null ? 'unknown' : 'known',
        );
        expect(pushButton()).toHaveProperty('disabled', count === 0);
      };
      await run(() => git.handleReadStatus());
      expectCount();
      expect(await pull()).toBeNull();
      expectCount();
    },
  );

  it('keeps the time of a fetch whose commits were not taken over', async () => {
    await cloneProject();
    await commitOwn(slide, ownText);
    await openProject();
    commitRemote(slide, 'The text of the remote');
    const before = Date.now();

    expect(await pull()).toBeNull();
    expect(git.pullReview.status).toBe('open');

    const { pushed } = git.readProjectFacts();
    expect(pushed).toMatchObject({ kind: 'known', value: false });
    expect(pushed.kind === 'known' && pushed.at).toBeGreaterThanOrEqual(before);
  });
});

it('keeps a folder in the way of the sandbox and names it', async () => {
  jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => fs.fs));
  volume.mkdirSync('/inBrowser/Sandbox');
  volume.writeFileSync('/inBrowser/Sandbox/lesson.md', 'Original');
  const before = volume.toJSON();
  openEditor();
  expect(await failureOf(() => git.openSandbox())).toMatchObject({
    message: expect.stringContaining('"Sandbox"'),
  });
  expect(volume.toJSON()).toEqual(before);
});

// An older version could leave its setup folder behind when it was stopped.
const leftGitData = {
  '.rapid-git/.gitignore': '*\n',
  '.rapid-git/HEAD': 'ref: refs/heads/old\n',
};
it.each([
  ['an empty one', {}],
  ['one with only Git data', leftGitData],
  ['one with half a course', { ...leftGitData, 'sandbox/RC5.yaml': 'Half' }],
])(
  'makes the sandbox beside a left setup folder: %s',
  async (_which, content) => {
    jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => fs.fs));
    const setup = '/inBrowser/.sandbox-setup';
    volume.mkdirSync(setup);
    volume.fromJSON(content, setup);
    const left = volume.toJSON(setup);
    openEditor();

    await run(() => git.openSandbox());

    const sandbox = {
      repoName: sandBoxName,
      fileSystemType: fsType.inBrowser,
    };
    const sandboxDir = getRepoPath(sandbox);
    expect(await operations.getCurrentGitBranch(sandbox)).toBe('main');
    expect(
      volume.readFileSync(`${sandboxDir}/sandbox/RC5.yaml`, 'utf8'),
    ).toContain('https://example.com/getting-started/');
    expect(volume.toJSON(setup)).toEqual(left);

    volume.writeFileSync(`${sandboxDir}/notes.md`, 'My text');
    await run(() => git.openSandbox());
    expect(volume.readFileSync(`${sandboxDir}/notes.md`, 'utf8')).toBe(
      'My text',
    );
  },
);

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
