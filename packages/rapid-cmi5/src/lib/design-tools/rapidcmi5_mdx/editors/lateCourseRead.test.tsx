import { useContext } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import {
  commonAppReducer,
  commonAppTransReducer,
  defaultCourseData,
} from '@rapid-cmi5/ui';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import { ElectronEventsBridge } from '../../../app/ElectronEventBridge';
import { PartialSaveError } from '../../../services/course/partialSaveError';
import courseBuilder, {
  changeViewMode,
  handleCacheChange,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  selectCourse,
  setCurrentFileSystemType,
  setCurrentRepo,
} from '../../../state/store/repoManagerReducer';
import { ViewModeEnum } from '../../../state/dialogs/CourseBuilderTypes';
import {
  courseConflictsMessage,
  courseUnreadableMessage,
} from '../../../services/course/messages';
import { getFailedMergePath } from '../../../services/git/gitMetadata';
import { AuthorError } from '../../../services/course/authorError';
import { StorageChangedError } from '../../../services/storage/browserStore';
import type { GitFS } from '../../../services/storage/fileSystem';
import {
  GitContext,
  GitContextProvider,
} from '../../../state/session/GitContext';
import { createNewFsInstance } from '../../../services/storage/gitFsInstance';
import { GitOperations } from '../../../services/git/gitOperations';
import {
  RC5Context,
  RC5ContextProvider,
} from '../../../state/course/RC5Context';
import RC5VisualEditor from './RC5VisualEditor';

// The real text editor does not run in Jest. A text field takes its place with
// the same ref, and everything around it is real.
jest.mock('@mdxeditor/editor', () => {
  const { forwardRef, useImperativeHandle, useRef } =
    jest.requireActual<typeof import('react')>('react');
  const createPlugin = () => () => ({});
  return {
    ...Object.fromEntries(
      [
        'toolbarPlugin',
        'listsPlugin',
        'linkPlugin',
        'thematicBreakPlugin',
        'codeBlockPlugin',
        'directivesPlugin',
        'frontmatterPlugin',
        'quotePlugin',
      ].map((name) => [name, createPlugin()]),
    ),
    realmPlugin: createPlugin,
    Cell: () => ({}),
    Signal: () => ({}),
    Action: () => ({}),
    MDXEditor: forwardRef<
      { getMarkdown: () => string },
      { onChange: (text: string) => void }
    >(function TextField({ onChange }, ref) {
      const field = useRef<HTMLTextAreaElement>(null);
      useImperativeHandle(ref, () => ({
        getMarkdown: () => field.current?.value ?? '',
        setMarkdown: (text: string) => {
          if (field.current) field.current.value = text;
        },
        focus: () => undefined,
      }));
      return (
        <textarea
          ref={field}
          aria-label="slide"
          onChange={(event) => onChange(event.target.value)}
        />
      );
    }),
  };
});
jest.mock('../toolbar/RapidCmi5Toolbar', () => ({
  RapidCmi5Toolbar: () => null,
}));
jest.mock('../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'training', fileSystemType: fsType.localFileSystem };
const folder = '/localFileSystem/training';
const slidePath = `${folder}/first/introduction/slide-1.md`;
const courseFile = `${folder}/first/RC5.yaml`;

type EditorState = ReturnType<typeof courseBuilder>;

const createStore = (editor?: EditorState) =>
  configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
    preloadedState: editor && { courseBuilder: editor },
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let git: React.ContextType<typeof GitContext>;
let lessons: React.ContextType<typeof RC5Context>;

const Probe = () => {
  git = useContext(GitContext);
  lessons = useContext(RC5Context);
  return null;
};

const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};
/** Gives everything that does not wait for the test the time to end. */
const settle = () => run(() => new Promise((done) => setTimeout(done, 150)));

/** How often the contents of the first course were read. */
let reads: number;
let holding: number;
let release: () => void;
/**
 * Holds what a read of the first course found until the test releases it. A
 * file that is saved meanwhile is newer than what the read found.
 */
