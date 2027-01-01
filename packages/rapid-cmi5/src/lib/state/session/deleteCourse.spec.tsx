import { listFiles } from 'isomorphic-git';
import { useContext } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer, setModal } from '@rapid-cmi5/ui';
import { createFsFromVolume, IFs, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder, {
  changeViewMode,
  endCourseRead,
  openCourse,
  saveSlideContent,
  startCourseRead,
  updateAuIndex,
  updateDirtyDisplay,
} from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  RepoAccessObject,
  selectCourse,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import { RC5Context, RC5ContextProvider } from '../course/RC5Context';
import { useCourseData } from '../course/useCourseData';
import { CreateCourseType } from '../dialogs/CourseBuilderApiTypes';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import {
  runExclusiveSave,
  runUpload,
} from '../../services/course/exclusiveSave';
import { courseLoadingMessage } from '../../services/course/messages';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { GitFS } from '../../services/storage/fileSystem';
import { GitOperations } from '../../services/git/gitOperations';
import { createNewCourseInFs } from '../../services/course/useCourseOperationsUtils';
import { GitContext, GitContextProvider } from './GitContext';

jest.mock('./usePublishActions', () => ({ usePublishActions: () => ({}) }));

// The name of the project differs from the names of its courses.
const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/training/';

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let git: React.ContextType<typeof GitContext>;
let discard: () => Promise<void>;
let lessonContext: React.ContextType<typeof RC5Context>;
let createLesson: ReturnType<typeof useCourseData>['handleCreateLesson'];

const Probe = () => {
  // This hook keeps the name of the course that Discard reads again.
  createLesson = useCourseData().handleCreateLesson;
  git = useContext(GitContext);
  const lessons = useContext(RC5Context);
  lessonContext = lessons;
  discard = lessons.discardLessonChanges;
  return null;
};

const editor = () => store.getState().courseBuilder;
const fileState = () => store.getState().repoManager.fileState;
const selected = () => fileState().selectedCourse?.basePath;
const text = () => editor().courseData.blocks[0].aus[0].slides[0].content;

// The result of act is not a full promise, so it cannot be passed to expect.
const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};

const remove = (course: string) => run(() => git.handleDeleteCourse(course));
const save = () => run(() => git.syncCurrentCourseWithGit(editor().courseData));

const courses = () =>
  fileState().availableCourses.map(({ basePath }) => basePath);
const treePaths = () => fileState().directoryTree.map(({ id }) => String(id));
const fileText = (course: string) =>
  volume.readFileSync(`${disk}${course}/intro/slide-1.md`, 'utf8');

/** Starts the deletion and leaves it running. */
const startRemoval = (course: string) =>
  git.handleDeleteCourse(course) as unknown as Promise<void>;

/** Holds back work until the test opens the gate. */
const createGate = () => {
  let open = () => undefined as void;
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, passed };
};

/** Holds back the content of these courses until the test opens each gate. */
const holdCourses = (...names: string[]) => {
  const held = names.map((name) => {
    const { open, passed } = createGate();
    return { name, open, passed, isRead: false };
  });
  const read = fs.getFolderStructure;
  jest
    .spyOn(fs, 'getFolderStructure')
    .mockImplementation(async (path, ...rest) => {
      const course = held.find(({ name }) => path.endsWith(`/${name}`));
      if (course) {
        course.isRead = true;
        await course.passed;
      }
      return read(path, ...rest);
    });
  return held;
};

/** Opens the course from disk again and returns the text of its slide. */
const reloadedText = async (course: string) => {
  const { courseSource } = editor();
  await run(() => git.handleLoadCourse(course));
  expect(editor().courseSource).not.toBe(courseSource);
  return text();
};

const edit = (content: string) =>
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content }));
    store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
  });

const addCourse = (r: RepoAccessObject, name: string) =>
  createNewCourseInFs({
    r,
    fsInstance: fs,
    courseTitle: name,
    coursePath: name,
    courseAu: 'intro',
    courseDescription: name,
    courseId: name,
    baseSlideContent: `text of ${name}`,
  });

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);
  for (const name of ['alpha', 'beta', 'gamma']) await addCourse(repo, name);
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  // With a selected course, the editor loads the course once when it mounts.
  store.dispatch(selectCourse({ basePath: 'alpha', courseData: null }));
  render(
    <Provider store={store}>
      <GitContextProvider>
        <RC5ContextProvider>
          <Probe />
        </RC5ContextProvider>
      </GitContextProvider>
    </Provider>,
  );
  // The file tree is read last, after the course was opened.
  await waitFor(() => expect(treePaths()).toContain('alpha'));
  expect(text()).toBe('text of alpha');
});

