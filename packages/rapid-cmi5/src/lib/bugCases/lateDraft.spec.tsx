import { execFileSync } from 'child_process';
import { builtinModules } from 'module';
import { useContext } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { createFsFromVolume, Volume } from 'memfs';
import type * as LandingModule from '../design-tools/rapidcmi5_mdx/Landing';
import type * as ModalsModule from '../design-tools/rapidcmi5_mdx/modals/RC5Modals';
import type * as RC5ContextModule from '../design-tools/rapidcmi5_mdx/contexts/RC5Context';
import type * as GitContextModule from '../design-tools/course-builder/GitViewer/session/GitContext';
import type * as GitFsInstanceModule from '../design-tools/course-builder/GitViewer/utils/gitFsInstance';
import type * as GitOperationsModule from '../design-tools/course-builder/GitViewer/utils/gitOperations';
import type * as CourseBuilderModule from '../redux/courseBuilderReducer';
import type * as RepoManagerModule from '../redux/repoManagerReducer';
import type * as BuilderTypesModule from '../design-tools/course-builder/CourseBuilderTypes';
import type * as UiModule from '@rapid-cmi5/ui';
import type * as ReduxModule from 'react-redux';
import type * as MuiModule from '@mui/material';
import type * as ToolpadModule from '@toolpad/core';

/** The parts of the editor that the cases use, taken from one bundle. */
type Editor = {
  Landing: typeof LandingModule.default;
  RC5Modals: typeof ModalsModule.default;
  RC5Context: typeof RC5ContextModule.RC5Context;
  RC5ContextProvider: typeof RC5ContextModule.RC5ContextProvider;
  GitContextProvider: typeof GitContextModule.GitContextProvider;
  createNewFsInstance: typeof GitFsInstanceModule.createNewFsInstance;
  GitOperations: typeof GitOperationsModule.GitOperations;
  courseBuilder: typeof CourseBuilderModule;
  repoManager: typeof RepoManagerModule;
  ViewModeEnum: typeof BuilderTypesModule.ViewModeEnum;
  commonAppReducer: typeof UiModule.commonAppReducer;
  commonAppTransReducer: typeof UiModule.commonAppTransReducer;
  lightTheme: typeof UiModule.lightTheme;
  Provider: typeof ReduxModule.Provider;
  ThemeProvider: typeof MuiModule.ThemeProvider;
  NotificationsProvider: typeof ToolpadModule.NotificationsProvider;
};

/** Every part of the editor, so that a bundle can be checked for all of them. */
const editorParts: Record<keyof Editor, true> = {
  Landing: true,
  RC5Modals: true,
  RC5Context: true,
  RC5ContextProvider: true,
  GitContextProvider: true,
  createNewFsInstance: true,
  GitOperations: true,
  courseBuilder: true,
  repoManager: true,
  ViewModeEnum: true,
  commonAppReducer: true,
  commonAppTransReducer: true,
  lightTheme: true,
  Provider: true,
  ThemeProvider: true,
  NotificationsProvider: true,
};

const isEditor = (parts: Partial<Editor>): parts is Editor =>
  Object.keys(editorParts).every(
    (name) => Reflect.get(parts, name) !== undefined,
  );

const entry = `
export { default as Landing } from '../design-tools/rapidcmi5_mdx/Landing';
export { default as RC5Modals } from '../design-tools/rapidcmi5_mdx/modals/RC5Modals';
export { RC5Context, RC5ContextProvider } from '../design-tools/rapidcmi5_mdx/contexts/RC5Context';
export { GitContextProvider } from '../design-tools/course-builder/GitViewer/session/GitContext';
export { createNewFsInstance } from '../design-tools/course-builder/GitViewer/utils/gitFsInstance';
export { GitOperations } from '../design-tools/course-builder/GitViewer/utils/gitOperations';
export * as courseBuilder from '../redux/courseBuilderReducer';
export * as repoManager from '../redux/repoManagerReducer';
export { ViewModeEnum } from '../design-tools/course-builder/CourseBuilderTypes';
export { commonAppReducer, commonAppTransReducer, lightTheme } from '@rapid-cmi5/ui';
export { Provider } from 'react-redux';
export { ThemeProvider } from '@mui/material';
export { NotificationsProvider } from '@toolpad/core';
`;