const holdReads = (isHeld: (count: number) => boolean) => {
  const read = fs.getFolderStructure;
  const released = new Promise<void>((resolve) => (release = resolve));
  reads = 0;
  holding = 0;
  jest.spyOn(fs, 'getFolderStructure').mockImplementation(async (...args) => {
    const isOfCourse = args[1] === 'first';
    if (isOfCourse) reads += 1;
    const count = reads;
    const found = await read(...args);
    if (isOfCourse && isHeld(count)) {
      holding += 1;
      await released;
    }
    return found;
  });
};
/** Waits for held reads, but not forever, as the course can be read less often. */
const untilHeld = async (expected = 1) => {
  for (let tries = 0; tries < 10 && holding < expected; tries += 1) {
    await settle();
  }
};
const releaseReads = async () => {
  await run(() => release());
  await settle();
};

const createFirstCourse = async () => {
  await run(() =>
    git.handleCreateCourse({
      courseName: 'first',
      courseDescription: '',
      courseId: 'https://example.com/first',
      firstAuName: 'Introduction',
    }),
  );
  await settle();
};
const chooseCourse = () => git.handleLoadCourse('first');

/**
 * Opens the project from the list, where its course is selected first. The
 * author sees the slide of the last time while the course is read once more.
 */
const openProject = async () => {
  store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  await git.openLocalRepo();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
};

const savedText = () => volume.readFileSync(slidePath, 'utf8');
const shownText = () =>
  store.getState().courseBuilder.courseData.blocks[0].aus[0].slides[0].content;
const type = (text: string) =>
  fireEvent.change(screen.getByLabelText('slide'), { target: { value: text } });
/** Stores the open slide, as the Save Files button does before its dialog. */
const openSaveDialog = () =>
  act(() => {
    expect(lessons.saveSlide()).toBe(true);
  });
const typeAndSave = async (text: string) => {
  type(text);
  openSaveDialog();
  await run(() => lessons.saveCourseFile());
  expect(savedText()).toBe(text);
};
/** Saves and gives the error, or null when the save succeeds. */
const failureOfSave = async () => {
  let failure: unknown = null;
  openSaveDialog();
  await run(() =>
    lessons.saveCourseFile().catch((error: unknown) => (failure = error)),
  );
  return failure;
};
const originalEvents = window.electronEvents;
let electronEvents: { on: jest.Mock; send: jest.Mock };
/** Saves as the assistant does, and gives the answer that it gets. */
const saveAsAssistant = async () => {
  const saves = electronEvents.on.mock.calls.filter(
    ([name]) => name === 'course:saveCourse',
  );
  const save = saves[saves.length - 1][1];
  openSaveDialog();
  await run(() => save({ requestId: 'id' }));
  return electronEvents.send.mock.lastCall;
};
const isUnsaved = () => store.getState().courseBuilder.dirtyDisplay > 0;
const waitForUnsavedMark = () =>
  waitFor(() => expect(isUnsaved()).toBe(true), {
    timeout: 3000,
  });

const renderEditor = () => {
  const theme = { ...createTheme(), nav: {}, button: {}, input: {} };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <GitContextProvider>
          <RC5ContextProvider>
            <RC5VisualEditor />
            <ElectronEventsBridge />
            <Probe />
          </RC5ContextProvider>
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
};
const newStore = (editor?: EditorState) => {
  store = createStore(editor);
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentFileSystemType(repo.fileSystemType));
  store.dispatch(setCurrentRepo(repo.repoName));
};

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  electronEvents = { on: jest.fn(), send: jest.fn() };
  window.electronEvents = electronEvents;
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(repo.repoName);
  await new GitOperations(fs).initGitRepo(repo, 'work');
  newStore();
  renderEditor();
  await settle();
});

afterEach(() => {
  jest.restoreAllMocks();
  window.electronEvents = originalEvents;
});