afterEach(() => jest.restoreAllMocks());

it('opens another course when the selected one is deleted', async () => {
  edit('unsaved text of alpha');
  await remove('alpha');

  expect(volume.existsSync(`${disk}alpha`)).toBe(false);
  expect(selected()).toBe('beta');
  expect(courses()).toEqual(['beta', 'gamma']);
  expect(editor().courseSource?.basePath).toBe('beta');
  expect(text()).toBe('text of beta');
  expect(editor().courseOperations).toEqual({});
  expect(editor().dirtyDisplay).toBe(0);
});

it('lets the author go on after the selected course is deleted', async () => {
  await remove('alpha');
  edit('new text of beta');
  await save();
  expect(volume.readFileSync(`${disk}beta/intro/slide-1.md`, 'utf8')).toBe(
    'new text of beta',
  );
  expect(volume.existsSync(`${disk}alpha`)).toBe(false);

  await run(discard);
  await run(() => git.handleLoadCourse('gamma'));
  expect(selected()).toBe('gamma');
});

it('keeps unsaved work when another course is deleted', async () => {
  edit('unsaved text of alpha');
  const before = editor();
  await remove('beta');

  expect(volume.existsSync(`${disk}beta`)).toBe(false);
  expect(selected()).toBe('alpha');
  expect(courses()).toEqual(['alpha', 'gamma']);
  expect(text()).toBe('unsaved text of alpha');
  expect(editor().courseOperations).toEqual(before.courseOperations);
  expect(editor().dirtyDisplay).toBe(before.dirtyDisplay);
});

it('keeps the course open when its folder could not be deleted', async () => {
  edit('unsaved text of alpha');
  jest
    .spyOn(fs.fs.promises, 'readdir')
    .mockRejectedValueOnce(new Error('Access denied'));
  await remove('alpha');

  expect(selected()).toBe('alpha');
  expect(text()).toBe('unsaved text of alpha');
  expect(store.getState().commonApp.modal.meta.message).toBe(
    'Could not delete this course',
  );
});

it('deletes the rest of a course when the first attempt failed halfway', async () => {
  await remove('gamma');
  edit('unsaved text of alpha');
  const { promises } = fs.fs as IFs;
  const rmdir = promises.rmdir;
  const locked = jest
    .spyOn(promises, 'rmdir')
    .mockImplementation(async (path, ...rest) => {
      if (String(path).endsWith('/alpha')) throw new Error('Access denied');
      return rmdir(path, ...rest);
    });
  await remove('alpha');
  expect(volume.readdirSync(`${disk}alpha`)).toEqual([]);
  expect(selected()).toBe('alpha');
  locked.mockRestore();

  // This reads the list of courses again, which now has only one course.
  await run(() =>
    expect(discard()).rejects.toThrow('could not be read from disk'),
  );
  expect(courses()).toEqual(['beta']);
  await remove('alpha');

  expect(volume.existsSync(`${disk}alpha`)).toBe(false);
  expect(selected()).toBe('beta');
  expect(text()).toBe('text of beta');
});

it('opens the next course after a running upload has reached the slide', async () => {
  const picture = createGate();
  const upload = runUpload(() => picture.passed).then(() =>
    edit('text of alpha with a picture'),
  );
  const removal = startRemoval('alpha');
  await waitFor(() => expect(courses()).toEqual(['beta', 'gamma']));
  // The next course would be open by the end of this wait.
  await run(() => new Promise((resolve) => setTimeout(resolve, 200)));
  const selectedDuringUpload = selected();
  picture.open();
  await run(() => Promise.all([upload, removal]));

  expect(selectedDuringUpload).toBe('alpha');
  expect(selected()).toBe('beta');
  expect(text()).toBe('text of beta');
  expect(editor().dirtyDisplay).toBe(0);
});

it('refuses to delete the only course', async () => {
  await remove('gamma');
  await remove('beta');
  await remove('alpha');

  expect(volume.existsSync(`${disk}alpha/RC5.yaml`)).toBe(true);
  expect(selected()).toBe('alpha');
  expect(store.getState().commonApp.modal.meta.message).toContain(
    'at least one course',
  );
});

