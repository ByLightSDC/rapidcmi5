import { useContext } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';

import courseBuilder, {
  addCourseOperation,
  changeViewMode,
  hasUnfinishedSave,
  isDisplayDirty,
  saveSlideContent,
  updateAuIndex,
  updateDirtyDisplay,
} from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import { RootState } from '../store/store';
import { AuthorError } from '../../services/course/authorError';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { ILessonNode, LessonTreeNodeType } from '../course/lessonNode';
import { RC5Context, RC5ContextProvider } from '../course/RC5Context';
import { useCourseData } from '../course/useCourseData';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from './GitContext';

jest.mock('./usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/repo/';
const message = (path: string) =>
  `This save was stopped because "${path}" is outside this course's folder. ` +
  'Copy your new text, then discard your changes.';
const repair = ' Renaming this course from the course menu can repair it.';

const createStore = () =>
  configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let project: React.ContextType<typeof GitContext>;
let lessonActions: React.ContextType<typeof RC5Context>;
let courseActions: ReturnType<typeof useCourseData>;

const Probe = () => {
  project = useContext(GitContext);
  lessonActions = useContext(RC5Context);
  courseActions = useCourseData();
  return null;
};

const editor = () => store.getState().courseBuilder;
const lessons = () => editor().courseData.blocks.flatMap((block) => block.aus);
const shownTexts = () => lessons().map(({ slides }) => slides[0].content);
const file = (path: string) => volume.readFileSync(disk + path, 'utf8');

/** Lists every file of the project with its text, without the Git data. */
const files = () =>
  Object.fromEntries(
    Object.entries(volume.toJSON()).filter(([path]) => !path.includes('/.git')),
  );

const openCourse = async (coursePath: string) => {
  await act(() => project.handleLoadCourse(coursePath));
  expect(editor().courseSource?.basePath).toBe(coursePath);
};

/** Starts an editor that holds nothing yet, and opens a course in it. */
const startEditor = async (coursePath: string) => {
  cleanup();
  store = createStore();
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  render(
    <Provider store={store}>
      <GitContextProvider>
        <RC5ContextProvider>
          <Probe />
        </RC5ContextProvider>
      </GitContextProvider>
    </Provider>,
  );
  await waitFor(() => expect(editor().courseSource).not.toBeNull());
  await openCourse(coursePath);
};

/** Writes a course with one lesson, called after its folder, in each folder. */
const writeCourse = async (coursePath: string, folders: string[]) => {
  const course: CourseData = {
    courseTitle: coursePath,
    courseId: `https://example.com/${coursePath}`,
    courseDescription: '',
    rc5Version: '0.0.1',
    blocks: [
      {
        blockName: coursePath,
        aus: folders.map((folder) => {
          const dirPath = [coursePath, folder].filter(Boolean).join('/');
          return {
            auName: folder.split('/').pop() || 'Intro',
            dirPath,
            slides: [{ slideTitle: 'Start', filepath: `${dirPath}/start.md` }],
          };
        }),
      },
    ],
  };
  await fs.createFile(repo, `${coursePath}/RC5.yaml`, YAML.stringify(course));
  for (const { dirPath, slides } of course.blocks[0].aus) {
    await fs.createFile(repo, slides[0].filepath, `text of ${dirPath}`);
  }
};

/** Stores the open slide, which the editor also does when it is only viewed. */
const storeOpenSlide = (content: string) =>
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content }));
  });

const typeText = (content: string) => {
  storeOpenSlide(content);
  act(() => {
    store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
  });
};

const renameLesson = (index: number, name: string) => {
  const lesson: ILessonNode = {
    id: index,
    name: lessons()[index].auName,
    type: LessonTreeNodeType.Lesson,
    block: 0,
    lesson: index,
    children: [],
    parent: null,
  };
  act(() => lessonActions.changeLessonName(name, lesson));
};

/** Runs an action that is refused, and checks what the author gets to see. */
const expectRefusal = async (action: () => Promise<unknown>, text: string) => {
  const before = files();
  let error: unknown;
  await act(async () => {
    error = await action().catch((reason) => reason);
  });
  expect(error).toBeInstanceOf(AuthorError);
  expect((error as AuthorError).message).toBe(text);
  expect(files()).toEqual(before);
  expect(isDisplayDirty(store.getState() as RootState)).toBe(true);
  expect(hasUnfinishedSave(store.getState() as RootState)).toBe(false);
};

const save = () => lessonActions.saveCourseFile();

/** Discards in the way that the save form does. */
const discard = () =>
  act(async () => {
    await lessonActions.discardLessonChanges();
    store.dispatch(updateDirtyDisplay({ counter: 0 }));
  });

const rename = (name: string) =>
  act(() => lessonActions.changeCourseName(name));