describe('while the files of a new course are still being read', () => {
  // The first read belongs to the creation. The course could be edited during
  // the third one, which found it as it was before the author typed.
  beforeEach(async () => {
    holdReads((count) => count === 3);
    await createFirstCourse();
  });

  it('keeps the text of two saves', async () => {
    await typeAndSave('first text');
    await releaseReads();

    expect(shownText()).toBe('first text');
    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('first text');
    await typeAndSave('second text');
  });

  it('keeps them after the course is chosen again', async () => {
    await run(chooseCourse);
    await settle();

    await typeAndSave('first text');
    await releaseReads();

    expect(shownText()).toBe('first text');
    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('first text');
    await typeAndSave('second text');
  });

  it('marks text as unsaved that is typed just before the read ends', async () => {
    type('typed text');
    await releaseReads();

    await waitForUnsavedMark();
    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('typed text');
  });

  it('saves the text for which the save dialog was already open', async () => {
    type('typed text');
    openSaveDialog();
    await releaseReads();

    await run(() => lessons.saveCourseFile());
    expect(savedText()).toBe('typed text');
  });
});

describe('while a course that is in the editor is read again', () => {
  // The second read of a project belongs to its opening, which the author waits
  // for. The numbers are those of the reads that are late.
  beforeEach(async () => {
    await createFirstCourse();
    await typeAndSave('saved text');
  });

  it.each([
    ['the same course is chosen again', chooseCourse, [1]],
    ['the same project is opened again', openProject, [1]],
    ['the same project is opened again', openProject, [1, 3]],
    ['the same project is opened again', openProject, [5]],
  ])('keeps two saves when %s, with late reads %#', async (...args) => {
    const [, open, held] = args;
    holdReads((count) => held.includes(count));
    let opening: Promise<unknown> | undefined;
    await run(() => {
      opening = open();
    });
    await untilHeld(held.length);

    await typeAndSave('first text');
    await releaseReads();
    await run(() => opening);

    expect(shownText()).toBe('first text');
    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('first text');
    await typeAndSave('second text');
  });

  it.each([
    ['project', openProject, [1, 3]],
    ['course', chooseCourse, [1]],
  ])(
    'tells the author that the files of the %s changed outside the app',
    async (_what, open, held) => {
      volume.writeFileSync(slidePath, 'changed outside');
      holdReads((count) => held.includes(count));
      let opening: Promise<unknown> | undefined;
      await run(() => {
        opening = open();
      });
      await untilHeld(held.length);
      type('typed text');
      await waitForUnsavedMark();
      await releaseReads();
      await run(() => opening);

      expect(screen.getByLabelText('slide')).toHaveProperty(
        'value',
        'typed text',
      );
      expect(isUnsaved()).toBe(true);
      expect(await failureOfSave()).toEqual(new StorageChangedError());
      expect(savedText()).toBe('changed outside');
      expect(isUnsaved()).toBe(true);

      // The author was told, so the next save is a decision.
      expect(await failureOfSave()).toBeNull();
      expect(savedText()).toBe('typed text');
    },
  );

  it.each([
    ['project', openProject, [1, 3]],
    ['course', chooseCourse, [1]],
  ])(
    'saves without a message when nothing else changed the %s',
    async (_what, open, held) => {
      holdReads((count) => held.includes(count));
      let opening: Promise<unknown> | undefined;
      await run(() => {
        opening = open();
      });
      await untilHeld(held.length);
      type('typed text');
      await waitForUnsavedMark();
      await releaseReads();
      await run(() => opening);

      expect(await failureOfSave()).toBeNull();
      expect(savedText()).toBe('typed text');
      await typeAndSave('second text');
    },
  );

  it.each([
    ['changed', 'changed outside', new StorageChangedError()],
    ['did not change', 'saved text', null],
  ])(
    'compares a course that another read has opened when its files %s',
    async (_what, outside, failure) => {
      const { courseSource } = store.getState().courseBuilder;
      holdReads((count) => count === 1);
      let opening: Promise<unknown> | undefined;
      await run(() => {
        opening = openProject();
      });
      await untilHeld();
      await waitFor(() =>
        expect(store.getState().courseBuilder.courseSource).not.toBe(
          courseSource,
        ),
      );
      type('typed text');
      await waitForUnsavedMark();
      volume.writeFileSync(slidePath, outside);
      await releaseReads();
      await run(() => opening);

      expect(await failureOfSave()).toEqual(failure);
      expect(savedText()).toBe(failure ? outside : 'typed text');
      expect(shownText()).toBe('typed text');

      expect(await failureOfSave()).toBeNull();
      expect(savedText()).toBe('typed text');
    },
  );

  it('keeps text typed a moment ago when a slower read found older files', async () => {
    volume.writeFileSync(slidePath, 'older text');
    holdReads((count) => count === 1);
    let opening: Promise<unknown> | undefined;
    await run(() => {
      opening = chooseCourse();
    });
    await untilHeld();
    volume.writeFileSync(slidePath, 'saved text');
    await run(chooseCourse);
    await settle();
    expect(shownText()).toBe('saved text');
    type('typed text');
    expect(isUnsaved()).toBe(false);
    await releaseReads();
    await run(() => opening);

    await waitForUnsavedMark();
    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('typed text');
  });

  /** Types while the course is read again, and ends that read. */
  const typeDuringRead = async (
    text: string,
    meanwhile: () => unknown = () => undefined,
  ) => {
    holdReads((count) => count === 1);
    let opening: Promise<unknown> | undefined;
    await run(() => {
      opening = chooseCourse();
    });
    await untilHeld();
    type(text);
    await waitForUnsavedMark();
    await meanwhile();
    await releaseReads();
    await run(() => opening);
  };

  it('tells the author about changed files after the assistant was refused', async () => {
    volume.writeFileSync(slidePath, 'changed outside');
    await typeDuringRead('typed text');

    const refusal = [
      'course:saveCourse:done',
      { requestId: 'id', ok: false, error: new StorageChangedError().message },
    ];
    expect(await saveAsAssistant()).toEqual(refusal);
    expect(await saveAsAssistant()).toEqual(refusal);
    expect(savedText()).toBe('changed outside');

    expect(await failureOfSave()).toEqual(new StorageChangedError());
    expect(savedText()).toBe('changed outside');

    // The author was told, so the next save is a decision.
    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('typed text');
  });

  it('lets the assistant save when nothing else changed the files', async () => {
    await typeDuringRead('typed text');

    expect(await saveAsAssistant()).toEqual([
      'course:saveCourse:done',
      expect.objectContaining({ ok: true }),
    ]);
    expect(savedText()).toBe('typed text');
  });

  it('saves without a message when the files changed to the typed text', async () => {
    volume.writeFileSync(slidePath, 'typed text');
    await typeDuringRead('typed text');

    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('typed text');
  });

  it('never saves over conflicts that came from outside the app', async () => {
    const conflicts =
      '<<<<<<< HEAD\nown\n=======\nother\n>>>>>>> origin/work\n';
    const project = new GitOperations(fs);
    await project.gitStageFile(repo, 'first/RC5.yaml');
    await project.gitStageFile(repo, 'first/introduction/slide-1.md');
    await project.gitCommit(repo, 'First', 'author@example.com', 'Author');
    await typeDuringRead('typed text', async () => {
      volume.writeFileSync(slidePath, conflicts);
      await fs.createFile(repo, getFailedMergePath(false), 'failed');
    });

    for (let tries = 0; tries < 2; tries += 1) {
      expect(await failureOfSave()).toEqual(
        new AuthorError(courseConflictsMessage('first')),
      );
      expect(savedText()).toBe(conflicts);
    }
    expect(shownText()).toBe('typed text');
  });

  it('repairs a save that failed halfway without a message about changes', async () => {
    await typeDuringRead('typed text', async () => {
      const write = fs.fs.promises.writeFile;
      jest
        .spyOn(fs.fs.promises, 'writeFile')
        .mockImplementation(async (...args: unknown[]) => {
          if (args[0] === courseFile) throw new Error('The disk is full.');
          return Reflect.apply(write, fs.fs.promises, args);
        });
      expect(await failureOfSave()).toBeInstanceOf(PartialSaveError);
      jest.mocked(fs.fs.promises.writeFile).mockRestore();
      type('last text');
    });

    expect(await failureOfSave()).toBeNull();
    expect(savedText()).toBe('last text');
  });

  it('tells about a change outside the app before the read has ended', async () => {
    volume.writeFileSync(slidePath, 'changed outside');
    holdReads((count) => count === 1);
    let opening: Promise<unknown> | undefined;
    await run(() => {
      opening = chooseCourse();
    });
    await untilHeld();
    type('typed text');

    expect(await failureOfSave()).toEqual(new StorageChangedError());
    expect(savedText()).toBe('changed outside');

    await releaseReads();
    await run(() => opening);
    expect(shownText()).toBe('typed text');
  });

  it('shows what changed outside the app when the author did not type', async () => {
    volume.writeFileSync(slidePath, 'changed outside');

    await run(openProject);
    await settle();

    expect(shownText()).toBe('changed outside');
    await typeAndSave('typed text');
  });

  it('shows the saved text when the author discards the edit', async () => {
    type('typed text');
    openSaveDialog();
    expect(shownText()).toBe('typed text');
    act(() => {
      store.dispatch(
        handleCacheChange({ currentRepo: 'training', currentCourse: 'first' }),
      );
    });

    await run(() => lessons.discardLessonChanges());

    expect(shownText()).toBe('saved text');
  });
});