it('skips a course that cannot be opened', async () => {
  const read = fs.getFolderStructure;
  jest
    .spyOn(fs, 'getFolderStructure')
    .mockImplementation(async (path, ...rest) => {
      if (path.endsWith('/beta')) throw new Error('Storage failed');
      return read(path, ...rest);
    });
  await remove('alpha');

  expect(selected()).toBe('gamma');
  expect(text()).toBe('text of gamma');
});

it('closes the deleted course when no other course can be opened', async () => {
  const read = fs.getFolderStructure;
  jest
    .spyOn(fs, 'getFolderStructure')
    .mockImplementation(async (path, ...rest) => {
      if (/\/(beta|gamma)$/.test(path)) throw new Error('Storage failed');
      return read(path, ...rest);
    });
  edit('unsaved text of alpha');
  await remove('alpha');

  expect(editor().courseSource).toBeNull();
  expect(editor().courseOperations).toEqual({});
  expect(editor().dirtyDisplay).toBe(0);
});

it('still refuses Discard when the files of an open course are gone', async () => {
  edit('unsaved text of alpha');
  volume.rmSync(`${disk}alpha`, { recursive: true });

  await expect(run(discard)).rejects.toThrow('could not be read from disk');
  expect(text()).toBe('unsaved text of alpha');
  expect(editor().dirtyDisplay).toBeGreaterThan(0);
});

it('keeps what is written while the next course is still being read', async () => {
  const gate = createGate();
  const read = fs.getFolderStructure;
  jest.spyOn(fs, 'getFolderStructure').mockImplementation(async (...args) => {
    // This holds back every read that starts after the course appeared.
    if (selected() === 'beta') await gate.passed;
    return read(...args);
  });
  const removal = startRemoval('alpha');
  await waitFor(() => expect(selected()).toBe('beta'));
  edit('new text of beta');
  const before = editor();
  gate.open();
  await run(() => removal);
  // The file tree is read last, after any other read of the course.
  await waitFor(() => {
    expect(treePaths()).toContain('beta');
    expect(treePaths()).not.toContain('alpha');
  });

  expect(text()).toBe('new text of beta');
  expect(editor().courseOperations).toEqual(before.courseOperations);
  expect(editor().dirtyDisplay).toBe(before.dirtyDisplay);
  expect(before.dirtyDisplay).toBeGreaterThan(0);
  await save();
  expect(fileText('beta')).toBe('new text of beta');
  expect(await reloadedText('beta')).toBe('new text of beta');
});

it('keeps the course that was opened while the files were deleted', async () => {
  const gate = createGate();
  const deleteDir = fs.deleteDir;
  jest.spyOn(fs, 'deleteDir').mockImplementation(async (...args) => {
    await gate.passed;
    return deleteDir(...args);
  });
  // This load was already running when the deletion began.
  const [gamma] = holdCourses('gamma');
  const loading = git.handleLoadCourse('gamma');
  await waitFor(() => expect(gamma.isRead).toBe(true));
  const removal = startRemoval('alpha');
  gamma.open();
  await run(() => loading);
  edit('new text of gamma');
  const before = editor();
  gate.open();
  await run(() => removal);

  expect(volume.existsSync(`${disk}alpha`)).toBe(false);
  expect(courses()).toEqual(['beta', 'gamma']);
  expect(selected()).toBe('gamma');
  expect(text()).toBe('new text of gamma');
  expect(editor().courseOperations).toEqual(before.courseOperations);
  expect(editor().dirtyDisplay).toBe(before.dirtyDisplay);
  await save();
  expect(fileText('gamma')).toBe('new text of gamma');
  expect(await reloadedText('gamma')).toBe('new text of gamma');
});

it('keeps the course that was opened while the next one was read', async () => {
  const [gamma, beta] = holdCourses('gamma', 'beta');
  const loading = git.handleLoadCourse('gamma');
  await waitFor(() => expect(gamma.isRead).toBe(true));
  const removal = startRemoval('alpha');
  await waitFor(() => expect(beta.isRead).toBe(true));
  gamma.open();
  await run(() => loading);
  edit('new text of gamma');
  beta.open();
  await run(() => removal);

  expect(selected()).toBe('gamma');
  expect(text()).toBe('new text of gamma');
  expect(editor().dirtyDisplay).toBeGreaterThan(0);
});

