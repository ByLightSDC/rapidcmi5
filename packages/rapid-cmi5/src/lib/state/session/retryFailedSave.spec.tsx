import { NotificationsProvider } from '@toolpad/core';
import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { createFsFromVolume, vol } from 'memfs';
import { normalize } from 'path-browserify';
import YAML from 'yaml';
import {
  CourseAU,
  CourseData,
  Operation,
  SlideType,
} from '@rapid-cmi5/cmi5-build-common';
import courseBuilderReducer, {
  addASlide,
  addCourseOperation,
  changeViewMode,
  deleteSlide,
  handleCacheChange,
  removeCourseAu,
  reorderSlide,
  reorderLesson,
  updateCourseAuData,
  updateCourseData,
  markSlideEdited,
  updateCourseSlideData,
  updateDirtyDisplay,
} from '../store/courseBuilderReducer';
import repoManagerReducer, {
  fsType,
  initFileState,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { getRepoPath, GitOperations } from '../../services/git/gitOperations';
import {
  createCourseInFs,
  getCourseDataInFs,
} from '../../services/course/useCourseOperationsUtils';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import { useAddSlide } from '../course/useAddSlide';
import { unsavedSlides } from '../course/unsavedSlides';
import { useCourseOperations } from './useCourseOperations';

jest.mock('./GitContext', () => ({
  getRepoAccess: (repo: unknown) => repo,
}));

const memfs = createFsFromVolume(vol);
const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };
const repoPath = getRepoPath(repo);
const course = 'test';
const metaPath = `${course}/RC5.yaml`;

