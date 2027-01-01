import {
  parseCourseDataYamlForEditor,
  stringifyCourseDataYaml,
} from '@rapid-cmi5/cmi5-build-common';
import { useContext } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer } from '@rapid-cmi5/ui';
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder, {
  addASlide,
  changeViewMode,
  deleteSlide,
  isDisplayDirty,
  missingSlidePath,
  lastSaveFailed,
  saveSlideContent,
  updateAuAndSlideIndex,
  updateDirtyDisplay,
} from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import type { RootState } from '../store/store';
import {
  AuthorError,
  SaveCanceledError,
} from '../../services/course/authorError';
import { createNewCourseInFs } from '../../services/course/useCourseOperationsUtils';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { RC5Context, RC5ContextProvider } from '../course/RC5Context';
import { LessonTreeNodeType } from '../course/lessonNode';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from './GitContext';

jest.mock('./usePublishActions', () => ({ usePublishActions: () => ({}) }));

const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/repo/';
const first = 'course/intro/slide-1.md';
const second = 'course/intro/second.md';

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let project: React.ContextType<typeof GitContext>;
let actions: React.ContextType<typeof RC5Context>;

const Probe = () => {
  project = useContext(GitContext);
  actions = useContext(RC5Context);
  return null;
};

const state = () => store.getState() as RootState;
const slides = () => state().courseBuilder.courseData.blocks[0].aus[0].slides;
const file = (path: string) =>
  volume.readFileSync(disk + path, 'utf8').toString();
/** Changes a file as another program does. */
const changeOutside = (path: string, text: string) =>
  volume.writeFileSync(disk + path, text);

const type = (content: string, slide = 0) =>
  act(() => {
    store.dispatch(updateAuAndSlideIndex([0, slide]));
    store.dispatch(saveSlideContent({ position: slide, content }));
    store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
  });

const question = () => screen.findByTestId('slide-question');
const noQuestion = () =>
  expect(screen.queryByTestId('slide-question')).toBeNull();
const answer = async (name: string) =>
  fireEvent.click(within(await question()).getByRole('button', { name }));

/** Starts work and gives a function that waits for what it ends with. */
const start = (work: () => Promise<unknown>) => {
  let ending: Promise<unknown> = Promise.resolve();
  act(() => {
    ending = work().catch((error: unknown) => error);
  });
  return async () => {
    let result: unknown;
    await act(async () => {
      result = await ending;
    });
    noQuestion();
    return result;
  };
};
const startSave = () => start(() => actions.saveCourseFile());

/** Saves, gives this answer when there is one, and gives how the save ended. */
const save = async (choice?: string) => {
  const end = startSave();
  if (choice) await answer(choice);
  return end();
};

beforeEach(async () => {
  for (const method of ['error', 'log', 'warn'] as const)
    jest.spyOn(console, method).mockImplementation(() => undefined);
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);
  await createNewCourseInFs({
    r: repo,
    fsInstance: fs,
    courseTitle: 'Course',
    coursePath: 'course',
    courseAu: 'intro',
    courseDescription: 'Course',
    courseId: 'https://example.com/course',
  });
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
  await waitFor(() =>
    expect(state().courseBuilder.courseSource).not.toBeNull(),
  );
  await act(() => project.handleLoadCourse('course'));
  act(() => {
    store.dispatch(
      addASlide({
        slide: { slideTitle: 'Second', filepath: second, content: 'two' },
        blockIndex: 0,
        auIndex: 0,
      }),
    );
  });
  await save();
  expect(file(second)).toBe('two');
});

afterEach(() => jest.restoreAllMocks());

