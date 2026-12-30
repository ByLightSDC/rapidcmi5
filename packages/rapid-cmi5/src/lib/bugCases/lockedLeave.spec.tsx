import { useContext } from 'react';
import { CourseAuSchema } from '@rapid-cmi5/cmi5-build-common';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import {
  commonAppReducer,
  commonAppTransReducer,
  lightTheme,
} from '@rapid-cmi5/ui';
import { NotificationsProvider } from '@toolpad/core';
import saveAs from 'file-saver';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder, {
  changeViewMode,
} from '../state/store/courseBuilderReducer';
import repoManager, {
  selectCourse,
  setCurrentBranch,
  setCurrentRepo,
} from '../state/store/repoManagerReducer';
import {
  fsType,
  getRepoPath,
  type RepoAccessObject,
} from '../services/storage/repository';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import {
  courseLoadingMessage,
  saveRunningMessage,
} from '../services/course/messages';
import { runUpload } from '../services/course/exclusiveSave';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { RapidCmi5OptsProvider } from '../state/session/RapidCmi5OptsContext';
import {
  createNewFsInstance,
  getFsInstance,
} from '../services/storage/gitFsInstance';
import { GitOperations } from '../services/git/gitOperations';
import { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
import { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import RC5VisualEditor from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
import RC5Modals from '../app/RC5Modals';

// The real text editor does not run in Jest. A text field takes its place with
// the same ref, and the slide editor around it is real.
jest.mock('@mdxeditor/editor', () => {
  const { forwardRef, useImperativeHandle, useRef } =
    jest.requireActual<typeof import('react')>('react');
  const createPlugin = () => () => ({});
  return {
    GenericHTMLNode: class {},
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
    realmPlugin: createPlugin,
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
        focus: () => undefined,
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
// The toolbar needs the real text editor, and no case uses it.
jest.mock('../design-tools/rapidcmi5_mdx/toolbar/RapidCmi5Toolbar', () => ({
  RapidCmi5Toolbar: () => null,
}));
// Drag and drop is unrelated to these cases and ships as ES modules.
jest.mock('react-dnd', () => ({
  DndProvider: ({ children }: React.PropsWithChildren) => children,
  useDrag: () => [{}, jest.fn()],
  useDrop: () => [{}, jest.fn()],
}));
jest.mock('react-dnd-html5-backend', () => ({}));
// The browser cannot save a file in Jest, so each download is kept for the case.
jest.mock('file-saver', () => ({ __esModule: true, default: jest.fn() }));

const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };
const root = '/inBrowser/training/';
const slide = (course: string) => root + course + '/intro/slide-1.md';
const typed = 'Text typed in alpha';

/** A small player package, as the web editor downloads before an export. */
async function downloadPlayer() {
  const zip = new JSZip();
  zip.file('index.html', '<html></html>');
  zip.file('cfg.json', '{}');
  zip.file('favicon.ico', 'icon');
  const bytes = await zip.generateAsync({ type: 'arraybuffer' });
  const blob = new Blob([bytes]);
  // The test environment does not implement Blob.arrayBuffer.
  blob.arrayBuffer = async () => bytes;
  return { blob: async () => blob };
}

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
let disk: ReturnType<typeof createFsFromVolume>;
let git: React.ContextType<typeof GitContext>;
let lessons: React.ContextType<typeof RC5Context>;
// Work that a case started and that has to settle before the next case.
const settle: (() => Promise<void>)[] = [];

function Probe() {
  git = useContext(GitContext);
  lessons = useContext(RC5Context);
  return null;
}

const editor = () => store.getState().courseBuilder;
const field = () => screen.getByLabelText<HTMLTextAreaElement>('slide');
/** Whether the page takes no input here. */
const isLocked = (element: HTMLElement) => element.closest('[inert]') !== null;
const saved = (course: string) => disk.readFileSync(slide(course), 'utf8');
const type = (text: string) => {
  fireEvent.keyDown(field());
  fireEvent.change(field(), { target: { value: text } });
};

beforeEach(async () => {
  jest.mocked(saveAs).mockClear();
  disk = createFsFromVolume(new Volume());
  const fsInstance = createNewFsInstance(false);
  fsInstance.fs = disk;
  await new GitOperations(fsInstance).initGitRepo(repo);
  for (const name of ['alpha', 'beta']) {
    await createNewCourseInFs({
      r: repo,
      fsInstance,
      courseTitle: name,
      coursePath: name,
      courseAu: 'intro',
      courseDescription: name,
      courseId: `https://example.org/${name}`,
      baseSlideContent: 'Saved text of ' + name,
    });
  }
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(setCurrentBranch('main'));
  store.dispatch(selectCourse({ basePath: 'alpha', courseData: null }));
  render(
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <NotificationsProvider>
          <RapidCmi5OptsProvider opts={{ downloadCmi5Player: downloadPlayer }}>
            <GitContextProvider>
              <RC5ContextProvider>
                <LessonDrawer />
                <RC5VisualEditor />
                <RC5Modals />
                <Probe />
              </RC5ContextProvider>
            </GitContextProvider>
          </RapidCmi5OptsProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(git.directoryTree.map((node) => node.id)).toEqual(
      expect.arrayContaining(['alpha', 'beta']),
    ),
  );
  expect(editor().courseSource?.basePath).toBe('alpha');
  expect(field().value).toBe('Saved text of alpha');
});

afterEach(async () => {
  jest.useRealTimers();
  for (const step of settle.splice(0)) await step();
  cleanup();
  jest.restoreAllMocks();
});

/** Holds the first storage call for this path until the case releases it. */
function hold(method: 'readFile' | 'writeFile' | 'rename', path: string) {
  const { promises } = disk;
  let held = false;
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const wait = async (target: unknown) => {
    if (held || String(target) !== path) return;
    held = true;
    await gate;
  };
  if (method === 'readFile') {
    const read = promises.readFile.bind(promises);
    jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
      await wait(args[0]);
      return read(...args);
    });
  } else if (method === 'writeFile') {
    const write = promises.writeFile.bind(promises);
    jest.spyOn(promises, 'writeFile').mockImplementation(async (...args) => {
      await wait(args[0]);
      return write(...args);
    });
  } else {
    const move = promises.rename.bind(promises);
    jest.spyOn(promises, 'rename').mockImplementation(async (...args) => {
      await wait(args[0]);
      return move(...args);
    });
  }
  const release = () =>
    act(async () => {
      open();
    });
  settle.push(release);
  return { isHeld: () => held, release };
}

/**
 * Waits for storage without moving the clock, so that the timer of the unsaved
 * mark fires only when a case advances it.
 */
async function until(isDone: () => boolean) {
  for (let turn = 0; turn < 10000 && !isDone(); turn++) {
    await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  }
  expect(isDone()).toBe(true);
}

describe.each([
  ['while the next course is read', true],
  ['after the next course is open', false],
])(
  'an edit that is not marked yet when its course is deleted, marked %s',
  (_when, isMarkedDuringDeletion) => {
    beforeEach(async () => {
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
      });
      type(typed);
      expect(editor().dirtyDisplay).toBe(0);
      const next = hold('readFile', slide('beta'));
      let isDeleted = false;
      let deletion = Promise.resolve();
      // Starting the deletion updates the editor, and the held read keeps it
      // running, so the case waits for it later.
      await act(async () => {
        deletion = git.handleDeleteCourse('alpha').then(() => {
          isDeleted = true;
        });
      });
      settle.push(() => act(() => deletion));
      await until(next.isHeld);
      expect(disk.existsSync(root + 'alpha')).toBe(false);
      // The unsaved mark follows one second after the last keystroke.
      const markEdit = () =>
        act(() => {
          jest.advanceTimersByTime(1500);
        });
      if (isMarkedDuringDeletion) markEdit();
      await next.release();
      await until(() => isDeleted);
      if (!isMarkedDuringDeletion) markEdit();
      jest.useRealTimers();
      await waitFor(() => {
        const tree = git.directoryTree.map((node) => node.id);
        expect(tree).toContain('beta');
        expect(tree).not.toContain('alpha');
      });
    });

    it('opens the next course with its saved text and nothing unsaved', () => {
      expect(editor().courseSource?.basePath).toBe('beta');
      expect(field().value).toBe('Saved text of beta');
      expect(editor().dirtyDisplay).toBe(0);
    });

    it('keeps the saved text of the next course when it is saved', async () => {
      // Save Files stores the open slide and then writes the course.
      act(() => {
        expect(lessons.saveSlide()).toBe(true);
      });
      await act(async () => {
        await lessons.saveCourseFile();
      });
      expect(saved('beta')).toBe('Saved text of beta');
    });
  },
);