/** Renames the course, and gives the error that the author gets to see. */
const failedRename = async (name = 'Journey') => {
  let error: unknown;
  await act(async () => {
    error = await lessonActions
      .changeCourseName(name)
      .catch((reason) => reason);
  });
  expect(error).toBeInstanceOf(AuthorError);
  return (error as AuthorError).message;
};

/** Copies the course in the file tree, and opens the copy. */
const openCopy = async (folders: string[]) => {
  await writeCourse('voyage', folders);
  await fs.createFile(repo, 'copies/notes.txt', 'notes');
  await startEditor('voyage');
  await act(() => project.handleCopyFile('voyage', 'copies'));
  await openCourse('copies/voyage');
};

/** Renames the course folder in the file tree, and opens it. */
const openRenamedFolder = async (folders: string[]) => {
  await writeCourse('voyage', folders);
  await startEditor('voyage');
  await act(() => project.handleRenameFile('voyage', 'expedition', true));
  await openCourse('expedition');
};

beforeEach(async () => {
  for (const method of ['error', 'log', 'warn'] as const) {
    jest.spyOn(console, method).mockImplementation(() => undefined);
  }
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);
});

afterEach(() => jest.restoreAllMocks());

describe.each([
  ['copied', openCopy],
  ['renamed', openRenamedFolder],
])('a course that was %s in the file tree', (_name, open) => {
  beforeEach(() => open(['map', 'trail']));

  it('refuses to save an edit, and can discard it', async () => {
    const texts = shownTexts();
    typeText('new text');
    await expectRefusal(save, message('voyage/map') + repair);

    await discard();
    expect(shownTexts()).toEqual(texts);
  });

  it('refuses to save a new lesson name', async () => {
    renameLesson(1, 'Harbour');
    await expectRefusal(save, message('voyage/map'));
  });

  it('refuses to save before anything of a new lesson is written', async () => {
    await act(() =>
      courseActions.handleCreateLesson({
        auName: 'Reef',
        blockName: 'voyage',
        courseName: 'voyage',
        coursePath: editor().courseSource?.basePath ?? '',
      }),
    );
    await expectRefusal(save, message('voyage/map'));
  });

  it('does not advise to rename when another slide is unsaved too', async () => {
    storeOpenSlide('new text');
    act(() => {
      store.dispatch(updateAuIndex(1));
    });
    typeText('other new text');
    await expectRefusal(save, message('voyage/map'));
  });

  it('refuses to rename the course while it has unsaved text', async () => {
    typeText('new text');
    await expectRefusal(
      () => lessonActions.changeCourseName('Journey'),
      message('voyage/map') + repair,
    );
    expect(shownTexts()[0]).toBe('new text');
  });

  it('saves again after the edit is discarded and the course is renamed', async () => {
    const original = Object.entries(files()).filter(([path]) =>
      path.startsWith(`${disk}voyage/`),
    );
    typeText('new text');
    await expectRefusal(save, message('voyage/map') + repair);
    await discard();

    // The slide is on screen, so the editor stores it before the rename.
    storeOpenSlide('This slide data could not be presented');
    await rename('Journey');
    await waitFor(() =>
      expect(shownTexts()).toEqual([
        'text of voyage/map',
        'text of voyage/trail',
      ]),
    );
    expect(file('journey/map/start.md')).toBe('text of voyage/map');

    typeText('new text');
    await act(async () => {
      await save();
    });
    expect(file('journey/map/start.md')).toBe('new text');
    expect(file('journey/trail/start.md')).toBe('text of voyage/trail');
    // The copy leaves its original alone, and a renamed folder has none.
    expect(
      Object.entries(files()).filter(([path]) =>
        path.startsWith(`${disk}voyage/`),
      ),
    ).toEqual(original);
  });
});