it('asks once about the slides that changed outside, and writes nothing on Cancel', async () => {
  const manifest = file('course/RC5.yaml');
  type('mine');
  type('mine too', 1);
  changeOutside(first, 'theirs');
  changeOutside(second, 'theirs too');

  const end = startSave();
  const dialog = await question();
  expect(dialog.textContent).toContain(first);
  expect(dialog.textContent).toContain(second);
  await answer('Cancel');

  expect(await end()).toBeInstanceOf(SaveCanceledError);
  expect([file(first), file(second)]).toEqual(['theirs', 'theirs too']);
  expect(file('course/RC5.yaml')).toBe(manifest);
  expect(slides().map(({ content }) => content)).toEqual(['mine', 'mine too']);
  expect(isDisplayDirty(state())).toBe(true);
  expect(lastSaveFailed(state())).toBe(false);
});

it('keeps the text of the author, and asks again when the file changes once more', async () => {
  type('mine');
  changeOutside(first, 'theirs');
  const end = startSave();
  const asked = await question();
  changeOutside(first, 'newer');
  await answer('Keep my text');
  await waitFor(() => expect(document.contains(asked)).toBe(false));
  await answer('Keep my text');
  await end();
  expect(file(first)).toBe('mine');
  expect(isDisplayDirty(state())).toBe(false);

  // The next save knows its own text.
  type('mine again');
  await save();
  expect(file(first)).toBe('mine again');
});

it('takes the other text into the slide and saves the rest', async () => {
  type('mine');
  type('mine too', 1);
  changeOutside(first, 'theirs');
  await save('Use the other text');

  expect([file(first), file(second)]).toEqual(['theirs', 'mine too']);
  expect(slides()[0].content).toBe('theirs');
  expect(isDisplayDirty(state())).toBe(false);
});

it.each([
  ['a slide that was not edited here', () => changeOutside(second, 'theirs')],
  ['the same text', () => changeOutside(first, 'mine')],
  ['a file that is gone', () => volume.unlinkSync(disk + first)],
])('asks nothing about %s', async (_name, change) => {
  type('mine');
  change();
  await save();
  expect(file(first)).toBe('mine');
});

it('checks the outline before writing slides and leaves the draft on Cancel', async () => {
  const path = 'course/RC5.yaml';
  await act(() => project.handleLoadCourse('course'));
  const before = file(first);
  const other = file(path).replace('Slide 1', 'Outside title');
  changeOutside(path, other);
  type('mine');
  const end = startSave();
  expect((await question()).textContent).toContain('Discard unsaved changes');
  expect(file(first)).toBe(before);
  await answer('Cancel');
  expect(await end()).toBeInstanceOf(SaveCanceledError);
  expect(file(path)).toBe(other);
  expect(slides()[0].content).toBe('mine');
  await save('Save mine');
  expect(file(path)).not.toContain('Outside title');
  expect(file(first)).toBe('mine');
});

it('asks nothing when only the line endings changed', async () => {
  type('one\ntwo');
  await save();
  changeOutside(first, 'one\r\ntwo');
  const path = 'course/RC5.yaml';
  changeOutside(path, '\uFEFF' + file(path).replace(/\n/g, '\r\n'));
  type('one\nthree');
  await save();
  expect(file(first)).toBe('one\nthree');
});

const lessonNode = {
  id: 0,
  name: '',
  block: 0,
  lesson: 0,
  slide: 0,
  children: [],
  parent: null,
};
const renameLesson = (name: string) =>
  act(() => {
    actions.changeLessonName(name, {
      ...lessonNode,
      type: LessonTreeNodeType.Lesson,
    });
  });
const renameSlide = (name: string) =>
  act(() => {
    actions.changeSlideName(name, {
      ...lessonNode,
      type: LessonTreeNodeType.Slide,
    });
  });

it('knows its own text after a slide and its lesson got new names', async () => {
  renameLesson('Start');
  renameSlide('Hello');
  await save();
  const moved = 'course/start/hello.md';
  expect(slides()[0].filepath).toBe(moved);
  type('mine');
  await save();
  expect(file(moved)).toBe('mine');

  type('newer');
  changeOutside(moved, 'theirs');
  await save('Cancel');
  expect(file(moved)).toBe('theirs');
});

