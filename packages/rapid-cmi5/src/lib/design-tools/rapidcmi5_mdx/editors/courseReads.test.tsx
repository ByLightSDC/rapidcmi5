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

import courseBuilder, {
  changeViewMode,
  recordSaveProgress,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  selectCourse,
  setCurrentFileSystemType,
  setCurrentRepo,
} from '../../../state/store/repoManagerReducer';
import { ViewModeEnum } from '../../../state/dialogs/CourseBuilderTypes';
import { unfinishedSaveMessage } from '../../../state/session/constants';
import {
  courseConflictsMessage,
  courseUncheckedMessage,
  courseUnreadableMessage,
  discardConflictsMessage,
  discardNotReadMessage,
  discardUncheckedMessage,
  pullRunningMessage,
  slideNotStoredMessage,
} from '../../../services/course/messages';
import { SavedCourseHiddenError } from '../../../services/course/authorError';
import { runPull } from '../../../services/course/exclusiveSave';
import { getFailedMergePath } from '../../../services/git/gitMetadata';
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
import { ElectronEventsBridge } from '../../../app/ElectronEventBridge';
import { LessonDrawer } from '../drawers/LessonDrawer';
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
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => () => undefined,
}));
jest.mock('../toolbar/RapidCmi5Toolbar', () => ({
  RapidCmi5Toolbar: () => null,
}));
// The library of the lesson tree cannot be loaded in Jest.
jest.mock('../drawers/components/LessonTree', () => () => null);
jest.mock('../drawers/components/LessonTreeNode', () => ({}));
jest.mock('../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'training', fileSystemType: fsType.localFileSystem };
const folder = '/localFileSystem/training';
const slidePath = `${folder}/first/introduction/slide-1.md`;
const courseFile = `${folder}/first/RC5.yaml`;

const createStore = () =>
  configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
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
let release: () => void;
/**
 * Holds what the given read of the first course found until the test releases
 * it, so that the read ends after the author has typed.
 */
const holdRead = (held?: number) => {
  const read = fs.getFolderStructure;
  const released = new Promise<void>((resolve) => (release = resolve));
  reads = 0;
  jest.spyOn(fs, 'getFolderStructure').mockImplementation(async (...args) => {
    const isOfCourse = args[1] === 'first';
    if (isOfCourse) reads += 1;
    const isHeld = isOfCourse && reads === held;
    const found = await read(...args);
    if (isHeld) await released;
    return found;
  });
};
const releaseRead = async () => {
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
const isUnsaved = () => store.getState().courseBuilder.dirtyDisplay > 0;
const waitForUnsavedMark = () =>
  waitFor(() => expect(isUnsaved()).toBe(true), {
    timeout: 3000,
  });

const renderEditor = (drawer?: JSX.Element) => {
  const theme = { ...createTheme(), nav: {}, button: {}, input: {} };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <GitContextProvider>
          <RC5ContextProvider>
            {drawer}
            <RC5VisualEditor />
            <ElectronEventsBridge />
            <Probe />
          </RC5ContextProvider>
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
};
const newStore = () => {
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentFileSystemType(repo.fileSystemType));
  store.dispatch(setCurrentRepo(repo.repoName));
};

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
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
});

describe('a new course', () => {
  // Older versions read the files again after the author could type. The third
  // read found them as they were before that.
  beforeEach(async () => {
    holdRead(3);
    await createFirstCourse();
  });

  it('keeps the text of two saves', async () => {
    await typeAndSave('first text');
    await releaseRead();

    expect(shownText()).toBe('first text');
    await typeAndSave('second text');
  });

  it('keeps text that is not saved, and its mark', async () => {
    type('typed text');
    await releaseRead();

    await waitForUnsavedMark();
    openSaveDialog();
    await run(() => lessons.saveCourseFile());
    expect(savedText()).toBe('typed text');
  });
});

