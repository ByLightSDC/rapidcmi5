import { fireEvent } from '@testing-library/dom';
import { configureStore } from '@reduxjs/toolkit';
import { createFsFromVolume, Volume } from 'memfs';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as LandingModule from '../app/Landing';
import type * as ModalsModule from '../app/RC5Modals';
import type * as RC5ContextModule from '../state/course/RC5Context';
import type * as GitContextModule from '../state/session/GitContext';
import type * as GitFsInstanceModule from '../services/storage/gitFsInstance';
import type * as GitOperationsModule from '../services/git/gitOperations';
import type * as CourseBuilderModule from '../state/store/courseBuilderReducer';
import type * as RepoManagerModule from '../state/store/repoManagerReducer';
import type * as RepositoryModule from '../services/storage/repository';
import type * as BuilderTypesModule from '../state/dialogs/CourseBuilderTypes';
import type * as CourseDataModule from '../state/course/useCourseData';
import type * as UiModule from '@rapid-cmi5/ui';
import type * as LexicalModule from 'lexical';
import type * as ReduxModule from 'react-redux';
import type * as MuiModule from '@mui/material';
import type * as ToolpadModule from '@toolpad/core';

/** The parts of the editor that the cases use, taken from one bundle. */
type Editor = {
  act: typeof React.act;
  createElement: typeof React.createElement;
  useContext: typeof React.useContext;
  createRoot: typeof ReactDom.createRoot;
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
  fsType: typeof RepositoryModule.fsType;
  ViewModeEnum: typeof BuilderTypesModule.ViewModeEnum;
  commonAppReducer: typeof UiModule.commonAppReducer;
  commonAppTransReducer: typeof UiModule.commonAppTransReducer;
  lightTheme: typeof UiModule.lightTheme;
  Provider: typeof ReduxModule.Provider;
  ThemeProvider: typeof MuiModule.ThemeProvider;
  NotificationsProvider: typeof ToolpadModule.NotificationsProvider;
};

const entry = `
export { act, createElement, useContext } from 'react';
export { createRoot } from 'react-dom/client';
export { default as Landing } from '../app/Landing';
export { default as RC5Modals } from '../app/RC5Modals';
export { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
export { GitContext, GitContextProvider } from '../state/session/GitContext';
export { useCourseData } from '../state/course/useCourseData';
export { $getRoot } from 'lexical';
export { createNewFsInstance } from '../services/storage/gitFsInstance';
export { GitOperations } from '../services/git/gitOperations';
export * as courseBuilder from '../state/store/courseBuilderReducer';
export * as repoManager from '../state/store/repoManagerReducer';
export { fsType } from '../services/storage/repository';
export { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
export { commonAppReducer, commonAppTransReducer, lightTheme } from '@rapid-cmi5/ui';
export { Provider } from 'react-redux';
export { ThemeProvider } from '@mui/material';
export { NotificationsProvider } from '@toolpad/core';
`;

// jsdom lacks these browser features as well, which the editor uses to lay
// out a slide.
const layoutGaps: [object, string, unknown][] = [
  [document, 'execCommand', () => false],
  [
    window,
    'matchMedia',
    () => ({
      matches: false,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  ],
];
const fillLayoutGaps = () => {
  for (const [target, name, value] of layoutGaps) {
    Object.defineProperty(target, name, { configurable: true, value });
  }
};
const removeLayoutGaps = () => {
  for (const [target, name] of layoutGaps) Reflect.deleteProperty(target, name);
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
let removeBrowserGaps: () => void;
let container: HTMLElement | undefined;
let reactRoot: ReturnType<Editor['createRoot']> | undefined;

/** Waits in real time, at most ten seconds, until the check passes. */
async function waitUntil<Result>(check: () => Result): Promise<Result> {
  for (let attempt = 0; ; attempt++) {
    try {
      return check();
    } catch (error) {
      if (attempt >= 1000) throw error;
    }
    await editor.act(
      () => new Promise<void>((resolve) => realTimeout(resolve, 10)),
    );
  }
}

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
  lessons = editor.useContext(editor.RC5Context);
  git = editor.useContext(editor.GitContext);
  // The lesson tree reorders slides through this hook when the author drops one.
  course = editor.useCourseData();
  return null;
};

type Lesson = { name: string; slides: { name: string; text: string }[] };

const repoPath = '/inBrowser/training';
const slidePath = (lesson: string, slide: string) =>
  `${repoPath}/course/${lesson}/${slide}.md`;
const readSlide = (lesson: string, slide: string) =>
  String(volume.readFileSync(slidePath(lesson, slide), 'utf8'));

/** Opens a project with one course in its own storage, as the author does. */
const openCourse = async (lessonList: Lesson[]) => {
  const repo = {
    repoName: 'training',
    fileSystemType: editor.fsType.inBrowser,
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
  const h = editor.createElement;
  const page = h(
    editor.ThemeProvider,
    { theme: editor.lightTheme },
    h(
      editor.NotificationsProvider,
      null,
      h(
        editor.GitContextProvider,
        null,
        h(
          editor.RC5ContextProvider,
          null,
          h(Probe),
          h(editor.RC5Modals),
          h(editor.Landing),
        ),
      ),
    ),
  );
  container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  reactRoot = root;
  await editor.act(async () => {
    root.render(h(editor.Provider, { store, children: page }));
  });
  // Landing starts at the project list, which opens the course from storage,
  // and the author then opens the designer.
  await waitUntil(() =>
    expect(store.getState().courseBuilder.courseSource?.basePath).toBe(
      'course',
    ),
  );
  // The slide is drawn a moment after the editor has its text.
  await editor.act(async () => {
    store.dispatch(
      editor.courseBuilder.changeViewMode(editor.ViewModeEnum.Designer),
    );
  });
  await waitUntil(() =>
    expect(lessons.getMarkdownData()).toBe(firstText(lessonList)),
  );
};
const firstText = (lessonList: Lesson[]) =>
  lessonList[0].slides[0].text.replace(/\n$/, '');

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  fillLayoutGaps();
  // The page renders through the act of the bundle, as a test of React does.
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  editor = loadEditor<Editor>(entry);
}, 60000);

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  removeLayoutGaps();
  removeBrowserGaps();
});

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
  editor.act(() => reactRoot?.unmount());
  reactRoot = undefined;
  container?.remove();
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
  await editor.act(async () => {
    // An edit counts only after an action of the author, such as this key.
    if (root) fireEvent.keyDown(root, { key: 'Control' });
    slideEditor?.update(() => editor.$getRoot().clear(), { discrete: true });
  });
  expect(lessons.getMarkdownData()).toBe('');
};

const moveSlide = (from: number, to: number) =>
  editor.act(async () => {
    course.handleReorderSlide(0, 0, from, to);
  });

const saveCourse = async () => {
  await editor.act(async () => {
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
        await editor.act(() => git.handleLoadCourse('course'));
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
