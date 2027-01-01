import { useContext } from 'react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { commonAppReducer, lightTheme, setModal } from '@rapid-cmi5/ui';
import { createFsFromVolume, Volume } from 'memfs';

import courseBuilder, {
  changeViewMode,
  forgetSavedSlides,
  saveSlideContent,
  setFilesLeftToStage,
  setLastSaveFailed,
  setSavingCourse,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  selectCourse,
  setCurrentRepo,
} from '../state/store/repoManagerReducer';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { GitOperations } from '../services/git/gitOperations';
import { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
import { isExclusiveWorkRunning } from '../services/course/exclusiveSave';
import { courseLoadingMessage } from '../services/course/messages';
import { CourseSave } from '../app/CourseSave';
import { SavedLine } from '../design-tools/rapidcmi5_mdx/drawers/components/SavedLine';
import { RC5ContextProvider } from '../state/course/RC5Context';
import { useCourseData } from '../state/course/useCourseData';
import { discardCourseModalId } from '../state/dialogs/constants';

const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };
const root = '/inBrowser/training/';
const slide = (course: string) => root + course + '/intro/slide-1.md';
const draft = 'The new introduction';

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let disk: ReturnType<typeof createFsFromVolume>;
let git: React.ContextType<typeof GitContext>;

function Editor() {
  // Discard gets the name of the open course from the lesson cache.
  useCourseData();
  git = useContext(GitContext);
  return null;
}

const editor = () => store.getState().courseBuilder;
const text = () => editor().courseData.blocks[0]?.aus[0]?.slides[0]?.content;
const saved = (course: string) => disk.readFileSync(slide(course), 'utf8');
const save = async () => {
  await act(async () => {
    await git.syncCurrentCourseWithGit(editor().courseData);
  });
};

function edit() {
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content: draft }));
    store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
  });
  expect(text()).toBe(draft);
  expect(editor().dirtyDisplay).toBeGreaterThan(0);
}

beforeEach(async () => {
  disk = createFsFromVolume(new Volume());
  const fsInstance = createNewFsInstance(false);
  fsInstance.fs = disk;
  await new GitOperations(fsInstance).initGitRepo(repo);
  for (const name of ['alpha', 'beta', 'gamma']) {
    await createNewCourseInFs({
      r: repo,
      fsInstance,
      courseTitle: name,
      coursePath: name,
      courseAu: 'intro',
      courseDescription: name,
      courseId: name,
      baseSlideContent: 'Welcome to ' + name,
    });
  }
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(selectCourse({ basePath: 'alpha', courseData: null }));
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

function mount(form?: JSX.Element) {
  render(
    <Provider store={store}>
      <GitContextProvider>
        <RC5ContextProvider>
          <>
            <Editor />
            {form}
          </>
        </RC5ContextProvider>
      </GitContextProvider>
    </Provider>,
  );
}

async function waitForTree(course: string) {
  await waitFor(() =>
    expect(git.directoryTree.map((node) => node.id)).toContain(course),
  );
}

async function ready(course: string) {
  await waitForTree(course);
  expect(git.currentCourse?.basePath).toBe(course);
  expect(editor().courseData.courseTitle).toBe(course);
  expect(text()).toBe('Welcome to ' + course);
}

// Hold the bytes already read so a later change on disk cannot change this answer.
function pauseSlide(course: string, occurrence: number) {
  let release: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { promises } = disk;
  const read = promises.readFile.bind(promises);
  let held = false;
  let notify: () => void;
  const paused = new Promise<void>((resolve) => {
    notify = resolve;
  });
  jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
    const bytes = await read(...args);
    // A save compares the slide with its file, which is no read of the course.
    if (
      String(args[0]) === slide(course) &&
      !isExclusiveWorkRunning() &&
      --occurrence === 0
    ) {
      held = true;
      notify();
      await gate;
    }
    return bytes;
  });
  return {
    paused,
    isHeld: () => held,
    resume: async (loading?: Promise<void>) => {
      await act(async () => {
        release();
        await loading;
      });
    },
  };
}

it('says when the files were written, and never for another course', async () => {
  mount(<SavedLine />);
  await ready('alpha');
  const line = () => screen.getByTestId('save-line').textContent?.trim();
  const saveAll = async () => {
    await save();
    act(() => {
      store.dispatch(updateDirtyDisplay({ counter: 0 }));
      store.dispatch(forgetSavedSlides());
    });
  };
  expect(line()).toBe('');

  edit();
  expect(line()).toBe('Not saved yet');
  jest
    .spyOn(disk.promises, 'writeFile')
    .mockRejectedValueOnce(new Error('Storage failed'));
  await act(async () => {
    await git
      .syncCurrentCourseWithGit(editor().courseData)
      .catch(() => undefined);
  });
  expect(line()).toBe("Couldn't save. Try again");

  await saveAll();
  expect(saved('alpha')).toBe(draft);
  const today = new Date(editor().savedAt ?? 0);
  // The author can use another language than this test.
  expect(line()).toBe(
    `Saved ${today.toLocaleTimeString([], { timeStyle: 'short' })}`,
  );

  edit();
  const day = new Date(2020, 0, 1, 15, 1);
  jest.spyOn(Date, 'now').mockReturnValue(day.getTime());
  await saveAll();
  act(() => {
    store.dispatch(
      setFilesLeftToStage({
        files: ['alpha/intro/slide-1.md'],
        leaveOutMatched: false,
      }),
    );
    store.dispatch(setLastSaveFailed(true));
  });
  const written = day.toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  expect(line()).toBe(`Saved ${written}, one step left. Try again`);
  // A retry can still finish that step.
  act(() => {
    store.dispatch(setSavingCourse(true));
  });
  expect(line()).toBe(`Saved ${written}`);
  act(() => {
    store.dispatch(setSavingCourse(false));
  });
  edit();
  expect(line()).toBe("Couldn't save. Try again");

  await saveAll();
  await act(() => git.handleLoadCourse('beta'));
  expect(text()).toBe('Welcome to beta');
  expect(line()).toBe('');
});