describe('opening a project after a restart of the app', () => {
  /** Starts again with what the app stores of the editor. */
  const restart = async () => {
    const { courseBuilder: editor } = store.getState();
    const stored: Partial<EditorState> = JSON.parse(JSON.stringify(editor));
    delete stored.dirtyDisplay;
    delete stored.dirtyReason;
    delete stored.isChangingFiles;
    cleanup();
    newStore({ ...createStore().getState().courseBuilder, ...stored });
    store.dispatch(setCurrentRepo(null));
    renderEditor();
    await settle();
  };
  beforeEach(async () => {
    await createFirstCourse();
    await typeAndSave('saved text');
  });

  it.each([
    ['changed', 'changed outside', new StorageChangedError()],
    ['did not change', 'saved text', null],
  ])(
    'compares the files with those of the last time when they %s',
    async (_what, outside, failure) => {
      await restart();
      volume.writeFileSync(slidePath, outside);
      holdReads((count) => count !== 2);
      let opening: Promise<unknown> | undefined;
      await run(() => {
        opening = openProject();
      });
      await untilHeld(2);
      type('typed text');
      await waitForUnsavedMark();
      await releaseReads();
      await run(() => opening);

      expect(await failureOfSave()).toEqual(failure);
      expect(savedText()).toBe(failure ? outside : 'typed text');
      expect(await failureOfSave()).toBeNull();
      expect(savedText()).toBe('typed text');
    },
  );
});

