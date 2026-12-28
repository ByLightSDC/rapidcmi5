import { fireEvent } from '@testing-library/react';
import { createFsFromVolume, Volume } from 'memfs';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as Ui from '@rapid-cmi5/ui';
import type * as Lexical from 'lexical';
import type * as Mui from '@mui/material';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as ReactRedux from 'react-redux';
import type * as Toolkit from '@reduxjs/toolkit';
import type * as CourseBuilder from '../state/store/courseBuilderReducer';
import type * as RepoManager from '../state/store/repoManagerReducer';
import type * as Repository from '../services/storage/repository';
import type * as Types from '../state/dialogs/CourseBuilderTypes';
import type * as Git from '../state/session/GitContext';
import type * as FsInstance from '../services/storage/gitFsInstance';
import type * as GitOps from '../services/git/gitOperations';
import type * as CourseOps from '../services/course/useCourseOperationsUtils';
import type * as Lessons from '../state/course/RC5Context';
import type * as Assets from '../state/course/LessonAssetsContext';

type Bundle = Pick<typeof React, 'act' | 'createElement' | 'useContext'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider'> &
  Pick<typeof Toolkit, 'configureStore'> &
  Pick<typeof Mui, 'createTheme' | 'ThemeProvider'> &
  Pick<
    typeof Lexical,
    '$getRoot' | '$getSelection' | '$isRangeSelection' | '$isElementNode'
  > &
  Pick<typeof Lexical, 'getNearestEditorFromDOMNode'> &
  Pick<
    typeof Ui,
    'ApiProviders' | 'commonAppReducer' | 'commonAppTransReducer'
  > &
  Pick<typeof CourseBuilder, 'changeViewMode'> &
  Pick<typeof RepoManager, 'selectCourse' | 'setCurrentRepo'> &
  Pick<typeof Repository, 'fsType'> &
  Pick<typeof Types, 'ViewModeEnum'> &
  Pick<typeof Git, 'GitContext' | 'GitContextProvider'> &
  Pick<typeof FsInstance, 'createNewFsInstance'> &
  Pick<typeof GitOps, 'GitOperations'> &
  Pick<typeof CourseOps, 'createNewCourseInFs'> &
  Pick<typeof Lessons, 'RC5Context' | 'RC5ContextProvider'> &
  Pick<typeof Assets, 'CurrentLessonAssetsContextProvider'> & {
    courseBuilder: typeof CourseBuilder.default;
    repoManager: typeof RepoManager.default;
    RC5VisualEditor: () => React.JSX.Element;
  };

const entry = `
  export { act, createElement, useContext } from 'react';
  export { createRoot } from 'react-dom/client';
  export { Provider } from 'react-redux';
  export { configureStore } from '@reduxjs/toolkit';
  export { createTheme, ThemeProvider } from '@mui/material';
  export { $getRoot, $getSelection, $isElementNode, $isRangeSelection, getNearestEditorFromDOMNode } from 'lexical';
  export { ApiProviders, commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
  export { default as courseBuilder, changeViewMode } from '../state/store/courseBuilderReducer';
  export { default as repoManager, selectCourse, setCurrentRepo } from '../state/store/repoManagerReducer';
  export { fsType } from '../services/storage/repository';
  export { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
  export { GitContext, GitContextProvider } from '../state/session/GitContext';
  export { createNewFsInstance } from '../services/storage/gitFsInstance';
  export { GitOperations } from '../services/git/gitOperations';
  export { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
  export { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
  export { default as RC5VisualEditor } from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
  export { CurrentLessonAssetsContextProvider } from '../state/course/LessonAssetsContext';
`;

let app: Bundle;
let removeBrowserGaps: () => void;

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  app = loadEditor<Bundle>(entry);
}, 60_000);

afterAll(() => removeBrowserGaps());

type SignIn = Omit<React.ComponentProps<typeof Ui.ApiProviders>, 'children'>;

const signedIn: SignIn = {
  token: 'first',
  rangeUrl: 'https://range.example.com',
  quizBankUrl: 'https://questions.example.com',
};

let fsInstance: ReturnType<typeof FsInstance.createNewFsInstance>;
let container: HTMLElement;
let reactRoot: ReturnType<Bundle['createRoot']>;
let lessons: React.ContextType<typeof Lessons.RC5Context>;
let git: React.ContextType<typeof Git.GitContext>;
let show: (signIn: SignIn) => Promise<void>;

/** Gives the cases the contexts of the page. */
function Probe() {
  git = app.useContext(app.GitContext);
  lessons = app.useContext(app.RC5Context);
  return null;
}

/** Runs an action of the author and lets the page settle. */
const run = (work: () => unknown) =>
  app.act(async () => {
    await work();
  });

/** Waits in real time, at most ten seconds, until the check passes. */
async function waitUntil(check: () => void) {
  for (let attempt = 0; ; attempt++) {
    try {
      check();
      return;
    } catch (error) {
      if (attempt >= 1000) throw error;
    }
    await run(() => new Promise<void>((resolve) => realTimeout(resolve, 10)));
  }
}

