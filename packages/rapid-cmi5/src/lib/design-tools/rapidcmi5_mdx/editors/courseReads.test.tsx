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
import { NotificationsProvider } from '@toolpad/core';
import { parseCourseDataYaml } from '@rapid-cmi5/cmi5-build-common';
import { add, commit as commitFiles, statusMatrix } from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import JSZip from 'jszip';
import { Provider } from 'react-redux';

import courseBuilder, {
  changeViewMode,
  recordSaveProgress,
  updateDirtyDisplay,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  selectCourse,
  setCurrentFileSystemType,
  setCurrentRepo,
} from '../../../state/store/repoManagerReducer';
import {
  MessageType,
  ViewModeEnum,
} from '../../../state/dialogs/CourseBuilderTypes';
import { unfinishedSaveMessage } from '../../../state/session/constants';
import {
  courseConflictsMessage,
  courseCreatedNotOpenedMessage,
  courseLoadingMessage,
  courseKeptOpenMessage,
  courseUncheckedMessage,
  courseUnreadableMessage,
  discardConflictsMessage,
  discardNotReadMessage,
  discardUncheckedMessage,
  slideUnreadableMessage,
  unsavedTextMessage,
} from '../../../services/course/messages';
import {
  AuthorError,
  SavedCourseHiddenError,
} from '../../../services/course/authorError';
import { runUpload } from '../../../services/course/exclusiveSave';
import { getFailedMergePath } from '../../../services/git/gitMetadata';
import type { GitFS } from '../../../services/storage/fileSystem';
import { KeptFileError } from '../../../services/storage/folderStore';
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
import { useCourseData } from '../../../state/course/useCourseData';
import { ElectronEventsBridge } from '../../../app/ElectronEventBridge';
import { LessonDrawer } from '../drawers/LessonDrawer';
import RC5VisualEditor from './RC5VisualEditor';

/** What the editor uses to tell of an edit that it cannot write. */
interface WriteCheckParams {
  checkRef?: { current: unknown };
  onEditRefused?: () => void;
}
const mockWriteCheck: { params?: WriteCheckParams } = {};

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
    realmPlugin: () => (params?: WriteCheckParams) => {
      if (params?.checkRef) mockWriteCheck.params = params;
      return {};
    },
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
        focus: () => field.current?.focus(),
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
// The library of the lesson tree cannot be loaded in Jest.
jest.mock('../drawers/components/LessonTree', () => () => 'lesson tree');
jest.mock('../drawers/components/LessonTreeNode', () => ({}));
jest.mock('../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'training', fileSystemType: fsType.localFileSystem };
const folder = '/localFileSystem/training';
const slidePath = `${folder}/first/introduction/slide-1.md`;
const courseFile = `${folder}/first/RC5.yaml`;

// A course without an id gets one at the first save.
const missingIds = [
  ['has no id', ''],
  ['has an id without a value', 'courseId:'],
  ['has an empty id', "courseId: ''"],
  ['has an id of spaces', "courseId: '  '"],
] as const;
// The save refuses a course file with this id, so text typed into such a course
// would be lost.
const refusedIds = [['has a number as its id', 'courseId: 1234']] as const;
/** Puts this line in place of the id of the first course. */
const replaceId = (idLine: string) => {
  const good = String(volume.readFileSync(courseFile, 'utf8'));
  const file = good.replace(/^courseId: .*$/m, idLine);
  expect(file).not.toBe(good);
  volume.writeFileSync(courseFile, file);
};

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
let courseData: ReturnType<typeof useCourseData>;

const Probe = () => {
  git = useContext(GitContext);
  lessons = useContext(RC5Context);
  // The lesson tree uses the same hook, and is not rendered here.
  courseData = useCourseData();
  return null;
};

const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};
/** How many calls of the file system have not answered yet. */
let filesInUse: number;
const countFilesInUse = () => {
  const { promises } = fs.fs;
  const count = async (answer: Promise<unknown>) => {
    filesInUse += 1;
    try {
      return await answer;
    } finally {
      filesInUse -= 1;
    }
  };
  const calls = Object.entries(promises).filter(
    ([, call]) => typeof call === 'function',
  );
  expect(calls.map(([name]) => name)).toEqual(
    expect.arrayContaining(['readFile', 'readdir', 'stat', 'writeFile']),
  );
  calls.forEach(([name, call]) =>
    Object.assign(promises, {
      [name]: (...args: unknown[]) =>
        count(Reflect.apply(call, promises, args)),
    }),
  );
};
/**
 * Waits until the app has ended what it does with the files, however long that
 * takes. The next call can follow a few steps after an answer, so no call may be
 * open for several steps in a row.
 */
const waitForFiles = async () => {
  for (let quietSteps = 0; quietSteps < 10; quietSteps += 1) {
    await run(() => new Promise((next) => setTimeout(next)));
    if (filesInUse > 0) quietSteps = 0;
  }
};
/** Gives everything that does not wait for the test the time to end. */
const settle = () => run(() => new Promise((done) => setTimeout(done, 150)));
/** Waits for the files, and then for what the case expects of them. */
const waitForResult = async (expectResult: () => void) => {
  await waitForFiles();
  await waitFor(expectResult);
};

/** How often the contents of the course were read since the last hold. */
let reads: number;
let release: () => void;
let readFolder: GitFS['getFolderStructure'];
/**
 * Holds what the given read of a course found until the test releases it, so
 * that the test can look at the editor before the read ends.
 */
const holdRead = (held?: number, course = 'first') => {
  const read = readFolder;
  const released = new Promise<void>((resolve) => (release = resolve));
  reads = 0;
  jest.spyOn(fs, 'getFolderStructure').mockImplementation(async (...args) => {
    const isOfCourse = args[1] === course;
    if (isOfCourse) reads += 1;
    const isHeld = isOfCourse && reads === held;
    const found = await read(...args);
    if (isHeld) await released;
    return found;
  });
};
const releaseRead = async () => {
  await run(() => release());
  await waitForFiles();
};
/** The slide of the first course is in the editor and takes text. */
const expectFirstCourse = () => {
  expect(store.getState().courseBuilder.courseSource?.basePath).toBe('first');
  expect(screen.getByLabelText('slide')).toHaveProperty('value', shownText());
};
const expectClosed = (message: string) =>
  expect(store.getState().courseBuilder.closedMessage).toBe(message);

