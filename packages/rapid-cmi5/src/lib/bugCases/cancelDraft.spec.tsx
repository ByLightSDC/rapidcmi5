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

// Product warnings that the cases print and do not judge.
const expectedErrors = [
  /changing the uncontrolled value state of Autocomplete/,
  /Each child in a list should have a unique "key" prop/,
  /Cannot update a component .* while rendering a different component/,
  // The Delete Lesson dialog puts a block inside its paragraph.
  /validateDOMNesting/,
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

type Storage = ReturnType<typeof createFsFromVolume>;
type Hold = { path: string; isReached: boolean; release: () => void };
let holds: { read?: Hold; write?: Hold };

/** Holds the next read or write of a path in storage until the case releases it. */
const holdStorage = (kind: 'read' | 'write', path: string) => {
  const hold: Hold = { path, isReached: false, release: () => undefined };
  holds[kind] = hold;
  return hold;
};
const waitForHold = (hold: Hold) =>
  new Promise<void>((resolve) => {
    hold.isReached = true;
    hold.release = resolve;
  });
const holdableStorage = (storage: Storage) => {
  const { promises } = storage;
  const readFile = promises.readFile.bind(promises);
  const writeFile = promises.writeFile.bind(promises);
  const held = async (kind: 'read' | 'write', path: unknown) => {
    const hold = holds[kind];
    if (!hold || hold.isReached || !String(path).endsWith(hold.path)) return;
    await waitForHold(hold);
  };
  jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
    await held('read', args[0]);
    return readFile(...args);
  });
  jest.spyOn(promises, 'writeFile').mockImplementation(async (...args) => {
    await held('write', args[0]);
    return writeFile(...args);
  });
  return storage;
};

