import { execFileSync } from 'child_process';
import { builtinModules } from 'module';
import { fireEvent } from '@testing-library/dom';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import type * as Ui from '@rapid-cmi5/ui';
import type * as Mui from '@mui/material';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as ReactRedux from 'react-redux';
import type * as Toolkit from '@reduxjs/toolkit';
import type * as CourseBuilder from '../redux/courseBuilderReducer';
import type * as RepoManager from '../redux/repoManagerReducer';
import type * as Types from '../design-tools/course-builder/CourseBuilderTypes';
import type * as Git from '../design-tools/course-builder/GitViewer/session/GitContext';
import type * as FsInstance from '../design-tools/course-builder/GitViewer/utils/gitFsInstance';
import type * as GitOps from '../design-tools/course-builder/GitViewer/utils/gitOperations';
import type * as CourseOps from '../design-tools/course-builder/GitViewer/utils/useCourseOperationsUtils';
import type * as Lessons from '../design-tools/rapidcmi5_mdx/contexts/RC5Context';
import type * as CourseHooks from '../design-tools/rapidcmi5_mdx/data-hooks/useCourseData';
import type * as Drawer from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import type * as Assets from '../contexts/LessonAssetsContext';

type Bundle = Pick<typeof React, 'act' | 'createElement' | 'useContext'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider'> &
  Pick<typeof Toolkit, 'configureStore'> &
  Pick<typeof Mui, 'createTheme' | 'ThemeProvider'> &
  Pick<
    typeof Ui,
    'ApiProviders' | 'commonAppReducer' | 'commonAppTransReducer'
  > &
  Pick<typeof CourseBuilder, 'changeViewMode'> &
  Pick<typeof RepoManager, 'fsType' | 'selectCourse' | 'setCurrentRepo'> &
  Pick<typeof Types, 'ViewModeEnum'> &
  Pick<typeof Git, 'GitContext' | 'GitContextProvider'> &
  Pick<typeof FsInstance, 'createNewFsInstance'> &
  Pick<typeof GitOps, 'GitOperations'> &
  Pick<typeof CourseOps, 'createNewCourseInFs'> &
  Pick<typeof Lessons, 'RC5Context' | 'RC5ContextProvider'> &
  Pick<typeof CourseHooks, 'useCourseData'> &
  Pick<typeof Drawer, 'LessonDrawer'> &
  Pick<typeof Assets, 'CurrentLessonAssetsContextProvider'> & {
    courseBuilder: typeof CourseBuilder.default;
    repoManager: typeof RepoManager.default;
    RC5VisualEditor: () => React.JSX.Element;
    RC5Modals: () => React.JSX.Element;
  };

const entry = `
  export { act, createElement, useContext } from 'react';
  export { createRoot } from 'react-dom/client';
  export { Provider } from 'react-redux';
  export { configureStore } from '@reduxjs/toolkit';
  export { createTheme, ThemeProvider } from '@mui/material';
  export { ApiProviders, commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
  export { default as courseBuilder, changeViewMode } from '../redux/courseBuilderReducer';
  export { default as repoManager, fsType, selectCourse, setCurrentRepo } from '../redux/repoManagerReducer';
  export { ViewModeEnum } from '../design-tools/course-builder/CourseBuilderTypes';
  export { GitContext, GitContextProvider } from '../design-tools/course-builder/GitViewer/session/GitContext';
  export { createNewFsInstance } from '../design-tools/course-builder/GitViewer/utils/gitFsInstance';
  export { GitOperations } from '../design-tools/course-builder/GitViewer/utils/gitOperations';
  export { createNewCourseInFs } from '../design-tools/course-builder/GitViewer/utils/useCourseOperationsUtils';
  export { RC5Context, RC5ContextProvider } from '../design-tools/rapidcmi5_mdx/contexts/RC5Context';
  export { useCourseData } from '../design-tools/rapidcmi5_mdx/data-hooks/useCourseData';
  export { default as RC5VisualEditor } from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
  export { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
  export { default as RC5Modals } from '../design-tools/rapidcmi5_mdx/modals/RC5Modals';
  export { CurrentLessonAssetsContextProvider } from '../contexts/LessonAssetsContext';
`;