it('writes nothing when the file cannot be read', async () => {
  type('mine');
  changeOutside(first, 'theirs');
  const read = fs.fs.promises.readFile;
  jest
    .spyOn(fs.fs.promises, 'readFile')
    .mockImplementation(async (...args: unknown[]) => {
      if (args[0] === disk + first) throw new Error('The disk is slow.');
      return Reflect.apply(read, fs.fs.promises, args);
    });
  expect(await save()).toEqual(
    expect.objectContaining({ message: 'The disk is slow.' }),
  );
  expect(file(first)).toBe('theirs');
});

it('keeps progress when a later slide changes during a save', async () => {
  type('mine');
  type('mine too', 1);
  const write = fs.fs.promises.writeFile;
  jest
    .spyOn(fs.fs.promises, 'writeFile')
    .mockImplementation(async (...args: unknown[]) => {
      await Reflect.apply(write, fs.fs.promises, args);
      if (args[0] === disk + first) changeOutside(second, 'later');
    });
  expect(await save('Cancel')).toBeInstanceOf(SaveCanceledError);
  expect([file(first), file(second)]).toEqual(['mine', 'later']);
  expect(state().courseBuilder.courseOperations[first]).toBeUndefined();
  expect(isDisplayDirty(state())).toBe(true);
});

it('asks before replacing a repair after a failed write', async () => {
  type('mine');
  jest
    .spyOn(fs.fs.promises, 'writeFile')
    .mockRejectedValueOnce(new Error('Disk full'));
  expect(await save()).toBeInstanceOf(Error);
  changeOutside(first, 'repaired');
  expect(await save('Cancel')).toBeInstanceOf(SaveCanceledError);
  expect(file(first)).toBe('repaired');
});

it('recognizes a failed write that reached the file before another edit', async () => {
  type('attempted');
  jest.spyOn(fs.fs.promises, 'writeFile').mockImplementationOnce(async () => {
    changeOutside(first, 'attempted');
    throw new Error('Write not confirmed');
  });
  expect(await save()).toBeInstanceOf(Error);
  type('next edit');
  await save();
  expect(file(first)).toBe('next edit');
});

it('checks the other text again before taking it', async () => {
  type('mine');
  changeOutside(first, 'theirs');
  const end = startSave();
  await question();
  changeOutside(first, 'latest');
  await answer('Use the other text');
  await answer('Use the other text');
  await end();
  expect(slides()[0].content).toBe('latest');
});

it('keeps the draft when the chosen file disappears', async () => {
  type('mine');
  changeOutside(first, 'theirs');
  const end = startSave();
  await question();
  volume.unlinkSync(disk + first);
  await answer('Use the other text');
  expect(await end()).toEqual(
    expect.objectContaining({ message: expect.stringContaining('gone') }),
  );
  expect(slides()[0].content).toBe('mine');
  expect(isDisplayDirty(state())).toBe(true);
});

it('keeps both drafts when a later question is canceled', async () => {
  type('mine');
  type('mine too', 1);
  changeOutside(first, 'theirs');
  const end = startSave();
  await question();
  changeOutside(second, 'theirs too');
  await answer('Use the other text');
  expect((await question()).textContent).not.toContain(first);
  await answer('Cancel');
  expect(await end()).toBeInstanceOf(SaveCanceledError);
  expect(slides().map(({ content }) => content)).toEqual(['mine', 'mine too']);
  expect([file(first), file(second)]).toEqual(['theirs', 'theirs too']);
});

it('keeps a missing slide protected when a separate file check would fail', async () => {
  volume.unlinkSync(disk + first);
  const stat = fs.fs.promises.stat;
  jest
    .spyOn(fs.fs.promises, 'stat')
    .mockImplementation(async (...args: unknown[]) => {
      if (args[0] === disk + first) throw new Error('Device error');
      return Reflect.apply(stat, fs.fs.promises, args);
    });
  await act(() => project.handleLoadCourse('course'));
  act(() => {
    store.dispatch(updateAuAndSlideIndex([0, 0]));
  });
  expect(missingSlidePath(state())).toBe(first);
});