describe('a save by the assistant', () => {
  const originalEvents = window.electronEvents;
  const invalid = '---\ntitle: [\n---\ntyped';
  let answers: Record<string, unknown>[];
  let askToSave: () => Promise<unknown>;

  beforeEach(async () => {
    const handlers = new Map<string, (data: unknown) => unknown>();
    answers = [];
    window.electronEvents = {
      on: (channel: string, handler: (data: unknown) => unknown) => {
        handlers.set(channel, handler);
        return () => undefined;
      },
      send: (_channel: string, answer: Record<string, unknown>) =>
        answers.push(answer),
    } as never;
    askToSave = async () =>
      handlers.get('course:saveCourse')?.({ requestId: 'id' });
    cleanup();
    renderEditor();
    await settle();
    await createFirstCourse();
  });
  afterEach(() => {
    window.electronEvents = originalEvents;
  });

  it.each([
    ['', settle],
    [' that is marked as unsaved', waitForUnsavedMark],
  ])('writes the text of the open slide%s', async (_name, wait) => {
    type('typed text');
    await wait();
    await run(askToSave);

    expect(answers).toEqual([expect.objectContaining({ ok: true })]);
    expect(savedText()).toBe('typed text');
    expect(shownText()).toBe('typed text');
    expect(isUnsaved()).toBe(false);
  });

  it('is refused while the text of the open slide cannot be stored', async () => {
    const before = savedText();
    type(invalid);
    await waitForUnsavedMark();
    await run(askToSave);

    expect(answers).toEqual([
      { requestId: 'id', ok: false, error: slideNotStoredMessage },
    ]);
    expect(savedText()).toBe(before);
    expect(isUnsaved()).toBe(true);
    expect(screen.getByLabelText('slide')).toHaveProperty('value', invalid);
  });

  it('is refused while the course is replaced, and keeps the text', async () => {
    type('typed text');
    await waitForUnsavedMark();
    await run(() => runPull(askToSave));

    expect(answers).toEqual([
      { requestId: 'id', ok: false, error: pullRunningMessage },
    ]);
    expect(isUnsaved()).toBe(true);
    expect(shownText()).not.toBe('typed text');
  });
});

describe('discarding text of a course that cannot be shown', () => {
  const discard = (canClose?: boolean) =>
    act(() =>
      lessons.discardLessonChanges(canClose).then(
        () => null,
        (error: unknown) => error,
      ),
    );
  const typedText = () => screen.queryByLabelText('slide');

  beforeEach(async () => {
    await createFirstCourse();
    type('typed text');
    await waitForUnsavedMark();
  });

  const cases: [string, string, string, () => unknown][] = [
    [
      'cannot be read',
      discardNotReadMessage,
      courseUnreadableMessage('first'),
      () => volume.writeFileSync(courseFile, 'blocks: ['),
    ],
    [
      'cannot be checked for conflicts',
      discardUncheckedMessage,
      courseUncheckedMessage('first', '.rapid-git'),
      () => volume.writeFileSync(`${folder}/.rapid-git/index`, 'no index'),
    ],
    [
      'has conflicts',
      discardConflictsMessage,
      courseConflictsMessage('first'),
      async () => {
        const operations = new GitOperations(fs);
        await operations.gitCommit(repo, 'A', 'author@example.com', 'Author');
        volume.writeFileSync(
          slidePath,
          '<<<<<<< HEAD\nown\n=======\nother\n>>>>>>> origin/work\n',
        );
        await fs.createFile(repo, getFailedMergePath(false), 'failed');
      },
    ],
  ];
  it.each(cases)(
    'closes a course that %s once the author agrees',
    async (_name, refusal, reason, breakCourse) => {
      await breakCourse();

      expect(await discard()).toEqual(new SavedCourseHiddenError(refusal));
      expect(typedText()).toHaveProperty('value', 'typed text');
      expect(isUnsaved()).toBe(true);

      expect(await discard(true)).toBeNull();
      expect(store.getState().courseBuilder.closedMessage).toBe(reason);
      expect(typedText()).toBeNull();
      expect(isUnsaved()).toBe(false);
    },
  );

  it('opens no course when the files of this one are gone', async () => {
    volume.rmSync(`${folder}/first`, { recursive: true });

    expect(await discard()).toEqual(
      new SavedCourseHiddenError(discardNotReadMessage),
    );
    expect(await discard(true)).toBeNull();

    expect(store.getState().courseBuilder.courseSource).toBeNull();
    expect(isUnsaved()).toBe(false);
  });

  it('keeps the text while the last save is not finished', async () => {
    act(() => {
      store.dispatch(
        recordSaveProgress({ steps: [], changedFiles: ['first/RC5.yaml'] }),
      );
    });
    volume.writeFileSync(courseFile, 'blocks: [');

    expect(await discard(true)).toEqual(new Error(unfinishedSaveMessage));

    expect(isUnsaved()).toBe(true);
  });

  it('says why when the author chooses the course again', async () => {
    volume.writeFileSync(courseFile, 'blocks: [');
    const chooseAgain = () =>
      act(() => git.handleLoadCourse('first').catch((error: unknown) => error));

    // The assistant can ask for the same, which must not drop the text.
    await chooseAgain();
    expect(typedText()).toHaveProperty('value', 'typed text');
    expect(isUnsaved()).toBe(true);

    await discard(true);
    expect(await chooseAgain()).toEqual(
      new Error(courseUnreadableMessage('first')),
    );
  });
});

it('closes the open course when the author chooses it again and it has become unreadable', async () => {
  await createFirstCourse();
  volume.writeFileSync(courseFile, 'blocks: [');

  await run(() => git.handleLoadCourse('first').catch(() => undefined));

  expect(store.getState().courseBuilder.closedMessage).toBe(
    courseUnreadableMessage('first'),
  );
});