/**
 * Loads the real editor with its plugins and forms. Jest replaces the editor
 * library with a mock, so the editor is bundled first, in its own process
 * because the bundler does not work inside jsdom. The bundle brings its own
 * React, so every render and update goes through its act.
 */
function loadEditor(): Bundle {
  const options = {
    stdin: { contents: entry, resolveDir: __dirname, loader: 'ts' },
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"test"' },
    external: builtinModules,
    loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
    outfile: 'editor.js',
    write: false,
    logLevel: 'error',
  };
  const script = `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    const file = result.outputFiles.find(({ path }) => path.endsWith('.js'));
    process.stdout.write(file.text);
  `;
  const code = execFileSync(process.execPath, ['-e', script], {
    cwd: __dirname,
    encoding: 'utf8',
    maxBuffer: 2 ** 29,
  });
  const bundle = { exports: {} as Bundle, require };
  new Function('module', 'exports', 'require', code)(
    bundle,
    bundle.exports,
    require,
  );
  return bundle.exports;
}

/** Node's own timer, which the fake clock of a case does not stop. */
const { setTimeout: realTimeout, setImmediate: nextTurn } =
  process.getBuiltinModule('node:timers');

/**
 * Supplies what jsdom lacks and the editor calls while it renders. None of
 * them is on the path of a form save or a slide change.
 */
function addBrowserGaps() {
  class NoResize {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  }
  // React schedules work through a message channel when it runs in a browser.
  class Channel {
    port1: { onmessage: ((event: { data: undefined }) => void) | null } = {
      onmessage: null,
    };
    port2 = {
      postMessage: () =>
        nextTurn(() => this.port1.onmessage?.({ data: undefined })),
    };
  }
  // The selector engine of jsdom rejects a :has() rule of the lesson theme
  // when a text field measures itself, which a browser accepts.
  const { getComputedStyle } = window;
  const computeStyle = (element: Element) => {
    try {
      return getComputedStyle(element);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'SyntaxError')) {
        throw error;
      }
      return getComputedStyle(document.createElement(element.tagName));
    }
  };
  const gaps: [object, string, unknown][] = [
    [window, 'getComputedStyle', computeStyle],
    [window, 'ResizeObserver', NoResize],
    [window, 'MessageChannel', Channel],
    [document, 'queryCommandSupported', () => false],
    [Element.prototype, 'scrollTo', () => undefined],
  ];
  const originals = gaps.map(
    ([target, name]) =>
      [target, name, Object.getOwnPropertyDescriptor(target, name)] as const,
  );
  for (const [target, name, value] of gaps) {
    Object.defineProperty(target, name, { configurable: true, value });
  }
  return () => {
    for (const [target, name, original] of originals) {
      if (original) Object.defineProperty(target, name, original);
      else Reflect.deleteProperty(target, name);
    }
  };
}