const createStore = () =>
  configureStore({
    reducer: {
      courseBuilder: courseBuilderReducer,
      repoManager: repoManagerReducer,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let fsInstance: GitFS;
let store: ReturnType<typeof createStore>;

const editorCourse = () => store.getState().courseBuilder.courseData;
const lesson = () => editorCourse().blocks[0].aus[0];

/** Saves the course from the state the editor holds now. */
const save = (inRepo = repo) =>
  renderCourseOperations(inRepo).syncCurrentCourseWithGit(editorCourse());

const courseOperationsHook = (inRepo = repo) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
  const { result } = renderHook(
    () =>
      useCourseOperations(fsInstance, inRepo, {
        ...initFileState,
        selectedCourse: { basePath: course, courseData: null },
      }),
    { wrapper },
  );
  return result;
};

const renderCourseOperations = (inRepo = repo) =>
  courseOperationsHook(inRepo).current;

const retryKeepingDraft = async () => {
  const hook = courseOperationsHook();
  const saving = hook.current.syncCurrentCourseWithGit(editorCourse());
  await waitFor(() => expect(hook.current.slideQuestion).toBeTruthy());
  render(hook.current.slideQuestion);
  fireEvent.click(screen.getByRole('button', { name: 'Keep my text' }));
  return saving;
};

const changeLesson = (change: Partial<CourseAU>) =>
  store.dispatch(
    updateCourseAuData({
      blockIndex: 0,
      lessonIndex: 0,
      au: { ...lesson(), ...change },
    }),
  );

const changeSlide = (
  slideIndex: number,
  change: Partial<SlideType>,
  lessonIndex = 0,
) =>
  store.dispatch(
    updateCourseSlideData({
      blockIndex: 0,
      lessonIndex,
      slideIndex,
      slide: {
        ...editorCourse().blocks[0].aus[lessonIndex].slides[slideIndex],
        ...change,
      } as SlideType,
    }),
  );

const addSlide = (name: string) =>
  store.dispatch(
    addASlide({
      blockIndex: 0,
      auIndex: 0,
      slide: {
        slideTitle: name,
        content: `content of ${name}`,
        filepath: `${lesson().dirPath}/${name}.md`,
      } as SlideType,
    }),
  );

const removeSlide = (slideIndex: number) =>
  store.dispatch(deleteSlide({ lessonIndex: 0, slideIndex }));

type FsMethod = 'writeFile' | 'rename' | 'unlink' | 'stat' | 'rmdir';

/**
 * Makes calls on one path fail. The optional effect runs on the disk before
 * the failure, to stand for an operation that was interrupted halfway.
 */
const failOn = (
  method: FsMethod,
  path: string,
  {
    times = 1,
    code = 'EIO',
    effect,
    root = repoPath,
  }: { times?: number; code?: string; effect?: () => void; root?: string } = {},
) => {
  const promises = memfs.promises as unknown as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  const original = promises[method].bind(promises);
  let left = times;
  return jest.spyOn(promises, method).mockImplementation(async (...args) => {
    if (left > 0 && normalize(String(args[0])) === `${root}/${path}`) {
      left -= 1;
      effect?.();
      throw Object.assign(new Error('Storage failed'), { code });
    }
    return original(...args);
  });
};

/** Holds a call on one path, so that the editor can change while a save runs. */
const pauseOn = (method: FsMethod, path: string) => {
  const promises = memfs.promises as unknown as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  const original = promises[method].bind(promises);
  let release: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  let isPaused = false;
  const gate = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  const reached = new Promise<void>((resolve) => {
    jest.spyOn(promises, method).mockImplementation(async (...args) => {
      if (!isPaused && normalize(String(args[0])) === `${repoPath}/${path}`) {
        isPaused = true;
        resolve();
        await gate;
      }
      return original(...args);
    });
  });
  return { reached, release, fail: () => fail(new Error('Storage failed')) };
};

// Empty folders have no content in this listing. They are left out, as in git.
const filesOnDisk = () =>
  Object.entries(vol.toJSON(`${repoPath}/${course}`))
    .filter(([, content]) => content !== null)
    .map(([path]) => path.slice(repoPath.length + 1))
    .sort();

/** The disk holds the slides of the editor, with their text, and nothing else. */
const expectDiskMatchesEditor = () => {
  const slides = editorCourse().blocks.flatMap((block) =>
    block.aus.flatMap((au) => au.slides),
  );
  expect(filesOnDisk()).toEqual(
    [metaPath, ...slides.map((slide) => slide.filepath)].sort(),
  );
  for (const slide of slides) {
    expect(vol.readFileSync(`${repoPath}/${slide.filepath}`, 'utf8')).toBe(
      slide.content,
    );
  }

  const meta = YAML.parse(
    vol.readFileSync(`${repoPath}/${metaPath}`, 'utf8') as string,
  ) as CourseData;
  expect(
    meta.blocks[0].aus.map(({ auName, dirPath, slides: metaSlides }) => ({
      auName,
      dirPath,
      slides: metaSlides.map(({ slideTitle, filepath }) => ({
        slideTitle,
        filepath,
      })),
    })),
  ).toEqual(
    editorCourse().blocks[0].aus.map(({ auName, dirPath, slides: own }) => ({
      auName,
      dirPath,
      slides: own.map(({ slideTitle, filepath }) => ({ slideTitle, filepath })),
    })),
  );
  expect(store.getState().courseBuilder.courseOperations).toEqual({});
};

const createCourseIn = async (r: typeof repo) => {
  await new GitOperations(fsInstance).initGitRepo(r, 'main');
  await createCourseInFs({
    availableCourses: [],
    courseTitle: course,
    courseAu: 'lesson',
    courseId: 'https://test/6f1c1f0e-3b1a-4c57-9d0e-0d6a3f1f2b11',
    courseDescription: 'test',
    fsInstance,
    r,
  });
};

describe('Saving again after a failed save', () => {
  beforeEach(async () => {
    vol.reset();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);

    fsInstance = createNewFsInstance(false);
    fsInstance.fs = memfs;
    await createCourseIn(repo);

    store = createStore();
    store.dispatch(changeViewMode(ViewModeEnum.Designer));
    await renderCourseOperations().loadCourse(course, repo);
    addSlide('second');
    addSlide('third');
    await save();
    expectDiskMatchesEditor();
    expect(filesOnDisk()).toEqual([
      'test/RC5.yaml',
      'test/lesson/second.md',
      'test/lesson/slide-1.md',
      'test/lesson/third.md',
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    vol.reset();
  });

  it.each([1, 2, 3])(
    'keeps a renamed lesson in one folder when RC5.yaml fails %i time(s)',
    async (times) => {
      changeLesson({ auName: 'Renamed' });
      changeSlide(0, { content: 'edited' });
      failOn('writeFile', metaPath, { times });

      for (let attempt = 0; attempt < times; attempt++) {
        await expect(save()).rejects.toThrow('Storage failed');
      }
      const changedFiles = await save();

      expect(filesOnDisk()).toEqual([
        'test/RC5.yaml',
        'test/renamed/second.md',
        'test/renamed/slide-1.md',
        'test/renamed/third.md',
      ]);
      expectDiskMatchesEditor();
      expect(changedFiles).toEqual(
        expect.arrayContaining(['test/lesson', 'test/renamed', metaPath]),
      );
    },
  );

  it('follows a lesson that is renamed again before the retry', async () => {
    changeLesson({ auName: 'Renamed' });
    failOn('writeFile', metaPath);
    await expect(save()).rejects.toThrow('Storage failed');

    changeLesson({ auName: 'Final' });
    changeSlide(1, { content: 'edited after the failure' });
    const changedFiles = await save();

    expect(filesOnDisk()).toContain('test/final/second.md');
    expectDiskMatchesEditor();
    expect(changedFiles).toEqual(
      expect.arrayContaining(['test/lesson', 'test/final']),
    );
  });

  it('keeps one file for a renamed slide', async () => {
    changeSlide(1, { slideTitle: 'Better' });
    failOn('writeFile', metaPath);
    await expect(save()).rejects.toThrow('Storage failed');

    const changedFiles = await save();

    expect(filesOnDisk()).toEqual([
      'test/RC5.yaml',
      'test/lesson/better.md',
      'test/lesson/slide-1.md',
      'test/lesson/third.md',
    ]);
    expectDiskMatchesEditor();
    expect(changedFiles).toEqual(
      expect.arrayContaining([
        'test/lesson/second.md',
        'test/lesson/better.md',
      ]),
    );
  });

  it.each([
    ['another slide', 'test/lesson/slide-1.md'],
    ['RC5.yaml', metaPath],
  ])('reports a deleted slide after %s failed', async (_name, failing) => {
    removeSlide(1);
    changeSlide(0, { content: 'edited' });
    failOn('writeFile', failing, { times: 2 });
    await expect(save()).rejects.toThrow('Storage failed');
    await expect(save()).rejects.toThrow('Storage failed');

    expect(await save()).toContain('test/lesson/second.md');
    expectDiskMatchesEditor();
  });

  it('does not delete a slide that took the path of a deleted one', async () => {
    removeSlide(1);
    changeSlide(1, { slideTitle: 'second' });
    failOn('writeFile', metaPath);
    await expect(save()).rejects.toThrow('Storage failed');

    await save();

    expect(lesson().slides[1].filepath).toBe('test/lesson/second.md');
    expectDiskMatchesEditor();
  });

  it.each([
    ['was written', metaPath, undefined],
    [
      'was half written',
      'test/lesson/fourth.md',
      () => vol.writeFileSync(`${repoPath}/test/lesson/fourth.md`, 'cont'),
    ],
  ])(
    'removes a new slide that %s and is then deleted',
    async (_name, failing, effect) => {
      addSlide('fourth');
      failOn('writeFile', failing, { effect });
      await expect(save()).rejects.toThrow('Storage failed');

      removeSlide(3);
      await save();

      expectDiskMatchesEditor();
    },
  );

  it('recovers from an RC5.yaml that was cut short', async () => {
    changeSlide(0, { content: 'edited' });
    failOn('writeFile', metaPath, {
      effect: () => vol.writeFileSync(`${repoPath}/${metaPath}`, ''),
    });
    await expect(save()).rejects.toThrow('Storage failed');

    await save();

    expectDiskMatchesEditor();
  });

  it('reports a folder that could not be moved and moves it later', async () => {
    changeLesson({ auName: 'Renamed' });
    failOn('rename', 'test/lesson');

    await expect(save()).rejects.toThrow('Storage failed');
    expect(filesOnDisk()).toContain('test/lesson/slide-1.md');

    await save();
    expect(filesOnDisk()).toContain('test/renamed/slide-1.md');
    expectDiskMatchesEditor();
  });

  it.each(['Access denied (EACCES)', 'Access denied (EACCES).'])(
    'separates the lesson recovery hint from the reason "%s" with one period',
    async (reason) => {
      changeLesson({ auName: 'Renamed' });
      jest
        .spyOn(memfs.promises, 'rename')
        .mockRejectedValueOnce(new Error(reason));
      await expect(save()).rejects.toThrow(
        'Access denied (EACCES). The lesson is in "test/lesson" now.',
      );
    },
  );

  it('restores the slides after a folder move that stopped halfway', async () => {
    changeLesson({ auName: 'Renamed' });
    failOn('rename', 'test/lesson', {
      effect: () => {
        vol.rmSync(`${repoPath}/test/lesson`, { recursive: true });
        vol.mkdirSync(`${repoPath}/test/renamed`);
        vol.writeFileSync(`${repoPath}/test/renamed/second.md`, '');
      },
    });
    await expect(save()).rejects.toThrow('Storage failed');

    await retryKeepingDraft();

    expect(lesson().dirPath).toBe('test/renamed');
    expectDiskMatchesEditor();
  });

  it('finishes a slide move that failed after the lesson was moved', async () => {
    changeLesson({ auName: 'Renamed' });
    changeSlide(1, { slideTitle: 'Better' });
    failOn('rename', 'test/renamed/second.md');
    await expect(save()).rejects.toThrow('Storage failed');

    await save();

    expect(filesOnDisk()).toEqual([
      'test/RC5.yaml',
      'test/renamed/better.md',
      'test/renamed/slide-1.md',
      'test/renamed/third.md',
    ]);
    expectDiskMatchesEditor();
  });

  it('collects a slide that still has the old folder in its path', async () => {
    changeLesson({ auName: 'Renamed' });
    failOn('writeFile', metaPath);
    await expect(save()).rejects.toThrow('Storage failed');

    store.dispatch(
      addASlide({
        blockIndex: 0,
        auIndex: 0,
        slide: {
          slideTitle: 'late',
          content: 'late',
          filepath: 'test/lesson/late.md',
        } as SlideType,
      }),
    );
    changeLesson({ auName: 'Final' });
    await save();

    expect(filesOnDisk()).toContain('test/final/late.md');
    expectDiskMatchesEditor();
  });

  describe('when the storage denies access', () => {
    it.each(['before', 'after'])(
      'does not report a slide as deleted if it cannot be checked %s the delete',
      async (when) => {
        const path = 'test/lesson/second.md';
        removeSlide(1);
        if (when === 'before') {
          failOn('stat', path, { times: Infinity, code: 'EACCES' });
        } else {
          failOn('unlink', path, {
            code: 'EACCES',
            effect: () => failOn('stat', path, { code: 'EACCES' }),
          });
        }

        await expect(save()).rejects.toThrow(path);
        expect(store.getState().courseBuilder.courseOperations).toEqual({
          [path]: Operation.Delete,
        });

        jest.restoreAllMocks();
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        expect(await save()).toContain(path);
        expectDiskMatchesEditor();
      },
    );

    it('does not report a lesson as deleted if it cannot be checked', async () => {
      store.dispatch(
        addCourseOperation({
          filepath: 'test/lesson',
          operation: Operation.Delete,
        }),
      );
      store.dispatch(removeCourseAu({ blockIndex: 0, lessonIndex: 0 }));
      failOn('stat', 'test/lesson', { times: Infinity, code: 'EACCES' });

      await expect(save()).rejects.toThrow('test/lesson');
      expect(store.getState().courseBuilder.courseOperations).toEqual({
        'test/lesson': Operation.Delete,
      });
    });

    it('does not record a move of a folder that cannot be read', async () => {
      changeLesson({ auName: 'Renamed' });
      failOn('stat', 'test/lesson', { times: Infinity, code: 'EACCES' });

      await expect(save()).rejects.toThrow('Storage failed');
      expect(lesson().dirPath).toBe('test/lesson');
    });
  });

  describe('when the editor changes while a save runs', () => {
    const editMeanwhile = () => {
      changeSlide(0, { content: 'newer' });
      removeSlide(1);
      addSlide('late');
    };

    const startSave = async () => {
      changeLesson({ auName: 'Renamed' });
      changeSlide(0, { content: 'edited' });
      const pause = pauseOn('writeFile', metaPath);
      const saving = save();
      await pause.reached;
      return { ...pause, saving };
    };

    const expectNewerWorkIsSaved = async () => {
      expect(lesson().slides.map(({ content }) => content)).toEqual([
        'newer',
        'content of third',
        'content of late',
      ]);
      expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);

      await save();
      expect(filesOnDisk()).toEqual([
        'test/RC5.yaml',
        'test/renamed/late.md',
        'test/renamed/slide-1.md',
        'test/renamed/third.md',
      ]);
      expectDiskMatchesEditor();
      expect(store.getState().courseBuilder.dirtyDisplay).toBe(0);
    };

    it('keeps the newer edits when the save fails', async () => {
      const { saving, fail } = await startSave();
      editMeanwhile();
      fail();
      await expect(saving).rejects.toThrow('Storage failed');

      await expectNewerWorkIsSaved();
    });

    it('keeps the newer edits when the save succeeds', async () => {
      const { saving, release } = await startSave();
      editMeanwhile();
      release();
      await saving;

      await expectNewerWorkIsSaved();
    });

    it.each(['fails', 'succeeds'])(
      'removes a new slide that is deleted before the save %s',
      async (result) => {
        addSlide('fourth');
        const { saving, fail, release } = await startSave();
        removeSlide(3);
        if (result === 'fails') {
          fail();
          await expect(saving).rejects.toThrow('Storage failed');
        } else {
          release();
          await saving;
        }

        await save();
        expect(filesOnDisk()).not.toContain('test/renamed/fourth.md');
        expectDiskMatchesEditor();
      },
    );

    it('still warns about text that is typed during the save', async () => {
      const { saving, release } = await startSave();
      store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
      release();
      await saving;

      expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
    });

    it('refuses a second save and a course rename', async () => {
      const { saving, release } = await startSave();

      await expect(save()).rejects.toThrow('already being saved');
      await expect(
        renderCourseOperations().renameCourse(repo, 'Other'),
      ).rejects.toThrow('already being saved');

      release();
      await saving;
      expectDiskMatchesEditor();
      await save();
    });
  });

  describe('when another repository is opened', () => {
    const otherRepo = { ...repo, repoName: 'other' };
    const otherFile = `${getRepoPath(otherRepo)}/test/lesson/second.md`;

    beforeEach(async () => {
      await createCourseIn(otherRepo);
      vol.writeFileSync(otherFile, 'content of the other repository');
    });

    it('does not apply a pending delete to the same path there', async () => {
      removeSlide(1);
      failOn('unlink', 'test/lesson/second.md');
      await expect(save()).rejects.toThrow('second.md');

      await renderCourseOperations(otherRepo).loadCourse(course, otherRepo);
      const changedFiles = await save(otherRepo);

      expect(vol.readFileSync(otherFile, 'utf8')).toBe(
        'content of the other repository',
      );
      expect(changedFiles).toEqual([metaPath]);
    });

    it('refuses to save a course into another repository', async () => {
      removeSlide(1);

      await expect(save(otherRepo)).rejects.toThrow('Open the course again');
      expect(vol.existsSync(otherFile)).toBe(true);
    });

    it.each(['fails', 'succeeds'])(
      'leaves the opened course alone when the earlier save %s',
      async (result) => {
        changeLesson({ auName: 'Renamed' });
        const { reached, fail, release } = pauseOn('writeFile', metaPath);
        const saving = save();
        await reached;
        await renderCourseOperations(otherRepo).loadCourse(course, otherRepo);
        const opened = editorCourse();

        if (result === 'fails') {
          fail();
          await expect(saving).rejects.toThrow('Storage failed');
        } else {
          release();
          await saving;
        }

        expect(editorCourse()).toBe(opened);
        expect(store.getState().courseBuilder.unstagedSavedFiles).toEqual([]);
      },
    );
  });

  describe('when it is not certain where the files are', () => {
    const denied = { times: Infinity, code: 'EACCES' };
    const allowEverything = () => {
      jest.restoreAllMocks();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
    };

    it('does not report a missing lesson folder as renamed', async () => {
      changeLesson({ auName: 'Renamed' });
      vol.rmSync(`${repoPath}/test/lesson`, { recursive: true });

      await expect(save()).rejects.toThrow('test/lesson');
      expect(lesson().dirPath).toBe('test/lesson');

      await save();
      expect(lesson().dirPath).toBe('test/renamed');
      expectDiskMatchesEditor();
    });

    it('renames a lesson without slides that has no folder', async () => {
      store.dispatch(
        updateCourseAuData({
          blockIndex: 0,
          lessonIndex: 1,
          au: { auName: 'Empty', dirPath: 'test/old-name', slides: [] },
        }),
      );

      await save();
      expect(editorCourse().blocks[0].aus[1].dirPath).toBe('test/empty');
    });

    it('does not use a name that could not be checked', async () => {
      const otherFile = 'test/lesson/notes.md';
      vol.writeFileSync(`${repoPath}/${otherFile}`, 'own notes');
      changeSlide(1, { slideTitle: 'notes' });
      failOn('stat', otherFile, denied);

      await expect(save()).rejects.toThrow(otherFile);
      expect(vol.readFileSync(`${repoPath}/${otherFile}`, 'utf8')).toBe(
        'own notes',
      );

      allowEverything();
      await save();
      expect(lesson().slides[1].filepath).toBe('test/lesson/notes-1.md');
    });

    it('does not move a slide to a path that belongs to another slide', async () => {
      vol.rmSync(`${repoPath}/test/lesson/third.md`);
      changeSlide(1, { slideTitle: 'third' });

      await save();
      expect(lesson().slides.map(({ filepath }) => filepath)).toEqual([
        'test/lesson/slide-1.md',
        'test/lesson/third-1.md',
        'test/lesson/third.md',
      ]);
    });

    const moveFolder = () =>
      vol.renameSync(`${repoPath}/test/lesson`, `${repoPath}/test/renamed`);

    it.each([
      ['was made', moveFolder],
      ['was not made', () => undefined],
    ])(
      'checks again when a move that %s could not be confirmed',
      async (_name, effect) => {
        changeLesson({ auName: 'Renamed' });
        failOn('rename', 'test/lesson', {
          effect: () => {
            effect();
            failOn('stat', 'test/lesson', denied);
          },
        });
        await expect(save()).rejects.toThrow('Storage failed');

        // The author goes on before the storage can be read again.
        changeSlide(0, { content: 'edited after the failure' });
        removeSlide(1);
        addSlide('late');
        const before = vol.toJSON();
        await expect(save()).rejects.toThrow('test/lesson');
        expect(vol.toJSON()).toEqual(before);

        allowEverything();
        const changedFiles = await save();

        expect(filesOnDisk()).toEqual([
          'test/RC5.yaml',
          'test/renamed/late.md',
          'test/renamed/slide-1.md',
          'test/renamed/third.md',
        ]);
        expectDiskMatchesEditor();
        expect(changedFiles).toEqual(
          expect.arrayContaining(['test/lesson', 'test/renamed']),
        );
      },
    );

    it('stops when both folders exist, until one of them is removed', async () => {
      changeLesson({ auName: 'Renamed' });
      failOn('rename', 'test/lesson', {
        effect: () => {
          vol.mkdirSync(`${repoPath}/test/renamed`);
          vol.writeFileSync(`${repoPath}/test/renamed/second.md`, '');
        },
      });
      await expect(save()).rejects.toThrow('Storage failed');
      await expect(save()).rejects.toThrow('"test/renamed" both exist');

      vol.rmSync(`${repoPath}/test/renamed`, { recursive: true });
      await save();
      expect(lesson().dirPath).toBe('test/renamed');
      expectDiskMatchesEditor();
    });
  });

  describe('when the course is renamed', () => {
    const rename = () => renderCourseOperations().renameCourse(repo, 'New');
    const newMeta = 'new/RC5.yaml';
    const newFolder = `${repoPath}/new`;

    const expectTextIsKept = () => {
      expect(lesson().slides.map(({ content }) => content)).toEqual([
        'edited',
        'content of second',
        'content of third',
      ]);
      expect(lesson().slides[0].filepath).toBe('test/lesson/slide-1.md');
      expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
    };

    beforeEach(() => {
      vol.writeFileSync(`${repoPath}/test/lesson/image.png`, 'image');
      changeSlide(0, { content: 'edited' });
    });

    const expectImageAndDiskMatch = () => {
      expect(
        vol.readFileSync(`${repoPath}/test/lesson/image.png`, 'utf8'),
      ).toBe('image');
      vol.unlinkSync(`${repoPath}/test/lesson/image.png`);
      expectDiskMatchesEditor();
    };

    it.each([
      ['was not written', undefined],
      ['was cut short', () => vol.writeFileSync(`${newFolder}/RC5.yaml`, '')],
    ])('puts the folder back when RC5.yaml %s', async (_name, effect) => {
      failOn('writeFile', newMeta, { effect });

      await expect(rename()).rejects.toThrow('could not be renamed');
      expect(vol.existsSync(newFolder)).toBe(false);
      expectTextIsKept();

      await save();
      expectImageAndDiskMatch();
    });

    it('puts the folder back in the next save if that failed too', async () => {
      failOn('writeFile', newMeta, {
        effect: () => failOn('rename', 'new', { times: 2 }),
      });

      await expect(rename()).rejects.toThrow('"new"');
      expect(vol.existsSync(newFolder)).toBe(true);
      expectTextIsKept();

      const before = vol.toJSON();
      await expect(save()).rejects.toThrow('Storage failed');
      expect(vol.toJSON()).toEqual(before);
      expectTextIsKept();

      await save();
      expect(vol.existsSync(newFolder)).toBe(false);
      expectImageAndDiskMatch();
    });

    it('writes the slides again after a move that stopped halfway', async () => {
      failOn('rename', 'test', {
        effect: () => {
          vol.renameSync(`${repoPath}/test`, newFolder);
          vol.rmSync(`${newFolder}/lesson/second.md`);
          vol.rmSync(`${newFolder}/RC5.yaml`);
        },
      });

      await expect(rename()).rejects.toThrow('could not be renamed');
      expectTextIsKept();

      await save();
      expectImageAndDiskMatch();
    });

    it('does not use a folder that exists already', async () => {
      vol.mkdirSync(newFolder);
      vol.writeFileSync(`${newFolder}/notes.md`, 'notes');

      await expect(rename()).rejects.toThrow('already in use');
      expect(vol.readFileSync(`${newFolder}/notes.md`, 'utf8')).toBe('notes');
      expect(filesOnDisk()).toContain('test/RC5.yaml');
    });
  });

  it('only lets another course be opened when nothing is unfinished', async () => {
    const open = jest.fn(async () => undefined);
    const replace = () => renderCourseOperations().replaceCourse(open);
    changeLesson({ auName: 'Renamed' });
    const { reached, fail } = pauseOn('writeFile', metaPath);
    const saving = save();
    await reached;
    await expect(replace()).rejects.toThrow('already being saved');

    fail();
    await expect(saving).rejects.toThrow('Storage failed');
    await expect(replace()).rejects.toThrow('did not finish');
    expect(open).not.toHaveBeenCalled();

    await save();
    await replace();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('treats a slide that was half written as changed', async () => {
    const path = 'test/lesson/slide-1.md';
    changeSlide(0, { content: 'edited' });
    failOn('writeFile', path, {
      effect: () => vol.writeFileSync(`${repoPath}/${path}`, 'ed'),
    });

    await expect(save()).rejects.toThrow('Storage failed');
    await expect(
      renderCourseOperations().replaceCourse(async () => undefined),
    ).rejects.toThrow('did not finish');

    await retryKeepingDraft();
    expectDiskMatchesEditor();
  });

  const olderSlides = () => {
    const data = structuredClone(editorCourse());
    const slides = data.blocks[0].aus[0].slides;
    slides.splice(1, 0, { ...slides[0], slideTitle: 'Other' });
    store.dispatch(updateCourseData(data));
  };

  const swapSlides = () =>
    store.dispatch(
      reorderSlide({
        currentBlockIndex: 0,
        currentAuIndex: 0,
        newAuIndex: 0,
        currentSlideIndex: 1,
        newSlideIndex: 0,
      }),
    );

  const reopen = async (r = repo) => {
    const data = await getCourseDataInFs({ r, fsInstance, coursePath: course });
    if (!data) throw new Error('Could not reopen the course');
    return data.blocks[0].aus[0].slides;
  };

  describe.each(['desktop', 'picked folder'])(
    'shared slides in a %s project',
    (storage) => {
      it.each(
        [
          'first',
          'second',
          'both',
          'undo',
          'delete first',
          'delete second',
        ].flatMap((which) => [false, true].map((swap) => ({ which, swap }))),
      )(
        'retries a failed course write after editing $which with reorder $swap',
        async ({ which, swap }) => {
          const local = {
            repoName: 'local',
            fileSystemType: fsType.localFileSystem,
            ...(storage === 'desktop' ? {} : { folderKey: 'picked' }),
          };
          await createCourseIn(local);
          await renderCourseOperations(local).loadCourse(course, local);
          fsInstance.isElectron = storage === 'desktop';
          olderSlides();
          await save(local);
          const old = lesson().slides[0].content;
          if (which === 'first' || which === 'both' || which === 'delete first')
            changeSlide(0, { content: 'First draft' });
          if (which !== 'first' && which !== 'delete first')
            changeSlide(1, { content: 'Second draft' });
          failOn('writeFile', metaPath, { root: getRepoPath(local) });
          await expect(save(local)).rejects.toThrow('Storage failed');
          if (which === 'undo') changeSlide(1, { content: old });
          if (swap) swapSlides();
          if (which.startsWith('delete'))
            removeSlide(which === 'delete first' ? 0 : 1);
          const expected = lesson().slides.map(({ content }) => content);
          await save(local);
          // Read the resulting directory directly, without a desktop window.
          fsInstance.isElectron = false;
          expect((await reopen(local)).map(({ content }) => content)).toEqual(
            expected,
          );
          expect(store.getState().courseBuilder.courseOperations).toEqual({});
        },
      );
    },
  );

  it.each([0, 1])(
    'keeps the first shared edit in recovery after deleting slide %i',
    async (removed) => {
      olderSlides();
      changeSlide(1 - removed, { content: 'Surviving draft' });
      removeSlide(removed);
      expect(
        unsavedSlides(store.getState(), undefined).map((x) => x.text),
      ).toContain('Surviving draft');
      await save();
      expect((await reopen())[0].content).toBe('Surviving draft');
    },
  );

  it.each([0, 1])(
    'keeps the surviving text after a failed shared save and deletion of slide %i',
    async (removed) => {
      olderSlides();
      changeSlide(0, { content: 'First draft' });
      changeSlide(1, { content: 'Second draft' });
      failOn('writeFile', metaPath);
      await expect(save()).rejects.toThrow('Storage failed');
      expect(
        unsavedSlides(store.getState(), undefined).map((x) => x.text),
      ).toEqual(['First draft', 'Second draft']);
      removeSlide(removed);
      await save();
      expect((await reopen())[0].content).toBe(
        removed === 0 ? 'Second draft' : 'First draft',
      );
    },
  );

  const renderInsertSlide = () => {
    store.dispatch(setCurrentRepo(repo));
    const { result } = renderHook(useAddSlide, {
      wrapper: ({ children }) => (
        <Provider store={store}>
          <NotificationsProvider>{children}</NotificationsProvider>
        </Provider>
      ),
    });
    return (slideTitle: string, auIndex = 0) =>
      result.current({ blockIndex: 0, auIndex, slideTitle });
  };

  const insertSlide = (slideTitle: string, auIndex = 0) =>
    renderInsertSlide()(slideTitle, auIndex);

  it('keeps every draft with its slide through 200 seeded save retries', async () => {
    let seed = 291703;
    const pick = (size: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * size);
    };
    const insert = renderInsertSlide();
    const operations = renderCourseOperations();
    const write = () => operations.syncCurrentCourseWithGit(editorCourse());
    const draft = ({ slideTitle, content }: SlideType) => ({
      slideTitle,
      content,
    });
    const expected = lesson().slides.map(draft);
    const titles = ['First', 'Second', 'SECOND', 'Third', 'Next'];
    for (let round = 0; round < 200; round++) {
      const shared = round % 10 === 0;
      const other = { slideTitle: 'Shared', content: 'Other lesson ' + round };
      if (shared) {
        const data = structuredClone(editorCourse());
        const source = lesson().slides[pick(3)];
        data.blocks[0].aus.push({
          ...lesson(),
          auName: 'Other',
          dirPath: 'test/other',
          slides: [{ ...source, slideTitle: other.slideTitle }],
        });
        store.dispatch(updateCourseData(data));
        await write();
        expect(editorCourse().blocks[0].aus[1].slides[0].filepath).toBe(
          source.filepath,
        );
        changeSlide(0, { content: 'First version' }, 1);
      }
      const title = titles[pick(titles.length)];
      await insert(title);
      const content = 'New ' + round;
      changeSlide(3, { content });
      expected.push({ slideTitle: title, content });
      const edited = pick(4);
      const text = 'Draft ' + round;
      changeSlide(edited, { content: text });
      expected[edited].content = text;
      const renamed = pick(4);
      const name = titles[pick(titles.length)];
      changeSlide(renamed, { slideTitle: name });
      expected[renamed].slideTitle = name;
      const late = pick(4);
      const lateText = 'During save ' + round;
      const refusal = failOn('writeFile', metaPath, {
        effect: () => {
          changeSlide(late, { content: lateText });
          if (shared) changeSlide(0, { content: other.content }, 1);
        },
      });
      await expect(write()).rejects.toThrow('Storage failed');
      expected[late].content = lateText;
      const drafts = unsavedSlides(store.getState(), undefined).map(
        ({ text }) => text,
      );
      expect(drafts).toContain(lateText);
      if (shared) expect(drafts).toContain(other.content);
      refusal.mockRestore();
      const from = pick(4);
      const to = (from + 1 + pick(3)) % 4;
      store.dispatch(
        reorderSlide({
          currentBlockIndex: 0,
          currentAuIndex: 0,
          newAuIndex: 0,
          currentSlideIndex: from,
          newSlideIndex: to,
        }),
      );
      expected.splice(to, 0, ...expected.splice(from, 1));
      const removed = pick(4);
      removeSlide(removed);
      expected.splice(removed, 1);
      await write();
      const opened = await getCourseDataInFs({
        r: repo,
        fsInstance,
        coursePath: course,
      });
      const lessons = opened?.blocks[0].aus ?? [];
      expect({
        round,
        lessons: lessons.map(({ slides }) => slides.map(draft)),
      }).toEqual({
        round,
        lessons: shared ? [expected, [other]] : [expected],
      });
      const paths = lessons.flatMap(({ slides }) =>
        slides.map(({ filepath }) => filepath.toLowerCase()),
      );
      expect(new Set(paths).size).toBe(paths.length);
      expectDiskMatchesEditor();
      if (shared) {
        store.dispatch(
          addCourseOperation({
            filepath: 'test/other',
            operation: Operation.Delete,
          }),
        );
        store.dispatch(removeCourseAu({ blockIndex: 0, lessonIndex: 1 }));
      }
    }
  }, 60000);

  it.each([false, true])(
    'leaves the spelling of a slide file alone when the disk ignores case: %s',
    async (ignoreCase) => {
      const before = lesson().slides[1].filepath;
      const own = 'test/lesson/Second.md';
      vol.renameSync(`${repoPath}/${before}`, `${repoPath}/${own}`);
      if (ignoreCase) {
        const stat = memfs.promises.stat.bind(memfs.promises);
        jest
          .spyOn(memfs.promises, 'stat')
          .mockImplementation((path, options) =>
            stat(
              normalize(String(path)) === `${repoPath}/${before}`
                ? `${repoPath}/${own}`
                : path,
              options,
            ),
          );
      }
      const data = structuredClone(editorCourse());
      Object.assign(data.blocks[0].aus[0].slides[1], {
        slideTitle: 'Second',
        filepath: own,
      });
      store.dispatch(updateCourseData(data));
      await save();
      expect(lesson().slides[1].filepath).toBe(own);
      await save();
      expectDiskMatchesEditor();
      expect(lesson().slides[1].filepath).toBe(own);
    },
  );

  it('lists a shared destination only once to choose slide names', async () => {
    const listing = jest.spyOn(memfs.promises, 'readdir');
    await save();
    const lessonReads = () =>
      listing.mock.calls.filter(
        ([path]) => normalize(String(path)) === `${repoPath}/test/lesson`,
      ).length;
    const ordinary = lessonReads();
    listing.mockClear();
    for (let i = 0; i < 24; i++) addSlide('copy-' + i);
    lesson().slides.forEach((_, index) =>
      changeSlide(index, { slideTitle: 'Copy' }),
    );
    await save();
    expect(lessonReads()).toBeLessThanOrEqual(ordinary + 1);
    expectDiskMatchesEditor();
  });

  it('keeps a new name claimed before the running save chooses a destination', async () => {
    changeSlide(1, { slideTitle: 'Busy', content: 'New body' });
    const pause = pauseOn('writeFile', 'test/lesson/second.md');
    const saving = save();
    await pause.reached;
    await insertSlide('Busy');
    pause.release();
    await saving;
    expect(lesson().slides[1].filepath).not.toBe(
      lesson().slides.at(-1)?.filepath,
    );
    await save();
    expectDiskMatchesEditor();
  });

  it('reserves a rename destination before the running save moves the file', async () => {
    changeSlide(1, { slideTitle: 'Busy' });
    const pause = pauseOn('rename', 'test/lesson/second.md');
    const saving = save();
    await pause.reached;
    await insertSlide('Busy');
    pause.release();
    await saving;
    expect(lesson().slides.at(-1)?.filepath).toBe('test/lesson/busy-1.md');
    await save();
    expectDiskMatchesEditor();
  });

  it.each([false, true])(
    'keeps a new slide during lesson and slide renames when the original is deleted: %s',
    async (removeOriginal) => {
      store.dispatch(
        handleCacheChange({
          currentRepo: repo.repoName,
          currentCourse: course,
        }),
      );
      const slides = [...lesson().slides];
      slides[1] = { ...slides[1], slideTitle: 'Port' };
      changeLesson({ auName: 'Harbor', slides });
      const pause = pauseOn('rename', 'test/harbor/second.md');
      const saving = save();
      await pause.reached;
      // The editor still sees the old lesson folder until the save reports both moves.
      await insertSlide('Port 1');
      await insertSlide('Port');
      changeSlide(4, { content: 'New draft' });
      store.dispatch(markSlideEdited('test/lesson/port.md'));
      if (removeOriginal) removeSlide(1);
      pause.release();
      await saving;
      expect(
        unsavedSlides(store.getState(), undefined).map(({ text }) => text),
      ).toContain('New draft');
      const added = lesson().slides.find(
        ({ content }) => content === 'New draft',
      );
      expect(added?.filepath).toBe('test/harbor/port-2.md');
      const remembered =
        store.getState().courseBuilder.repoCache[repo.repoName].courses[course];
      expect(remembered.lastSlidePath).toBe(added?.filepath);
      expect(store.getState().courseBuilder.editedSlides).toContain(
        added?.filepath,
      );
      const expected = lesson().slides.map(({ content }) => content);
      await save();
      expectDiskMatchesEditor();
      expect((await reopen()).map(({ content }) => content)).toEqual(expected);
    },
  );

  it('reserves a name being freed by the running save', async () => {
    removeSlide(1);
    const pause = pauseOn('writeFile', metaPath);
    const saving = save();
    await pause.reached;
    await insertSlide('second');
    const added = lesson().slides.at(-1);
    pause.release();
    await saving;
    expect(added?.filepath).toBe('test/lesson/second-1.md');
    await save();
    expectDiskMatchesEditor();
  });

  it('keeps separate drafts after deleting and adding before save', async () => {
    removeSlide(2);
    removeSlide(1);
    await insertSlide('Slide 2');
    removeSlide(0);
    await insertSlide('Slide 2');
    const paths = lesson().slides.map((s) => s.filepath);
    expect(paths).toEqual([
      'test/lesson/slide-2.md',
      'test/lesson/slide-2-1.md',
    ]);
    changeSlide(0, { content: 'First draft' });
    changeSlide(1, { content: 'Second draft' });
    expect(unsavedSlides(store.getState(), undefined)).toEqual([
      { name: paths[0], text: 'First draft' },
      { name: paths[1], text: 'Second draft' },
    ]);
    store.dispatch(
      reorderSlide({
        currentBlockIndex: 0,
        currentAuIndex: 0,
        newAuIndex: 0,
        currentSlideIndex: 1,
        newSlideIndex: 0,
      }),
    );
    changeSlide(0, { slideTitle: 'Second' });
    changeSlide(0, { content: 'Another draft' });
    changeSlide(0, { content: 'Second draft' });
    await save();
    await renderCourseOperations().loadCourse(course, repo);
    expect(lesson().slides.map((s) => s.content)).toEqual([
      'Second draft',
      'First draft',
    ]);
    expectDiskMatchesEditor();
  });

  it('keeps the other draft when either of two same-title slides is deleted', async () => {
    await insertSlide('Fourth');
    changeSlide(3, { content: 'Keep this' });
    await insertSlide('Fourth');
    removeSlide(4);
    expect(unsavedSlides(store.getState(), undefined)).toContainEqual({
      name: 'test/lesson/fourth.md',
      text: 'Keep this',
    });
    await save();
    expectDiskMatchesEditor();
  });

  it('reserves names across simultaneous requests and spelling variants', async () => {
    addSlide('FOURTH');
    vol.writeFileSync(repoPath + '/test/lesson/FOURTH-1.MD', 'Keep this');
    await Promise.all([insertSlide('Fourth'), insertSlide('Fourth')]);
    expect(
      lesson()
        .slides.slice(-2)
        .map((s) => s.filepath)
        .sort(),
    ).toEqual(['test/lesson/fourth-2.md', 'test/lesson/fourth-3.md']);
    await save();
    expect(
      vol.readFileSync(repoPath + '/test/lesson/FOURTH-1.MD', 'utf8'),
    ).toBe('Keep this');
    expect(
      new Set(lesson().slides.map((s) => s.filepath.toLowerCase())).size,
    ).toBe(6);
  });

  it('keeps a new file from outside the editor through a partial write and retry', async () => {
    await insertSlide('Fourth');
    const path = 'test/lesson/fourth.md';
    const next = 'test/lesson/fourth-1.md';
    vol.writeFileSync(repoPath + '/' + path, 'From outside');
    failOn('writeFile', next, {
      effect: () => vol.writeFileSync(repoPath + '/' + next, 'partial'),
    });
    await expect(save()).rejects.toThrow('Storage failed');
    await retryKeepingDraft();
    expect(vol.readFileSync(repoPath + '/' + path, 'utf8')).toBe(
      'From outside',
    );
    expect(lesson().slides[3].filepath).toBe(next);
    expect(vol.readFileSync(repoPath + '/' + next, 'utf8')).toBe(
      lesson().slides[3].content,
    );
  });

  it('separates equal slides on save when added or edited together', async () => {
    addSlide('fourth');
    addSlide('fourth');
    await save();
    expectDiskMatchesEditor();
  });

  it('keeps an older shared file until an edit, even if the text is restored', async () => {
    const data = structuredClone(editorCourse());
    const slides = data.blocks[0].aus[0].slides;
    slides.push({ ...slides[0], slideTitle: 'Other title' });
    store.dispatch(updateCourseData(data));
    await save();
    expect(lesson().slides[3].filepath).toBe(slides[0].filepath);
    store.dispatch(markSlideEdited(slides[0].filepath));
    await save();
    expectDiskMatchesEditor();
  });

  it('drops a delayed addition when its lesson changes position', async () => {
    const data = structuredClone(editorCourse());
    data.blocks[0].aus.push({
      ...lesson(),
      auName: 'Other',
      dirPath: 'test/other',
      slides: [],
    });
    store.dispatch(updateCourseData(data));
    const { reached, release } = pauseOn('stat', 'test/lesson/fourth.md');
    const adding = insertSlide('Fourth');
    await reached;
    store.dispatch(
      reorderLesson({ currentBlockIndex: 0, currentAuIndex: 0, newAuIndex: 1 }),
    );
    release();
    await adding;
    expect(editorCourse().blocks[0].aus.map((au) => au.slides.length)).toEqual([
      0, 3,
    ]);
  });

  it('allows the same name in another lesson while reserving unsaved paths locally', async () => {
    const data = structuredClone(editorCourse());
    data.blocks[0].aus.push({
      ...lesson(),
      auName: 'Other',
      dirPath: 'test/other',
      slides: [],
    });
    store.dispatch(updateCourseData(data));
    await insertSlide('Second', 1);
    await insertSlide('Second', 1);
    await save();
    expect(
      editorCourse().blocks[0].aus[1].slides.map((s) => s.filepath),
    ).toEqual(['test/other/second.md', 'test/other/second-1.md']);
    expectDiskMatchesEditor();
  });

  it('writes both slides when two new slides were given the same file', async () => {
    addSlide('fourth');
    addSlide('fourth');
    changeSlide(4, { content: 'other text' });

    await save();

    expect(filesOnDisk()).toContain('test/lesson/fourth-1.md');
    expectDiskMatchesEditor();
  });
});