function slide() {
  const element = container.querySelector('[contenteditable="true"]');
  const editor = element && app.getNearestEditorFromDOMNode(element);
  if (!editor) throw new Error('No slide is open');
  return { element, editor };
}

/** Types at the end of the slide and leaves the cursor inside the new text. */
const type = (text: string) =>
  run(() => {
    const { element, editor } = slide();
    fireEvent.keyDown(element);
    editor.update(
      () => {
        const paragraph = app.$getRoot().getLastChild();
        if (!app.$isElementNode(paragraph)) throw new Error('No paragraph');
        paragraph.selectEnd().insertText(text);
        const selection = app.$getSelection();
        if (!app.$isRangeSelection(selection)) throw new Error('No cursor');
        selection.anchor.offset -= 3;
        selection.focus.offset -= 3;
      },
      { discrete: true },
    );
  });

const cursor = () =>
  slide()
    .editor.getEditorState()
    .read(() => {
      const selection = app.$getSelection();
      return app.$isRangeSelection(selection)
        ? [selection.anchor.offset, selection.focus.offset]
        : undefined;
    });

const savedSlide = async () => {
  const folder = '/inBrowser/training/alpha/intro';
  const names = (await fsInstance.fs.promises.readdir(folder)).map(String);
  const [name] = names.filter((file) => file.endsWith('.md'));
  return String(
    await fsInstance.fs.promises.readFile(`${folder}/${name}`, 'utf8'),
  );
};

beforeEach(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  fsInstance = app.createNewFsInstance(false);
  fsInstance.fs = createFsFromVolume(new Volume());
  const r = { repoName: 'training', fileSystemType: app.fsType.inBrowser };
  await new app.GitOperations(fsInstance).initGitRepo(r);
  await app.createNewCourseInFs({
    r,
    fsInstance,
    courseTitle: 'alpha',
    coursePath: 'alpha',
    courseAu: 'intro',
    courseDescription: 'alpha',
    courseId: 'https://example.com/alpha',
    baseSlideTitle: 'Start',
    baseSlideContent: 'Start text',
  });
  const store = app.configureStore({
    reducer: {
      commonApp: app.commonAppReducer,
      commonAppTrans: app.commonAppTransReducer,
      courseBuilder: app.courseBuilder,
      repoManager: app.repoManager,
    },
    middleware: (getDefault) =>
      getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(app.changeViewMode(app.ViewModeEnum.Designer));
  store.dispatch(app.setCurrentRepo(r.repoName));
  store.dispatch(app.selectCourse({ basePath: 'alpha', courseData: null }));
  const theme = {
    ...app.createTheme(),
    nav: { fill: 'white', icon: 'black' },
    button: {},
    input: {},
    activity: { backgroundColor: '#fff' },
  };
  const h = app.createElement;
  container = document.body.appendChild(document.createElement('div'));
  reactRoot = app.createRoot(container);
  // The page stands in the order in which the app nests it.
  show = (signIn) => {
    const editorTree = h(
      app.GitContextProvider,
      null,
      h(
        app.RC5ContextProvider,
        null,
        h(Probe),
        h(app.CurrentLessonAssetsContextProvider, null, h(app.RC5VisualEditor)),
      ),
    );
    const page = h(app.ApiProviders, { ...signIn, children: editorTree });
    return run(() =>
      reactRoot.render(
        h(app.Provider, {
          store,
          children: h(app.ThemeProvider, { theme }, page),
        }),
      ),
    );
  };
  await show(signedIn);
  // Opening a project reads its course twice, and the file tree is filled
  // after the second read.
  await waitUntil(() => {
    expect(git.directoryTree.map(({ id }) => id)).toContain('alpha');
    expect(slide().element.textContent).toBe('Start text');
  });
}, 30_000);

afterEach(async () => {
  await run(() => reactRoot.unmount());
  container.remove();
});

const changes: [string, SignIn][] = [
  ['the token is renewed', { ...signedIn, token: 'second' }],
  ['the author signs out', { ...signedIn, token: undefined }],
  [
    'the addresses change',
    { ...signedIn, rangeUrl: 'https://range-2.example.com' },
  ],
];

describe.each(changes)('an open slide when %s', (_name, after) => {
  it('keeps the text that is not saved, which can then be saved', async () => {
    await type(' and more');
    const { element } = slide();
    const before = cursor();
    expect(before).toEqual([16, 16]);
    expect(await savedSlide()).toBe('Start text');

    await show(after);

    expect(slide().element.textContent).toBe('Start text and more');
    expect(slide().element).toBe(element);
    expect(cursor()).toEqual(before);

    await run(async () => {
      expect(lessons.saveSlide()).toBe(true);
      await lessons.saveCourseFile();
    });
    expect(await savedSlide()).toBe('Start text and more');
  });
});