describe('opening two courses', () => {
  async function choose(order: 'in order' | 'reversed') {
    mount();
    await ready('alpha');
    const first = pauseSlide('beta', 1);
    const loading = git.handleLoadCourse('beta');
    await act(async () => {
      const held = await Promise.race([
        first.paused.then(() => true),
        loading.then(() => false),
      ]);
      expect(held).toBe(true);
    });
    if (order === 'in order') {
      await first.resume(loading);
      await ready('beta');
    }
    try {
      await act(() => git.handleLoadCourse('gamma'));
      await ready('gamma');
      // The first read can still replace what is typed now.
      if (order === 'in order') edit();
      else expect(editor().runningReads).toBe(1);
    } finally {
      if (order === 'reversed') await first.resume(loading);
    }
  }

  it('keeps the latest edit when the reads finish in order', async () => {
    await choose('in order');
    expect(git.currentCourse?.basePath).toBe('gamma');
    expect(text()).toBe(draft);
  });

  describe('when the first selection finishes last', () => {
    let selected: string | undefined;
    beforeEach(async () => {
      await choose('reversed');
      selected = git.currentCourse?.basePath;
    });

    it('keeps the last course selected', () => {
      expect(selected).toBe('gamma');
    });

    it('keeps the latest slide text, and takes text again', () => {
      expect(text()).toBe('Welcome to gamma');
      edit();
    });
  });

  it.each(['opens', 'fails'])(
    'ignores a course that %s after another course was chosen',
    async (outcome) => {
      mount();
      await ready('alpha');
      const slow = pauseSlide('beta', 1);
      const loading = git.handleLoadCourse('beta');
      await act(() => slow.paused);
      await act(() => git.handleLoadCourse('gamma'));
      const { runningReads, ...before } = editor();
      expect(runningReads).toBe(1);
      // The course that was asked for first cannot be read any more.
      if (outcome === 'fails') disk.rmSync(root + 'beta', { recursive: true });
      await slow.resume(loading);
      expect(git.currentCourse?.basePath).toBe('gamma');
      expect(editor()).toEqual({ ...before, runningReads: 0 });
      edit();
    },
  );

  it('creates no course while another one opens, and creates it afterwards', async () => {
    mount();
    await ready('alpha');
    const slow = pauseSlide('beta', 1);
    const loading = git.handleLoadCourse('beta');
    await act(() => slow.paused);
    await act(() =>
      expect(createDelta()).rejects.toThrow(courseLoadingMessage),
    );
    expect(disk.existsSync(root + 'delta')).toBe(false);
    await slow.resume(loading);
    await ready('beta');

    await act(() => createDelta());
    expect(git.currentCourse?.basePath).toBe('delta');
    edit();
  });
});

const createDelta = () =>
  git.handleCreateCourse({
    courseName: 'delta',
    courseDescription: 'delta',
    courseId: 'delta',
    firstAuName: 'intro',
  });

// Startup builds the file tree after it has put the course in the editor.
function pauseStartup() {
  let release: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { promises } = disk;
  const list = promises.readdir.bind(promises) as (
    ...args: unknown[]
  ) => Promise<never>;
  let held = false;
  jest.spyOn(promises, 'readdir').mockImplementation(async (...args) => {
    if (!held && text() === 'Welcome to alpha') {
      held = true;
      await gate;
    }
    return list(...args);
  });
  return { isHeld: () => held, resume: () => release() };
}

async function duringStartup(work?: () => Promise<void>) {
  const startup = pauseStartup();
  // A second read of the course would end only after the work.
  const secondRead = pauseSlide('alpha', 2);
  mount();
  try {
    await waitFor(() =>
      expect(startup.isHeld() || secondRead.isHeld()).toBe(true),
    );
    expect(git.currentCourse?.basePath).toBe('alpha');
    expect(text()).toBe('Welcome to alpha');
    await work?.();
  } finally {
    startup.resume();
    await secondRead.resume();
  }
}