const createFirstCourse = async () => {
  await run(() =>
    git.handleCreateCourse({
      courseName: 'first',
      courseDescription: '',
      courseId: 'https://example.com/first',
      firstAuName: 'Introduction',
    }),
  );
  await waitForResult(expectFirstCourse);
};
const savedText = () => volume.readFileSync(slidePath, 'utf8');
const shownText = () =>
  store.getState().courseBuilder.courseData.blocks[0].aus[0].slides[0].content;
const type = (text: string) => {
  const slide = screen.getByLabelText('slide');
  // An edit counts only after an action of the author, such as this key.
  fireEvent.keyDown(slide);
  fireEvent.change(slide, { target: { value: text } });
};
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

/** A discard makes a new editor, as in the app. */
const Editor = () => (
  <RC5VisualEditor key={useContext(RC5Context).editorRevision} />
);
const renderEditor = (drawer?: JSX.Element) => {
  const theme = { ...createTheme(), nav: {}, button: {}, input: {} };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <NotificationsProvider>
          <GitContextProvider>
            <RC5ContextProvider>
              {drawer}
              <Editor />
              <ElectronEventsBridge />
              <Probe />
            </RC5ContextProvider>
          </GitContextProvider>
        </NotificationsProvider>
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
  // The test encoder returns bytes from a different realm that memfs would
  // store as text.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  readFolder = fs.getFolderStructure;
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(repo);
  filesInUse = 0;
  countFilesInUse();
  await new GitOperations(fs).initGitRepo(repo, 'work');
  newStore();
  renderEditor();
  await waitForFiles();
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
      courseUncheckedMessage(
        'first',
        'Invalid dircache magic file number: no i',
      ),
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
    ...refusedIds.map(([name, idLine]): (typeof cases)[number] => [
      name,
      discardNotReadMessage,
      courseUnreadableMessage('first'),
      () => replaceId(idLine),
    ]),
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

  describe('while the editor stays open', () => {
    const originalEvents = window.electronEvents;
    const failure = (work: () => Promise<unknown>) =>
      act(() =>
        work().then(
          () => null,
          (error: unknown) => error,
        ),
      );
    const chooseAgain = () =>
      failure(async () => git.handleLoadCourse('first'));
    let saveAsAssistant: () => Promise<unknown>;

    beforeEach(async () => {
      const handlers = new Map<string, (data: unknown) => unknown>();
      let answer: { ok?: boolean; error?: string } = {};
      window.electronEvents = {
        on: (channel: string, handler: (data: unknown) => unknown) => {
          handlers.set(channel, handler);
          return () => undefined;
        },
        send: (_channel: string, sent: typeof answer) => (answer = sent),
      } as never;
      saveAsAssistant = async () => {
        await handlers.get('course:saveCourse')?.({ requestId: 'id' });
        if (!answer.ok) throw new AuthorError(answer.error);
      };
      cleanup();
      newStore();
      renderEditor();
      await waitForResult(expectFirstCourse);
      await run(() => git.handleLoadCourse('first'));
      await waitForResult(expectFirstCourse);
      type('typed text');
      await waitForUnsavedMark();
    });
    afterEach(() => {
      window.electronEvents = originalEvents;
    });

    const seen: [string, () => Promise<unknown>][] = [
      ['the first discard', () => discard()],
      [
        'a refused load and the first discard',
        async () => {
          // The course is not read over unsaved text, so this finds no fault.
          expect(await chooseAgain()).toEqual(
            new AuthorError(unsavedTextMessage),
          );
          return discard();
        },
      ],
    ];
    const unsafeCases = [
      ...cases.map(
        ([name, , reason, breakCourse]) => [name, reason, breakCourse] as const,
      ),
      [
        'lost its course file',
        undefined,
        () => volume.unlinkSync(courseFile),
      ] as const,
    ];
    describe.each(seen)('after %s', (_what, see) => {
      it.each(unsafeCases)(
        'refuses every save of a course that %s, and closes it with the next discard',
        async (name, reason, breakCourse) => {
          await breakCourse();
          const files = () => volume.toJSON(`${folder}/first`);
          const before = files();
          expect(String(await see())).toMatch(/If you discard again/);
          openSaveDialog();

          for (const save of [
            () => lessons.saveCourseFile(),
            saveAsAssistant,
            async () => git.handleRenameCourse('Renamed'),
          ]) {
            const refusal = await failure(save);
            expect(refusal).toBeInstanceOf(AuthorError);
            expect((refusal as Error).message).toMatch(
              name === 'has conflicts'
                ? /has merge conflicts, so your changes cannot be saved now/
                : name === 'cannot be checked for conflicts'
                  ? /could not check .* Its reason: Invalid dircache/
                  : /could not be read, so your changes cannot be saved now/,
            );
          }
          expect(files()).toEqual(before);
          expect(volume.existsSync(`${folder}/renamed`)).toBe(false);
          expect(typedText()).toHaveProperty('value', 'typed text');
          expect(isUnsaved()).toBe(true);

          expect(await discard(true)).toBeNull();
          expect(store.getState().courseBuilder.closedMessage).toBe(reason);
          expect(typedText()).toBeNull();
        },
      );

      it('saves again once the course was read without conflicts', async () => {
        await cases[2][3]();
        await see();
        volume.writeFileSync(slidePath, 'resolved');
        openSaveDialog();
        expect(await failure(() => lessons.saveCourseFile())).toBeInstanceOf(
          AuthorError,
        );
        expect(savedText()).toBe('resolved');

        await run(() => git.handleStageFile('first/introduction/slide-1.md'));
        expect(await discard()).toBeNull();
        await waitForResult(() => expect(shownText()).toBe('resolved'));

        await typeAndSave('next text');
      });
    });
  });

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

describe('a course with a slide file that came without its content', () => {
  const unread = 'first/introduction/slide-1.md';
  const message = slideUnreadableMessage('first', unread);
  /** Lists the slide of the first course and leaves its content out. */
  const leaveOutContent = () => {
    const read = fs.getFolderStructure;
    jest.spyOn(fs, 'getFolderStructure').mockImplementation(async (...args) => {
      const tree = await read(...args);
      for (const node of tree.flatMap(({ children }) => children ?? []))
        if (node.id === unread) delete node.content;
      return tree;
    });
  };
  const choose = (name: string) =>
    act(() =>
      git.handleLoadCourse(name).then(
        () => null,
        (error: unknown) => error,
      ),
    );

  it('stays closed with the name of the file, and the other course opens', async () => {
    await createFirstCourse();
    await run(() =>
      git.handleCreateCourse({
        courseName: 'second',
        courseDescription: '',
        courseId: 'https://example.com/second',
        firstAuName: 'Introduction',
      }),
    );
    await waitForFiles();
    volume.writeFileSync(slidePath, 'The text of the author');
    const before = volume.toJSON();
    leaveOutContent();

    expect(await choose('first')).toEqual(new AuthorError(message));
    expect(store.getState().courseBuilder.courseSource?.basePath).toBe(
      'second',
    );

    cleanup();
    newStore();
    store.dispatch(selectCourse({ basePath: 'first' }));
    renderEditor();
    await waitForResult(() => expectClosed(message));
    expect(screen.queryByLabelText('slide')).toBeNull();
    expect(volume.toJSON()).toEqual(before);

    expect(await choose('second')).toBeNull();
    expect(store.getState().courseBuilder.courseSource?.basePath).toBe(
      'second',
    );
  });
});

it('opens a repaired course when the author chooses it in the course list', async () => {
  await createFirstCourse();
  const good = volume.readFileSync(courseFile, 'utf8');
  volume.writeFileSync(courseFile, 'blocks: [');
  cleanup();
  newStore();
  store.dispatch(selectCourse({ basePath: 'first' }));
  renderEditor(<LessonDrawer />);
  await waitForResult(() => expectClosed(courseUnreadableMessage('first')));
  const list = screen.getByRole<HTMLInputElement>('combobox', {
    name: 'Course Directory',
  });
  const chooseFirst = () => {
    fireEvent.mouseDown(list);
    fireEvent.click(screen.getByRole('option', { name: 'first' }));
    fireEvent.blur(list);
  };

  // The list also takes the choice again after one that came too early.
  chooseFirst();
  await waitForResult(() =>
    expect(store.getState().commonApp.modal.meta?.message).toBe(
      courseUnreadableMessage('first'),
    ),
  );
  volume.writeFileSync(courseFile, good);
  chooseFirst();
  await waitForResult(expectFirstCourse);

  expect(store.getState().courseBuilder.closedMessage).toBeUndefined();
  expect(shownText()).toBe(savedText());
  expect(list.value).toBe('first');
});

describe('setting up a project of which a course is selected', () => {
  const openAgain = async (expectResult: () => void) => {
    cleanup();
    newStore();
    store.dispatch(selectCourse({ basePath: 'first' }));
    holdRead();
    renderEditor();
    await waitForResult(expectResult);
  };
  beforeEach(createFirstCourse);

  it('reads the contents of the course once', async () => {
    await openAgain(expectFirstCourse);

    expect(reads).toBe(1);
    expect(shownText()).toBe(savedText());
  });

  it('shows no course when it was removed', async () => {
    volume.rmSync(`${folder}/first`, { recursive: true });

    await openAgain(() =>
      expect(store.getState().courseBuilder).toMatchObject({
        courseData: defaultCourseData,
        courseSource: null,
      }),
    );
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

    await openAgain(() => expectClosed(courseUnreadableMessage('first')));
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

    await openAgain(() => expectClosed(courseConflictsMessage('first')));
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

    await openAgain(() =>
      expectClosed(courseUncheckedMessage('first', 'The disk failed')),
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

    await openAgain(() =>
      expectClosed(
        courseUncheckedMessage('first', 'Could not read first/notes.md'),
      ),
    );
  });

  it('says that the course cannot be read', async () => {
    volume.writeFileSync(courseFile, 'blocks: [');

    await openAgain(() => expectClosed(courseUnreadableMessage('first')));
  });

  it.each(refusedIds)(
    'keeps a course closed that %s, also when the author chooses it',
    async (_name, idLine) => {
      replaceId(idLine);
      const file = volume.readFileSync(courseFile, 'utf8');
      const closed = {
        closedMessage: courseUnreadableMessage('first'),
        courseSource: null,
      };

      await openAgain(() =>
        expect(store.getState().courseBuilder).toMatchObject(closed),
      );
      const refusal = await act(() =>
        git.handleLoadCourse('first').catch((error: unknown) => error),
      );
      expect(refusal).toEqual(new AuthorError(closed.closedMessage));
      expect(store.getState().courseBuilder).toMatchObject(closed);
      expect(volume.readFileSync(courseFile, 'utf8')).toBe(file);
    },
  );

  it.each(missingIds)(
    'gives another course in the folder of the open one its own id when it %s',
    async (_name, idLine) => {
      const idIn = (name: string) =>
        parseCourseDataYaml(
          String(volume.readFileSync(`${folder}/${name}/RC5.yaml`, 'utf8')),
        ).courseId;
      const openId = idIn('first');
      const openFile = String(volume.readFileSync(courseFile, 'utf8'));
      volume.fromJSON({
        [`${folder}/second/RC5.yaml`]: openFile.replaceAll('first/', 'second/'),
      });
      replaceId(idLine);

      await run(() => git.handleLoadCourse('first'));
      await waitForResult(expectFirstCourse);
      await typeAndSave('text of the other course');

      const id = idIn('first');
      expect(id).toMatch(/^\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
      expect(idIn('second')).toBe(openId);
    },
  );

  const ways: [string, () => Promise<unknown>][] = [
    ['the project is opened', () => openAgain(expectFirstCourse)],
    [
      'the author chooses it',
      async () => {
        await run(() => git.handleLoadCourse('first'));
        await waitForResult(expectFirstCourse);
      },
    ],
    [
      'the author discards text',
      async () => {
        type('typed text');
        await waitForUnsavedMark();
        await run(() => lessons.discardLessonChanges());
        await waitForResult(expectFirstCourse);
        expect(isUnsaved()).toBe(false);
      },
    ],
  ];
  describe.each(ways)('when %s', (_way, open) => {
    it.each(missingIds)(
      'opens a course that %s, and the first save gives it one',
      async (_name, idLine) => {
        replaceId(idLine);
        const file = volume.readFileSync(courseFile, 'utf8');
        const savedId = () =>
          parseCourseDataYaml(String(volume.readFileSync(courseFile, 'utf8')))
            .courseId;

        await open();
        const { closedMessage, courseSource } = store.getState().courseBuilder;
        expect(closedMessage).toBeUndefined();
        expect(courseSource?.basePath).toBe('first');
        expect(store.getState().repoManager.fileState.availableCourses).toEqual(
          [{ basePath: 'first' }],
        );
        expect(shownText()).toBe(savedText());
        expect(volume.readFileSync(courseFile, 'utf8')).toBe(file);

        await typeAndSave('first text');
        const id = savedId();
        expect(id).toMatch(/^\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
        await typeAndSave('second text');
        expect(savedId()).toBe(id);
      },
    );
  });
});

describe('text typed before the assistant saves', () => {
  const originalEvents = window.electronEvents;
  const repository = () => ({
    fs: fs.fs as never,
    dir: folder,
    gitdir: `${folder}/.rapid-git`,
  });
  const author = { name: 'Author', email: 'author@example.com' };
  const notes = `${folder}/notes.md`;
  let commit: string;
  let answers: { ok?: boolean }[];
  let saveAsAssistant: () => Promise<void>;

  beforeEach(async () => {
    const handlers = new Map<string, (data: unknown) => unknown>();
    answers = [];
    window.electronEvents = {
      on: (channel: string, handler: (data: unknown) => unknown) => {
        handlers.set(channel, handler);
        return () => undefined;
      },
      send: (_channel: string, answer: { ok?: boolean }) =>
        answers.push(answer),
    } as never;
    saveAsAssistant = () =>
      run(() => handlers.get('course:saveCourse')?.({ requestId: 'id' }));
    await createFirstCourse();
    volume.writeFileSync(notes, 'committed');
    for (const [filepath, , inFolder] of await statusMatrix(repository())) {
      if (inFolder) await add({ ...repository(), filepath });
    }
    commit = await commitFiles({ ...repository(), author, message: 'First' });
    volume.writeFileSync(notes, 'changed');
    cleanup();
    newStore();
    renderEditor();
    await waitForResult(expectFirstCourse);
    await run(() => git.handleLoadCourse('first'));
    await waitForResult(expectFirstCourse);
  });
  afterEach(() => {
    window.electronEvents = originalEvents;
  });

  it.each<[string, () => Promise<unknown>]>([
    ['a revert', async () => git.handleRevertFile('notes.md')],
    ['a reset', async () => git.handleGitCommitReset(commit)],
    [
      'a pull',
      () =>
        git.handlePull({
          repoUsername: '',
          repoPassword: '',
          allowConflicts: false,
        }),
    ],
  ])('stops %s, and the next save writes it', async (_action, replaceFiles) => {
    const fileBefore = savedText();
    type('typed text');
    await waitForUnsavedMark();

    await saveAsAssistant();
    expect(answers).toEqual([expect.objectContaining({ ok: true })]);
    expect(savedText()).toBe(fileBefore);
    // The menu stores the slide before it shows another view.
    openSaveDialog();
    act(() => {
      store.dispatch(changeViewMode(ViewModeEnum.GitEditor));
    });
    let failure: unknown;
    await run(() =>
      replaceFiles().catch((error: unknown) => {
        failure = error;
      }),
    );

    expect(failure).toEqual(new AuthorError(unsavedTextMessage));
    expect(volume.readFileSync(notes, 'utf8')).toBe('changed');
    expect(shownText()).toBe('typed text');
    expect(screen.getByLabelText('slide')).toHaveProperty(
      'value',
      'typed text',
    );

    openSaveDialog();
    await run(() => lessons.saveCourseFile());
    expect(savedText()).toBe('typed text');
    expect(isUnsaved()).toBe(false);
  });

  it('keeps the mark over every further save by the assistant', async () => {
    type('typed text');
    await waitForUnsavedMark();

    await saveAsAssistant();
    await saveAsAssistant();
    expect(isUnsaved()).toBe(true);

    await typeAndSave('typed text');
    expect(isUnsaved()).toBe(false);
    await saveAsAssistant();
    expect(isUnsaved()).toBe(false);
  });

  describe('when the text editor spells an opened slide differently', () => {
    // The text editor changes its own text here, which it does not report.
    beforeEach(() => {
      (screen.getByLabelText('slide') as HTMLTextAreaElement).value =
        'another spelling';
    });

    it('sets no mark', async () => {
      await saveAsAssistant();

      expect(isUnsaved()).toBe(false);
      await waitForFiles();
      expect(isUnsaved()).toBe(false);
    });

    it('clears the mark of another change', async () => {
      act(() => {
        store.dispatch(updateDirtyDisplay({ reason: 'change lesson name' }));
      });

      await saveAsAssistant();

      expect(isUnsaved()).toBe(false);
    });
  });
});

describe('while the open course is read', () => {
  const originalEvents = window.electronEvents;
  const slide = () => screen.getByLabelText<HTMLTextAreaElement>('slide');
  const isLocked = () => slide().closest('[inert]') !== null;
  const message = () => screen.queryByRole('status')?.textContent ?? '';
  let ask: (channel: string, data?: object) => Promise<unknown>;
  let answers: Map<string, { ok?: boolean; error?: string }>;

  /** Starts work that a read holds, and waits until the message has come. */
  const start = async (work: () => Promise<unknown>) => {
    let failure: unknown = null;
    let ended: Promise<void> = Promise.resolve();
    await run(() => {
      ended = work().then(
        () => undefined,
        (error: unknown) => {
          failure = error;
        },
      );
    });
    await settle();
    await settle();
    await settle();
    return async () => {
      await run(() => ended);
      await settle();
      return failure;
    };
  };
  const load = async () => git.handleLoadCourse('first');

  beforeEach(async () => {
    const handlers = new Map<string, (data: unknown) => unknown>();
    answers = new Map();
    window.electronEvents = {
      on: (channel: string, handler: (data: unknown) => unknown) => {
        handlers.set(channel, handler);
        return () => undefined;
      },
      send: (channel: string, answer: object) => answers.set(channel, answer),
    } as never;
    ask = async (channel, data) => {
      await run(() => handlers.get(channel)?.({ requestId: 'id', ...data }));
      return answers.get(`${channel}:done`);
    };
    await createFirstCourse();
    cleanup();
    newStore();
    renderEditor(<LessonDrawer />);
    await settle();
    await run(load);
    await settle();
    act(() => slide().focus());
  });
  afterEach(() => {
    window.electronEvents = originalEvents;
  });

  it.each<[string, string, () => Promise<unknown>]>([
    ['the author chooses it again', 'first', load],
    ['the author discards', 'first', () => lessons.discardLessonChanges()],
    [
      'it was renamed',
      'renamed',
      async () => {
        openSaveDialog();
        await lessons.changeCourseName('Renamed');
      },
    ],
  ])(
    'takes no text when %s, and says that the course is loading',
    async (_when, course, work) => {
      holdRead(1, course);
      const end = await start(work);

      expect(isLocked()).toBe(true);
      expect(screen.getByText('lesson tree').closest('[inert]')).not.toBeNull();
      expect(message()).toBe('The course is loading.');
      expect(screen.getByRole('status').closest('[inert]')).toBeNull();

      act(() => release());
      expect(await end()).toBeNull();
      expect(isLocked()).toBe(false);
      expect(screen.getByText('lesson tree').closest('[inert]')).toBeNull();
      expect(message()).toBe('');
      expect(document.activeElement).toBe(slide());
      // The project does not read the course a second time.
      expect(reads).toBe(1);
      type('typed text');
      openSaveDialog();
      await run(() => lessons.saveCourseFile());
      expect(volume.readFileSync(slidePath.replace('first', course), 'utf8')) //
        .toBe('typed text');
    },
  );

  it('locks the slide during a whole rename', async () => {
    const write = fs.inOneSave;
    let move: () => void = () => undefined;
    const isReady = new Promise<void>((resolve) => (move = resolve));
    jest.spyOn(fs, 'inOneSave').mockImplementationOnce(async (...args) => {
      await isReady;
      return write(...args);
    });

    const end = await start(() => git.handleRenameCourse('Renamed'));
    expect(volume.existsSync(`${folder}/first`)).toBe(true);
    expect(isLocked()).toBe(true);

    act(() => move());
    expect(await end()).toBeNull();
    expect(volume.existsSync(`${folder}/renamed`)).toBe(true);
    expect(isLocked()).toBe(false);
  });

  it('stays locked until a course that left old files is read', async () => {
    const leftover = new KeptFileError(['first/old.md'], 'renamed', true);
    const move = fs.mvFile;
    jest.spyOn(fs, 'mvFile').mockImplementationOnce(async (...args) => {
      await move(...args);
      throw leftover;
    });
    type('typed text');
    openSaveDialog();
    const isShown = () =>
      store.getState().courseBuilder.courseSource?.basePath === 'renamed';
    const isRenamed = () =>
      store.getState().repoManager.fileState.selectedCourse?.basePath ===
      'renamed';
    let wasUnlocked = false;
    const stop = store.subscribe(() => {
      if (!isRenamed() || isShown()) return;
      wasUnlocked ||= store.getState().courseBuilder.runningReads === 0;
    });
    holdRead(1, 'renamed');

    const end = await start(() => lessons.changeCourseName('Renamed'));
    expect(isRenamed()).toBe(true);
    expect(isLocked()).toBe(true);

    act(() => release());
    expect(await end()).toBe(leftover);
    await settle();
    stop();
    expect(wasUnlocked).toBe(false);
    expect(isShown()).toBe(true);
    expect(reads).toBe(1);
    expect(isLocked()).toBe(false);
    expect(slide().value).toBe('typed text');
  });

  it('shows no message for a short read', async () => {
    holdRead(1);
    let end: Promise<unknown> = Promise.resolve();
    await run(() => {
      end = load();
    });
    await settle();

    expect(isLocked()).toBe(true);
    expect(message()).toBe('');

    await run(() => {
      release();
      return end;
    });
    await run(() => new Promise((done) => setTimeout(done, 400)));
    expect(message()).toBe('');
  });

  it('stays locked until the last of two reads ends', async () => {
    holdRead(1);
    const first = await start(load);
    const releaseFirst = release;
    holdRead(1);
    const second = await start(load);

    act(() => releaseFirst());
    await first();
    expect(isLocked()).toBe(true);
    expect(message()).toBe('The course is loading.');

    act(() => release());
    await second();
    expect(isLocked()).toBe(false);
  });

  it('takes text again after a read that failed', async () => {
    const text = slide().value;
    let fail: () => void = () => undefined;
    jest.spyOn(fs, 'getFolderStructure').mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          fail = () => reject(new Error('The disk failed.'));
        }),
    );
    const end = await start(() => lessons.discardLessonChanges());
    expect(isLocked()).toBe(true);

    act(() => fail());
    expect(await end()).toEqual(
      new SavedCourseHiddenError(discardNotReadMessage),
    );
    expect(isLocked()).toBe(false);
    expect(slide().value).toBe(text);
    expect(document.activeElement).toBe(slide());
  });

  const invalidText = '---\ntitle: [\n---\ntyped text';
  it.each<[string, string, boolean]>([
    ['text that is marked as unsaved', 'typed text', true],
    ['text that was typed just before', 'typed text', false],
    ['text that cannot be stored', invalidText, true],
  ])('does not start over %s', async (_what, text, isMarked) => {
    holdRead();
    type(text);
    if (isMarked) await waitForUnsavedMark();

    const end = await start(load);
    expect(await end()).toEqual(new AuthorError(unsavedTextMessage));

    expect(reads).toBe(0);
    expect(slide().value).toBe(text);
    expect(isUnsaved()).toBe(true);
    expect(isLocked()).toBe(false);
  });

  it('opens the chosen course right after a discard', async () => {
    volume.mkdirSync(`${folder}/second`);
    volume.writeFileSync(
      `${folder}/second/RC5.yaml`,
      volume.readFileSync(courseFile),
    );
    type('typed text');
    // The save dialog does both without a pause, before the page is drawn.
    const end = await start(async () => {
      await lessons.discardLessonChanges();
      await git.handleLoadCourse('second');
    });
    expect(await end()).toBeNull();
    expect(
      store.getState().repoManager.fileState.selectedCourse?.basePath,
    ).toBe('second');
  });

  describe('and an upload is running', () => {
    let endUpload: (work: () => void) => Promise<void>;
    let end: Awaited<ReturnType<typeof start>>;

    beforeEach(async () => {
      let settleUpload: (work: () => void) => void = () => undefined;
      const upload = runUpload(
        () =>
          new Promise<void>((resolve, reject) => {
            settleUpload = (work) => {
              try {
                resolve(work());
              } catch (error) {
                reject(error);
              }
            };
          }),
      );
      // The text editor puts the picture in once the upload has ended.
      let insert = () => undefined as void;
      void upload.then(
        () => insert(),
        () => undefined,
      );
      endUpload = async (work) => {
        insert = work;
        await run(() => settleUpload(work === fail ? fail : () => undefined));
      };
      holdRead();
      end = await start(load);
      expect(reads).toBe(0);
      expect(isLocked()).toBe(true);
      expect(message()).toBe('The course is loading.');
    });
    const fail = () => {
      throw new Error('The disk failed.');
    };

    it('keeps the picture', async () => {
      await endUpload(() => type('text and picture'));

      expect(await end()).toBeNull();
      expect(
        screen.queryAllByRole('alert').map(({ textContent }) => textContent),
      ).toContain(courseKeptOpenMessage('first'));
      expect(reads).toBe(0);
      expect(slide().value).toBe('text and picture');
      expect(isUnsaved()).toBe(true);
      expect(isLocked()).toBe(false);
    });

    it('goes on when the upload fails', async () => {
      await endUpload(fail);

      expect(await end()).toBeNull();
      expect(reads).toBe(1);
      expect(isLocked()).toBe(false);
    });
  });

  it('takes no text after a file of it was saved in Project Files, until that is shown', async () => {
    holdRead(1);
    const end = await start(() =>
      git.handleUpdateFile('first/introduction/slide-1.md', 'text of the file'),
    );

    expect(savedText()).toBe('text of the file');
    expect(isLocked()).toBe(true);
    expect(
      await ask('slide:updateCurrent', { markdown: 'answer' }),
    ).toMatchObject({ ok: false, error: courseLoadingMessage });

    act(() => release());
    expect(await end()).toBeNull();
    expect(isLocked()).toBe(false);
    expect(slide().value).toBe('text of the file');
    await typeAndSave('typed text');
  });

  it('keeps a picture of which the upload ends during a rename', async () => {
    let endUpload: () => void = () => undefined;
    const upload = runUpload(
      () => new Promise<void>((resolve) => (endUpload = resolve)),
    );
    void upload.then(() => type('text and picture'));
    const end = await start(() => lessons.changeCourseName('Renamed'));
    expect(isLocked()).toBe(true);
    expect(volume.existsSync(courseFile)).toBe(true);

    act(() => endUpload());
    expect(await end()).toBeNull();

    expect(slide().value).toBe('text and picture');
    expect(
      volume.readFileSync(slidePath.replace('first', 'renamed'), 'utf8'),
    ).toBe('text and picture');
  });

  it('refuses an update by the assistant, a rename and a new lesson', async () => {
    const text = slide().value;
    holdRead(1);
    const end = await start(load);

    expect(await ask('slide:updateCurrent', { markdown: 'answer' })).toEqual({
      requestId: 'id',
      ok: false,
      error: courseLoadingMessage,
    });
    for (const change of [
      () => git.handleRenameCourse('Renamed'),
      () =>
        courseData.handleCreateLesson({
          auName: 'Next',
          courseName: 'first',
          blockName: courseBlock().blockName,
          coursePath: 'first',
        }),
    ]) {
      const failed = await start(async () => change());
      expect(await failed()).toEqual(new AuthorError(courseLoadingMessage));
    }
    expect(slide().value).toBe(text);
    expect(volume.existsSync(`${folder}/renamed`)).toBe(false);
    expect(volume.existsSync(`${folder}/first/next`)).toBe(false);

    act(() => release());
    await end();
    expect(
      await ask('slide:updateCurrent', { markdown: 'answer' }),
    ).toMatchObject({ ok: true });
    expect(slide().value).toBe('answer');
  });
  const courseBlock = () => store.getState().courseBuilder.courseData.blocks[0];

  describe('and the assistant creates a course', () => {
    const create = () =>
      ask('course:createCourse', {
        repoName: repo.repoName,
        course: {
          ...structuredClone(store.getState().courseBuilder.courseData),
          courseTitle: 'Second',
        },
      });

    it('refuses it over unsaved text before it writes a file', async () => {
      type('typed text');

      expect(await create()).toEqual({
        requestId: 'id',
        ok: false,
        error: unsavedTextMessage,
      });
      expect(volume.existsSync(`${folder}/second`)).toBe(false);
      expect(slide().value).toBe('typed text');
    });

    it('refuses it after a save that left out an edit', async () => {
      const { checkRef, onEditRefused } = mockWriteCheck.params ?? {};
      if (!checkRef) throw new Error('The editor has no write check.');
      checkRef.current = {
        getUnwritablePart: () => 'edit',
        openSlide: () => undefined,
      };
      act(() => onEditRefused?.());
      await waitForUnsavedMark();
      expect(await ask('course:saveCourse')).toMatchObject({ ok: true });

      expect(await create()).toEqual({
        requestId: 'id',
        ok: false,
        error: unsavedTextMessage,
      });
      expect(volume.existsSync(`${folder}/second`)).toBe(false);
      expect(isUnsaved()).toBe(true);
    });

    it('locks the slide until the new course is open', async () => {
      holdRead(1, 'second');
      const end = await start(create);
      expect(isLocked()).toBe(true);
      expect(answers.has('course:createCourse:done')).toBe(false);

      act(() => release());
      await end();
      expect(answers.get('course:createCourse:done')).toMatchObject({
        ok: true,
      });
      expect(isLocked()).toBe(false);
      expect(
        store.getState().repoManager.fileState.selectedCourse?.basePath,
      ).toBe('second');
    });

    it('refuses it while another course is read', async () => {
      holdRead(1);
      const end = await start(load);

      expect(await create()).toMatchObject({
        ok: false,
        error: courseLoadingMessage,
      });
      expect(volume.existsSync(`${folder}/second`)).toBe(false);
      act(() => release());
      await end();
    });

    it('says that the new course is there but could not be opened', async () => {
      const read = fs.getFolderStructure;
      jest
        .spyOn(fs, 'getFolderStructure')
        .mockImplementation((...args) =>
          args[1] === 'second'
            ? Promise.reject(new Error('The disk failed.'))
            : read(...args),
        );

      expect(await create()).toMatchObject({
        ok: false,
        error: courseCreatedNotOpenedMessage,
      });
      expect(volume.existsSync(`${folder}/second`)).toBe(true);
    });
  });

  describe('and the author creates a course', () => {
    const request = {
      courseName: 'Second',
      courseDescription: '',
      courseId: 'https://example.com/second',
      firstAuName: 'Introduction',
    };
    const create = async () => git.handleCreateCourse(request);
    const zipOfFirst = async () => {
      const zip = new JSZip();
      for (const path of ['RC5.yaml', 'introduction/slide-1.md']) {
        zip.file(
          `compiled_course/blocks/first/${path}`,
          volume.readFileSync(`${folder}/first/${path}`),
        );
      }
      const bytes = await zip.generateAsync({ type: 'arraybuffer' });
      return Object.assign(new File([], 'course.zip'), {
        arrayBuffer: async () => bytes,
      });
    };

    const importCourse = async () => {
      await git.handleCreateCourse({
        ...request,
        // An import opens only when its folder is named as its path.
        courseName: 'second',
        zipFile: await zipOfFirst(),
      });
    };

    it('locks the slide while an imported one is read, and then opens it', async () => {
      holdRead(1, 'second');
      const end = await start(importCourse);
      expect(isLocked()).toBe(true);

      act(() => release());
      expect(await end()).toBeNull();
      expect(isLocked()).toBe(false);
      expect(store.getState().courseBuilder.courseSource?.basePath).toBe(
        'second',
      );
    });

    it.each<[string, () => Promise<unknown>]>([
      ['a new one', create],
      ['an imported one', importCourse],
    ])(
      'keeps text that came while the form was open for %s',
      async (_what, make) => {
        openSaveDialog();
        expect(
          await ask('slide:updateCurrent', { markdown: 'answer' }),
        ).toMatchObject({ ok: true });

        const end = await start(make);
        expect(await end()).toEqual(new AuthorError(unsavedTextMessage));
        expect(volume.existsSync(`${folder}/second`)).toBe(false);
        expect(slide().value).toBe('answer');
        expect(isUnsaved()).toBe(true);
      },
    );

    it('locks the slide while its files are written', async () => {
      holdRead(1, 'second');
      const end = await start(create);
      expect(reads).toBe(1);
      expect(isLocked()).toBe(true);
      expect(message()).toBe('The course is loading.');
      expect(
        await ask('slide:updateCurrent', { markdown: 'answer' }),
      ).toMatchObject({ ok: false, error: courseLoadingMessage });

      act(() => release());
      expect(await end()).toBeNull();
      expect(isLocked()).toBe(false);
      expect(
        store.getState().repoManager.fileState.selectedCourse?.basePath,
      ).toBe('second');
      expect(savedText()).not.toContain('answer');
    });

    it('refuses it while another course is read', async () => {
      holdRead(1);
      const end = await start(load);

      const failed = await start(create);
      expect(await failed()).toEqual(new AuthorError(courseLoadingMessage));
      expect(volume.existsSync(`${folder}/second`)).toBe(false);
      act(() => release());
      await end();
    });
  });
});

describe('text typed while another course opens', () => {
  const slideOf = (course: string) =>
    `${folder}/${course}/introduction/slide-1.md`;
  const list = () =>
    screen.getByRole<HTMLInputElement>('combobox', {
      name: 'Course Directory',
    });
  const choose = async (course: string) => {
    fireEvent.mouseDown(list());
    fireEvent.click(screen.getByRole('option', { name: course }));
    fireEvent.blur(list());
    await waitForFiles();
  };
  const notices = () =>
    screen.queryAllByRole('alert').map(({ textContent }) => textContent);
  const modal = () => store.getState().commonApp.modal;
  const typedText = () =>
    screen.getByLabelText<HTMLTextAreaElement>('slide').value;

  /** The slides of which the next read is held, with what holds it. */
  let holds: Map<string, () => Promise<void>>;
  /**
   * Holds what the next read of the slide of a course found, as a slow disk
   * does, until the test releases it.
   */
  const holdSlide = (course: string) => {
    let end: (error?: Error) => void = () => undefined;
    let isHeld = false;
    const released = new Promise<void>((resolve, reject) => {
      end = (error) => (error ? reject(error) : resolve());
    });
    holds.set(slideOf(course), () => {
      isHeld = true;
      return released;
    });
    return {
      isHeld: () => isHeld,
      release: async (error?: Error) => {
        await run(() => end(error));
        await waitForFiles();
      },
    };
  };
  /** Chooses a course of which the read does not end yet. */
  const chooseSlow = async (course: string) => {
    const read = holdSlide(course);
    await choose(course);
    await waitFor(() => expect(read.isHeld()).toBe(true));
    return read;
  };
  const expectFirstWith = (text: string) => {
    expect(list().value).toBe('first');
    expect(typedText()).toBe(text);
  };
  const saveSlideAndCourse = async () => {
    openSaveDialog();
    await run(() => lessons.saveCourseFile());
    expect(isUnsaved()).toBe(false);
  };

  beforeEach(async () => {
    holds = new Map();
    const { promises } = fs.fs;
    const { readFile } = promises;
    jest
      .spyOn(promises, 'readFile')
      .mockImplementation(async (...args: Parameters<typeof readFile>) => {
        const found = await Reflect.apply(readFile, promises, args);
        const path = String(args[0]);
        const hold = holds.get(path);
        holds.delete(path);
        await hold?.();
        return found;
      });
    const create = (courseName: string) =>
      git.handleCreateCourse({
        courseName,
        courseDescription: '',
        courseId: `https://example.com/${courseName}`,
        firstAuName: 'Introduction',
      });
    for (const courseName of ['second', 'third', 'first']) {
      await run(() => create(courseName));
      volume.writeFileSync(slideOf(courseName), `Welcome to ${courseName}`);
    }
    cleanup();
    newStore();
    store.dispatch(selectCourse({ basePath: 'first' }));
    renderEditor(<LessonDrawer />);
    await waitFor(() => expectFirstWith('Welcome to first'));
    await waitForFiles();
  });

  it('keeps an edit that is less than a second old, and says why', async () => {
    const second = await chooseSlow('second');
    type('typed text');
    expect(isUnsaved()).toBe(false);
    await second.release();

    expectFirstWith('typed text');
    expect(isUnsaved()).toBe(true);
    expect(notices()).toEqual([courseKeptOpenMessage('second')]);
    expect(modal().type).toBe('');

    await saveSlideAndCourse();
    expect(savedText()).toBe('typed text');
    await choose('second');
    expect(list().value).toBe('second');
    expect(typedText()).toBe('Welcome to second');
  });

  it('keeps another change to the course, such as a new lesson name', async () => {
    const second = await chooseSlow('second');
    act(() => {
      store.dispatch(updateDirtyDisplay({ reason: 'change lesson name' }));
    });
    await second.release();

    expectFirstWith('Welcome to first');
    expect(notices()).toEqual([courseKeptOpenMessage('second')]);
  });

  it('keeps the text typed after each of two choices', async () => {
    const second = await chooseSlow('second');
    type('typed text');
    await choose('third');
    // The list asks what to do with the text before it opens the next course.
    expect(modal().meta).toMatchObject({
      title: 'Save Changes First?',
      notify: MessageType.changeCourse,
      coursePath: 'third',
    });
    await saveSlideAndCourse();
    const third = holdSlide('third');
    await run(() => {
      lessons.sendMessage({
        type: MessageType.changeCourse,
        meta: { coursePath: 'third' },
      });
    });
    await waitForFiles();
    expect(third.isHeld()).toBe(true);
    type('more text');
    await second.release();
    expectFirstWith('more text');
    expect(notices()).toEqual([]);
    await third.release();

    expectFirstWith('more text');
    expect(notices()).toEqual([courseKeptOpenMessage('third')]);
    expect(savedText()).toBe('typed text');
  });

  it('keeps the text when the read of the other course fails', async () => {
    const second = await chooseSlow('second');
    type('typed text');
    await second.release(new Error('The disk failed.'));

    expectFirstWith('typed text');
    expect(notices()).toEqual([courseKeptOpenMessage('second')]);
    expect(modal().type).toBe('');
  });

  it('creates no course in the meantime, and keeps the text of the open one', async () => {
    const second = await chooseSlow('second');
    await run(() =>
      expect(
        git.handleCreateCourse({
          courseName: 'fourth',
          courseDescription: '',
          courseId: 'https://example.com/fourth',
          firstAuName: 'Introduction',
        }),
      ).rejects.toThrow(courseLoadingMessage),
    );
    expect(volume.existsSync(`${folder}/fourth`)).toBe(false);
    type('typed text');
    await second.release();

    expectFirstWith('typed text');
    await saveSlideAndCourse();
    expect(savedText()).toBe('typed text');
    expect(volume.readFileSync(slideOf('second'), 'utf8')).toBe(
      'Welcome to second',
    );
  });

  it('opens the course at once when its read ends in another view', async () => {
    const second = await chooseSlow('second');
    act(() => {
      store.dispatch(changeViewMode(ViewModeEnum.CodeEditor));
    });
    const again = holdSlide('second');
    await second.release();
    act(() => {
      store.dispatch(changeViewMode(ViewModeEnum.Designer));
    });
    await waitForFiles();
    type('typed text');
    await again.release();

    expect(list().value).toBe('second');
    expect(typedText()).toBe('typed text');
    await saveSlideAndCourse();
    expect(volume.readFileSync(slideOf('second'), 'utf8')).toBe('typed text');
  });
});