let app: Bundle;
let removeBrowserGaps: () => void;

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  app = loadEditor();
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
const lab = { name: 'Lab' };
const block = (name: string, json: object) =>
  `:::${name}\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`\n:::`;
const formsSlide = [
  'Forms',
  block('quiz', quiz),
  block('download', downloads),
  block('scenario', lab),
].join('\n\n');

/** Writes a course with three slides in its first lesson and one more lesson. */
async function writeCourse(
  fsInstance: ReturnType<typeof FsInstance.createNewFsInstance>,
) {
  const r = { ...repo, fileSystemType: app.fsType.inBrowser };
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
let lessons: React.ContextType<typeof Lessons.RC5Context>;
let course: ReturnType<Bundle['useCourseData']>;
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

/** Gives the cases the contexts and the course hooks of the page. */
function Probe() {
  git = app.useContext(app.GitContext);
  lessons = app.useContext(app.RC5Context);
  course = app.useCourseData();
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
const clickLabel = (label: string) => click(`[aria-label="${label}"]`);

/** Clicks an entry of the lesson tree by its text. */
function clickTree(text: string) {
  const entry = Array.from(
    find('[aria-label="directory tree"]').querySelectorAll('*'),
  ).find(
    (element) =>
      element.childElementCount === 0 && element.textContent === text,
  );
  if (!entry) throw new Error(`The lesson tree has no ${text}`);
  return run(() => fireEvent.click(entry));
}

/**
 * Removes the row that holds the field. Its delete button goes away with the
 * row, so the focus does not leave the form in a way that would save it.
 */
function removeRow(fieldName: string) {
  let row = find(`[name="${fieldName}"]`).parentElement;
  const deletes = () =>
    Array.from(
      row?.querySelectorAll('[aria-label="Delete Item From Array"]') ?? [],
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
  // The chosen card replaces its Select button, so the focus has nowhere to
  // go and leaving causes no blur, as with a removed row.
  scenario: {
    remove: () => clickLabel('Select Team Exercise'),
    removed: () => find('#scenario-type-team-selected'),
  },
};

/** Reads the block of the forms slide from the file that was saved. */
async function savedBlock(name: string) {
  const text = String(
    await fsInstance.fs.promises.readFile(`${root}/${formsPath}`, 'utf8'),
  );
  const match = new RegExp(
    `:::${name}\\n\`\`\`json\\n([\\s\\S]*?)\\n\`\`\`\\n:::`,
  ).exec(text);
  if (!match) throw new Error(`The saved slide has no ${name} block:\n${text}`);
  return JSON.parse(match[1]);
}

const savedOptions = async () =>
  (await savedBlock('quiz')).questions[0].typeAttributes.options.map(
    ({ text }: { text: string }) => text,
  );
const savedFiles = async () =>
  (await savedBlock('download')).files.map(
    ({ name }: { name: string }) => name,
  );
/** The names of the activity blocks in the saved slide, in order. */
const savedBlocks = async () =>
  Array.from(
    String(
      await fsInstance.fs.promises.readFile(`${root}/${formsPath}`, 'utf8'),
    ).matchAll(/^:::(\w+)$/gm),
    ([, name]) => name,
  );
const saved = {
  quiz: { read: savedOptions, expected: ['Red', 'Green'] },
  download: { read: savedFiles, expected: ['Worksheet'] },
  scenario: { read: savedBlocks, expected: ['quiz', 'download', 'consoles'] },
};

