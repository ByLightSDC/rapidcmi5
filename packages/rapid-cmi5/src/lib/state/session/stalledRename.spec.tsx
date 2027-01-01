import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { renderHook } from '@testing-library/react';
import YAML from 'yaml';
import { defaultCourseData } from '@rapid-cmi5/ui';
import courseBuilderReducer, {
  changeViewMode,
  updateCourseAuData,
} from '../store/courseBuilderReducer';
import repoManagerReducer, {
  selectCourse,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import { GitFS } from '../../services/storage/fileSystem';
import { fsType, RepoAccessObject } from '../../services/storage/repository';
import { TestFolder } from '../../services/storage/test/folderHandle';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import {
  findAllCourses,
  getCourseDataInFs,
} from '../../services/course/useCourseOperationsUtils';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import { useCourseOperations } from './useCourseOperations';

jest.mock('./GitContext', () => ({
  getRepoAccess: (repo: unknown) => repo,
}));
jest.mock('@zenfs/core', () => {
  const { createFsFromVolume, Volume } =
    jest.requireActual<typeof import('memfs')>('memfs');
  return {
    fs: createFsFromVolume(new Volume()),
    StoreFS: class {},
    SyncTransaction: class {},
    Sync: (FileSystem: unknown) => FileSystem,
  };
});
const mockSaved = new Map<string, unknown>();
jest.mock('idb-keyval', () => ({
  get: async (key: string) => mockSaved.get(key),
  getMany: async (names: string[]) => names.map((key) => mockSaved.get(key)),
  keys: async () => [...mockSaved.keys()],
  set: async (key: string, value: unknown) => {
    mockSaved.set(key, value);
  },
  del: async (key: string) => {
    mockSaved.delete(key);
  },
}));

const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const texts = ['text of a', 'text of b'];

const createStore = () =>
  configureStore({
    reducer: {
      courseBuilder: courseBuilderReducer,
      repoManager: repoManagerReducer,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let folder: TestFolder;
let instance: GitFS;
let r: RepoAccessObject;
let store: ReturnType<typeof createStore>;
let answer: () => void;

/** Lets the test clock run until the work ends, also when a call stalls in it. */
const ending = async <T,>(work: Promise<T>) => {
  let isDone = false;
  const done = () => {
    isDone = true;
  };
  work.then(done, done);
  for (let step = 1; !isDone && step < 1_000; step++)
    await jest.advanceTimersByTimeAsync(step % 100 ? 10 : 61_000);
  return work;
};

const operations = () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
  const { fileState } = store.getState().repoManager;
  return renderHook(() => useCourseOperations(instance, r, fileState), {
    wrapper,
  }).result.current;
};
const editorCourse = () => store.getState().courseBuilder.courseData;
const lesson = () => editorCourse().blocks[0].aus[0];
const save = () => operations().syncCurrentCourseWithGit(editorCourse());
const changeLesson = (change: Partial<ReturnType<typeof lesson>>) =>
  store.dispatch(
    updateCourseAuData({
      blockIndex: 0,
      lessonIndex: 0,
      au: { ...lesson(), ...change },
    }),
  );

const renames = {
  course: () => operations().renameCourse(r, 'D'),
  lesson: () => {
    changeLesson({ auName: 'other' });
    return save();
  },
  slide: () => {
    const [first, second] = lesson().slides;
    changeLesson({ slides: [{ ...first, slideTitle: 'z' }, second] });
    return save();
  },
};

/** Opens the project as a new page does, and reads the text of each course. */
const openAgain = async () => {
  setWebLocks(createWebLocks());
  instance = new GitFS(false);
  const project = { r: await instance.openLocalRepo(), fsInstance: instance };
  const shown: Record<string, unknown> = {};
  for (const { basePath } of await findAllCourses(project)) {
    const data = await getCourseDataInFs({ ...project, coursePath: basePath });
    shown[basePath] = data?.blocks[0].aus[0].slides.map(
      ({ content }) => content,
    );
  }
  return shown;
};

beforeEach(async () => {
  answer = () => undefined;
  jest.useFakeTimers();
  for (const method of ['error', 'warn', 'log'] as const)
    jest.spyOn(console, method).mockImplementation(() => undefined);
  setWebLocks(createWebLocks());
  mockSaved.clear();

  folder = new TestFolder();
  folder.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
  folder.put('.rapid-git/config', '[core]\n');
  const [block] = defaultCourseData.blocks;
  const slides = ['a', 'b'].map((slideTitle, index) => {
    const filepath = `c/lesson/${slideTitle}.md`;
    folder.put(filepath, texts[index]);
    return { ...block.aus[0].slides[0], slideTitle, filepath, content: '' };
  });
  const au = { ...block.aus[0], auName: 'lesson', dirPath: 'c/lesson', slides };
  folder.put('c/Assets/logo.svg', 'image');
  folder.put('c/LICENSE', 'license');
  folder.put(
    'c/RC5.yaml',
    YAML.stringify({
      ...defaultCourseData,
      courseTitle: 'c',
      blocks: [{ ...block, aus: [au] }],
    }),
  );
  window.showDirectoryPicker = async () => folder.handle();

  instance = new GitFS(false);
  r = await ending(instance.openLocalRepo());
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(r));
  await ending(operations().loadCourse('c', r));
});

afterEach(async () => {
  answer();
  await ending(instance.closeStore('picked-folders'));
  jest.useRealTimers();
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  jest.restoreAllMocks();
});

describe.each([
  ['course', 'c/RC5.yaml', 'd'],
  ['course', 'c/lesson/a.md', 'd'],
  ['course', 'c', 'd'],
  ['lesson', 'c/lesson/a.md', 'c'],
  ['lesson', 'c/lesson/b.md', 'c'],
  ['lesson', 'c/lesson', 'c'],
  ['slide', 'c/lesson/a.md', 'c'],
] as const)(
  'a %s that is renamed while the removal of %s does not end',
  (kind, path, course) => {
    let error: unknown;

    const start = async (isAnswerLate: boolean) => {
      if (isAnswerLate) {
        // The removal reaches the disk, and only the answer is missing.
        const waiting = new Promise<void>((resolve) => (answer = resolve));
        folder.afterRemove = (removed) =>
          removed === path ? waiting : undefined;
      } else {
        answer = folder.pause('removeEntry', path).resume;
      }
      const renaming: Promise<unknown> = renames[kind]();
      error = await ending(renaming).then(
        () => undefined,
        (reason: unknown) => reason,
      );
    };

    it.each([
      ['its answer is late', true],
      ['it has not begun', false],
    ])(
      'opens with its text after the tab was closed, when %s',
      async (_, isLate) => {
        await start(isLate);
        expect(String(error)).toContain('is complete');
        expect((await ending(openAgain()))[course]).toEqual(texts);
      },
    );

    it.each([
      ['its answer is late', true],
      ['it has not begun', false],
    ])(
      'is followed by the editor, and is the only one in the end, when %s',
      async (_, isLate) => {
        await start(isLate);
        const { selectedCourse } = store.getState().repoManager.fileState;
        expect(selectedCourse?.basePath).toBe(course);
        await ending(operations().loadCourse(course, r));
        const [slide] = lesson().slides;
        changeLesson({
          slides: [{ ...slide, content: 'newer' }, lesson().slides[1]],
        });
        await ending(instance.createFile(r, slide.filepath, 'newer'));

        answer();
        await jest.runAllTimersAsync();
        await ending(save());
        expect(await ending(openAgain())).toEqual({
          [course]: ['newer', texts[1]],
        });
      },
    );
  },
);

describe.each([
  'c/RC5.yaml',
  'c/lesson/a.md',
  'c/lesson/b.md',
  'c/Assets/logo.svg',
  'c/LICENSE',
  'c/lesson',
  'c/Assets',
  'c',
])(
  'a course that is renamed in a tab that closes at the removal of %s',
  (path) => {
    it.each(['begins', 'has reached the disk'])(
      'opens with its text when the removal %s',
      async (moment) => {
        const removal = folder.pause('removeEntry', path);
        let isRemoved = false;
        const waiting = new Promise<void>((resolve) => {
          answer = () => {
            removal.resume();
            resolve();
          };
        });
        folder.afterRemove = (removed) => {
          if (removed !== path) return undefined;
          isRemoved = true;
          return waiting;
        };
        if (moment !== 'begins') removal.resume();
        const renaming = renames.course().catch(() => undefined);
        await jest.advanceTimersByTimeAsync(20_000);
        expect(isRemoved).toBe(moment !== 'begins');

        expect((await ending(openAgain()))['d']).toEqual(texts);
        answer();
        await ending(renaming);
      },
    );
  },
);

describe('a file that is not the same in both folders', () => {
  const errorOf = (work: Promise<unknown>) =>
    ending(work).then(
      () => '',
      (reason: unknown) => String(reason),
    );
  /** Changes a file once, right after the browser has written it. */
  const damage = (path: string) => {
    let isDamaged = false;
    folder.afterClose = (written) => {
      if (isDamaged || written !== path) return;
      isDamaged = true;
      folder.put(path, 'damaged');
    };
  };

  it('is named when a course was not renamed, and the course can be saved', async () => {
    damage('d/lesson/a.md');
    const message = await errorOf(renames.course());
    expect(message).toContain('is whole in "c"');
    expect(message).toContain('"d/lesson/a.md": kept');
    expect(folder.text('d/lesson/a.md')).toBe('damaged');

    expect(await errorOf(save())).toBe('');
    expect(await ending(openAgain())).toEqual({ c: texts });
  });

  it('is named when a course that was only viewed was not renamed', async () => {
    // The course was copied in the file tree, so it still names its old folder.
    folder.put(
      'c/RC5.yaml',
      folder.text('c/RC5.yaml').replaceAll('c/lesson', 'old/lesson'),
    );
    await ending(operations().loadCourse('c', r));
    damage('d/lesson/a.md');
    const message = await errorOf(renames.course());
    expect(message).toContain('is whole in "c"');
    expect(message).toContain('"d/lesson/a.md": kept');
    expect(folder.text('d/lesson/a.md')).toBe('damaged');
    expect(folder.text('c/lesson/a.md')).toBe(texts[0]);
    expect(store.getState().courseBuilder.pendingMove).toBeUndefined();
  });

  it('is named when a lesson was not renamed, and the course can be saved', async () => {
    damage('c/other/a.md');
    const message = await errorOf(renames.lesson());
    expect(message).toContain('is whole in "c/lesson"');
    expect(message).toContain('"other/a.md": kept');
    expect(folder.text('c/other/a.md')).toBe('damaged');

    expect(await errorOf(save())).toBe('');
    expect(await ending(openAgain())).toEqual({ c: texts });
  });

  it.each([
    ['course', 'c/RC5.yaml', 'd'],
    ['lesson', 'c/lesson/a.md', 'c'],
  ] as const)(
    'is named when it was changed in the old folder of a %s',
    async (kind, first, course) => {
      const { before } = folder;
      folder.before = (call, path) => {
        if (call === 'removeEntry' && path === first)
          folder.put('c/lesson/b.md', 'newer by hand');
        return before(call, path);
      };
      expect(await errorOf(renames[kind]())).toContain('b.md": kept');
      expect(folder.text('c/lesson/b.md')).toBe('newer by hand');
      const { selectedCourse } = store.getState().repoManager.fileState;
      expect(selectedCourse?.basePath).toBe(course);

      await ending(operations().loadCourse(course, r));
      expect(await errorOf(save())).toBe('');
      expect(await ending(openAgain())).toEqual({ [course]: texts });
    },
  );

  it('leaves the course of another project selected that opened meanwhile', async () => {
    const other = { repoName: 'other', fileSystemType: fsType.inBrowser };
    const { before } = folder;
    folder.before = (call, path) => {
      if (call === 'removeEntry' && path === 'c/RC5.yaml') {
        folder.put('c/lesson/b.md', 'newer by hand');
        store.dispatch(setCurrentRepo(other));
        store.dispatch(selectCourse({ basePath: 'c' }));
      }
      return before(call, path);
    };
    expect(await errorOf(renames.course())).toContain('b.md": kept');

    const { repoAccessObject, fileState } = store.getState().repoManager;
    expect(repoAccessObject).toEqual(other);
    expect(fileState.selectedCourse).toEqual({ basePath: 'c' });
    expect((await ending(openAgain()))['d']).toEqual(texts);
  });
});

it('gives a course its old file back when the browser refuses a removal', async () => {
  folder.before = (call, path) => {
    if (call === 'removeEntry' && path === 'c/lesson/a.md')
      throw new DOMException('Refused', 'NoModificationAllowedError');
  };
  await expect(ending(renames.course())).rejects.toThrow(
    'could not be renamed',
  );
  expect(folder.text('c/RC5.yaml')).toContain('filepath: c/lesson/a.md');
  expect(await ending(openAgain())).toEqual({ c: texts });
});

describe.each([
  ['course', 'd/Assets/logo.svg'],
  ['course', 'd/lesson/b.md'],
  ['lesson', 'c/other/a.md'],
  ['lesson', 'c/other/b.md'],
  ['slide', 'c/lesson/z.md'],
] as const)('a %s whose new %s is not written in time', (kind, path) => {
  let error: unknown;
  beforeEach(async () => {
    answer = folder.pause('close', path).resume;
    const renaming: Promise<unknown> = renames[kind]();
    error = await ending(renaming).catch((reason: unknown) => reason);
  });

  it('opens under its old name after the tab was closed', async () => {
    expect(error).toBeInstanceOf(Error);
    expect((await ending(openAgain()))['c']).toEqual(texts);
  });

  it('can be saved and renamed again once the browser has answered', async () => {
    answer();
    await jest.runAllTimersAsync();
    await ending(save());
    if (kind === 'course') await ending(operations().renameCourse(r, 'D'));
    expect(await ending(openAgain())).toEqual({
      [kind === 'course' ? 'd' : 'c']: texts,
    });
  });
});

it('leaves the renamed course to the editor even when the project reacts before the read', async () => {
  const editor = operations();
  let openWhenSelected: Promise<boolean> | undefined;
  const unsubscribe = store.subscribe(() => {
    const { selectedCourse } = store.getState().repoManager.fileState;
    if (selectedCourse?.basePath === 'd') {
      unsubscribe();
      openWhenSelected = Promise.resolve().then(editor.isCourseInEditor);
    }
  });
  await ending(editor.renameCourse(r, 'D'));
  expect(await openWhenSelected).toBe(true);
  expect(editor.isCourseInEditor()).toBe(true);
  expect(store.getState().courseBuilder.courseSource?.basePath).toBe('d');
});