it('keeps inline text when only the course file has it', async () => {
  const path = 'course/RC5.yaml';
  const course = parseCourseDataYamlForEditor(file(path));
  course.blocks[0].aus[0].slides[0].content = 'kept';
  changeOutside(path, stringifyCourseDataYaml(course));
  volume.unlinkSync(disk + first);
  await act(() => project.handleLoadCourse('course'));
  expect(slides()[0].content).toBe('kept');
  type('more', 1);
  await save();
  await act(() => project.handleLoadCourse('course'));
  expect(slides()[0].content).toBe('kept');
});

async function openWithAnotherLesson() {
  const path = 'course/RC5.yaml';
  const course = parseCourseDataYamlForEditor(file(path));
  const { aus } = course.blocks[0];
  aus.push({
    ...aus[0],
    auName: 'Next',
    dirPath: 'course/next',
    slides: [{ slideTitle: 'Next', filepath: 'course/next/next.md' }],
  });
  volume.mkdirSync(disk + 'course/next');
  changeOutside('course/next/next.md', 'next');
  changeOutside(path, stringifyCourseDataYaml(course));
  await act(() => project.handleLoadCourse('course'));
  return path;
}

it('keeps an outside edit in a deleted lesson and removes the other slide', async () => {
  const path = await openWithAnotherLesson();
  act(() => actions.deleteLesson(0));
  changeOutside(second, 'outside');
  await save('Keep the file');
  expect(file(second)).toBe('outside');
  expect(volume.existsSync(disk + first)).toBe(false);
  expect(parseCourseDataYamlForEditor(file(path)).blocks[0].aus).toHaveLength(
    1,
  );
});

it('asks before removing a slide and keeps the chosen file even after deleting its lesson', async () => {
  await openWithAnotherLesson();
  changeOutside(second, 'outside');
  act(() => {
    store.dispatch(deleteSlide({ lessonIndex: 0, slideIndex: 1 }));
  });
  expect(await save('Cancel')).toBeInstanceOf(SaveCanceledError);
  expect(file(second)).toBe('outside');
  await save('Keep the file');
  expect(file(second)).toBe('outside');
  act(() => actions.deleteLesson(0));
  await save();
  expect(file(second)).toBe('outside');
});

it('asks about changed slides before asking which files to delete', async () => {
  type('mine');
  act(() => {
    store.dispatch(deleteSlide({ lessonIndex: 0, slideIndex: 1 }));
  });
  changeOutside(first, 'outside');
  changeOutside(second, 'keep until confirmed');
  const end = startSave();
  expect((await question()).textContent).not.toContain(second);
  await answer('Keep my text');
  const dialog = await question();
  expect(dialog.textContent).toContain(second);
  expect(dialog.textContent).toContain('no longer part of the course');
  expect(file(first)).toBe('outside');
  await answer('Delete the file');
  await end();
  expect(file(first)).toBe('mine');
  expect(volume.existsSync(disk + second)).toBe(false);
});

it('asks before the rename of a course writes the slides', async () => {
  type('mine');
  changeOutside(first, 'theirs');
  const end = start(() => actions.changeCourseName('Journey'));
  await answer('Cancel');
  expect(await end()).toBeInstanceOf(SaveCanceledError);
  expect(file(first)).toBe('theirs');
  expect(slides()[0].content).toBe('mine');
});