describe('when the rename of a course that was only viewed fails', () => {
  const notChanged =
    "The course couldn't be renamed. Nothing in it was changed. Try renaming it again.";
  const maybeIncomplete =
    "The course couldn't be renamed, and its files may be incomplete. " +
    'Reload the editor and check the folders "copies/voyage" and "journey".';

  const failMove = () =>
    jest
      .spyOn(fs.fs.promises, 'rename')
      .mockRejectedValueOnce(new Error('Storage failed'));

  /** Makes the next write of RC5.yaml fail after it cut the file short. */
  const failMeta = () =>
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementationOnce(async (...[path]: unknown[]) => {
        volume.writeFileSync(String(path), '');
        throw new Error('Storage failed');
      });

  /** Makes the reads of a path fail, as when the access to it is lost. */
  const failStat = (failingPath: string) => {
    const { stat } = fs.fs.promises;
    return jest
      .spyOn(fs.fs.promises, 'stat')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === failingPath) throw new Error('Storage failed');
        return Reflect.apply(stat, fs.fs.promises, args);
      });
  };

  const expectFailedRename = async (text: string) => {
    expect(await failedRename()).toBe(text);
    expect(isDisplayDirty(store.getState() as RootState)).toBe(false);
    expect(hasUnfinishedSave(store.getState() as RootState)).toBe(false);
  };

  beforeEach(async () => {
    await openCopy(['map', 'trail']);
    // The slide is on screen, so the editor stores it before the rename.
    storeOpenSlide('text of voyage/map');
  });

  it.each([
    ['the course cannot be read', `${disk}copies/voyage`],
    ['the new folder cannot be checked', `${disk}journey`],
  ])('says that nothing changed when %s', async (_name, path) => {
    const before = files();
    const failure = failStat(path);
    await expectFailedRename(notChanged);
    expect(files()).toEqual(before);

    failure.mockRestore();
    await rename('Journey');
    expect(file('journey/map/start.md')).toBe('text of voyage/map');
  });

  it('says that the name is in use when only the disk has that folder', async () => {
    await fs.createFile(repo, 'journey/notes.txt', 'notes');
    const before = files();
    await expectFailedRename(
      'This course name is already in use for this repository',
    );
    expect(files()).toEqual(before);
  });

  it.each([
    ['its folder could not be moved', () => failMove()],
    ['RC5.yaml was cut short', () => failMeta()],
    [
      'RC5.yaml was cut short and the folder is not put back',
      () => {
        const { rename: move } = fs.fs.promises;
        failMeta();
        jest
          .spyOn(fs.fs.promises, 'rename')
          .mockImplementationOnce((...args: unknown[]) =>
            Reflect.apply(move, fs.fs.promises, args),
          )
          .mockRejectedValueOnce(new Error('Storage failed'));
      },
    ],
  ])('names both folders when %s', async (_name, fail) => {
    fail();
    await expectFailedRename(maybeIncomplete);
    // The author is not held back from opening another course.
    await openCourse('voyage');
  });

  it('can discard an edit after the failure and rename the course again', async () => {
    failMove();
    await expectFailedRename(maybeIncomplete);
    typeText('new text');
    await expectRefusal(save, message('voyage/map') + repair);
    await discard();
    expect(shownTexts()[0]).not.toBe('new text');
    await rename('Journey');
    expect(file('journey/map/start.md')).toBe('text of voyage/map');
  });
});

it('keeps the edit and asks for a save when the rename of a normal course fails', async () => {
  await writeCourse('voyage', ['map']);
  await startEditor('voyage');
  jest
    .spyOn(fs.fs.promises, 'rename')
    .mockRejectedValueOnce(new Error('Storage failed'));
  expect(await failedRename()).toBe(
    'The course could not be renamed. Your text is still in the editor. Save the course before you try again.',
  );
  expect(hasUnfinishedSave(store.getState() as RootState)).toBe(true);
  await act(async () => {
    await save();
  });
  expect(hasUnfinishedSave(store.getState() as RootState)).toBe(false);
});

// A rename keeps only the last folder of a lesson, so it cannot repair these.
it.each([
  ['a copied', openCopy],
  ['a renamed', openRenamedFolder],
])(
  'does not advise to rename %s course with nested lessons',
  async (_, open) => {
    await open(['map', 'coast/north/trail']);
    const texts = shownTexts();
    typeText('new text');
    await expectRefusal(save, message('voyage/map'));
    await discard();
    expect(shownTexts()).toEqual(texts);
  },
);

// Discarding brings the nested lesson back, and a rename cannot repair that one.
it('does not advise to rename when a nested lesson was deleted', async () => {
  await openCopy(['map', 'coast/trail']);
  act(() => lessonActions.deleteLesson(1));
  expect(lessons()).toHaveLength(1);
  await expectRefusal(save, message('voyage/map'));
});

it('saves a course with a lesson folder that starts with two dots', async () => {
  await writeCourse('voyage', ['..map/trail']);
  await startEditor('voyage');
  typeText('new text');
  await act(async () => {
    await save();
  });
  expect(file('voyage/..map/trail/start.md')).toBe('new text');
});

it('refuses a path that leaves the project', async () => {
  await writeCourse('voyage', ['map']);
  await startEditor('voyage');
  act(() => {
    store.dispatch(
      addCourseOperation({
        filepath: '../voyage/map',
        operation: Operation.Delete,
      }),
    );
    store.dispatch(updateDirtyDisplay({ reason: 'delete lesson' }));
  });
  await expectRefusal(save, message('../voyage/map'));
});

it('refuses to move a lesson out of the course folder before it writes', async () => {
  await writeCourse('voyage', ['']);
  await startEditor('voyage');
  typeText('new text');
  await expectRefusal(save, message('intro'));
  await discard();
  expect(shownTexts()).toEqual(['text of voyage']);
});

it('stores an edit that is still unsaved when a course is renamed', async () => {
  await writeCourse('voyage', ['map']);
  await startEditor('voyage');
  typeText('new text');
  await rename('Journey');
  expect(file('journey/map/start.md')).toBe('new text');
});