function publish() {
  fireEvent.click(screen.getByLabelText('course options'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Export' }));
}

/** Renames the open course to Renamed from its menu, as the author does. */
async function rename() {
  fireEvent.click(screen.getByLabelText('course options'));
  fireEvent.click(await screen.findByText('Rename Course'));
  const menu = within(await screen.findByTestId('renamer'));
  const input = menu.getByDisplayValue('alpha');
  fireEvent.change(input, { target: { value: 'Renamed' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  // The rename holds the save lock until it has changed the selected course.
  settle.push(() =>
    waitFor(() =>
      expect(
        store.getState().repoManager.fileState.selectedCourse?.basePath,
      ).not.toBe('alpha'),
    ),
  );
}

/** Waits until the editor shows the renamed course. */
async function renamed() {
  await waitFor(() => expect(editor().courseSource?.basePath).toBe('renamed'), {
    timeout: 5000,
  });
}

describe('while a rename writes the course', () => {
  let write: ReturnType<typeof hold>;
  beforeEach(async () => {
    type(typed);
    write = hold('writeFile', slide('alpha'));
    await rename();
    await waitFor(() => expect(write.isHeld()).toBe(true));
    expect(editor().dirtyDisplay).toBeGreaterThan(0);
    expect(saved('alpha')).toBe('Saved text of alpha');
  });

  it('asks to save before publishing and says why that save must wait', async () => {
    publish();
    expect(await screen.findByText('Save Changes First?')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    expect(await screen.findByText(saveRunningMessage)).toBeTruthy();
    expect(screen.queryByText('Export course')).toBeNull();
  });

  it('offers the download once the rename has finished', async () => {
    await write.release();
    await renamed();
    expect(editor().dirtyDisplay).toBe(0);
    publish();

    expect(await screen.findByText('Export course')).toBeTruthy();
    expect(screen.queryByText('Save Changes First?')).toBeNull();
  });
});

/** Chooses beta in the course list while the change is still running. */
async function chooseBeta() {
  fireEvent.click(screen.getByLabelText('Course Directory'));
  const option = await screen.findByRole('option', { name: 'beta' });
  await act(async () => {
    fireEvent.click(option);
  });
}

describe('choosing another course while a rename moves the folder', () => {
  let move: ReturnType<typeof hold>;
  beforeEach(async () => {
    move = hold('rename', root + 'alpha');
    await rename();
    await waitFor(() => expect(move.isHeld()).toBe(true));
  });

  describe('with nothing unsaved', () => {
    beforeEach(async () => {
      expect(editor().dirtyDisplay).toBe(0);
      await chooseBeta();
    });

    it('keeps the course open and says why', async () => {
      expect(await screen.findByText(saveRunningMessage)).toBeTruthy();
      expect(editor().courseSource?.basePath).toBe('alpha');
    });
  });

  it('takes no text until the rename has ended, and then saves newer text from the warning', async () => {
    const newer = 'Text typed after the rename';
    expect(isLocked(field())).toBe(true);
    await chooseBeta();
    expect(await screen.findByText(saveRunningMessage)).toBeTruthy();
    await move.release();
    await renamed();
    expect(isLocked(field())).toBe(false);
    expect(field().value).toBe('Saved text of alpha');

    type(newer);
    await chooseBeta();
    expect(await screen.findByText('Save Changes First?')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(editor().courseSource?.basePath).toBe('beta'));
    expect(field().value).toBe('Saved text of beta');
    expect(saved('renamed')).toBe(newer);
    expect(saved('beta')).toBe('Saved text of beta');
  });
});

/** Lets an upload run until the case ends it. */
const startUpload = () => {
  let end: () => void = () => undefined;
  const upload = runUpload(
    () => new Promise<void>((resolve) => (end = resolve)),
  );
  const release = () =>
    act(async () => {
      end();
      await upload;
    });
  settle.push(release);
  return release;
};

describe('a new project from the project list', () => {
  const made = { repoName: 'made', fileSystemType: fsType.localFileSystem };
  const folder = '/localFileSystem/made';

  beforeEach(() => {
    // The project is made in memory, where the browser would ask for a folder.
    jest
      .spyOn(getFsInstance(), 'createRepoInDir')
      .mockImplementation(async (_name, create) => {
        disk.mkdirSync(folder, { recursive: true });
        await create(made);
        return made;
      });
  });

  const createProject = () =>
    git.createProject(
      {
        name: 'made',
        branch: 'work',
        author: { name: 'Author', email: 'author@example.com' },
        course: {
          name: 'Made',
          id: 'https://example.com/made',
          description: '',
          lessonName: 'intro',
        },
      },
      () => undefined,
    );

  it.each([
    {
      work: 'a rename moves the folder',
      message: saveRunningMessage,
      begin: async () => {
        const move = hold('rename', root + 'alpha');
        await rename();
        await waitFor(() => expect(move.isHeld()).toBe(true));
        return move.release;
      },
      ended: 'renamed',
    },
    {
      work: 'a rename waits for an upload',
      message: courseLoadingMessage,
      begin: async () => {
        const release = startUpload();
        await rename();
        await waitFor(() => expect(isLocked(field())).toBe(true));
        return release;
      },
      ended: 'renamed',
    },
    {
      work: 'another course is read',
      message: courseLoadingMessage,
      begin: async () => {
        const read = hold('readFile', slide('beta'));
        await chooseBeta();
        await waitFor(() => expect(read.isHeld()).toBe(true));
        return read.release;
      },
      ended: 'beta',
    },
  ])(
    'is not started while $work, and opens after that',
    async ({ begin, message, ended }) => {
      const release = await begin();
      act(() => {
        store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
      });

      let failure: unknown;
      let attempt: Promise<unknown> = Promise.resolve();
      await act(async () => {
        attempt = createProject().catch((error: unknown) => (failure = error));
      });
      await release();
      await act(async () => {
        await attempt;
      });
      await waitFor(() => expect(isLocked(field())).toBe(false));

      expect(failure).toHaveProperty('message', message);
      expect(disk.existsSync(folder)).toBe(false);
      await waitFor(() =>
        expect(
          store.getState().repoManager.fileState.selectedCourse?.basePath,
        ).toBe(ended),
      );

      await act(createProject);
      expect(editor().viewMode).toBe(ViewModeEnum.Designer);
      expect(editor().courseSource).toEqual({
        repoPath: folder,
        basePath: 'made',
      });
      expect(isLocked(field())).toBe(false);
    },
  );
});

describe('another project that opens while a rename runs', () => {
  const other = { repoName: 'other', fileSystemType: fsType.localFileSystem };
  const empty = { repoName: 'empty', fileSystemType: fsType.localFileSystem };
  const otherText = 'Saved text of other';

  beforeEach(async () => {
    const files = getFsInstance();
    // The files are in memory already, so the sandbox has nothing to mount.
    files.isBrowserFsLoaded = true;
    for (const project of [other, empty]) {
      disk.mkdirSync(getRepoPath(project), { recursive: true });
      await new GitOperations(files).initGitRepo(project);
    }
    await createNewCourseInFs({
      r: other,
      fsInstance: files,
      courseTitle: 'other',
      coursePath: 'other',
      courseAu: 'intro',
      courseDescription: 'other',
      courseId: 'https://example.org/other',
      baseSlideContent: otherText,
    });
  });

  /** Opens a folder as a picked one, where the browser would ask for it. */
  const openFolder = (project: RepoAccessObject) => {
    jest
      .spyOn(getFsInstance(), 'openLocalRepo')
      .mockImplementation(async (_id, _warn, onOpen) => {
        await onOpen?.(project, []);
        return { ...project, folderKey: project.repoName };
      });
    return git.openLocalRepo();
  };

  const routes = [
    {
      route: 'the sandbox',
      courses: ['network-foundations', 'sandbox'],
      open: () => git.openSandbox(),
      source: {
        repoPath: '/inBrowser/sandbox',
        basePath: 'network-foundations',
      },
    },
    {
      route: 'an opened folder',
      open: () => openFolder(other),
      source: { repoPath: '/localFileSystem/other', basePath: 'other' },
    },
    {
      route: 'a located folder',
      open: () => {
        jest
          .spyOn(getFsInstance(), 'locateLocalRepo')
          .mockImplementation(async (_id, confirm, _warn, onOpen) => {
            expect(await confirm(other)).toBe(true);
            await onOpen?.(other, []);
            return { ...other, folderKey: 'other' };
          });
        return git.locateLocalRepo('recent', async () => true);
      },
      source: { repoPath: '/localFileSystem/other', basePath: 'other' },
    },
    {
      route: 'a clone',
      open: () => {
        // The files are there already, where the clone would download them.
        jest
          .spyOn(getFsInstance(), 'createRepoInDir')
          .mockImplementation(async () => other);
        return git.cloneProject(
          {
            name: 'other',
            url: 'https://example.com/other.git',
            branch: 'main',
            author: { name: 'Author', email: 'author@example.com' },
            shallow: false,
          },
          () => undefined,
        );
      },
      source: { repoPath: '/localFileSystem/other', basePath: 'other' },
    },
  ];

  const stages = [
    {
      stage: 'moves the folder',
      begin: async () => {
        const move = hold('rename', root + 'alpha');
        await rename();
        await waitFor(() => expect(move.isHeld()).toBe(true));
        return move.release;
      },
    },
    {
      stage: 'reads the renamed course',
      begin: async () => {
        const read = hold('readFile', slide('renamed'));
        await rename();
        await waitFor(() => expect(read.isHeld()).toBe(true));
        return read.release;
      },
    },
    {
      stage: 'waits for an upload',
      begin: async () => {
        const release = startUpload();
        await rename();
        await waitFor(() => expect(isLocked(field())).toBe(true));
        return release;
      },
    },
  ];

  /** Leaves for the project list, and opens a project before the rename ends. */
  async function openDuring(
    begin: () => Promise<() => Promise<void>>,
    open: () => Promise<void>,
    checkBeforeEnd?: () => void,
  ) {
    const release = await begin();
    act(() => {
      store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
    });
    const before = store.getState().repoManager.repoAccessObject;
    let opening: Promise<unknown> = Promise.resolve();
    await act(async () => {
      opening = open();
    });
    await waitFor(() => {
      const project = store.getState().repoManager.repoAccessObject;
      expect(project).not.toBeNull();
      expect(project).not.toBe(before);
    });
    // Without an upload to wait for, the project shows its course right away.
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    if (checkBeforeEnd) await waitFor(checkBeforeEnd);
    await release();
    await act(async () => {
      await opening;
    });
    await waitFor(() => expect(Boolean(editor().runningReads)).toBe(false));
  }

  /** Checks that the renamed course is whole and staged in its own project. */
  async function expectRenamedOnDisk() {
    await waitFor(async () => {
      const status = await new GitOperations(getFsInstance()).gitRepoStatus(
        repo,
        ['alpha', 'renamed'],
      );
      expect(
        status.map(({ name, status: state }) => [name, state]).sort(),
      ).toEqual([
        ['renamed/RC5.yaml', 'added'],
        ['renamed/intro/slide-1.md', 'added'],
      ]);
    });
    expect(disk.existsSync(root + 'alpha')).toBe(false);
    expect(saved('renamed')).toBe('Saved text of alpha');
    const course = String(disk.readFileSync(root + 'renamed/RC5.yaml', 'utf8'));
    expect(course).toContain('courseTitle: Renamed');
    expect(course).toContain('filepath: renamed/intro/slide-1.md');
    expect(course).not.toContain('alpha/');
  }

  describe.each(routes)('$route', ({ open, source, courses }) => {
    it.each(stages)(
      'keeps its own course when the rename $stage',
      async ({ begin }) => {
        await openDuring(begin, open);
        await expectRenamedOnDisk();

        const { repoAccessObject, fileState } = store.getState().repoManager;
        expect(repoAccessObject && getRepoPath(repoAccessObject)).toBe(
          source.repoPath,
        );
        expect(fileState.selectedCourse?.basePath).toBe(source.basePath);
        expect(
          fileState.availableCourses.map(({ basePath }) => basePath),
        ).toEqual(courses ?? [source.basePath]);
        expect(editor().courseSource).toEqual(source);
        expect(disk.readdirSync(source.repoPath)).not.toContain('renamed');
      },
    );
  });

  it('follows the course when the same project opens again before it moves', async () => {
    await openDuring(stages[0].begin, () => openFolder({ ...repo }));
    await expectRenamedOnDisk();

    expect(
      store.getState().repoManager.fileState.selectedCourse?.basePath,
    ).toBe('renamed');
    expect(editor().courseSource).toEqual({
      repoPath: '/inBrowser/training',
      basePath: 'renamed',
    });
  });

  it.each(stages)(
    'shows no course in a project without one when the rename $stage',
    async ({ begin }) => {
      const expectNoOutline = () => {
        expect(editor().viewMode).toBe(ViewModeEnum.Designer);
        expect(screen.queryByText('intro')).toBeNull();
        expect(
          screen.getByText('Please create a course to get started.'),
        ).toBeTruthy();
      };
      expect(screen.getByText('intro')).toBeTruthy();
      await openDuring(begin, () => openFolder(empty), expectNoOutline);
      await expectRenamedOnDisk();
      expectNoOutline();

      expect(store.getState().repoManager.fileState.selectedCourse).toBeFalsy();
      expect(editor().courseSource).toBeNull();
    },
  );
});

/** Exports the clean course. */
async function download() {
  publish();
  expect(await screen.findByText('Export course')).toBeTruthy();
  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Export',
  });
  await waitFor(() => expect(submit.disabled).toBe(false));
  await act(async () => {
    fireEvent.click(submit);
  });
}

/** Describes the saved package by its course and the slides of each lesson. */
async function packaged(file: Blob | string) {
  const zip = await JSZip.loadAsync(file);
  const xml = (await zip.file('cmi5.xml')?.async('string')) ?? '';
  const manifest = new DOMParser().parseFromString(xml, 'application/xml');
  const lessons = await Promise.all(
    Array.from(manifest.querySelectorAll('au > url')).map(async (url) => {
      const launch = url.textContent ?? '';
      const config = await zip
        .file(launch.replace(/index\.html$/, 'config.json'))
        ?.async('string');
      const lesson = config ? CourseAuSchema.parse(JSON.parse(config)) : null;
      return {
        launch,
        hasLaunch: zip.file(launch) !== null,
        dirPath: lesson?.dirPath,
        slides: lesson?.slides.map(({ filepath, content }) => ({
          filepath,
          content,
        })),
      };
    }),
  );
  return {
    course: manifest.querySelector('course')?.getAttribute('id'),
    lessons,
  };
}

/** Waits until the export has saved a file or shown why it could not. */
async function exportOutcome() {
  const files = () => jest.mocked(saveAs).mock.calls;
  const isRefused = () => screen.queryByText('Submit Error') !== null;
  await waitFor(() => expect(files().length > 0 || isRefused()).toBe(true));
  return {
    isRefused: isRefused(),
    packages: await Promise.all(files().map(([file]) => packaged(file))),
  };
}

/** The outcome of a download that saved the whole course from one folder. */
const complete = (folder: string) => ({
  isRefused: false,
  packages: [
    {
      course: 'https://example.org/alpha',
      lessons: [
        {
          launch: `compiled_course/blocks/${folder}/intro/index.html`,
          hasLaunch: true,
          dirPath: `${folder}/intro`,
          slides: [
            {
              filepath: `${folder}/intro/slide-1.md`,
              content: 'Saved text of alpha',
            },
          ],
        },
      ],
    },
  ],
});

it('downloads the open course with all of its slides', async () => {
  await download();
  expect(await exportOutcome()).toEqual(complete('alpha'));
});

describe.each([
  ['moves the folder', 'rename', root + 'alpha'],
  ['describes the moved course', 'writeFile', root + 'renamed/RC5.yaml'],
] as const)(
  'downloading a clean course while a rename %s',
  (_step, method, path) => {
    beforeEach(async () => {
      const step = hold(method, path);
      await rename();
      await waitFor(() => expect(step.isHeld()).toBe(true));
      expect(editor().dirtyDisplay).toBe(0);
      await download();
    });

    it('saves one whole course or shows why it saved nothing', async () => {
      expect([
        complete('alpha'),
        complete('renamed'),
        { isRefused: true, packages: [] },
      ]).toContainEqual(await exportOutcome());
    });
  },
);
