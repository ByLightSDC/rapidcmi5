import { fireEvent, getByRole } from '@testing-library/dom';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import {
  addBrowserGaps,
  clickMoreTool,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import type * as Ui from '@rapid-cmi5/ui';
import type * as Mui from '@mui/material';
import type * as CodeMirror from '@codemirror/view';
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
import type * as Drawer from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import type * as Assets from '../state/course/LessonAssetsContext';
import type * as Preview from '../app/preview/OpenPreview';
import type LessonPreview from '../app/preview/LessonPreview';

type Bundle = Pick<
  typeof React,
  'act' | 'createElement' | 'useContext' | 'useState'
> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider'> &
  Pick<typeof Toolkit, 'configureStore'> &
  Pick<typeof Mui, 'createTheme' | 'ThemeProvider'> &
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
  Pick<typeof Lessons, 'RC5ContextProvider' | 'RC5Context'> &
  Pick<typeof CodeMirror, 'EditorView'> &
  Pick<typeof Drawer, 'LessonDrawer'> &
  Pick<typeof Assets, 'CurrentLessonAssetsContextProvider'> & {
    OpenPreview: typeof Preview.OpenPreview;
    LessonPreview: typeof LessonPreview;
    courseBuilder: typeof CourseBuilder.default;
    repoManager: typeof RepoManager.default;
    RC5VisualEditor: () => React.JSX.Element;
    RC5Modals: () => React.JSX.Element;
  };

const entry = `
  export { act, createElement, useContext, useState } from 'react';
  export { createRoot } from 'react-dom/client';
  export { Provider } from 'react-redux';
  export { configureStore } from '@reduxjs/toolkit';
  export { createTheme, ThemeProvider } from '@mui/material';
  export { ApiProviders, commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
  export { default as courseBuilder, changeViewMode } from '../state/store/courseBuilderReducer';
  export { default as repoManager, selectCourse, setCurrentRepo } from '../state/store/repoManagerReducer';
  export { fsType } from '../services/storage/repository';
  export { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
  export { GitContext, GitContextProvider } from '../state/session/GitContext';
  export { createNewFsInstance } from '../services/storage/gitFsInstance';
  export { GitOperations } from '../services/git/gitOperations';
  export { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
  export { RC5ContextProvider, RC5Context } from '../state/course/RC5Context';
  export { EditorView } from '@codemirror/view';
  export { default as RC5VisualEditor } from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
  export { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
  export { default as RC5Modals } from '../app/RC5Modals';
  export { OpenPreview } from '../app/preview/OpenPreview';
  export { default as LessonPreview } from '../app/preview/LessonPreview';
  export { CurrentLessonAssetsContextProvider } from '../state/course/LessonAssetsContext';
`;

let app: Bundle;
let removeBrowserGaps: () => void;

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  app = loadEditor<Bundle>(entry);
}, 60_000);

afterAll(() => removeBrowserGaps());

const repo = { repoName: 'training', fileSystemType: 'inBrowser' };
const root = '/inBrowser/training';
const formsPath = 'alpha/intro/forms.md';