/**
 * Loads the editor screen as the author sees it. Jest replaces the rich text
 * editor's packages with stand-ins, so the screen is bundled with esbuild in
 * its own process first, as slideRoundTrip.spec.ts in the ui package does.
 * React stays outside the bundle, so Testing Library drives the same React.
 */
function loadEditor(): Editor {
  const options = {
    stdin: { contents: entry, resolveDir: __dirname, loader: 'ts' },
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"test"' },
    external: [
      'react',
      'react/*',
      'react-dom',
      'react-dom/*',
      ...builtinModules,
      ...builtinModules.map((name) => `node:${name}`),
    ],
    loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
    logLevel: 'error',
    outfile: 'editor.js',
    write: false,
  };
  const script = `
    require('esbuild').build(${JSON.stringify(options)}).then((result) => {
      const file = result.outputFiles.find(({ path }) => path.endsWith('.js'));
      process.stdout.write(file.text);
    });
  `;
  const code = execFileSync(process.execPath, ['-e', script], {
    cwd: __dirname,
    encoding: 'utf8',
    maxBuffer: 2 ** 30,
  });
  const bundle: { exports: Partial<Editor> } = { exports: {} };
  new Function('module', 'exports', 'require', code)(
    bundle,
    bundle.exports,
    require,
  );
  if (!isEditor(bundle.exports)) {
    throw Error('The editor bundle lacks a part that the cases use.');
  }
  return bundle.exports;
}

