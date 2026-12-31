import { useContext } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { NotificationsProvider } from '@toolpad/core';
import { Provider } from 'react-redux';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';

import courseBuilder, {
  addCourseOperation,
  changeViewMode,
  hasUnfinishedSave,
  isDisplayDirty,
  saveSlideContent,
  updateDirtyDisplay,
  updateAuAndSlideIndex,
} from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
  recalculateFileTree,
  setFileContent,
  setSelectedFile,
} from '../store/repoManagerReducer';
import { RootState } from '../store/store';
import { AuthorError } from '../../services/course/authorError';
import { courseUnreadableMessage } from '../../services/course/messages';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import {
  registerUnsavedText,
  unsavedFile,
} from '../../services/storage/unsavedText';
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
      <NotificationsProvider>
        <GitContextProvider>
          <RC5ContextProvider>
            <Probe />
          </RC5ContextProvider>
        </GitContextProvider>
      </NotificationsProvider>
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

/** Discards as the course menu does. */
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

/** Opens a copy that another program made, with the paths of the original. */
const openCopy = async (folders: string[]) => {
  await writeCourse('voyage', folders);
  for (const [path, text] of Object.entries(files())) {
    const copy = path.replace(`${disk}voyage/`, 'copies/voyage/');
    if (copy !== path) await fs.createFile(repo, copy, text ?? '');
  }
  await startEditor('voyage');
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
  ['copied by another program', openCopy],
  ['renamed in the file tree', openRenamedFolder],
])('a course that was %s', (_name, open) => {
  beforeEach(() => open(['map', 'trail']));

  it('refuses to save an edit, and can discard it', async () => {
    const texts = shownTexts();
    typeText('new text');
    await expectRefusal(save, message('voyage/map'));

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
        blockIndex: 0,
        courseName: 'voyage',
        repoPath: editor().courseSource?.repoPath ?? '',
        coursePath: editor().courseSource?.basePath ?? '',
      }),
    );
    await expectRefusal(save, message('voyage/map'));
  });

  it('refuses to rename the course while it has unsaved text', async () => {
    typeText('new text');
    await expectRefusal(
      () => lessonActions.changeCourseName('Journey'),
      message('voyage/map'),
    );
    expect(shownTexts()[0]).toBe('new text');
  });

  it('saves again after the edit is discarded and the course is renamed', async () => {
    const original = Object.entries(files()).filter(([path]) =>
      path.startsWith(`${disk}voyage/`),
    );
    typeText('new text');
    await expectRefusal(save, message('voyage/map'));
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

describe('a course that is pasted in the file tree', () => {
  const courseList = () =>
    store
      .getState()
      .repoManager.fileState.availableCourses.map(({ basePath }) => basePath)
      .sort();
  const paste = (source = 'voyage') =>
    act(() => project.handleCopyFile(source, 'copies'));
  const inFolder = (folder: string) =>
    Object.entries(files()).filter(([path]) =>
      path.startsWith(`${disk}${folder}/`),
    );

  beforeEach(async () => {
    await writeCourse('voyage', ['map', 'trail']);
    await fs.createFile(repo, 'copies/notes.txt', 'notes');
    await startEditor('voyage');
  });

  it('saves an edit and a new lesson name in the copy only', async () => {
    const original = inFolder('voyage');
    await paste();
    await openCourse('copies/voyage');
    expect(shownTexts()).toEqual([
      'text of voyage/map',
      'text of voyage/trail',
    ]);

    typeText('new text');
    renameLesson(1, 'Harbour');
    await act(async () => {
      await save();
    });

    expect(file('copies/voyage/map/start.md')).toBe('new text');
    expect(file('copies/voyage/harbour/start.md')).toBe('text of voyage/trail');
    expect(inFolder('voyage')).toEqual(original);
    expect(isDisplayDirty(store.getState() as RootState)).toBe(false);
  });

  it('keeps the id of a lesson that was renamed before', async () => {
    renameLesson(0, 'Harbour');
    await act(async () => {
      await save();
    });
    const lessonOf = (path: string) => {
      const course: CourseData = YAML.parse(String(file(path)));
      return course.blocks[0].aus[0];
    };
    const { keptId } = lessonOf('voyage/RC5.yaml');
    expect(keptId).toBeDefined();

    await paste();
    expect(lessonOf('copies/voyage/RC5.yaml')).toMatchObject({
      auName: 'Harbour',
      keptId,
      dirPath: 'copies/voyage/harbour',
    });
    await openCourse('copies/voyage');
    typeText('new text');
    await act(async () => {
      await save();
    });
    expect(lessonOf('copies/voyage/RC5.yaml').keptId).toBe(keptId);
  });

  it('is in the course list at once, with the courses in it', async () => {
    await writeCourse('voyage/map/inner', ['one']);
    await fs.createFile(repo, 'voyage/broken/RC5.yaml', 'blocks: [');

    await paste();

    const copies = ['copies/voyage', 'copies/voyage/broken'];
    expect(courseList()).toEqual([
      ...copies,
      'copies/voyage/map/inner',
      'voyage',
      'voyage/broken',
      'voyage/map/inner',
    ]);
    expect(
      store.getState().repoManager.fileState.availableCourses,
    ).toContainEqual({ basePath: 'copies/voyage/broken', isUnreadable: true });
  });

  it('leaves the open course and its unsaved text in the editor', async () => {
    typeText('new text');
    const { courseData, courseSource } = editor();

    await paste();

    expect(courseList()).toContain('copies/voyage');
    expect(editor().courseData).toEqual(courseData);
    expect(editor().courseSource).toEqual(courseSource);
    expect(isDisplayDirty(store.getState() as RootState)).toBe(true);
    await act(async () => {
      await save();
    });
    expect(file('voyage/map/start.md')).toBe('new text');
    expect(file('copies/voyage/map/start.md')).toBe('text of voyage/map');
  });

  describe.each<[string, string, () => Promise<unknown>]>([
    [
      'two folders can be its lesson',
      'field/deep/map',
      async () => {
        await writeCourse('field', ['deep/map']);
        await fs.createFile(repo, 'field/map/start.md', 'text of another');
      },
    ],
    [
      'another course has the folder of its lesson',
      'field/map',
      async () => {
        await writeCourse('field', ['map']);
        await writeCourse('field/map', ['trail']);
      },
    ],
  ])('after a rename of its folder, when %s', (_name, lesson, write) => {
    beforeEach(async () => {
      await write();
      await act(() => project.handleRenameFile('field', 'expedition', true));
      await paste('expedition');
      await openCourse('copies/expedition');
    });

    it.each([
      ['an edit', () => typeText('new text')],
      ['a new lesson name', () => renameLesson(0, 'Harbour')],
    ])('refuses to save %s and changes no file', async (_change, change) => {
      change();
      await expectRefusal(save, message(lesson));
    });
  });

  it('is in the course list when a stopped paste could not be removed', async () => {
    const { writeFile } = fs.fs.promises;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === `${disk}copies/voyage/trail/start.md`)
          throw new Error('Disk full');
        return Reflect.apply(writeFile, fs.fs.promises, args);
      });
    jest
      .spyOn(fs.fs.promises, 'unlink')
      .mockRejectedValue(new Error('Disk busy'));

    let error: unknown;
    await act(async () => {
      error = await project
        .handleCopyFile('voyage', 'copies')
        .catch((reason) => reason);
    });

    expect(error).toHaveProperty(
      'message',
      expect.stringContaining('a part of the copy is left in "copies/voyage"'),
    );
    expect(courseList()).toEqual(['copies/voyage', 'voyage']);
  });

  /** Runs something once, while the course list is read after the paste. */
  const whileListIsRead = (run: () => Promise<unknown> | void) => {
    const { getFileContent } = fs;
    let isDone = false;
    jest.spyOn(fs, 'getFileContent').mockImplementation(async (...args) => {
      const content = await Reflect.apply(getFileContent, fs, args);
      if (!isDone && args[1] === 'copies/voyage/RC5.yaml') {
        isDone = true;
        await run();
      }
      return content;
    });
  };

  it('is not put in the list of another project', async () => {
    const listed: string[] = [];
    let stop: () => void = () => undefined;
    whileListIsRead(() => {
      store.dispatch(setCurrentRepo('other'));
      // The other project lists its own courses later, so every list counts.
      stop = store.subscribe(() => listed.push(...courseList()));
    });

    await paste();
    stop();

    expect(store.getState().repoManager.repoAccessObject?.repoName).toBe(
      'other',
    );
    expect(listed).toEqual([]);
    expect(courseList()).toEqual([]);
  });

  it('is listed with a course that was pasted at the same time', async () => {
    await writeCourse('field', ['map']);
    whileListIsRead(() => project.handleCopyFile('field', 'copies'));

    await paste();

    expect(courseList()).toEqual([
      'copies/field',
      'copies/voyage',
      'field',
      'voyage',
    ]);
  });

  it('is listed with a course that is created during the paste, which is there once', async () => {
    const { writeFile } = fs.fs.promises;
    let goOn: () => void = () => undefined;
    const isPasted = new Promise<void>((resolve) => (goOn = resolve));
    let tellWritten: () => void = () => undefined;
    const isWritten = new Promise<void>((resolve) => (tellWritten = resolve));
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        await Reflect.apply(writeFile, fs.fs.promises, args);
        if (args[0] !== `${disk}journey/RC5.yaml`) return;
        tellWritten();
        await isPasted;
      });

    await act(async () => {
      const creating = project.handleCreateCourse({
        courseName: 'journey',
        courseId: 'https://example.com/journey',
        courseDescription: '',
        firstAuName: 'Intro',
      });
      await isWritten;
      await project.handleCopyFile('voyage', 'copies');
      expect(courseList()).toEqual(['copies/voyage', 'journey', 'voyage']);
      goOn();
      await creating;
    });

    expect(courseList()).toEqual(['copies/voyage', 'journey', 'voyage']);
    expect(editor().courseSource?.basePath).toBe('journey');
  });

  it('stays in the list when a course is opened during the paste', async () => {
    const { getFolderStructure } = fs;
    let goOn: () => void = () => undefined;
    const isPasted = new Promise<void>((resolve) => (goOn = resolve));
    jest
      .spyOn(fs, 'getFolderStructure')
      .mockImplementationOnce(async (...args) => {
        const folders = await Reflect.apply(getFolderStructure, fs, args);
        await isPasted;
        return folders;
      });

    await act(async () => {
      const opening = project.handleLoadCourse('voyage');
      await project.handleCopyFile('voyage', 'copies');
      goOn();
      await opening;
    });

    expect(courseList()).toEqual(['copies/voyage', 'voyage']);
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
    await expectRefusal(save, message('voyage/map'));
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

// The saved paths of the course are read as a browser and as Windows read them.
it.each([
  ['names a sibling folder', 'voyage\\old/map'],
  ['leaves the folder on Windows', 'voyage/map\\..\\..\\other'],
  ['is inside only on Windows', 'voyage\\map'],
])('refuses a path with a backslash that %s', async (_name, dirPath) => {
  await writeCourse('voyage', ['map']);
  await writeCourse('voyage\\old', ['map']);
  const meta = String(file('voyage/RC5.yaml'));
  await fs.updateFile(
    repo,
    'voyage/RC5.yaml',
    meta.replaceAll('voyage/map', dirPath),
  );
  await startEditor('voyage');
  typeText('new text');
  await expectRefusal(save, message(dirPath));
});

it.each([
  ['the course', 'voyage\\old', 'map'],
  ['a lesson folder', 'voyage', 'coast\\west/map'],
])('saves when the name of %s has a backslash', async (_name, path, folder) => {
  await writeCourse(path, [folder]);
  await startEditor(path);
  typeText('new text');
  await act(async () => {
    await save();
  });
  expect(file(`${path}/${folder}/start.md`)).toBe('new text');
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

it('imports its own export of a lesson in the course folder, and keeps the text of a refused save', async () => {
  // The encoder of the test environment returns an array of another realm.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });
  const buildFolder = '/gitfs/export';
  volume.fromJSON(
    { 'index.html': '<html></html>', 'cfg.json': '{}', 'favicon.ico': 'icon' },
    buildFolder,
  );
  await writeCourse('voyage', ['']);
  await startEditor('voyage');
  const exported = await JSZip.loadAsync(
    await fs.buildCmi5CourseBlob(repo, 'voyage', buildFolder),
  );
  const content = await exported.generateAsync({ type: 'arraybuffer' });
  // The File of the test environment cannot be read as an array buffer.
  const zipFile = Object.assign(new File([], 'voyage.zip'), {
    arrayBuffer: async () => content,
  });

  await act(() =>
    project.handleCreateCourse({
      courseName: 'journey',
      courseId: 'https://example.com/journey',
      courseDescription: '',
      firstAuName: '',
      zipFile,
    }),
  );
  expect(editor().courseSource?.basePath).toBe('journey');
  expect(shownTexts()).toEqual(['text of voyage']);
  expect(file('journey/start.md')).toBe('text of voyage');

  typeText('new text');
  await expectRefusal(save, message('intro'));
  expect(shownTexts()).toEqual(['new text']);
});

it('stores an edit that is still unsaved when a course is renamed', async () => {
  await writeCourse('voyage', ['map']);
  await startEditor('voyage');
  typeText('new text');
  await rename('Journey');
  expect(file('journey/map/start.md')).toBe('new text');
});

describe('saving a file in Project Files', () => {
  const path = 'voyage/trail/start.md';
  const edit = (name: string, text: string) =>
    act(() => project.handleUpdateFile(name, text));

  beforeEach(async () => {
    await writeCourse('voyage', ['map', 'trail', 'home']);
    await writeCourse('voyages', ['other']);
    await startEditor('voyage');
    act(() => {
      store.dispatch(updateAuAndSlideIndex([1, 0]));
      store.dispatch(changeViewMode(ViewModeEnum.CodeEditor));
    });
  });

  it('keeps the open lesson in an older course and reads its new text', async () => {
    await edit(path, 'a new trail');
    expect(editor().courseSource?.basePath).toBe('voyage');
    expect(editor().currentAuIndex).toBe(1);
    expect(shownTexts()[1]).toBe('a new trail');
    expect(file(path)).toBe('a new trail');
  });

  it('keeps the slide by path and opens the first one if it is removed', async () => {
    const course = editor().courseData;
    const meta = 'voyage/RC5.yaml';
    const changed = YAML.parse(YAML.stringify(course));
    const slides = changed.blocks[0].aus[1].slides;
    for (const name of ['first', 'second']) {
      const filepath = 'voyage/trail/' + name + '.md';
      await fs.createFile(repo, filepath, name);
      slides.unshift({ slideTitle: name, filepath });
    }
    await edit(meta, YAML.stringify(changed));
    expect(editor().currentSlideIndex).toBe(2);
    slides.pop();
    await edit(meta, YAML.stringify(changed));
    expect(editor().currentAuIndex).toBe(1);
    expect(editor().currentSlideIndex).toBe(0);
    expect(shownTexts()[1]).toBe('second');
    changed.blocks[0].aus.splice(1, 1);
    await edit(meta, YAML.stringify(changed));
    expect(lessons()[editor().currentAuIndex].auName).toBe('map');
  });

  it('explains how to keep both edits before changing a dirty course', async () => {
    typeText('slide edit');
    await expectRefusal(
      () => project.handleUpdateFile(path, 'file edit'),
      'Copy your file text, then return to the course and discard the changes to the open file. Save your slide changes or choose Discard unsaved changes in the course menu. Then paste the text back in Project Files.',
    );
    expect(shownTexts()[1]).toBe('slide edit');
    await edit('voyages/other/start.md', 'outside');
    expect(file('voyages/other/start.md')).toBe('outside');
    expect(shownTexts()[1]).toBe('slide edit');
    await discard();
    await edit(path, 'file edit');
    expect(file(path)).toBe('file edit');
  });

  it.each(['blocks', 'lessons', 'slides'])(
    'keeps a readable course with no %s in the selection',
    async (level) => {
      const course: CourseData = YAML.parse(String(file('voyage/RC5.yaml')));
      if (level === 'blocks') course.blocks = [];
      if (level === 'lessons') course.blocks[0].aus = [];
      if (level === 'slides') course.blocks[0].aus[1].slides = [];
      await edit('voyage/RC5.yaml', YAML.stringify(course));
      expect(editor().courseSource?.basePath).toBe('voyage');
      expect(editor().currentBlockIndex).toBe(0);
      expect(editor().currentAuIndex).toBe(level === 'slides' ? 1 : 0);
      expect(editor().currentSlideIndex).toBe(0);
      if (level === 'slides')
        expect(lessons()[0].slides[0].content).toBe('text of voyage/map');
    },
  );

  it.each(['readable', 'damaged'])(
    'saves the file and closes an unreadable course with a %s Git index',
    async (index) => {
      const meta = 'voyage/RC5.yaml';
      const git = new GitOperations(fs);
      await git.gitAddAllModified(repo, await git.gitRepoStatus(repo));
      await git.gitCommit(repo, 'First', 'author@example.com', 'Author');
      if (index === 'damaged')
        volume.writeFileSync(disk + '.rapid-git/index', 'invalid index');
      await fs.createFile(repo, 'extra.txt', 'added outside the editor');
      await act(() => project.handleUpdateFile(meta, '[').catch(() => null));
      expect(file(meta)).toBe('[');
      expect(editor().courseSource).toBeNull();
      if (index === 'readable') {
        expect(editor().closedMessage).toBe(courseUnreadableMessage('voyage'));
        expect(project.modifiedFiles.map(({ name }) => name)).toContain(meta);
      } else {
        expect(editor().closedMessage).toContain('could not check the course');
      }
      expect(
        store
          .getState()
          .repoManager.fileState.directoryTree.map(({ id }) => id),
      ).toContain('extra.txt');
    },
  );

  it('opens a course again on the same slide once its file is repaired', async () => {
    const meta = 'voyage/RC5.yaml';
    const original = String(file(meta));
    await edit(meta, '[');
    expect(editor().closedMessage).toBe(courseUnreadableMessage('voyage'));
    await fs.updateFile(repo, path, 'recovered text');
    await edit(meta, original);
    expect(editor().closedMessage).toBeUndefined();
    expect(editor().courseSource?.basePath).toBe('voyage');
    expect(editor().currentAuIndex).toBe(1);
    expect(shownTexts()[1]).toBe('recovered text');
  });

  it('opens the next course when the files of the open one are gone', async () => {
    await fs.deleteFile(repo, 'voyage/RC5.yaml');
    let isDone = false;
    const saving = project.handleUpdateFile(path, 'a new trail').then(() => {
      isDone = true;
    });
    await waitFor(() => expect(isDone).toBe(true));
    await act(() => saving);
    expect(file(path)).toBe('a new trail');
    expect(editor().courseSource?.basePath).toBe('voyages');
    expect(shownTexts()).toEqual(['text of voyages/other']);
    expect(editor().runningReads).toBe(0);
    // The next save is not refused as one that runs beside another save.
    typeText('typed later');
    await act(save);
    expect(file('voyages/other/start.md')).toBe('typed later');
  });

  it('closes an unreadable course beside an unsaved file and keeps the text', async () => {
    const forget = registerUnsavedText({
      isUnsaved: () => true,
      texts: () => [{ name: path, text: 'typed' }],
      file: { save: async () => undefined, discard: () => undefined },
    });
    const open = { selectedFile: path, fileContent: 'text of voyage/trail' };
    act(() => {
      store.dispatch(setSelectedFile(open.selectedFile));
      store.dispatch(
        setFileContent({ content: open.fileContent, type: 'text' }),
      );
    });
    volume.writeFileSync(disk + 'voyage/RC5.yaml', '[');
    const choose = async () => {
      await act(async () => {
        await expect(project.handleLoadCourse('voyage')).rejects.toThrow(
          courseUnreadableMessage('voyage'),
        );
      });
      expect(editor().closedMessage).toBe(courseUnreadableMessage('voyage'));
      expect(unsavedFile()).toBeDefined();
      expect(store.getState().repoManager.fileState).toMatchObject(open);
    };
    try {
      await choose();
      // The closed course can be chosen again, and the file keeps its text.
      await choose();
    } finally {
      forget();
    }
  });

  it('prevents a stale save after a read failure until a successful reread', async () => {
    const read = fs.fs.promises.readFile;
    jest
      .spyOn(fs.fs.promises, 'readFile')
      .mockImplementation(async (...args: Parameters<typeof read>) => {
        if (args[0] === disk + 'voyage/home/start.md')
          throw new Error('Cannot read slide');
        return Reflect.apply(read, fs.fs.promises, args);
      });
    await act(async () => {
      await project.handleUpdateFile(path, 'new text');
    });
    expect(editor().closedMessage).toBe(courseUnreadableMessage('voyage'));
    await act(async () => {
      await expect(save()).rejects.toThrow();
    });
    expect(file(path)).toBe('new text');
    jest.restoreAllMocks();
    await edit(path, 'repaired');
    expect(shownTexts()[1]).toBe('repaired');
  });
});

it.each(['Git', 'the file tree'])(
  'a late read from %s leaves a newer selection alone',
  async (origin) => {
    await writeCourse('voyage', ['map', 'trail']);
    await startEditor('voyage');
    const first = 'voyage/map/start.md';
    const second = 'voyage/trail/start.md';
    const read = fs.fs.promises.readFile;
    let release: () => void = () => {
      throw new Error('The read has not started.');
    };
    const started = new Promise<void>((resolve) => {
      jest
        .spyOn(fs.fs.promises, 'readFile')
        .mockImplementation(async (...args: Parameters<typeof read>) => {
          if (args[0] === disk + first) {
            await new Promise<void>((resume) => {
              release = resume;
              resolve();
            });
          }
          return Reflect.apply(read, fs.fs.promises, args);
        });
    });
    await act(async () => {
      store.dispatch(setSelectedFile(first));
      const pending =
        origin === 'Git'
          ? project.handleNavToFile(first)
          : store.dispatch(recalculateFileTree(repo));
      await started;
      store.dispatch(setSelectedFile(second));
      store.dispatch(
        setFileContent({ content: 'text of voyage/trail', type: 'plaintext' }),
      );
      release();
      await pending;
    });
    expect(store.getState().repoManager.fileState).toMatchObject({
      selectedFile: second,
      fileContent: 'text of voyage/trail',
    });
  },
);