/** Opens a project with one course in its own storage, as the author does. */
const openCourse = async (lessonList: Lesson[]) => {
  const repo = {
    repoName: 'training',
    fileSystemType: editor.repoManager.fsType.inBrowser,
  };
  volume = new Volume();
  const fs = editor.createNewFsInstance(false);
  fs.fs = holdableStorage(createFsFromVolume(volume));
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

const scenario = (name: string, uuid = '') =>
  [
    ':::scenario',
    '```json',
    JSON.stringify(
      { uuid, name, moveOnCriteria: 'completed', rc5id: 'lab' },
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
  holds = {};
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

/** A scenario that the author chose, which the lesson counts as its own. */
const chosenScenario = scenario('Lab one', 'uuid-lab-one');
const inTabs = (block: string) =>
  `:::::tabs\n::::tabContent{title="Tab 1"}\nInside\n\n${block}::::\n:::::\n`;

/** Lets queued work run, as a browser would, until the state is reached. */
const settleUntil = async (isDone: () => boolean) => {
  for (let turn = 0; turn < 2000 && !isDone(); turn += 1) await settle();
  expect(isDone()).toBe(true);
};

const scenarioButton = () =>
  document.querySelector<HTMLButtonElement>('#insert-activity-scenario');
/** Opens the activities of the block library, where a scenario is added. */
const openActivities = async () => {
  await click(screen.getByText('Activities...'));
  expect(scenarioButton()).not.toBeNull();
};
const canAddScenario = () => expect(scenarioButton()?.disabled).toBe(false);

/** The Delete button of the block whose content starts with the text. */
const deleteButtonOf = (text: string) => {
  const button = screen
    .getAllByRole('button', { name: 'delete' })
    .find((candidate) =>
      candidate
        .closest('[data-lexical-decorator]')
        ?.textContent?.trim()
        .startsWith(text),
    );
  expect(button).toBeDefined();
  return button ?? document.body;
};
const editorText = () => lessons.getMarkdownData();
const lessonCount = () =>
  store.getState().courseBuilder.courseData.blocks[0].aus.length;

describe('deleting work while a scenario edit waits for its autosave', () => {
  describe.each([
    ['the toolbar', () => click(screen.getByLabelText('Delete Slide'))],
    [
      'the lesson tree',
      async () => {
        await click(screen.getAllByLabelText('slide options')[1]);
        await click(screen.getByText('Delete Slide'));
      },
    ],
  ])('when the author deletes the open slide with %s', (_route, remove) => {
    beforeEach(async () => {
      await openCourse([
        {
          name: 'intro',
          slides: [
            { name: 'one', text: 'First' },
            { name: 'two', text: `Second\n\n${chosenScenario}` },
          ],
        },
      ]);
      await click(screen.getByLabelText('Next Slide'));
      await scenarioForm();
      holdTimers();
      await editScenario('class-a');
      await remove();
      expect(editorText()).toBe('First');
      await passAutosaveDelays();
      jest.useRealTimers();
      await saveCourse();
      await openActivities();
    });

    it('removes the slide from disk', () => {
      expect(volume.existsSync(slidePath('intro', 'two'))).toBe(false);
    });

    it('leaves the slide that opens next as it was', () => {
      expect(readSlide('intro', 'one')).toBe('First');
    });

    it('lets the lesson take a new scenario', canAddScenario);
  });

  describe('when the author deletes the open lesson', () => {
    beforeEach(async () => {
      await openCourse([
        {
          name: 'intro',
          slides: [{ name: 'one', text: `First\n\n${chosenScenario}` }],
        },
        { name: 'lab', slides: [{ name: 'start', text: 'Lab text' }] },
      ]);
      await scenarioForm();
      holdTimers();
      await editScenario('class-a');
      await click(screen.getAllByLabelText('lesson options')[0]);
      await click(screen.getByText('Delete Lesson'));
      await click(screen.getByRole('button', { name: 'Delete' }));
      expect([lessonCount(), editorText()]).toEqual([1, 'Lab text']);
      await passAutosaveDelays();
      jest.useRealTimers();
      await saveCourse();
      await openActivities();
    });

    it('removes the lesson from disk', () => {
      expect(volume.existsSync(slidePath('intro', 'one'))).toBe(false);
    });

    it('leaves the lesson that opens next as it was', () => {
      expect(readSlide('lab', 'start')).toBe('Lab text');
    });

    // The next lesson still counts the deleted lesson's scenario, so the
    // author cannot add one to it.
    it.failing(
      'lets the lesson that opens next take a new scenario',
      canAddScenario,
    );
  });

  describe('when the author deletes a tabs block that holds a scenario edit', () => {
    beforeEach(async () => {
      await openCourse([
        {
          name: 'intro',
          slides: [{ name: 'one', text: `First\n\n${inTabs(scenario(''))}` }],
        },
      ]);
      await scenarioForm();
      await openActivities();
      expect(scenarioButton()?.disabled).toBe(false);
      holdTimers();
      await editScenario('class-a');
      await click(deleteButtonOf('Tab 1'));
      expect(editorText()).toBe('First');
      await passAutosaveDelays();
      jest.useRealTimers();
    });

    it('ties no scenario to the lesson', canAddScenario);
  });
});

describe.each([
  ['a tabs block that holds it', inTabs(chosenScenario), 'Tab 1', true],
  ['its own block', chosenScenario, 'Scenario', false],
])(
  'removing the chosen scenario of a lesson by deleting %s',
  (_name, block, blockStart, isInTabs) => {
    beforeEach(async () => {
      await openCourse([
        { name: 'intro', slides: [{ name: 'one', text: `First\n\n${block}` }] },
      ]);
      await scenarioForm();
      await openActivities();
      expect(scenarioButton()?.disabled).toBe(true);
      await click(deleteButtonOf(blockStart));
      expect(editorText()).toBe('First');
    });

    if (isInTabs) {
      // The lesson still counts the removed scenario, so the author cannot
      // add a replacement.
      it.failing('lets the lesson take a new scenario', canAddScenario);
    } else {
      it('lets the lesson take a new scenario', canAddScenario);
    }
  },
);

describe('Discard while a scenario edit waits for its autosave', () => {
  const text = `First\n\n${scenario('Lab one')}`;

  beforeEach(async () => {
    await openCourse([{ name: 'intro', slides: [{ name: 'one', text }] }]);
    await scenarioForm();
  });

  describe('when the saved course is read slowly', () => {
    beforeEach(async () => {
      holdTimers();
      await editScenario('class-a');
      const read = holdStorage('read', 'course/RC5.yaml');
      let isDiscarded = false;
      // The Discard button of the save dialog calls this.
      const discarded = lessons.discardLessonChanges().then(() => {
        isDiscarded = true;
      });
      await settleUntil(() => read.isReached);
      await passAutosaveDelays();
      expect(isDiscarded).toBe(false);
      read.release();
      await act(() => discarded);
      jest.useRealTimers();
      await scenarioForm();
      await saveCourse();
    });

    it('keeps the saved slide text', () => {
      expect(readSlide('intro', 'one')).toBe(text.replace(/\n$/, ''));
    });

    it('shows the saved scenario', () => {
      expect(classIdField()).toBeNull();
    });
  });

  describe('when it is refused because a save runs', () => {
    beforeEach(async () => {
      const write = holdStorage('write', 'course/RC5.yaml');
      let saved: Promise<void> = Promise.resolve();
      act(() => {
        expect(lessons.saveSlide()).toBe(true);
        saved = lessons.saveCourseFile().then(() => undefined);
      });
      await settleUntil(() => write.isReached);
      holdTimers();
      await editScenario('class-a');
      await expect(lessons.discardLessonChanges()).rejects.toThrow(
        'The course is already being saved. Try again when the save has finished.',
      );
      await passAutosaveDelays();
      jest.useRealTimers();
      write.release();
      await act(() => saved);
      await saveCourse();
    });

    it('keeps the edit for the next save', () => {
      expect(readSlide('intro', 'one')).toContain(
        '"defaultClassId": "class-a"',
      );
    });
  });
});