it('keeps another selection that has the path of the deleted course', async () => {
  const [beta] = holdCourses('beta');
  const removal = startRemoval('alpha');
  await waitFor(() => expect(beta.isRead).toBe(true));
  const { courseData, courseSource } = editor();
  act(() => {
    store.dispatch(
      selectCourse({
        basePath: 'alpha',
        courseData: { ...courseData, courseId: 'replacement' },
      }),
    );
    store.dispatch(
      openCourse({
        courseData: { ...courseData, courseId: 'replacement' },
        source: courseSource,
      }),
    );
  });
  edit('text of the replacement');
  beta.open();
  await run(() => removal);

  expect(selected()).toBe('alpha');
  expect(editor().courseData.courseId).toBe('replacement');
  expect(text()).toBe('text of the replacement');
  expect(editor().dirtyDisplay).toBeGreaterThan(0);
});

describe('while a course is being deleted', () => {
  const message = 'A course is being deleted';
  const newAlpha = {
    courseName: 'alpha',
    courseDescription: 'replacement',
    courseId: 'replacement',
    firstAuName: 'intro',
  } as CreateCourseType;

  /** Returns the reason that the author gets, as an error or in a dialog. */
  const refusalOf = async (action: () => unknown) => {
    let reason: unknown;
    await run(async () => {
      reason = await Promise.resolve(action()).then(
        () => store.getState().commonApp.modal.meta?.message,
        (error) => error.message,
      );
    });
    return reason;
  };

  it('refuses every course action and edit until the next course is open', async () => {
    const [beta] = holdCourses('beta');
    const removal = startRemoval('alpha');
    await waitFor(() => expect(beta.isRead).toBe(true));
    await run(() => undefined);
    const before = editor();
    const filesBefore = volume.toJSON();

    const actions: [string, () => unknown][] = [
      ['create a course', () => git.handleCreateCourse(newAlpha)],
      ['open a course', () => git.handleLoadCourse('gamma')],
      ['rename the course', () => git.handleRenameCourse('renamed')],
      ['save', () => git.syncCurrentCourseWithGit(editor().courseData)],
      ['discard', discard],
      ['delete again', () => git.handleDeleteCourse('gamma')],
      [
        'create a lesson',
        () =>
          createLesson({
            auName: 'Second',
            blockIndex: 0,
            courseName: 'alpha',
            repoPath: editor().courseSource?.repoPath ?? '',
            coursePath: 'alpha',
          }),
      ],
    ];
    const refusals: Record<string, boolean> = {};
    for (const [name, action] of actions) {
      refusals[name] = String(await refusalOf(action)).startsWith(message);
    }
    expect(refusals).toEqual(
      Object.fromEntries(actions.map(([name]) => [name, true])),
    );
    expect(volume.toJSON()).toEqual(filesBefore);
    expect(editor()).toEqual(before);
    expect(selected()).toBe('alpha');

    // A new text for the slide is refused in the answer, not with an error.
    const replaceText = jest.fn();
    lessonContext.addEditor({ current: {} as never, replaceText });
    const result = await lessonContext.replaceSlideText('new text');
    expect(result).toEqual({
      status: 'refused',
      reason: expect.stringContaining(message),
    });
    expect(replaceText).not.toHaveBeenCalled();

    beta.open();
    await run(() => removal);
    expect(selected()).toBe('beta');
  });

  it('lets the author use the name again afterwards', async () => {
    await remove('alpha');
    await run(() => git.handleCreateCourse(newAlpha));
    edit('text of the replacement');

    expect(selected()).toBe('alpha');
    expect(editor().courseData.courseId).toBe('replacement');
    expect(text()).toBe('text of the replacement');
    expect(editor().dirtyDisplay).toBeGreaterThan(0);
    await save();
    expect(fileText('alpha')).toBe('text of the replacement');
    expect(await reloadedText('alpha')).toBe('text of the replacement');
  });

  it('accepts everything again after a deletion that failed', async () => {
    jest
      .spyOn(fs.fs.promises as IFs['promises'], 'readdir')
      .mockRejectedValueOnce(new Error('Access denied'));
    await remove('alpha');

    expect(git.deletingCourse).toBeNull();
    expect(store.getState().commonApp.modal.meta.message).toBe(
      'Could not delete this course',
    );
    edit('new text of alpha');
    await save();
    expect(fileText('alpha')).toBe('new text of alpha');
    await run(() => git.handleLoadCourse('gamma'));
    expect(selected()).toBe('gamma');
  });

  it('refuses the deletion while a save is running', async () => {
    const gate = createGate();
    const saving = runExclusiveSave(() => gate.passed);
    await remove('alpha');

    expect(volume.existsSync(`${disk}alpha/RC5.yaml`)).toBe(true);
    expect(selected()).toBe('alpha');
    expect(store.getState().commonApp.modal.meta.message).toContain(
      'already being saved',
    );
    gate.open();
    await saving;
  });
});