it('opens a repaired course when the author chooses it in the course list', async () => {
  await createFirstCourse();
  const good = volume.readFileSync(courseFile, 'utf8');
  volume.writeFileSync(courseFile, 'blocks: [');
  cleanup();
  newStore();
  store.dispatch(selectCourse({ basePath: 'first' }));
  renderEditor(<LessonDrawer />);
  await settle();
  const list = screen.getByRole<HTMLInputElement>('combobox', {
    name: 'Course Directory',
  });
  const chooseFirst = async () => {
    fireEvent.mouseDown(list);
    fireEvent.click(screen.getByRole('option', { name: 'first' }));
    fireEvent.blur(list);
    await settle();
  };
  const { closedMessage } = store.getState().courseBuilder;
  expect(closedMessage).toBe(courseUnreadableMessage('first'));

  // The list also takes the choice again after one that came too early.
  await chooseFirst();
  expect(store.getState().commonApp.modal.meta?.message).toBe(closedMessage);
  volume.writeFileSync(courseFile, good);
  await chooseFirst();

  expect(store.getState().courseBuilder.closedMessage).toBeUndefined();
  expect(shownText()).toBe(savedText());
  expect(list.value).toBe('first');
});

describe('setting up a project of which a course is selected', () => {
  const openAgain = async () => {
    cleanup();
    newStore();
    store.dispatch(selectCourse({ basePath: 'first' }));
    holdRead();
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

  it('does not take a folder that cannot be listed for a removed course', async () => {
    const { readdir } = fs.fs.promises;
    jest
      .spyOn(fs.fs.promises, 'readdir')
      .mockImplementation((...args: Parameters<typeof readdir>) =>
        String(args[0]) === `${folder}/first`
          ? Promise.reject(new Error('The disk failed.'))
          : Reflect.apply(readdir, fs.fs.promises, args),
      );

    await openAgain();

    expect(store.getState().courseBuilder.closedMessage).toBe(
      courseUnreadableMessage('first'),
    );
    // The author can choose it again once the folder is repaired.
    expect(
      store.getState().repoManager.fileState.availableCourses,
    ).toMatchObject([{ basePath: 'first' }]);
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

  it.each([
    ['the note of an older failed merge', '.rapid-git/failedMerge.txt'],
    ['a changed file next to such a note', 'first/notes.md'],
  ])('keeps the course closed when %s cannot be read', async (_what, file) => {
    const path = `${folder}/${file}`;
    volume.writeFileSync(`${folder}/first/notes.md`, 'Before');
    await new GitOperations(fs).gitStageFile(repo, 'first/notes.md');
    await new GitOperations(fs).gitCommit(
      repo,
      'First',
      'author@example.com',
      'Author',
    );
    volume.writeFileSync(`${folder}/first/notes.md`, 'After, and longer');
    await fs.createFile(repo, getFailedMergePath(false), 'failed');
    const { promises } = fs.fs;
    const { readFile, stat } = promises;
    const failure = () => Promise.reject(new Error('The disk failed.'));
    const isFailing = ([name]: unknown[]) => String(name) === path;
    jest
      .spyOn(promises, 'readFile')
      .mockImplementation((...args: Parameters<typeof readFile>) =>
        isFailing(args) ? failure() : Reflect.apply(readFile, promises, args),
      );
    if (file.endsWith('.txt'))
      jest
        .spyOn(promises, 'stat')
        .mockImplementation((...args: Parameters<typeof stat>) =>
          isFailing(args) ? failure() : Reflect.apply(stat, promises, args),
        );

    await openAgain();

    expect(store.getState().courseBuilder.closedMessage).toBe(
      courseUncheckedMessage('first', '.rapid-git'),
    );
  });

  it('keeps the course closed when such a note leaves a file to look at that cannot be read', async () => {
    volume.writeFileSync(`${folder}/first/notes.md`, 'Before');
    const operations = new GitOperations(fs);
    await operations.gitStageFile(repo, 'first/notes.md');
    await operations.gitCommit(repo, 'A', 'author@example.com', 'Author');
    volume.writeFileSync(`${folder}/first/notes.md`, 'After, and longer');
    await fs.createFile(repo, getFailedMergePath(false), 'failed');
    // Git could still compare the file, so only the search for marks fails.
    const read = fs.getFileContent;
    jest
      .spyOn(fs, 'getFileContent')
      .mockImplementation(async (...args) =>
        args[1] === 'first/notes.md' ? null : read(...args),
      );

    await openAgain();

    expect(store.getState().courseBuilder.closedMessage).toBe(
      courseUncheckedMessage('first', '.rapid-git'),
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
