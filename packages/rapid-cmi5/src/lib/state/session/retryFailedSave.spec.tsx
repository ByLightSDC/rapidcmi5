import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { renderHook } from '@testing-library/react';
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
  removeCourseAu,
  updateCourseAuData,
  updateCourseSlideData,
  updateDirtyDisplay,
} from '../store/courseBuilderReducer';
import repoManagerReducer, {
  fsType,
  initFileState,
} from '../store/repoManagerReducer';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { getRepoPath, GitOperations } from '../../services/git/gitOperations';
import { createCourseInFs } from '../../services/course/useCourseOperationsUtils';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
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

/** Saves in the way the save form does, from the state the editor holds now. */
const save = (inRepo = repo) =>
  renderCourseOperations(inRepo).syncCurrentCourseWithGit(editorCourse());

const renderCourseOperations = (inRepo = repo) => {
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
  return result.current;
};

const changeLesson = (change: Partial<CourseAU>) =>
  store.dispatch(
    updateCourseAuData({
      blockIndex: 0,
      lessonIndex: 0,
      au: { ...lesson(), ...change },
    }),
  );

const changeSlide = (slideIndex: number, change: Partial<SlideType>) =>
  store.dispatch(
    updateCourseSlideData({
      blockIndex: 0,
      lessonIndex: 0,
      slideIndex,
      slide: { ...lesson().slides[slideIndex], ...change } as SlideType,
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
  }: { times?: number; code?: string; effect?: () => void } = {},
) => {
  const promises = memfs.promises as unknown as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  const original = promises[method].bind(promises);
  let left = times;
  return jest.spyOn(promises, method).mockImplementation(async (...args) => {
    if (left > 0 && normalize(String(args[0])) === `${repoPath}/${path}`) {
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

    await save();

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
    await expect(replace()).rejects.toThrow('stopped part way');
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
    ).rejects.toThrow('stopped part way');

    await save();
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