// jsdom lacks these browser features, which the editor uses to lay out a slide.
const browserGaps = {
  queryCommandSupported: () => false,
  execCommand: () => false,
};
const emptyRect = {
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  bottom: 0,
  right: 0,
  width: 0,
  height: 0,
};
const fillBrowserGaps = () => {
  Object.assign(document, browserGaps);
  Object.assign(window, {
    matchMedia: () => ({
      matches: false,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
    ResizeObserver: class {
      observe = () => undefined;
      unobserve = () => undefined;
      disconnect = () => undefined;
    },
  });
  Object.assign(Range.prototype, {
    getBoundingClientRect: () => ({ ...emptyRect, toJSON: () => emptyRect }),
    getClientRects: () => [],
  });
  Object.assign(Element.prototype, { scrollTo: () => undefined });
};
const removeBrowserGaps = () => {
  for (const name of Object.keys(browserGaps))
    Reflect.deleteProperty(document, name);
  Reflect.deleteProperty(window, 'matchMedia');
  Reflect.deleteProperty(window, 'ResizeObserver');
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
  Reflect.deleteProperty(Range.prototype, 'getClientRects');
  Reflect.deleteProperty(Element.prototype, 'scrollTo');
};

// Product warnings that every case prints and that these cases do not judge.
const expectedErrors = [
  /changing the uncontrolled value state of Autocomplete/,
  /Each child in a list should have a unique "key" prop/,
  /Cannot update a component .* while rendering a different component/,
];

let editor: Editor;
let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let lessons: React.ContextType<typeof RC5ContextModule.RC5Context>;
let unexpectedErrors: string[];

const createStore = () =>
  configureStore({
    reducer: {
      commonApp: editor.commonAppReducer,
      commonAppTrans: editor.commonAppTransReducer,
      courseBuilder: editor.courseBuilder.default,
      repoManager: editor.repoManager.default,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
    preloadedState: {
      courseBuilder: {
        ...editor.courseBuilder.initialStateCourseBuilder,
        // jsdom cannot match the selectors of the course theme's style sheet.
        courseData: {
          ...editor.courseBuilder.initialStateCourseBuilder.courseData,
          courseTheme: undefined,
        },
      },
    },
  });

const Probe = () => {
  lessons = useContext(editor.RC5Context);
  return null;
};

type Lesson = { name: string; slides: { name: string; text: string }[] };

const repoPath = '/inBrowser/training';
const slidePath = (lesson: string, slide: string) =>
  `${repoPath}/course/${lesson}/${slide}.md`;
const readSlide = (lesson: string, slide: string) =>
  volume.readFileSync(slidePath(lesson, slide), 'utf8');

/** Opens a project with one course in its own storage, as the author does. */
const openCourse = async (lessonList: Lesson[]) => {
  const repo = {
    repoName: 'training',
    fileSystemType: editor.repoManager.fsType.inBrowser,
  };
  volume = new Volume();
  const fs = editor.createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new editor.GitOperations(fs).initGitRepo(repo);
  const courseFile = [
    'courseTitle: course',
    'courseId: https://example.org/course/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69',
    'courseDescription: course',
    'blocks:',
    '  - blockName: course',
    '    blockDescription: ""',
    '    aus:',
    ...lessonList.flatMap(({ name, slides }) => [
      `      - auName: ${name}`,
      `        dirPath: course/${name}`,
      '        slides:',
      ...slides.flatMap((slide) => [
        `          - slideTitle: ${slide.name}`,
        `            filepath: course/${name}/${slide.name}.md`,
      ]),
    ]),
  ].join('\n');
  await fs.createFile(repo, 'course/RC5.yaml', courseFile);
  for (const { name, slides } of lessonList) {
    for (const slide of slides) {
      await fs.createFile(repo, `course/${name}/${slide.name}.md`, slide.text);
    }
  }
  store = createStore();
  store.dispatch(editor.repoManager.setCurrentRepo(repo.repoName));
  store.dispatch(
    editor.repoManager.selectCourse({ basePath: 'course', courseData: null }),
  );
  render(
    <editor.Provider store={store}>
      <editor.ThemeProvider theme={editor.lightTheme}>
        <editor.NotificationsProvider>
          <editor.GitContextProvider>
            <editor.RC5ContextProvider>
              <Probe />
              <editor.RC5Modals />
              <editor.Landing />
            </editor.RC5ContextProvider>
          </editor.GitContextProvider>
        </editor.NotificationsProvider>
      </editor.ThemeProvider>
    </editor.Provider>,
  );
  // Landing starts at the project list, which opens the course from storage,
  // and the author then opens the designer.
  await waitFor(() =>
    expect(store.getState().courseBuilder.courseSource?.basePath).toBe(
      'course',
    ),
  );
  act(() => {
    store.dispatch(
      editor.courseBuilder.changeViewMode(editor.ViewModeEnum.Designer),
    );
  });
  await waitFor(() =>
    expect(lessons.getMarkdownData()).toBe(firstText(lessonList)),
  );
};
const firstText = (lessonList: Lesson[]) =>
  lessonList[0].slides[0].text.replace(/\n$/, '');

/** Lets the editor apply the work that a click queued, as a browser does before the next event. */
const settle = () =>
  act(() => new Promise<void>((resolve) => setImmediate(resolve)));
const click = async (element: Element) => {
  fireEvent.click(element);
  await settle();
};

/**
 * Only the timers move under the test's control. Storage and the editor keep
 * their own queues, so their work finishes as it would in a browser.
 */
const holdTimers = () =>
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
    ],
  });
/** Covers the form's autosave delay and the editor's unsaved mark delay. */
const passAutosaveDelays = () =>
  act(async () => {
    jest.advanceTimersByTime(2000);
  });

const scenario = (name: string) =>
  [
    ':::scenario',
    '```json',
    JSON.stringify(
      { uuid: '', name, moveOnCriteria: 'completed', rc5id: 'lab' },
      null,
      2,
    ),
    '```',
    ':::',
    '',
  ].join('\n');

const classIdField = () =>
  screen.queryByRole<HTMLInputElement>('textbox', { name: /Class Id/ });