it('changes nothing in a project that was opened in the meantime', async () => {
  const other = { ...repo, repoName: 'other' };
  await new GitOperations(fs).initGitRepo(other);
  for (const name of ['alpha', 'delta']) await addCourse(other, name);
  const gate = createGate();
  const deleteDir = fs.deleteDir;
  jest.spyOn(fs, 'deleteDir').mockImplementation(async (...args) => {
    await gate.passed;
    return deleteDir(...args);
  });
  const removal = startRemoval('alpha');
  act(() => {
    store.dispatch(setCurrentRepo(other.repoName));
  });
  await waitFor(() =>
    expect(editor().courseSource?.repoPath).toBe('/inBrowser/other'),
  );
  gate.open();
  await run(() => removal);

  expect(volume.existsSync(`${disk}alpha`)).toBe(false);
  expect(courses()).toEqual(['alpha', 'delta']);
  expect(selected()).toBe('alpha');
  expect(editor().courseSource?.repoPath).toBe('/inBrowser/other');
  expect(store.getState().commonApp.modal.type).toBe('');
});

it('shows the first lesson of the next course with its own folder', async () => {
  await act(() =>
    createLesson({
      auName: 'Second',
      blockIndex: 0,
      courseName: 'alpha',
      repoPath: editor().courseSource?.repoPath ?? '',
      coursePath: 'alpha',
    }),
  );
  act(() => {
    store.dispatch(updateAuIndex(1));
  });
  await remove('alpha');

  expect(editor().currentAuIndex).toBe(0);
  expect(editor().currentAuPath).toBe('beta/intro');
});

describe('the list of changes in a committed project', () => {
  const alphaFiles = ['alpha/RC5.yaml', 'alpha/intro/slide-1.md'];
  const withStatus = (status: string) =>
    alphaFiles.map((name) => ({ name, status }));
  let operations: GitOperations;

  beforeEach(async () => {
    operations = new GitOperations(fs);
    await operations.gitAddAllModified(
      repo,
      await operations.gitRepoStatus(repo),
    );
    await operations.gitCommit(repo, 'First', 'author@example.com', 'Author');
    expect(git.modifiedFiles).toEqual([]);
  });

  it('shows the files of a deleted course, and Stage All includes them', async () => {
    await remove('alpha');
    expect(git.modifiedFiles).toEqual(withStatus('deleted_unstaged'));

    await run(() => git.handleStageAll(true));
    expect(git.modifiedFiles).toEqual(withStatus('deleted_staged'));
    expect(git.canCommit).toBe(true);
    expect(await operations.gitRepoStatus(repo)).toEqual(
      withStatus('deleted_staged'),
    );
  });

  it('drops a new file of the deleted course and keeps other changes', async () => {
    await run(() => git.handleCreateFile('alpha/new.txt', false, 'new'));
    const gate = createGate();
    const deleteDir = fs.deleteDir;
    jest.spyOn(fs, 'deleteDir').mockImplementation(async (...args) => {
      await gate.passed;
      return deleteDir(...args);
    });
    const removal = startRemoval('alpha');
    await run(() => git.handleCreateFile('beta/new.txt', false, 'new'));
    gate.open();
    await run(() => removal);

    expect(git.modifiedFiles).toEqual([
      { name: 'beta/new.txt', status: 'untracked' },
      ...withStatus('deleted_unstaged'),
    ]);
  });

  it('keeps a staged draft when the course cannot be removed', async () => {
    const draft = 'beta/draft.md';
    await run(() => git.handleCreateFile(draft, false, 'draft'));
    await run(() => git.handleStageAll(true));
    const staged = () =>
      listFiles({ fs: fs.fs, dir: disk, gitdir: disk + '.rapid-git' });
    expect(await staged()).toContain(draft);
    volume.unlinkSync(disk + draft);
    jest
      .spyOn(fs.fs.promises, 'unlink')
      .mockRejectedValue(new Error('Access denied'));
    await remove('beta');

    expect(courses()).toContain('beta');
    expect(await staged()).toContain(draft);
  });

  it('shows the files that a failed deletion removed', async () => {
    jest
      .spyOn(fs.fs.promises, 'rmdir')
      .mockRejectedValue(new Error('Access denied'));
    await remove('alpha');

    expect(selected()).toBe('alpha');
    expect(git.modifiedFiles).toEqual(
      alphaFiles
        .filter((name) => !volume.existsSync(disk + name))
        .map((name) => ({ name, status: 'deleted_unstaged' })),
    );
    expect(git.modifiedFiles).not.toEqual([]);
  });

  it('warns when the status cannot be read', async () => {
    volume.writeFileSync(`${disk}.rapid-git/index`, 'this is not an index');
    await remove('alpha');

    // Nothing tells whether the other course has conflicts, so it stays closed.
    expect(selected()).toBeUndefined();
    expect(store.getState().commonApp.modal.meta.message).toContain(
      'Git status could not be read',
    );
  });

  it('does not show the changes of a project that was closed', async () => {
    const gate = createGate();
    const { promises } = fs.fs as IFs;
    const readFile = promises.readFile;
    const readIndex = jest.fn();
    jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('.rapid-git/index')) {
        readIndex();
        await gate.passed;
      }
      return readFile(...args);
    });
    const removal = startRemoval('alpha');
    await waitFor(() => expect(readIndex).toHaveBeenCalled());
    act(() => {
      store.dispatch(setCurrentRepo('other'));
    });
    gate.open();
    await run(() => removal);

    expect(git.modifiedFiles).toEqual([]);
  });

  it('does not warn in another project when the status read fails', async () => {
    const gate = createGate();
    const { promises } = fs.fs as IFs;
    const readFile = promises.readFile;
    const readIndex = jest.fn();
    jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('.rapid-git/index')) {
        readIndex();
        await gate.passed;
        return 'this is not an index';
      }
      return readFile(...args);
    });
    const removal = startRemoval('alpha');
    await waitFor(() => expect(readIndex).toHaveBeenCalled());
    const otherModal = { type: 'other', id: null, name: null };
    act(() => {
      store.dispatch(setCurrentRepo('other'));
      store.dispatch(setModal(otherModal));
    });
    gate.open();
    await run(() => removal);

    expect(store.getState().commonApp.modal).toEqual(otherModal);
  });
});