describe('setting up a project of which a course is selected', () => {
  const openAgain = async () => {
    cleanup();
    newStore();
    store.dispatch(selectCourse({ basePath: 'first' }));
    holdReads(() => false);
    renderEditor();
    await settle();
  };
  beforeEach(createFirstCourse);

  it('reads the contents of the course once', async () => {
    await openAgain();

    expect(reads).toBe(1);
    expect(shownText()).toBe(savedText());
  });

  it('shows no course when it was removed', async () => {
    volume.rmSync(`${folder}/first`, { recursive: true });

    await openAgain();

    expect(store.getState().courseBuilder).toMatchObject({
      courseData: defaultCourseData,
      courseSource: null,
    });
  });

  it('says that the course has conflicts', async () => {
    await new GitOperations(fs).gitCommit(
      repo,
      'First',
      'author@example.com',
      'Author',
    );
    volume.writeFileSync(
      slidePath,
      '<<<<<<< HEAD\nown\n=======\nother\n>>>>>>> origin/work\n',
    );
    await fs.createFile(repo, getFailedMergePath(false), 'failed');

    await openAgain();

    expect(store.getState().courseBuilder.closedMessage).toBe(
      courseConflictsMessage('first'),
    );
  });

  it('says that the course cannot be read', async () => {
    volume.writeFileSync(courseFile, 'blocks: [');

    await openAgain();

    expect(store.getState().courseBuilder.closedMessage).toBe(
      courseUnreadableMessage('first'),
    );
  });
});