const quiz = {
  cmi5QuizId: 'quiz-1',
  title: 'Checks',
  passingScore: 80,
  moveOnCriteria: 'completed',
  questions: [
    {
      cmi5QuestionId: 'quiz-1_q1',
      question: 'Pick the colours',
      type: 'multipleChoice',
      typeAttributes: {
        grading: 'exact',
        shuffleAnswers: false,
        options: [
          { text: 'Red', correct: true },
          { text: 'Blue', correct: false },
          { text: 'Green', correct: false },
        ],
      },
    },
    {
      cmi5QuestionId: 'quiz-1_q2',
      question: 'Name a shape',
      type: 'freeResponse',
      typeAttributes: { grading: 'exact', correctAnswer: 'Circle' },
    },
  ],
};
const downloads = {
  files: [
    { name: 'Worksheet', path: 'worksheet.pdf', type: 'application/pdf' },
    { name: 'Answers', path: 'answers.pdf', type: 'application/pdf' },
  ],
};
const block = (name: string, json: object) =>
  `:::${name}\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`\n:::`;
const formsSlide = `Forms\n\n${block('quiz', quiz)}\n\n${block('download', downloads)}\n`;

/** Writes a course with three slides in its first lesson and one more lesson. */
async function writeCourse(
  fsInstance: ReturnType<typeof FsInstance.createNewFsInstance>,
) {
  const r = { ...repo, fileSystemType: app.fsType.inBrowser };
  await new app.GitOperations(fsInstance).initGitRepo(r, 'work');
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
  const files: [string, string][] = [
    [formsPath, formsSlide],
    ['alpha/intro/end.md', 'End text'],
    ['alpha/second/other.md', 'Other text'],
  ];
  for (const [path, text] of files) {
    await fsInstance.createFile(r, path, text);
  }
  const yamlPath = `${root}/alpha/RC5.yaml`;
  const course: CourseData = YAML.parse(
    await fsInstance.fs.promises.readFile(yamlPath, 'utf8'),
  );
  const [intro] = course.blocks[0].aus;
  intro.slides.push(
    { slideTitle: 'Forms', filepath: formsPath },
    { slideTitle: 'End', filepath: 'alpha/intro/end.md' },
  );
  course.blocks[0].aus.push({
    auName: 'second',
    dirPath: 'alpha/second',
    slides: [{ slideTitle: 'Other', filepath: 'alpha/second/other.md' }],
  });
  await fsInstance.fs.promises.writeFile(yamlPath, YAML.stringify(course));
}

let fsInstance: ReturnType<typeof FsInstance.createNewFsInstance>;
let store: ReturnType<typeof createStore>;
let container: HTMLElement;
let reactRoot: ReturnType<Bundle['createRoot']>;
let git: React.ContextType<typeof Git.GitContext>;

const createStore = () =>
  app.configureStore({
    reducer: {
      commonApp: app.commonAppReducer,
      commonAppTrans: app.commonAppTransReducer,
      courseBuilder: app.courseBuilder,
      repoManager: app.repoManager,
    },
    middleware: (getDefault) =>
      getDefault({ serializableCheck: false, immutableCheck: false }),
  });

/** Gives the cases the Git context of the page. */
function Probe() {
  git = app.useContext(app.GitContext);
  return null;
}

/**
 * Stands for a project whose Git data was read when it was opened, which
 * shows Save Files. The cases open the course without that step.
 */
function GitLoaded({ children }: { children: React.ReactNode }) {
  const git = app.useContext(app.GitContext);
  return app.createElement(
    app.GitContext.Provider,
    { value: { ...git, isGitLoaded: true } },
    children,
  );
}

/** Opens Preview over the editor, as the workspace does. */
function WithPreview({ children }: { children: React.ReactNode }) {
  const [trigger, setTrigger] = app.useState<HTMLButtonElement>();
  return app.createElement(
    app.OpenPreview.Provider,
    { value: setTrigger },
    children,
    trigger &&
      app.createElement(app.LessonPreview, {
        trigger,
        close: () => setTrigger(undefined),
      }),
  );
}

/** Shows a new editor when the page asks for one, as the Visual Designer does. */
function SlideEditor() {
  const { editorRevision } = app.useContext(app.RC5Context);
  return app.createElement(app.RC5VisualEditor, { key: editorRevision });
}

const editor = () => store.getState().courseBuilder;

/** Runs an action of the author and lets the page settle. */
const run = async (work: () => unknown) => {
  await app.act(async () => {
    await work();
  });
};

/** Waits in real time, at most ten seconds, until the check passes. */
async function waitUntil(check: () => void) {
  for (let attempt = 0; ; attempt++) {
    try {
      check();
      return;
    } catch (error) {
      if (attempt >= 1000) throw error;
    }
    await app.act(
      () => new Promise<void>((resolve) => realTimeout(resolve, 10)),
    );
  }
}

/** Moves the fake clock of the case. */
const wait = (milliseconds: number) =>
  run(() => jest.advanceTimersByTime(milliseconds));

function find(selector: string) {
  const element = container.querySelector(selector);
  if (!element) throw new Error(`Nothing matches ${selector}`);
  return element;
}

const click = (selector: string) => run(() => fireEvent.click(find(selector)));
const clickLabel = async (label: string) => {
  if (label === 'Edit Markdown') return clickMoreTool(label, run);
  return click(`[aria-label="${label}"]`);
};

/**
 * Removes the row that holds the field. Its delete button goes away with the
 * row, so the focus does not leave the form in a way that would save it.
 */
function removeRow(fieldName: string) {
  let row = find(`[name="${fieldName}"]`).parentElement;
  const deletes = () =>
    Array.from(
      row?.querySelectorAll(
        '[aria-label="Remove Answers"], [aria-label^="Remove option"]',
      ) ?? [],
    );
  while (row && deletes().length !== 1) row = row.parentElement;
  const [button] = deletes();
  if (!button) throw new Error(`No row of ${fieldName} can be removed`);
  return run(() => fireEvent.click(button));
}

const option = (index: number) =>
  `questions[0].typeAttributes.options[${index}].text`;

const edits = {
  quiz: {
    remove: () => removeRow(option(1)),
    removed: () =>
      expect(container.querySelector(`[name="${option(2)}"]`)).toBeNull(),
  },
  download: {
    remove: () => removeRow('files[1].name'),
    removed: () =>
      expect(container.querySelector('[name="files[1].name"]')).toBeNull(),
  },
};

/** Opens the course on the forms slide with the rows of the quiz shown. */
async function openFormsSlide() {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  fsInstance = app.createNewFsInstance(false);
  fsInstance.fs = createFsFromVolume(new Volume());
  await writeCourse(fsInstance);
  store = createStore();
  store.dispatch(app.changeViewMode(app.ViewModeEnum.Designer));
  store.dispatch(app.setCurrentRepo(repo.repoName));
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
  const editorTree = h(
    app.GitContextProvider,
    null,
    h(
      app.RC5ContextProvider,
      null,
      h(Probe),
      h(app.RC5Modals),
      h(app.LessonDrawer),
      h(
        GitLoaded,
        null,
        h(
          WithPreview,
          null,
          h(app.CurrentLessonAssetsContextProvider, null, h(SlideEditor)),
        ),
      ),
    ),
  );
  const page = h(
    app.ThemeProvider,
    { theme },
    h(app.ApiProviders, { isElectron: false, children: editorTree }),
  );
  await run(() => reactRoot.render(h(app.Provider, { store, children: page })));
  // Opening a project reads its course twice, and the file tree is filled
  // after the second read.
  await waitUntil(() => {
    expect(git.directoryTree.map(({ id }) => id)).toContain('alpha');
    expect(editor().courseSource?.basePath).toBe('alpha');
    find('[aria-label="Save Files"]');
    find('[aria-label="Next Slide"]');
  });
  await clickLabel('Next Slide');
  await waitUntil(() => find('[name="title"]'));
  await waitUntil(() => {
    expect(editor().currentSlideIndex).toBe(1);
    find(`[name="${option(2)}"]`);
    find('[name="files[1].name"]');
  });
}

afterEach(async () => {
  jest.useRealTimers();
  await run(() => reactRoot.unmount());
  container.remove();
});

/** Uses the fake clock for the steps that depend on the delays of the forms. */
const startFakeClock = () =>
  jest.useFakeTimers({
    doNotFake: [
      'nextTick',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'performance',
      'hrtime',
    ],
  });

const shownOptions = () =>
  [0, 1, 2]
    .map(
      (index) =>
        container.querySelector<HTMLInputElement>(`[name="${option(index)}"]`)
          ?.value,
    )
    .filter(Boolean);

const preview = () =>
  getByRole(document.body, 'dialog', { name: 'Lesson preview' });

const backToEditor = () =>
  run(() =>
    fireEvent.click(getByRole(preview(), 'button', { name: 'Back to editor' })),
  );

/** The choices of the question in the preview, with the value each one picks. */
const previewChoices = () =>
  Array.from(preview().querySelectorAll('main label'), (label) => ({
    text: label.textContent?.trim(),
    value: label.querySelector<HTMLInputElement>('input[type="radio"]')?.value,
  }));
const savedChoices = [
  { text: 'Red', value: 'Red' },
  { text: 'Green', value: 'Green' },
];

/** The editor of the Markdown source. */
function sourceView() {
  const element = find('.cm-editor');
  const view =
    element instanceof HTMLElement && app.EditorView.findFromDOM(element);
  if (!view) throw new Error('The Markdown source has no editor');
  return view;
}

/** The text of the Markdown source as the author sees it. */
const sourceText = () => sourceView().state.doc.toString();

/** The option texts of the first question in the quiz block of a source. */
function sourceOptions(source: string) {
  const match = /:::quiz\n```json\n([\s\S]*?)\n```\n:::/.exec(source);
  if (!match) throw new Error(`The source has no quiz block:\n${source}`);
  const quizBlock = JSON.parse(match[1]);
  expect(quizBlock.title).toBe(savedTitle);
  return quizBlock.questions[0].typeAttributes.options.map(
    ({ text }: { text: string }) => text,
  );
}

const savedTitle = 'Final checks';

/**
 * Renames the quiz and waits until the quiz has saved the name, then removes
 * an option of the first question and switches the view at once. The name
 * shows that the view has the saved edits, the option is the edit that waits.
 */
async function switchRightAfterEdit(...steps: (() => Promise<void>)[]) {
  await openFormsSlide();
  startFakeClock();
  await run(() =>
    fireEvent.change(find('[name="title"]'), {
      target: { value: savedTitle },
    }),
  );
  await wait(600);
  await edits.quiz.remove();
  edits.quiz.removed();
  for (const step of steps) await step();
}

/** Lets every delay of the page pass, so that a late save would land. */
async function settle() {
  await wait(2000);
  jest.useRealTimers();
}

/**
 * Opens the preview after the steps, lets every delay pass and checks that
 * the preview shows the saved title and the choices that stay.
 * @returns The choices that the preview shows.
 */
async function previewAfter(...steps: (() => Promise<void>)[]) {
  await switchRightAfterEdit(...steps, () => clickLabel('Preview'));
  await settle();
  await waitUntil(() => {
    const text = getByRole(preview(), 'main').textContent;
    expect(text).toContain(savedTitle);
    expect(text).toContain('Pick the colours');
    expect(previewChoices()).toEqual(expect.arrayContaining(savedChoices));
  });
  return previewChoices();
}

describe('an option removed right before Preview', () => {
  let choices: ReturnType<typeof previewChoices>;
  beforeEach(async () => {
    choices = await previewAfter();
  }, 30_000);

  it('is not in the preview', () => {
    expect(choices).toEqual(savedChoices);
  });
});

describe('an option removed and saved before Preview', () => {
  let choices: ReturnType<typeof previewChoices>;
  beforeEach(async () => {
    choices = await previewAfter(() => wait(600));
  }, 30_000);

  it('is not in the preview', () => {
    expect(choices).toEqual(savedChoices);
  });
});

describe('an option removed right before Preview and Back to editor', () => {
  let shown: ReturnType<typeof shownOptions>;
  beforeEach(async () => {
    await switchRightAfterEdit(() => clickLabel('Preview'), backToEditor);
    await settle();
    await waitUntil(() => {
      expect(
        container.querySelector<HTMLInputElement>('[name="title"]')?.value,
      ).toBe(savedTitle);
      expect(shownOptions()).toEqual(expect.arrayContaining(['Red', 'Green']));
    });
    shown = shownOptions();
  }, 30_000);

  it('stays removed in the form', () => {
    expect(shown).toEqual(['Red', 'Green']);
  });
});

/**
 * Opens the source after the steps and reads the options of the quiz there
 * at once, before any delay of the page passes.
 */
async function sourceOptionsAfter(...steps: (() => Promise<void>)[]) {
  await switchRightAfterEdit(...steps, () => clickLabel('Edit Markdown'));
  await waitUntil(() => find('.cm-editor'));
  const options: string[] = sourceOptions(sourceText());
  expect(options).toEqual(expect.arrayContaining(['Red', 'Green']));
  return options;
}

describe('an option removed right before Edit Markdown', () => {
  let opened: string[];
  beforeEach(async () => {
    opened = await sourceOptionsAfter();
  }, 30_000);

  it('is not in the source when it opens', () => {
    expect(opened).toEqual(['Red', 'Green']);
  });
});

describe('an option removed and saved before Edit Markdown', () => {
  let opened: string[];
  beforeEach(async () => {
    opened = await sourceOptionsAfter(() => wait(600));
  }, 30_000);

  it('is not in the source when it opens', () => {
    expect(opened).toEqual(['Red', 'Green']);
  });
});

describe('an option removed right before Edit Markdown and Back to editor', () => {
  let shown: ReturnType<typeof shownOptions>;
  beforeEach(async () => {
    await switchRightAfterEdit(
      () => clickLabel('Edit Markdown'),
      () => clickLabel('Back to editor'),
    );
    await settle();
    await waitUntil(() => {
      expect(
        container.querySelector<HTMLInputElement>('[name="title"]')?.value,
      ).toBe(savedTitle);
      expect(shownOptions()).toEqual(expect.arrayContaining(['Red', 'Green']));
    });
    shown = shownOptions();
  }, 30_000);

  // The rich text editor stays mounted behind the source, so its form saves.
  it('stays removed in the form', () => {
    expect(shown).toEqual(['Red', 'Green']);
  });
});

const typedNote = 'A note typed in the source';

/**
 * Types a note at the start of the open source and lets every delay pass.
 * @returns The source afterwards, which still holds the saved quiz.
 */
async function typeInSource() {
  await waitUntil(() => find('.cm-editor'));
  const view = sourceView();
  await run(() =>
    view.dispatch({ changes: { from: 0, insert: `${typedNote}\n\n` } }),
  );
  expect(sourceText()).toContain(typedNote);
  await settle();
  const source = sourceText();
  expect(sourceOptions(source)).toEqual(
    expect.arrayContaining(['Red', 'Green']),
  );
  return source;
}

describe('text typed in the source right after an option was removed', () => {
  let source: string;
  beforeEach(async () => {
    await switchRightAfterEdit(() => clickLabel('Edit Markdown'));
    source = await typeInSource();
  }, 30_000);

  it('stays in the source', () => {
    expect(source).toContain(typedNote);
  });
});

describe('text typed in the source after the removed option was saved', () => {
  let source: string;
  beforeEach(async () => {
    await switchRightAfterEdit(
      () => wait(600),
      () => clickLabel('Edit Markdown'),
    );
    source = await typeInSource();
  }, 30_000);

  it('stays in the source', () => {
    expect(source).toContain(typedNote);
  });
});

it('keeps Markdown typed after a passing score outside the allowed range', async () => {
  await openFormsSlide();
  startFakeClock();
  await run(() =>
    fireEvent.change(find('[name="passingScore"]'), {
      target: { value: '150' },
    }),
  );
  expect(container.textContent).toContain('There is a maximum value of 100');
  await clickLabel('Edit Markdown');
  const discard = getByRole(document.body, 'button', {
    name: 'Discard this text',
  });
  await run(() => fireEvent.click(discard));
  await waitUntil(() =>
    expect(find('[name="passingScore"]')).toHaveProperty('value', '80'),
  );
  await clickLabel('Edit Markdown');
  await waitUntil(() => find('.cm-editor'));
  const view = sourceView();
  await run(() =>
    view.dispatch({ changes: { from: 0, insert: typedNote + '\n\n' } }),
  );
  await settle();
  await clickLabel('Save Files');
  await waitUntil(() => expect(editor().savingCourse).toBe(false));
  const saved = await fsInstance.fs.promises.readFile(
    root + '/' + formsPath,
    'utf8',
  );
  expect(saved).toContain(typedNote);
  expect(saved).toMatch(/"passingScore":\s*80/);
  expect(sourceText()).toContain(typedNote);
}, 30_000);