/** Saves the course files as the Save button of the save dialog does. */
async function saveFiles() {
  await run(() => lessons.saveCourseFile());
}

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
        h(app.CurrentLessonAssetsContextProvider, null, h(app.RC5VisualEditor)),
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
  await click('[data-testid="array-expand"]');
  await waitUntil(() => {
    expect(editor().currentSlideIndex).toBe(1);
    find(`[name="${option(2)}"]`);
    find('[name="files[1].name"]');
    find('[aria-label="Select Team Exercise"]');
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

type Form = keyof typeof edits;

/** Removes a row of the form, waits, leaves with Next Slide and saves. */
async function leaveByNext(form: Form, delay: number) {
  await openFormsSlide();
  startFakeClock();
  await edits[form].remove();
  edits[form].removed();
  await wait(delay);
  await clickLabel('Next Slide');
  // Lets every delay of the page pass, so that a late save would land.
  await wait(2000);
  jest.useRealTimers();
  await waitUntil(() => expect(editor().currentSlideIndex).toBe(2));
  await saveFiles();
}

// The quiz saves an edit 500 ms after it was made, the downloads after 1,000 ms.
describe.each([
  ['quiz', 0],
  ['quiz', 499],
  ['download', 999],
] as [Form, number][])(
  'a %s row removed %i ms before Next Slide',
  (form, delay) => {
    beforeEach(() => leaveByNext(form, delay), 30_000);

    // Going on to the next slide before the form saves brings the removed row back.
    it.failing('stays removed in the saved slide', async () => {
      expect(await saved[form].read()).toEqual(saved[form].expected);
    });
  },
);

describe.each([
  ['quiz', 999],
  ['download', 1000],
] as [Form, number][])(
  'a %s row removed %i ms before Next Slide',
  (form, delay) => {
    beforeEach(() => leaveByNext(form, delay), 30_000);

    it('stays removed in the saved slide', async () => {
      expect(await saved[form].read()).toEqual(saved[form].expected);
    });
  },
);

// The scenario saves a chosen deployment type 500 ms after it was chosen.
describe('a deployment type chosen right before Next Slide', () => {
  beforeEach(() => leaveByNext('scenario', 499), 30_000);

  // Going on to the next slide before the scenario saves loses the chosen type.
  it.failing('is in the saved slide', async () => {
    expect(await saved.scenario.read()).toEqual(saved.scenario.expected);
  });
});

describe('a deployment type chosen 999 ms before Next Slide', () => {
  beforeEach(() => leaveByNext('scenario', 999), 30_000);

  it('is in the saved slide', async () => {
    expect(await saved.scenario.read()).toEqual(saved.scenario.expected);
  });
});

type Leave = [string, () => Promise<void>, () => void];

/**
 * Removes a quiz row and waits until the quiz has saved it, then removes a
 * download row and leaves the slide 499 ms later, before the downloads save.
 * Saving then has to keep the quiz edit, which shows that the route and the
 * save work, and the case looks at the download edit.
 */
async function leaveWithDownloadEdit(
  leave: () => Promise<void>,
  hasLeft: () => void,
) {
  await openFormsSlide();
  startFakeClock();
  await edits.quiz.remove();
  await wait(2000);
  await edits.download.remove();
  edits.download.removed();
  await wait(499);
  await leave();
  await wait(2000);
  jest.useRealTimers();
  await waitUntil(hasLeft);
  if (store.getState().commonApp.modal.type !== saveDialog) {
    await clickLabel('Save Files');
  }
  await waitUntil(() =>
    expect(store.getState().commonApp.modal.type).toBe(saveDialog),
  );
  await saveFiles();
  expect(await savedOptions()).toEqual(saved.quiz.expected);
}

const saveDialog = 'saveCourseFileModalId';
const openSlide = (lesson: number, slide: number) => () =>
  expect(editor()).toMatchObject({
    currentAuIndex: lesson,
    currentSlideIndex: slide,
  });

describe.each<Leave>([
  ['Previous Slide', () => clickLabel('Previous Slide'), openSlide(0, 0)],
  ['a slide in the lesson tree', () => clickTree('End'), openSlide(0, 2)],
  [
    'a slide of another lesson in the lesson tree',
    async () => {
      await clickTree('second');
      await clickTree('Other');
    },
    openSlide(1, 0),
  ],
  [
    'Add Slide',
    () => clickLabel('Add Slide'),
    () => {
      expect(editor().courseData.blocks[0].aus[0].slides).toHaveLength(4);
      expect(editor().currentSlideIndex).toBe(2);
    },
  ],
  [
    'Save Files',
    () => clickLabel('Save Files'),
    () => {
      expect(store.getState().commonApp.modal.type).toBe(saveDialog);
      openSlide(0, 1)();
    },
  ],
])('a download row removed 499 ms before %s', (_name, leave, hasLeft) => {
  beforeEach(() => leaveWithDownloadEdit(leave, hasLeft), 30_000);

  // Leaving or saving this soon after removing a download brings it back in the saved slide.
  it.failing('stays removed in the saved slide', async () => {
    expect(await savedFiles()).toEqual(saved.download.expected);
  });
});

describe('a download row removed 499 ms before another slide is moved', () => {
  beforeEach(
    () =>
      leaveWithDownloadEdit(
        () => run(() => course.handleReorderSlide(0, 0, 2, 0)),
        () => {
          expect(
            editor().courseData.blocks[0].aus[0].slides.map(
              ({ slideTitle }) => slideTitle,
            ),
          ).toEqual(['End', 'Start', 'Forms']);
          openSlide(0, 2)();
        },
      ),
    30_000,
  );

  // The open slide stays in the editor, so its form saves the row in time.
  it('stays removed in the saved slide', async () => {
    expect(await savedFiles()).toEqual(saved.download.expected);
  });
});