/** Waits until the editor shows the scenario form of the open slide. */
const scenarioForm = () =>
  screen.findByRole('button', { name: 'Select Class Deployment' });

/** Chooses a class deployment in the open scenario form and types its id. */
const editScenario = async (classId: string) => {
  await click(screen.getByRole('button', { name: 'Select Class Deployment' }));
  const field = classIdField();
  expect(field).not.toBeNull();
  if (field) fireEvent.change(field, { target: { value: classId } });
  await settle();
  // The edit waits in the form, and the slide does not hold it yet.
  expect(classIdField()?.value).toBe(classId);
  expect(lessons.getMarkdownData()).not.toContain(classId);
};

const saveCourse = async () => {
  await act(async () => {
    expect(lessons.saveSlide()).toBe(true);
    await lessons.saveCourseFile();
  });
};

beforeAll(() => {
  fillBrowserGaps();
  editor = loadEditor();
}, 60000);

afterAll(removeBrowserGaps);

beforeEach(() => {
  unexpectedErrors = [];
  const logError = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    const text = args.map(String).join(' ');
    if (expectedErrors.some((pattern) => pattern.test(text))) return;
    unexpectedErrors.push(text);
    logError(...args);
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  expect(unexpectedErrors).toEqual([]);
});

const sameText = `Same start\n\n${scenario('Lab one')}`;

describe('a scenario edit that waits for its autosave', () => {
  describe('when the author clicks Next twice', () => {
    beforeEach(async () => {
      await openCourse([
        {
          name: 'intro',
          slides: [
            { name: 'one', text: `First\n\n${scenario('Lab one')}` },
            { name: 'two', text: 'Second' },
            { name: 'three', text: 'Third' },
          ],
        },
      ]);
      await scenarioForm();
      holdTimers();
      await editScenario('class-a');
      await click(screen.getByLabelText('Next Slide'));
      await click(screen.getByLabelText('Next Slide'));
      expect(store.getState().courseBuilder.currentSlideIndex).toBe(2);
      await passAutosaveDelays();
      jest.useRealTimers();
      await saveCourse();
    });

    it('leaves the two slides after it as they were', () => {
      expect([readSlide('intro', 'two'), readSlide('intro', 'three')]).toEqual([
        'Second',
        'Third',
      ]);
    });
  });

  describe.each([
    ['the same text', sameText, true],
    ['other text', `Other start\n\n${scenario('Lab one')}`, false],
  ])(
    'when the author opens another lesson whose slide has %s',
    (_name, labText, isSame) => {
      beforeEach(async () => {
        await openCourse([
          { name: 'intro', slides: [{ name: 'one', text: sameText }] },
          { name: 'lab', slides: [{ name: 'start', text: labText }] },
        ]);
        await scenarioForm();
        holdTimers();
        await editScenario('class-a');
        await click(screen.getByText('lab'));
        await click(screen.getByText('start'));
        const { currentAuIndex, currentSlideIndex } =
          store.getState().courseBuilder;
        expect([currentAuIndex, currentSlideIndex]).toEqual([1, 0]);
      });

      const showsOwnScenario = () => expect(classIdField()).toBeNull();
      if (isSame) {
        // The form of the lesson that was left stays open with the edit, so
        // the author sees it as the scenario of the other lesson.
        it.failing('shows the scenario saved in that lesson', showsOwnScenario);
      } else {
        it('shows the scenario saved in that lesson', showsOwnScenario);
      }

      describe('after the autosave delay and a save', () => {
        beforeEach(async () => {
          await passAutosaveDelays();
          jest.useRealTimers();
          await saveCourse();
        });

        const keepsOwnText = () =>
          expect(readSlide('lab', 'start')).toBe(labText.replace(/\n$/, ''));
        if (isSame) {
          // The edit made in the first lesson is saved into the slide of the
          // other lesson, because the form that holds it was never closed.
          it.failing('leaves the slide of that lesson as it was', keepsOwnText);
        } else {
          it('leaves the slide of that lesson as it was', keepsOwnText);
        }
      });
    },
  );
});
