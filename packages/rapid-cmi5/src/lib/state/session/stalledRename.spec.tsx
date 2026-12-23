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
import repoManagerReducer from '../store/repoManagerReducer';
import { GitFS } from '../../services/storage/fileSystem';
import { RepoAccessObject } from '../../services/storage/repository';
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