describe('a slide whose file is missing', () => {
  beforeEach(async () => {
    volume.unlinkSync(disk + first);
    await act(() => project.handleLoadCourse('course'));
    act(() => {
      store.dispatch(updateAuAndSlideIndex([0, 0]));
    });
  });

  it('is told from an empty slide', async () => {
    expect(missingSlidePath(state())).toBe(first);
    type('', 1);
    await save();
    await act(() => project.handleLoadCourse('course'));
    act(() => {
      store.dispatch(updateAuAndSlideIndex([0, 1]));
    });
    expect(slides()[1].content).toBe('');
    expect(missingSlidePath(state())).toBeUndefined();
  });

  it('gets no empty file from a save, also with a new title and lesson name', async () => {
    renameSlide('Hello');
    renameLesson('Start');
    type('two more', 1);
    expect(await save()).not.toBeInstanceOf(Error);

    expect(volume.readdirSync(`${disk}course/start`)).toEqual(['second.md']);
    expect(file('course/start/second.md')).toBe('two more');
    expect(slides()[0]).toMatchObject({
      slideTitle: 'Hello',
      filepath: 'course/start/slide-1.md',
    });
    act(() => {
      store.dispatch(updateAuAndSlideIndex([0, 0]));
    });
    expect(missingSlidePath(state())).toBe('course/start/slide-1.md');
  });

  it('shows its text once the file is back', async () => {
    renameSlide('Hello');
    changeOutside(first, 'back');
    await save();
    expect(file(first)).toBe('back');
    await act(() => project.handleLoadCourse('course'));
    expect(slides()[0].content).toBe('back');
  });
});

describe('Project Files', () => {
  const files = () =>
    Object.keys(volume.toJSON(disk)).filter((path) => !path.includes('/.'));
  const attempt = (work: () => Promise<unknown>) => start(work)();

  beforeEach(async () => {
    await createNewCourseInFs({
      r: repo,
      fsInstance: fs,
      courseTitle: 'Other',
      coursePath: 'other',
      courseAu: 'intro',
      courseDescription: 'Other',
      courseId: 'https://example.com/other',
    });
    await fs.createFile(repo, 'course/intro/Assets/logo.svg', '<svg/>');
    await fs.createFile(repo, 'course/intro/notes.md', 'notes');
  });

  it.each([
    ['a slide', first, false],
    ['a lesson', 'course/intro', true],
    ['a slide of a closed course', 'other/intro/slide-1.md', false],
  ])('keeps %s that the course names', async (_name, path, isFolder) => {
    const before = files();
    const message = `"${path.split('/').pop()}" belongs to a course, so rename or delete it in the Course outline.`;
    for (const work of [
      () => project.handleRenameFile(path, 'new', isFolder),
      () => project.handleDeleteFile(path, isFolder),
    ])
      expect(await attempt(work)).toEqual(new AuthorError(message));
    expect(files()).toEqual(before);
  });

  it('keeps the slide when its course file cannot be read', async () => {
    const read = fs.fs.promises.readFile;
    jest
      .spyOn(fs.fs.promises, 'readFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === disk + 'course/RC5.yaml')
          throw new Error('Disk unavailable');
        return Reflect.apply(read, fs.fs.promises, args);
      });
    expect(await attempt(() => project.handleDeleteFile(first, false))).toEqual(
      expect.objectContaining({ message: expect.stringContaining('RC5.yaml') }),
    );
    expect(files()).toContain(disk + first);
  });

  it('protects slide names that differ only in case', async () => {
    const path = 'course/RC5.yaml';
    changeOutside(path, file(path).replace('slide-1.md', 'Slide-1.md'));
    expect(
      await attempt(() => project.handleDeleteFile(first, false)),
    ).toBeInstanceOf(AuthorError);
    expect(files()).toContain(disk + first);
  });

  it('renames and deletes other files of a lesson', async () => {
    await attempt(() =>
      project.handleRenameFile('course/intro/Assets', 'Media', true),
    );
    await attempt(() =>
      project.handleDeleteFile('course/intro/notes.md', false),
    );
    expect(files()).toContain(`${disk}course/intro/Media/logo.svg`);
    expect(files()).not.toContain(`${disk}course/intro/notes.md`);
  });
});
