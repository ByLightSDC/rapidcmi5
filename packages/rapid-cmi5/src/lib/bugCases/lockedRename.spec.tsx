import { useContext } from 'react';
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
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';
import YAML from 'yaml';

import courseBuilder, {
  changeViewMode,
} from '../state/store/courseBuilderReducer';
import repoManager, {
  selectCourse,
  setCurrentRepo,
} from '../state/store/repoManagerReducer';
import { fsType } from '../services/storage/repository';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { GitOperations } from '../services/git/gitOperations';
import { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
import { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import RC5VisualEditor from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';

// The real text editor does not run in Jest. A text field takes its place with
// the same ref, and the slide editor around it is real.
jest.mock('@mdxeditor/editor', () => {
  const { forwardRef, useImperativeHandle, useRef } =
    jest.requireActual<typeof import('react')>('react');
  const createPlugin = () => () => ({});
  return {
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
// Drag and drop is unrelated to renaming and ships as ES modules.
jest.mock('react-dnd', () => ({
  DndProvider: ({ children }: React.PropsWithChildren) => children,
  useDrag: () => [{}, jest.fn()],
  useDrop: () => [{}, jest.fn()],
}));
jest.mock('react-dnd-html5-backend', () => ({}));

const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };
const root = '/inBrowser/training/';
const before = 'Text typed before the rename';
const during = 'Text typed while the rename runs';
const after = 'Text typed after the rename';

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
const saved = (course: string) =>
  disk.readFileSync(root + course + '/intro/slide-1.md', 'utf8');
const type = (text: string) => {
  fireEvent.keyDown(field());
  fireEvent.change(field(), { target: { value: text } });
};

beforeEach(async () => {
  disk = createFsFromVolume(new Volume());
  const fsInstance = createNewFsInstance(false);
  fsInstance.fs = disk;
  await new GitOperations(fsInstance).initGitRepo(repo);
  const slides = ['Slide 1', 'Slide 2'].map((slideTitle, i) => ({
    slideTitle,
    filepath: `alpha/intro/slide-${i + 1}.md`,
  }));
  const lesson = { auName: 'Intro', dirPath: 'alpha/intro', slides };
  const course = {
    courseTitle: 'alpha',
    courseId: 'https://example.org/alpha',
    courseDescription: 'alpha',
    blocks: [{ blockName: 'alpha', aus: [lesson] }],
  };
  await fsInstance.createFile(repo, 'alpha/RC5.yaml', YAML.stringify(course));
  for (const { slideTitle, filepath } of slides) {
    await fsInstance.createFile(repo, filepath, 'Saved text of ' + slideTitle);
  }
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(selectCourse({ basePath: 'alpha', courseData: null }));
  render(
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <NotificationsProvider>
          <GitContextProvider>
            <RC5ContextProvider>
              <LessonDrawer />
              <RC5VisualEditor />
              <Probe />
            </RC5ContextProvider>
          </GitContextProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>,
  );
  await waitFor(
    () => expect(git.directoryTree.map((node) => node.id)).toContain('alpha'),
    { timeout: 5000 },
  );
  expect(editor().courseSource?.basePath).toBe('alpha');
  expect(field().value).toBe('Saved text of Slide 1');
});

afterEach(async () => {
  jest.useRealTimers();
  for (const step of settle.splice(0)) await step();
  cleanup();
  jest.restoreAllMocks();
});

/** Opens a slide from the lesson tree, as the author does. */
async function openSlide(title: string) {
  if (!screen.queryByText(title)) fireEvent.click(screen.getByText('Intro'));
  await act(async () => {
    fireEvent.click(screen.getByText(title));
  });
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
      ).toBe('renamed'),
    ),
  );
}

/** Waits until the editor shows the renamed course that it read from disk. */
async function renamed() {
  await waitFor(
    () => {
      expect(editor().courseSource?.basePath).toBe('renamed');
      expect(git.directoryTree.map((node) => node.id)).toContain('renamed');
    },
    { timeout: 5000 },
  );
  expect(disk.existsSync(root + 'alpha')).toBe(false);
}

/** Stores the open slide and saves the course, as Save Files does. */
async function saveFiles() {
  act(() => {
    expect(lessons.saveSlide()).toBe(true);
  });
  await act(async () => {
    await lessons.saveCourseFile();
  });
}

it('writes the text typed just before the rename to the renamed course', async () => {
  type(before);
  await rename();
  await renamed();

  expect(saved('renamed')).toBe(before);
  expect(field().value).toBe(before);
});

/**
 * Types, renames and holds the move of the course folder, which follows the
 * write of the course as it was when the author confirmed the new name.
 * @returns A function that lets the rename finish.
 */
async function renameHeld() {
  const { promises } = disk;
  const move = promises.rename.bind(promises);
  let held = false;
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  jest.spyOn(promises, 'rename').mockImplementation(async (...args) => {
    if (String(args[0]) === root + 'alpha') {
      held = true;
      await gate;
    }
    return move(...args);
  });
  const release = () =>
    act(async () => {
      open();
    });
  settle.push(release);
  type(before);
  await rename();
  await waitFor(() => expect(held).toBe(true));
  expect(saved('alpha')).toBe(before);
  return async () => {
    await release();
    await renamed();
  };
}

it('keeps text typed after a held rename has finished', async () => {
  const finish = await renameHeld();
  await finish();
  type(after);
  await saveFiles();

  expect(saved('renamed')).toBe(after);
});

describe('typing in the open slide while the rename runs', () => {
  let shown: string;
  let dirty: number;
  beforeEach(async () => {
    const finish = await renameHeld();
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    type(during);
    // The unsaved mark follows one second after the last keystroke.
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    jest.useRealTimers();
    expect(editor().dirtyDisplay).toBeGreaterThan(0);
    await finish();
    shown = field().value;
    dirty = editor().dirtyDisplay;
  });

  // Finishing the rename replaces the text in the open slide with the earlier copy.
  it.failing('keeps the text in the open slide', () => {
    expect(shown).toBe(during);
  });

  // Finishing the rename leaves the author with nothing marked as unsaved.
  it.failing('keeps the text marked as unsaved', () => {
    expect(dirty).toBeGreaterThan(0);
  });
});

describe('typing and opening another slide while the rename runs', () => {
  let shown: string;
  beforeEach(async () => {
    const finish = await renameHeld();
    type(during);
    await openSlide('Slide 2');
    expect(field().value).toBe('Saved text of Slide 2');
    const stored = editor().courseData.blocks[0].aus[0].slides[0];
    expect(stored.content).toBe(during);
    await finish();
    await openSlide('Slide 1');
    shown = field().value;
  });

  // Finishing the rename puts the earlier copy back into the slide the author left.
  it.failing('keeps the text of the slide that was left', () => {
    expect(shown).toBe(during);
  });
});
