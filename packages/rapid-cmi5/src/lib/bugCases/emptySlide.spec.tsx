import { execFileSync } from 'child_process';
import { builtinModules } from 'module';
import { useContext } from 'react';
import { act, render, waitFor } from '@testing-library/react';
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
import type * as CourseDataModule from '../design-tools/rapidcmi5_mdx/data-hooks/useCourseData';
import type * as UiModule from '@rapid-cmi5/ui';
import type * as LexicalModule from 'lexical';
import type * as ReduxModule from 'react-redux';
import type * as MuiModule from '@mui/material';
import type * as ToolpadModule from '@toolpad/core';

/** The parts of the editor that the cases use, taken from one bundle. */
type Editor = {
  Landing: typeof LandingModule.default;
  RC5Modals: typeof ModalsModule.default;
  RC5Context: typeof RC5ContextModule.RC5Context;
  RC5ContextProvider: typeof RC5ContextModule.RC5ContextProvider;
  GitContext: typeof GitContextModule.GitContext;
  GitContextProvider: typeof GitContextModule.GitContextProvider;
  useCourseData: typeof CourseDataModule.useCourseData;
  $getRoot: typeof LexicalModule.$getRoot;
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
  GitContext: true,
  GitContextProvider: true,
  useCourseData: true,
  $getRoot: true,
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
export { GitContext, GitContextProvider } from '../design-tools/course-builder/GitViewer/session/GitContext';
export { useCourseData } from '../design-tools/rapidcmi5_mdx/data-hooks/useCourseData';
export { $getRoot } from 'lexical';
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
let git: React.ContextType<typeof GitContextModule.GitContext>;
let course: ReturnType<typeof CourseDataModule.useCourseData>;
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
  git = useContext(editor.GitContext);
  // The lesson tree reorders slides through this hook when the author drops one.
  course = editor.useCourseData();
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
  jest.restoreAllMocks();
  expect(unexpectedErrors).toEqual([]);
});

const texts = { one: 'First', two: 'Second', three: 'Third' };

/** Empties the open slide, as the author does by selecting all its text and deleting it. */
const clearOpenSlide = async () => {
  // Lexical keeps the editor of an editable area on its element.
  const root = document.querySelector<
    HTMLElement & { __lexicalEditor?: LexicalModule.LexicalEditor }
  >('[contenteditable="true"]');
  const slideEditor = root?.__lexicalEditor;
  expect(slideEditor).toBeDefined();
  await act(async () => {
    slideEditor?.update(() => editor.$getRoot().clear(), { discrete: true });
  });
  expect(lessons.getMarkdownData()).toBe('');
};

const moveSlide = (from: number, to: number) =>
  act(async () => {
    course.handleReorderSlide(0, 0, from, to);
  });

const saveCourse = async () => {
  await act(async () => {
    expect(lessons.saveSlide()).toBe(true);
    await lessons.saveCourseFile();
  });
};

const savedSlides = () =>
  Object.fromEntries(
    Object.keys(texts).map((name) => [name, readSlide('intro', name)]),
  );
const openedSlides = () =>
  store
    .getState()
    .courseBuilder.courseData.blocks[0].aus[0].slides.map(
      ({ filepath, content }) => [filepath, content],
    );

describe.each([
  ['the emptied slide', 0, 2, ['two', 'three', 'one']],
  ['another slide', 1, 2, ['one', 'three', 'two']],
])(
  'when the author empties the open slide and then moves %s',
  (_moved, from, to, order) => {
    beforeEach(async () => {
      await openCourse([
        {
          name: 'intro',
          slides: Object.entries(texts).map(([name, text]) => ({ name, text })),
        },
      ]);
      await clearOpenSlide();
      await moveSlide(from, to);
      await saveCourse();
    });

    it('saves the emptied slide as an empty file', () => {
      expect(savedSlides()).toEqual({ ...texts, one: '' });
    });

    describe('after the course is opened again', () => {
      beforeEach(async () => {
        await act(() => git.handleLoadCourse('course'));
      });

      it('shows the emptied slide empty in its new place', () => {
        const contents: Record<string, string> = { ...texts, one: '' };
        expect(openedSlides()).toEqual(
          order.map((name) => [`course/intro/${name}.md`, contents[name]]),
        );
      });
    });
  },
);