it('can save the surviving course after deleting the opening course', async () => {
  await duringStartup(async () => {
    await act(() => git.handleDeleteCourse('alpha'));
    await ready('beta');
    expect(disk.existsSync(root + 'alpha')).toBe(false);
  });
  await ready('beta');
  edit();
  await save();
  expect(saved('beta')).toBe(draft);
  expect(disk.existsSync(root + 'alpha')).toBe(false);
});

async function failSave() {
  edit();
  const { promises } = disk;
  const write = promises.writeFile.bind(promises);
  const refusal = jest
    .spyOn(promises, 'writeFile')
    .mockImplementation(async (...args) => {
      if (String(args[0]) === slide('alpha')) throw Error('Slide write denied');
      return write(...args);
    });
  await expect(save()).rejects.toThrow('Slide write denied');
  refusal.mockRestore();
  expect(saved('alpha')).toBe('Welcome to alpha');
  expect(text()).toBe(draft);
  expect(editor().dirtyDisplay).toBeGreaterThan(0);
}

it('can retry a failed save after startup has finished', async () => {
  await duringStartup();
  await ready('alpha');
  await failSave();
  await save();
  expect(saved('alpha')).toBe(draft);
});

describe('a save fails during startup', () => {
  let content: ReturnType<typeof text>;
  beforeEach(async () => {
    await duringStartup(failSave);
    await waitForTree('alpha');
    content = text();
  });

  it('still shows unsaved work', () => {
    expect(editor().dirtyDisplay).toBeGreaterThan(0);
  });

  it('keeps the draft in the editor', () => {
    expect(content).toBe(draft);
  });

  describe('retrying the save', () => {
    let written: ReturnType<typeof saved>;
    beforeEach(async () => {
      await save();
      written = saved('alpha');
    });

    it('writes the draft to disk', () => {
      expect(written).toBe(draft);
    });
  });
});

describe('discarding a draft', () => {
  async function discard(denied?: string) {
    mount(
      <ThemeProvider theme={lightTheme}>
        <CourseSave />
      </ThemeProvider>,
    );
    await ready('alpha');
    edit();
    act(() => {
      store.dispatch(
        setModal({ type: discardCourseModalId, id: null, name: null }),
      );
    });
    const { promises } = disk;
    const read = promises.readFile.bind(promises);
    let refused = false;
    jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
      if (String(args[0]) === denied) {
        refused = true;
        throw Error('Read denied');
      }
      return read(...args);
    });
    const button = screen.getByRole('button', { name: 'Discard' });
    expect(button).toHaveProperty('disabled', false);
    fireEvent.click(button);
    await waitFor(() => {
      expect(!button.isConnected || screen.queryByRole('alert') !== null).toBe(
        true,
      );
    });
    expect(refused).toBe(Boolean(denied));
    expect(saved('alpha')).toBe('Welcome to alpha');
    return {
      content: text(),
      warning: screen.queryByRole('alert')?.textContent ?? '',
    };
  }

  it('restores the saved text when the course is readable', async () => {
    const result = await discard();
    expect(result.content).toBe('Welcome to alpha');
    expect(result.warning).toBe('');
  });

  it('warns and keeps the draft when course metadata is unreadable', async () => {
    const result = await discard(root + 'alpha/RC5.yaml');
    expect(result.content).toBe(draft);
    expect(result.warning).toMatch(/could not be read/i);
  });

  describe('when the lesson cannot be read', () => {
    let content: ReturnType<typeof text>;
    let warning: string;
    beforeEach(async () => {
      ({ content, warning } = await discard(slide('alpha')));
    });

    it('keeps the draft', () => {
      expect(content).toBe(draft);
    });

    it('explains the read failure', () => {
      expect(warning).toMatch(/could not be read/i);
    });
  });
});

describe('opening a course with media', () => {
  let mediaText: boolean;
  beforeEach(async () => {
    const marker = 'Unrelated video data';
    const video = Buffer.alloc(2 * 1024 * 1024, 255);
    video.write(marker);
    const videoPath = root + 'alpha/video.mp4';
    disk.writeFileSync(videoPath, video);
    const decode = TextDecoder.prototype.decode;
    mediaText = false;
    let slideText = false;
    const { promises } = disk;
    const read = promises.readFile.bind(promises);
    jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
      const data = await read(...args);
      if (typeof data === 'string') {
        if (String(args[0]) === videoPath) mediaText = true;
        if (data === 'Welcome to alpha') slideText = true;
      }
      return data;
    });
    jest.spyOn(TextDecoder.prototype, 'decode').mockImplementation(function (
      this: TextDecoder,
      ...args
    ) {
      const decoded = decode.apply(this, args);
      if (decoded.startsWith(marker)) mediaText = true;
      if (decoded === 'Welcome to alpha') slideText = true;
      return decoded;
    });
    mount();
    await ready('alpha');
    expect(slideText).toBe(true);
  });

  it('loads the description and slide text', () => {
    expect(editor().courseData.courseDescription).toBe('alpha');
    expect(text()).toBe('Welcome to alpha');
  });

  it('leaves unrelated video bytes out of the decoded text', () => {
    expect(mediaText).toBe(false);
  });
});