describe('a new text for the slide', () => {
  const settled = { status: 'settled' } as const;
  const replaced = { status: 'replaced', text: 'new text' } as const;
  const slideEditor = () => ({
    current: { getMarkdown: () => 'old text' } as never,
    settleFields: jest.fn().mockResolvedValue(settled),
    replaceText: jest.fn().mockResolvedValue(replaced),
  });

  it('goes to the editor of the open slide', async () => {
    const editor = slideEditor();
    lessonContext.addEditor(editor);
    expect(await lessonContext.settleSlideFields()).toEqual(settled);
    expect(await lessonContext.replaceSlideText('new text', true)).toEqual(
      replaced,
    );
    expect(editor.replaceText).toHaveBeenCalledWith('new text', true);
  });

  it.each([
    ['no slide is open', undefined, 'No slide is open'],
    ['the slide is loading', { isOpenSlideLoaded: () => false }, 'No slide is'],
    ['the editor has crashed', { current: null }, 'has crashed'],
  ])('is refused while %s', async (_name, state, reason) => {
    const editor = { ...slideEditor(), ...state };
    if (state) lessonContext.addEditor(editor);
    const refused = {
      status: 'refused',
      reason: expect.stringContaining(reason),
    };
    expect(await lessonContext.settleSlideFields()).toEqual(refused);
    expect(await lessonContext.replaceSlideText('new text')).toEqual(refused);
    expect(editor.settleFields).not.toHaveBeenCalled();
    expect(editor.replaceText).not.toHaveBeenCalled();
  });

  it('is refused while the course is read, which would replace it', async () => {
    const editor = slideEditor();
    lessonContext.addEditor(editor);
    act(() => {
      store.dispatch(startCourseRead());
    });
    expect(await lessonContext.replaceSlideText('new text')).toEqual({
      status: 'refused',
      reason: courseLoadingMessage,
    });
    expect(editor.replaceText).not.toHaveBeenCalled();

    act(() => {
      store.dispatch(endCourseRead());
    });
    expect(await lessonContext.replaceSlideText('new text')).toEqual(replaced);
  });
});
