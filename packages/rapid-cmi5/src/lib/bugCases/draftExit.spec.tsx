import {
  fireEvent,
  getByRole,
  getByTestId,
  getByText,
} from '@testing-library/dom';
import * as isomorphicGit from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import {
  addBrowserGaps,
  clickMoreTool,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import { getGitDirectory } from '../services/git/gitMetadata';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import type * as Ui from '@rapid-cmi5/ui';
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
import type * as CourseHooks from '../state/course/useCourseData';
import type * as LeaveStep from '../app/leaveStep';
import type * as Drawer from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import type * as Assets from '../state/course/LessonAssetsContext';
import type * as Unsaved from '../services/storage/unsavedText';
import type * as Lexical from 'lexical';

type Bundle = Pick<typeof React, 'act' | 'createElement' | 'useContext'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider'> &
  Pick<typeof Toolkit, 'configureStore'> &
  Pick<typeof Mui, 'createTheme' | 'ThemeProvider'> &
  Pick<
    typeof Ui,
    | 'ApiProviders'
    | 'AppNotificationsProvider'
    | 'commonAppReducer'
    | 'commonAppTransReducer'
    | 'TableNode'
  > &
  Pick<
    typeof CourseBuilder,
    'changeViewMode' | 'navigateSlide' | 'saveSlideContent'
  > &
  Pick<typeof RepoManager, 'selectCourse' | 'setCurrentRepo'> &
  Pick<typeof Repository, 'fsType'> &
  Pick<typeof Types, 'ViewModeEnum'> &
  Pick<typeof Git, 'GitContext' | 'GitContextProvider'> &
  Pick<typeof FsInstance, 'createNewFsInstance'> &
  Pick<typeof GitOps, 'GitOperations'> &
  Pick<typeof CourseOps, 'createNewCourseInFs'> &
  Pick<typeof Lessons, 'RC5Context' | 'RC5ContextProvider'> &
  Pick<typeof CourseHooks, 'useCourseData'> &
  Pick<typeof LeaveStep, 'useLeaveStep'> &
  Pick<typeof Drawer, 'LessonDrawer'> &
  Pick<typeof Unsaved, 'hasUnsavedText'> &
  Pick<
    typeof Lexical,
    | '$createParagraphNode'
    | '$createTextNode'
    | '$getRoot'
    | '$isElementNode'
    | 'getNearestEditorFromDOMNode'
  > &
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
  export { ApiProviders, AppNotificationsProvider, commonAppReducer, commonAppTransReducer, TableNode } from '@rapid-cmi5/ui';
  export { default as courseBuilder, changeViewMode, navigateSlide, saveSlideContent } from '../state/store/courseBuilderReducer';
  export { default as repoManager, selectCourse, setCurrentRepo } from '../state/store/repoManagerReducer';
  export { fsType } from '../services/storage/repository';
  export { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
  export { GitContext, GitContextProvider } from '../state/session/GitContext';
  export { createNewFsInstance } from '../services/storage/gitFsInstance';
  export { GitOperations } from '../services/git/gitOperations';
  export { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
  export { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
  export { useCourseData } from '../state/course/useCourseData';
  export { default as RC5VisualEditor } from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
  export { useLeaveStep } from '../app/leaveStep';
  export { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
  export { default as RC5Modals } from '../app/RC5Modals';
  export { CurrentLessonAssetsContextProvider } from '../state/course/LessonAssetsContext';
  export { hasUnsavedText } from '../services/storage/unsavedText';
  export { $createParagraphNode, $createTextNode, $getRoot, $isElementNode, getNearestEditorFromDOMNode } from 'lexical';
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
  content: string,
  anotherCourse: boolean,
) {
  const r = { ...repo, fileSystemType: app.fsType.inBrowser };
  await new app.GitOperations(fsInstance).initGitRepo(r, 'work');
  for (const name of anotherCourse ? ['alpha', 'beta'] : ['alpha']) {
    await app.createNewCourseInFs({
      r,
      fsInstance,
      courseTitle: name,
      coursePath: name,
      courseAu: 'intro',
      courseDescription: name,
      courseId: 'https://example.com/' + name,
      baseSlideTitle: 'Start',
      baseSlideContent: 'Start text',
    });
  }
  const files: [string, string][] = [
    [formsPath, content],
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
  if (label === 'Edit Markdown' || label === 'Add Slide')
    return clickMoreTool(label, run);
  return click(`[aria-label="${label}"]`);
};
const newCourse = async () => {
  await clickLabel('New');
  await run(() =>
    fireEvent.click(getByRole(document.body, 'menuitem', { name: 'Course' })),
  );
};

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
      row?.querySelectorAll(
        '[aria-label="Delete Item From Array"], [aria-label^="Remove option"]',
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
  // The selected button identifies the new mode before autosave runs.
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

/** Leaves the slide as the tools and the menu of the frame do. */
function LeaveButtons() {
  const leave = app.useLeaveStep();
  const button = (label: string, view: Types.ViewModeEnum) =>
    app.createElement('button', {
      'aria-label': label,
      onClick: () => leave(view),
    });
  return app.createElement(
    'nav',
    null,
    button('Project Files', app.ViewModeEnum.CodeEditor),
    button('Source Control', app.ViewModeEnum.GitEditor),
    button('Recent projects', app.ViewModeEnum.RepoSelector),
  );
}

/** Opens the middle slide with the given content. */
async function openSlideWith(content: string, anotherCourse = false) {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  fsInstance = app.createNewFsInstance(false);
  fsInstance.fs = createFsFromVolume(new Volume());
  jest.spyOn(fsInstance, 'onStoreLost');
  await writeCourse(fsInstance, content, anotherCourse);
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
      h(LeaveButtons),
      h(app.LessonDrawer),
      h(
        GitLoaded,
        null,
        h(app.CurrentLessonAssetsContextProvider, null, h(SlideEditor)),
      ),
    ),
  );
  const page = h(
    app.ThemeProvider,
    { theme },
    h(app.ApiProviders, {
      isElectron: false,
      children: h(app.AppNotificationsProvider, null, editorTree),
    }),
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
  await waitUntil(() => expect(editor().currentSlideIndex).toBe(1));
}

/** Opens the forms slide with the rows of the quiz shown. */
async function openFormsSlide(anotherCourse = false) {
  await openSlideWith(formsSlide, anotherCourse);
  await waitUntil(() => find('[name="title"]'));
  await waitUntil(() => {
    find(`[name="${option(2)}"]`);
    find('[name="files[1].name"]');
    find('[aria-label="Select Team Exercise"]');
  });
}

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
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

/**
 * Removes a row of the form, waits, leaves with Next Slide and saves.
 * @returns What the saved slide holds for the form.
 */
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
  return saved[form].read();
}

// The quiz saves a removed option at once, the downloads after 1,000 ms.
describe.each([
  ['quiz', 0],
  ['quiz', 499],
  ['download', 999],
  ['quiz', 999],
  ['download', 1000],
] as [Form, number][])(
  'a %s row removed %i ms before Next Slide',
  (form, delay) => {
    let result: string[];
    beforeEach(async () => {
      result = await leaveByNext(form, delay);
    }, 30_000);

    it('stays removed in the saved slide', () => {
      expect(result).toEqual(saved[form].expected);
    });
  },
);

// The scenario saves a chosen deployment type 500 ms after it was chosen.
describe('a deployment type chosen right before Next Slide', () => {
  let result: string[];
  beforeEach(async () => {
    result = await leaveByNext('scenario', 499);
  }, 30_000);

  it('is in the saved slide', () => {
    expect(result).toEqual(saved.scenario.expected);
  });
});

describe('a deployment type chosen 999 ms before Next Slide', () => {
  let result: string[];
  beforeEach(async () => {
    result = await leaveByNext('scenario', 999);
  }, 30_000);

  it('is in the saved slide', () => {
    expect(result).toEqual(saved.scenario.expected);
  });
});

type Leave = [string, () => Promise<void>, () => void];

/**
 * Removes a quiz row and waits until the quiz has saved it, then removes a
 * download row and leaves the slide 499 ms later, before the downloads save.
 * Saving then has to keep the quiz edit, which shows that the route and the
 * save work, and the case looks at the download edit.
 * @returns The names of the downloads in the saved slide.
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
  return savedFiles();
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
    () => clickTree('Other'),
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
  let result: string[];
  beforeEach(async () => {
    result = await leaveWithDownloadEdit(leave, hasLeft);
  }, 30_000);

  it('stays removed in the saved slide', () => {
    expect(result).toEqual(saved.download.expected);
  });
});

describe('a download row removed 499 ms before another slide is moved', () => {
  let result: string[];
  beforeEach(async () => {
    result = await leaveWithDownloadEdit(
      () => run(() => course.handleReorderSlide(0, 0, 2, 0)),
      () => {
        expect(
          editor().courseData.blocks[0].aus[0].slides.map(
            ({ slideTitle }) => slideTitle,
          ),
        ).toEqual(['End', 'Start', 'Forms']);
        openSlide(0, 2)();
      },
    );
  }, 30_000);

  // The open slide stays in the editor, so its form saves the row in time.
  it('stays removed in the saved slide', () => {
    expect(result).toEqual(saved.download.expected);
  });
});

describe('the text of the editor while the next slide opens', () => {
  it('does not count as the text of that slide', async () => {
    await openFormsSlide();
    expect(lessons.getMarkdownData()).toContain('Forms');

    let textWhileOpening: string | undefined = 'not read';
    await app.act(async () => {
      store.dispatch(app.navigateSlide(2));
      expect(editor().currentSlideIndex).toBe(2);
      textWhileOpening = lessons.getMarkdownData();
    });
    expect(textWhileOpening).toBeUndefined();
    await waitUntil(() => expect(lessons.getMarkdownData()).toBe('End text'));
  }, 30_000);
});

it.each(['Recent projects', 'another course'])(
  'asks to save before opening %s when the only edit is a removal',
  async (target) => {
    await openFormsSlide(target === 'another course');
    expect(find('[aria-label="Save Files"]')).toHaveProperty('disabled', true);
    startFakeClock();
    await edits.download.remove();
    edits.download.removed();
    if (target === 'Recent projects') {
      await clickLabel('Recent projects');
    } else {
      await chooseAnotherCourse();
    }
    expect(store.getState().commonApp.modal.meta?.title).toBe(
      'Save Changes First?',
    );
    await saveFiles();
    expect(await savedFiles()).toEqual(saved.download.expected);
  },
  30_000,
);

it.each([
  ['ctf', { ...quiz, questions: [] }, 'title'],
  ['codeRunner', { title: 'Run', moveOnCriteria: 'completed' }, 'title'],
  ['consoles', { name: 'Lab', moveOnCriteria: 'completed' }, 'name'],
] as const)(
  'keeps a change to %s just before Next Slide',
  async (name, data, field) => {
    await openSlideWith(block(name, data));
    const input = `[name="${field}"]`;
    await waitUntil(() => find(input));
    startFakeClock();
    await run(() =>
      fireEvent.change(find(input), { target: { value: 'New name' } }),
    );
    expect(find(input)).toHaveProperty('value', 'New name');
    expect(lessons.getMarkdownData()).not.toContain('New name');
    await clickLabel('Next Slide');
    await wait(2000);
    jest.useRealTimers();
    await waitUntil(openSlide(0, 2));
    await saveFiles();
    expect((await savedBlock(name))[field]).toBe('New name');
  },
  30_000,
);

it('warns and keeps the removal on screen if the slide cannot be written', async () => {
  await openSlideWith(
    block('download', downloads) + '\n\n| Bay |\n| --- |\n| Lake |',
  );
  await waitUntil(() => find('[name="files[1].name"]'));
  startFakeClock();
  await edits.download.remove();
  edits.download.removed();
  jest.spyOn(app.TableNode.prototype, 'getMdastNode').mockImplementation(() => {
    throw new Error('The table cannot be written.');
  });
  await clickLabel('Next Slide');
  expect(store.getState().commonApp.modal.meta?.title).toBe(
    'Changes Not Saved',
  );
  openSlide(0, 1)();
  edits.download.removed();
  expect(await savedFiles()).toEqual(['Worksheet', 'Answers']);
}, 30_000);

/** The editor of the element that the selector finds. */
function lexicalOf(selector: string) {
  const lexical = app.getNearestEditorFromDOMNode(find(selector));
  if (!lexical) throw new Error(`No editor holds ${selector}`);
  return lexical;
}

/** Counts how often a change was written into the slide since the call. */
function countWrites() {
  let writes = 0;
  lexicalOf('[contenteditable=true]').registerUpdateListener(({ tags }) => {
    if (tags.has('history-push')) writes += 1;
  });
  return () => writes;
}

/** Types into a nested editor and leaves the focus in it. */
const typeIn = (label: string, text: string, isNewParagraph = false) =>
  run(() =>
    lexicalOf(`[aria-label="${label}"]`).update(
      () => {
        let target = app.$getRoot().getLastChild();
        if (isNewParagraph) {
          target = app.$createParagraphNode();
          app.$getRoot().append(target);
        }
        if (!app.$isElementNode(target)) throw new Error('Missing paragraph');
        target.append(app.$createTextNode(text));
      },
      { discrete: true },
    ),
  );

const inTab = (content: string) =>
  `:::::tabs\n::::tabContent{title="Visit"}\nInside\n\n${content}\n::::\n:::::`;
const quote = '::::quotes\n:::quoteContent{author="Alex"}\nLake\n:::\n::::';

/** Renames a download and waits for its form, so that the course is unsaved. */
async function renameDownload() {
  await run(() =>
    fireEvent.change(find('[name="files[0].name"]'), {
      target: { value: 'Workbook' },
    }),
  );
  await waitUntil(() =>
    expect(find('[aria-label="Save Files"]')).toHaveProperty('disabled', false),
  );
}

describe.each([
  ['on the slide', (content: string) => content],
  ['in a tab', inTab],
  ['in a layout box', (content: string) => `::::layout\n${content}\n::::`],
])('a download %s with a row removed right before a save', (_name, place) => {
  it('is written into the slide once', async () => {
    await openSlideWith(place(block('download', downloads)));
    await waitUntil(() => find('[name="files[1].name"]'));
    await renameDownload();
    startFakeClock();
    const writes = countWrites();
    await edits.download.remove();
    edits.download.removed();
    await clickLabel('Save Files');
    expect(writes()).toBe(1);
    await wait(2000);
    expect(writes()).toBe(1);
    await saveFiles();
    expect(await savedFiles()).toEqual(['Workbook']);
  }, 30_000);
});

describe.each([
  ['a tab', inTab],
  ['a layout box', (content: string) => `::::layout\n${content}\n::::`],
])('the first change of an opened slide, in %s', (_name, place) => {
  /** Opens the slide with a quote and a download, and nothing to save. */
  const openUnchanged = async () => {
    await openSlideWith(
      place([quote, block('download', downloads)].join('\n\n')),
    );
    await waitUntil(() => {
      find('[name="files[1].name"]');
      find('[aria-label="Author Name"]');
    });
    expect(find('[aria-label="Save Files"]')).toHaveProperty('disabled', true);
    expect(app.hasUnsavedText()).toBe(false);
  };
  const isMarked = () => {
    expect(find('[aria-label="Save Files"]')).toHaveProperty('disabled', false);
    expect(app.hasUnsavedText()).toBe(true);
  };

  it('is marked and saved when the block passes it on by itself', async () => {
    await openUnchanged();
    startFakeClock();
    await edits.download.remove();
    edits.download.removed();
    await wait(3000);
    isMarked();
    await clickLabel('Save Files');
    await saveFiles();
    expect(await savedFiles()).toEqual(saved.download.expected);
  }, 30_000);

  it('is marked and saved when the author leaves right after a removal', async () => {
    await openUnchanged();
    startFakeClock();
    await edits.download.remove();
    edits.download.removed();
    await clickLabel('Next Slide');
    isMarked();
    await saveFiles();
    expect(await savedFiles()).toEqual(saved.download.expected);
  }, 30_000);

  it('is marked and saved when the author leaves right after typing', async () => {
    await openUnchanged();
    startFakeClock();
    await run(() => fireEvent.keyDown(find('[aria-label="Author Name"]')));
    await typeIn('Author Name', ' Jones');
    await clickLabel('Next Slide');
    isMarked();
    await saveFiles();
    expect(
      await fsInstance.fs.promises.readFile(`${root}/${formsPath}`, 'utf8'),
    ).toContain('author="Alex Jones"');
  }, 30_000);
});

it('keeps text typed in a tab together with a row removed in the tab', async () => {
  await openSlideWith(inTab(block('download', downloads)));
  await waitUntil(() => find('[name="files[1].name"]'));
  await renameDownload();
  startFakeClock();
  await run(() =>
    lexicalOf('[aria-label="Visit tab content"]').update(
      () => {
        const first = app.$getRoot().getFirstChild();
        if (!app.$isElementNode(first)) throw new Error('Missing paragraph');
        first.append(app.$createTextNode(' the harbour'));
      },
      { discrete: true },
    ),
  );
  await edits.download.remove();
  await clickLabel('Save Files');
  await saveFiles();
  expect(await savedFiles()).toEqual(['Workbook']);
  expect(
    await fsInstance.fs.promises.readFile(`${root}/${formsPath}`, 'utf8'),
  ).toContain('Inside the harbour');
  expect(app.hasUnsavedText()).toBe(false);
}, 30_000);

it.each([
  ['Preview', () => clickLabel('Preview')],
  ['a slide in the lesson tree', () => clickTree('End')],
])(
  'counts nothing as unsaved once a change made right before %s is saved',
  async (_name, leave) => {
    await openFormsSlide();
    startFakeClock();
    await edits.download.remove();
    await edits.scenario.remove();
    await leave();
    await wait(2000);
    jest.useRealTimers();
    await run(() => lessons.saveSlide());
    await saveFiles();
    expect(await savedFiles()).toEqual(saved.download.expected);
    expect(app.hasUnsavedText()).toBe(false);
  },
  30_000,
);

it.each([
  ['Next Slide', () => clickLabel('Next Slide')],
  ['a slide in the lesson tree', () => clickTree('End')],
])(
  'keeps both changed fields of a quote right before %s',
  async (_name, leave) => {
    await openSlideWith(quote);
    await waitUntil(() => find('[aria-label="Author Name"]'));
    await typeIn('Quote 1, content', ' shore');
    await typeIn('Author Name', ' Jones');
    await leave();
    await waitUntil(openSlide(0, 2));
    await saveFiles();
    const text = await fsInstance.fs.promises.readFile(
      `${root}/${formsPath}`,
      'utf8',
    );
    expect(text).toContain('author="Alex Jones"');
    expect(text).toContain('Lake shore');
  },
  30_000,
);

/** Another dialog is open while the app looks for a saved sign-in. */
const saveDialogOpened = () =>
  waitUntil(() =>
    expect(
      document.querySelector('[role="dialog"] input[type="checkbox"]'),
    ).not.toBeNull(),
  );

/** Chooses Save in the open dialog without a commit or a push. */
async function chooseSave() {
  await saveDialogOpened();
  const dialog = document.querySelector('[role="dialog"]');
  const choices = dialog?.querySelectorAll<HTMLInputElement>(
    'input[type="checkbox"]',
  );
  const save = Array.from(dialog?.querySelectorAll('button') ?? []).find(
    ({ textContent }) => textContent === 'Save',
  );
  if (!choices?.length || !save) {
    throw new Error('The save dialog is not open.');
  }
  // The dialog keeps the choices of the last save.
  await run(() =>
    choices.forEach((choice) => {
      if (choice.checked) fireEvent.click(choice);
    }),
  );
  await run(() => fireEvent.click(save));
  await waitUntil(() => {
    expect(document.body.textContent).toContain('Files Saved Locally');
    expect(store.getState().commonApp.modal.type).toBe('');
  });
}

const unsavedField = 'The field "Author Name" has a change that is not saved.';
const leaveFieldModalId = 'leaveFieldModalId';

describe.each([
  ['Project Files', 'CodeEditor'],
  ['Source Control', 'GitEditor'],
  ['Recent projects', 'RepoSelector'],
] as const)('Save in the question on the way to %s', (label, view) => {
  it('stays on the slide while a field has text its block refuses', async () => {
    await openSlideWith([quote, block('download', downloads)].join('\n\n'));
    await waitUntil(() => find('[name="files[1].name"]'));
    await renameDownload();
    await typeIn('Author Name', 'Second line', true);
    await edits.download.remove();
    await clickLabel(label);
    await chooseSave();

    expect(document.body.textContent).toContain(unsavedField);
    expect(editor().viewMode).toBe(app.ViewModeEnum.Designer);
    expect(find('[aria-label="Author Name"]').textContent).toContain(
      'Second line',
    );
    expect(await savedFiles()).toEqual(['Workbook']);

    // The course is saved now, so only the text of the field can be lost.
    await clickLabel(label);
    expect(editor().viewMode).toBe(app.ViewModeEnum.Designer);
    await answerFieldQuestion('Stay');
    expect(find('[aria-label="Author Name"]').textContent).toContain(
      'Second line',
    );
  }, 30_000);

  it('goes there when the slide holds every change', async () => {
    await openSlideWith([quote, block('download', downloads)].join('\n\n'));
    await waitUntil(() => find('[name="files[1].name"]'));
    await renameDownload();
    await typeIn('Author Name', ' Jones');
    await edits.download.remove();
    await clickLabel(label);
    await chooseSave();

    expect(document.body.textContent).not.toContain(unsavedField);
    expect(editor().viewMode).toBe(app.ViewModeEnum[view]);
    expect(await savedFiles()).toEqual(['Workbook']);
  }, 30_000);
});

/** Tells whether the window closes without a question. */
const canClose = () =>
  window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

describe('a field with text its block refuses', () => {
  const author = () => find('[aria-label="Author Name"]').textContent;
  const modal = () => store.getState().commonApp.modal;
  const isAsked = (title = 'Changes Not Saved') => {
    expect(modal().meta?.title).toBe(title);
    expect(getByRole(document.body, 'dialog').textContent).toContain(
      unsavedField,
    );
  };
  const choose = (name: string) =>
    run(() =>
      fireEvent.click(
        getByRole(getByRole(document.body, 'dialog'), 'button', { name }),
      ),
    );
  const discard = () => choose('Discard this text');
  const refuse = () => typeIn('Author Name', 'Second line', true);
  const removeSecondLine = () =>
    run(() =>
      lexicalOf('[aria-label="Author Name"]').update(
        () => app.$getRoot().getLastChild()?.remove(),
        { discrete: true },
      ),
    );
  const saveAtOnce = async () => {
    await clickLabel('Save Files');
    await chooseSave();
  };
  const message = () => document.body.textContent ?? '';
  const slideFile = () =>
    fsInstance.fs.promises.readFile(`${root}/${formsPath}`, 'utf8');

  /** Leaves a refused text in the field, next to a change that can be saved. */
  async function open(anotherCourse = false) {
    await openSlideWith(
      [quote, block('download', downloads)].join('\n\n'),
      anotherCourse,
    );
    await waitUntil(() => find('[name="files[1].name"]'));
    await renameDownload();
    await refuse();
    await edits.download.remove();
  }

  const renameCourse = async () => {
    await clickLabel('course options');
    await run(() => fireEvent.click(getByText(document.body, 'Rename Course')));
    const input = getByTestId(document.body, 'renamer').querySelector('input');
    if (!input) throw new Error('The course name cannot be typed.');
    await run(() => fireEvent.change(input, { target: { value: 'gamma' } }));
    await run(() => fireEvent.keyDown(input, { key: 'Enter' }));
  };

  it('is named by a save that leaves the author on the slide', async () => {
    await open();
    await saveAtOnce();

    expect(message().split(unsavedField)).toHaveLength(2);
    expect(modal().type).toBe('');
    expect(author()).toContain('Second line');
    expect(await savedFiles()).toEqual(['Workbook']);
    expect(await slideFile()).not.toContain('Second line');
  }, 30_000);

  describe.each<[string, () => Promise<void>]>([
    ['Project Files', () => clickLabel('Project Files')],
    ['Source Control', () => clickLabel('Source Control')],
    ['Recent projects', () => clickLabel('Recent projects')],
    ['another course', chooseAnotherCourse],
    ['Create Course', () => newCourse()],
    ['Next Slide', () => clickLabel('Next Slide')],
    ['Previous Slide', () => clickLabel('Previous Slide')],
    ['a slide in the lesson tree', () => clickTree('End')],
    [
      'another lesson',
      async () => {
        // A second click would close the lesson again.
        if (
          !find('[aria-label="directory tree"]').textContent?.includes('Other')
        ) {
          await clickTree('second');
        }
        await clickTree('Other');
      },
    ],
    ['Add Slide', () => clickLabel('Add Slide')],
    ['a new lesson', () => clickLabel('create new lesson')],
    ['a new name for the course', renameCourse],
    ['deleting another lesson', () => run(() => lessons.deleteLesson(1))],
    ['Preview', () => clickLabel('Preview')],
    ['Edit Markdown', () => clickLabel('Edit Markdown')],
  ])('before %s', (name, leave) => {
    // These ways close the course or its view, so the author can also leave
    // without the text. The others keep the view open.
    const [title, stay] = [
      'Project Files',
      'Source Control',
      'Recent projects',
      'another course',
      'Create Course',
    ].includes(name)
      ? ['Leave Without Saving?', 'Stay']
      : ['Changes Not Saved', 'Ok'];
    const asks = async () => {
      await leave();
      isAsked(title);
      expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      await choose(stay);
      expect(modal().type).toBe('');
      expect(editor()).toMatchObject({
        viewMode: app.ViewModeEnum.Designer,
        currentAuIndex: 0,
        currentSlideIndex: 1,
        courseSource: { basePath: 'alpha' },
      });
      expect(editor().courseData.blocks[0].aus).toHaveLength(2);
      expect(author()).toContain('Second line');
      expect(find('.mdxeditor-rich-text-editor')).toHaveProperty(
        'style.display',
        'block',
      );
      expect(container.querySelector('.cm-content')).toBeNull();
    };
    const asksEachTime = async () => {
      await asks();
      await asks();
    };

    it('brings a question each time after a save', async () => {
      await open(true);
      await saveAtOnce();
      await asksEachTime();
    }, 30_000);

    it('brings a question each time when nothing else was changed', async () => {
      await openSlideWith(quote, true);
      await waitUntil(() => find('[aria-label="Author Name"]'));
      await run(() => fireEvent.keyDown(find('[aria-label="Author Name"]')));
      await refuse();
      expect(find('[aria-label="Save Files"]')).toHaveProperty(
        'disabled',
        true,
      );
      await asksEachTime();
    }, 30_000);
  });

  it('is left without a question once the text is corrected and saved', async () => {
    await open();
    await saveAtOnce();
    await removeSecondLine();
    // The editor counts a change as an edit after a real key.
    await run(() => fireEvent.keyDown(find('[aria-label="Author Name"]')));
    await typeIn('Author Name', ' Jones');
    await run(() => fireEvent.blur(find('[aria-label="Author Name"]')));
    await waitUntil(() =>
      expect(find('[aria-label="Save Files"]')).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await saveAtOnce();
    expect(await slideFile()).toContain('author="Alex Jones"');
    await clickLabel('Project Files');
    expect(modal().type).toBe('');
    expect(editor().viewMode).toBe(app.ViewModeEnum.CodeEditor);
  }, 30_000);

  it('is left without a question once the author discarded the text', async () => {
    await open();
    await saveAtOnce();
    await clickLabel('Next Slide');
    await discard();
    await waitUntil(() => expect(author()).toBe('Alex'));
    await clickLabel('Project Files');
    expect(modal().type).toBe('');
    expect(editor().viewMode).toBe(app.ViewModeEnum.CodeEditor);
  }, 30_000);

  it.each(['Next Slide', 'Preview', 'Edit Markdown'])(
    'goes alone when the author discards it before %s and a save',
    async (way) => {
      await open();
      await clickLabel(way);
      isAsked();
      await discard();
      await waitUntil(() => {
        expect(author()).toBe('Alex');
        expect(find('[name="files[0].name"]')).toHaveProperty(
          'value',
          'Workbook',
        );
      });
      edits.download.removed();
      await clickLabel('Next Slide');
      await waitUntil(openSlide(0, 2));
      await saveFiles();
      expect(await savedFiles()).toEqual(['Workbook']);
      expect(await slideFile()).toContain('author="Alex"');
    },
    30_000,
  );

  it('brings one message at the save and one question on leaving', async () => {
    await open();
    await saveAtOnce();
    expect(message().split(unsavedField)).toHaveLength(2);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // The files are saved, but the window would still take the text with it.
    expect(app.hasUnsavedText()).toBe(true);
    expect(canClose()).toBe(false);

    await clickLabel('Project Files');
    isAsked('Leave Without Saving?');
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    await choose('Leave without saving');
    expect(modal().type).toBe('');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(editor().viewMode).toBe(app.ViewModeEnum.CodeEditor);
  }, 30_000);

  it('is named together with a refused passing score', async () => {
    await openSlideWith([quote, block('quiz', quiz)].join('\n\n'));
    await waitUntil(() => find('[name="passingScore"]'));
    await run(() =>
      fireEvent.change(find('[name="title"]'), { target: { value: 'Tides' } }),
    );
    await waitUntil(() =>
      expect(find('[aria-label="Save Files"]')).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await run(() =>
      fireEvent.change(find('[name="passingScore"]'), {
        target: { value: '150' },
      }),
    );
    await refuse();
    await saveAtOnce();
    const both = message().match(
      /The fields "(.+?)" and "(.+?)" have changes that are not saved\./,
    );
    expect(both?.slice(1).sort()).toEqual(['Author Name', 'Passing %']);
    expect((await savedBlock('quiz')).passingScore).toBe(80);
  }, 30_000);

  it('is named once when two fields have the same name', async () => {
    await openSlideWith([quote, quote].join('\n\n'));
    const fields = () =>
      Array.from(container.querySelectorAll('[aria-label="Author Name"]'));
    await waitUntil(() => expect(fields()).toHaveLength(2));
    const addLine = (field: Element) =>
      run(() =>
        app.getNearestEditorFromDOMNode(field)?.update(
          () => {
            const line = app.$createParagraphNode();
            app.$getRoot().append(line.append(app.$createTextNode('More')));
          },
          { discrete: true },
        ),
      );
    for (const field of fields()) await addLine(field);
    await clickLabel('Next Slide');
    isAsked();
  }, 30_000);

  it('lets the author delete another lesson once the text is discarded', async () => {
    await open();
    await run(() => lessons.deleteLesson(1));
    await discard();
    await waitUntil(() => expect(author()).toBe('Alex'));
    await run(() => lessons.deleteLesson(1));
    expect(modal().type).toBe('');
    expect(editor().courseData.blocks[0].aus).toHaveLength(1);
  }, 30_000);

  it('is offered to be discarded with a word about the Undo steps', async () => {
    await open();
    await clickLabel('Next Slide');
    isAsked();
    expect(getByRole(document.body, 'dialog').textContent).toContain(
      'Discarding it also clears the Undo steps of this slide.',
    );
  }, 30_000);

  it('goes with its slide when the author deletes the slide', async () => {
    await open();
    await run(() => lessons.deleteSlide(0, 1));
    expect(modal().type).toBe('');
    expect(
      editor().courseData.blocks[0].aus[0].slides.map(
        ({ slideTitle }) => slideTitle,
      ),
    ).toEqual(['Start', 'End']);
  }, 30_000);
});

describe('a save after the author undid an edit', () => {
  const endPath = 'alpha/intro/end.md';
  const original = 'Forms text';
  const staged = 'An older staged text';
  const gitFiles = () => ({
    fs: fsInstance.fs,
    dir: root,
    gitdir: getGitDirectory(root),
  });
  const onDisk = (path: string) =>
    fsInstance.fs.promises.readFile(`${root}/${path}`, 'utf8');
  const write = (path: string, text: string) =>
    fsInstance.fs.promises.writeFile(`${root}/${path}`, text);
  const head = () =>
    isomorphicGit.resolveRef({ ...gitFiles(), ref: 'HEAD' }).catch(() => null);
  async function committed(path: string) {
    const oid = await head();
    if (!oid) throw new Error('The project has no commit.');
    const { blob } = await isomorphicGit.readBlob({
      ...gitFiles(),
      oid,
      filepath: path,
    });
    return new TextDecoder().decode(blob);
  }
  /** The text that the next commit would hold for a file. */
  async function stagedText(path: string) {
    const [text] = await isomorphicGit.walk({
      ...gitFiles(),
      trees: [isomorphicGit.STAGE()],
      map: async (name, [entry]) => {
        if (name !== path) return undefined;
        const { blob } = await isomorphicGit.readBlob({
          ...gitFiles(),
          oid: String(await entry?.oid()),
        });
        return new TextDecoder().decode(blob);
      },
    });
    return text;
  }
  /** The HEAD, WORKDIR and STAGE columns that Git gives for a file. */
  async function gitStatus(path: string) {
    const [[, ...columns]] = await isomorphicGit.statusMatrix({
      ...gitFiles(),
      filepaths: [path],
    });
    return columns;
  }

  /** Stages a text of a slide, and then puts another text in its file. */
  async function stageOlderText(path: string, text: string) {
    await write(path, staged);
    await isomorphicGit.add({ ...gitFiles(), filepath: path });
    await write(path, text);
  }

  /**
   * Commits every file of the course. The slide has another text there than
   * its file, and the change of the file is not staged.
   */
  async function commitOlderText(text = original) {
    await write(formsPath, staged);
    await isomorphicGit.add({ ...gitFiles(), filepath: '.' });
    await isomorphicGit.commit({
      ...gitFiles(),
      message: 'Start',
      author: { name: 'Author', email: 'author@example.com' },
    });
    await write(formsPath, text);
  }

  const slideText = () => find('[contenteditable=true]').textContent;
  const type = async (text: string) => {
    await run(() => fireEvent.keyDown(find('[contenteditable=true]')));
    await run(() =>
      lexicalOf('[contenteditable=true]').update(
        () => {
          const first = app.$getRoot().getFirstChild();
          if (!app.$isElementNode(first)) throw new Error('Missing paragraph');
          first.append(app.$createTextNode(text));
        },
        { discrete: true },
      ),
    );
    expect(slideText()).toContain(text);
  };
  const undo = () =>
    run(() =>
      fireEvent.keyDown(find('[contenteditable=true]'), {
        key: 'z',
        code: 'KeyZ',
        keyCode: 90,
        ctrlKey: true,
      }),
    );
  const typeAndUndo = async (text: string) => {
    await type(' and more');
    await undo();
    await waitUntil(() => expect(slideText()).toBe(text));
  };

  /** The error in the dialog, which can stand below a standing warning. */
  const saveError = (dialog: HTMLElement) =>
    dialog.querySelector('.MuiAlert-standardError')?.textContent;

  /** Saves from the toolbar, and gives the error that the dialog shows. */
  async function save(isCommitted = true) {
    await waitUntil(() =>
      expect(find('[aria-label="Save Files"]')).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await clickLabel('Save Files');
    await saveDialogOpened();
    const dialog = getByRole(document.body, 'dialog');
    const choose = async (name: string, isChosen: boolean) => {
      const box = dialog.querySelector(`[name="${name}"]`);
      if (!(box instanceof HTMLInputElement)) throw new Error(`No ${name}`);
      if (box.checked !== isChosen) await run(() => fireEvent.click(box));
    };
    await choose('shouldAutoCommit', isCommitted);
    // The dialog offers no push for a project without a remote.
    expect(dialog.querySelector('[name="shouldAutoPush"]')).toBeNull();
    await run(() =>
      fireEvent.click(getByRole(dialog, 'button', { name: 'Save' })),
    );
    await waitUntil(() =>
      expect(
        saveError(dialog) ?? document.body.textContent?.includes('Files Saved'),
      ).toBeTruthy(),
    );
    return saveError(dialog);
  }

  beforeEach(async () => {
    await openSlideWith(original);
    await waitUntil(() => expect(slideText()).toBe(original));
    await run(() =>
      git.handleGitSetConfig({
        authorName: 'Author',
        authorEmail: 'author@example.com',
        remoteRepoUrl: '',
      }),
    );
    await waitUntil(() =>
      expect(git.currentGitConfig.authorName).toBe('Author'),
    );
  });

  it('commits a slide of a new course that had an older staged text', async () => {
    await stageOlderText(formsPath, original);
    await typeAndUndo(original);
    expect(await save()).toBeUndefined();
    expect(await committed(formsPath)).toBe(original);
  }, 30_000);

  it('commits a slide whose change was never staged', async () => {
    await commitOlderText();
    await typeAndUndo(original);
    expect(await save()).toBeUndefined();
    expect(await committed(formsPath)).toBe(original);
  }, 30_000);

  it('commits it when the author typed the old text again', async () => {
    await stageOlderText(formsPath, original);
    await type('x');
    await run(() =>
      lexicalOf('[contenteditable=true]').update(
        () => {
          const first = app.$getRoot().getFirstChild();
          if (!app.$isElementNode(first)) throw new Error('Missing paragraph');
          first.clear().append(app.$createTextNode(original));
        },
        { discrete: true },
      ),
    );
    expect(slideText()).toBe(original);
    expect(await save()).toBeUndefined();
    expect(await committed(formsPath)).toBe(original);
  }, 30_000);

  it('commits an earlier edit that could not be staged', async () => {
    await commitOlderText();
    await type(' and more');
    const { promises } = fsInstance.fs;
    const writeFile = promises.writeFile.bind(promises);
    // A full store refuses the new Git object of the slide.
    const refusal = jest
      .spyOn(promises, 'writeFile')
      .mockImplementation(async (...args) => {
        if (String(args[0]).includes('/objects/')) throw Error('Write denied');
        return Reflect.apply(writeFile, promises, args);
      });
    expect(await save()).toContain('not staged in Git');
    refusal.mockRestore();
    await run(() =>
      fireEvent.click(getByRole(document.body, 'button', { name: 'Cancel' })),
    );

    await type(' words');
    await undo();
    await waitUntil(() => expect(slideText()).toBe(`${original} and more`));
    expect(await save()).toBeUndefined();
    expect(await committed(formsPath)).toBe(`${original} and more`);
  }, 30_000);

  it('makes no commit when Commit Changes is not ticked', async () => {
    await commitOlderText();
    const before = await head();
    await typeAndUndo(original);
    expect(await save(false)).toBeUndefined();
    expect(await head()).toBe(before);
    expect(await onDisk(formsPath)).toBe(original);
  }, 30_000);

  it('commits it after a save that made no commit', async () => {
    await commitOlderText();
    await typeAndUndo(original);
    expect(await save(false)).toBeUndefined();
    await typeAndUndo(original);
    expect(await save()).toBeUndefined();
    // The message of the first save can still be there.
    await waitUntil(() =>
      expect(document.body.textContent).toContain(
        'Files Saved & Committed Locally',
      ),
    );
    expect(await committed(formsPath)).toBe(original);
  }, 30_000);

  it('commits both of two slides of which one was undone', async () => {
    await stageOlderText(formsPath, original);
    await stageOlderText(endPath, 'End text');
    await typeAndUndo(original);
    await clickLabel('Next Slide');
    await waitUntil(() => expect(slideText()).toBe('End text'));
    await type(' and more');
    expect(await save()).toBeUndefined();
    expect(await committed(formsPath)).toBe(original);
    expect(await committed(endPath)).toBe('End text and more');
  }, 30_000);

  it('commits what is left of an edit that was undone in part', async () => {
    await stageOlderText(formsPath, original);
    await type(' and more');
    await clickLabel('Previous Slide');
    await clickLabel('Next Slide');
    await waitUntil(() => expect(slideText()).toBe(`${original} and more`));
    await type(' words');
    await undo();
    await waitUntil(() => expect(slideText()).toBe(`${original} and more`));
    expect(await save()).toBeUndefined();
    expect(await committed(formsPath)).toBe(`${original} and more`);
  }, 30_000);

  it('refuses the commit when another program changed the file since', async () => {
    await stageOlderText(formsPath, original);
    await typeAndUndo(original);
    await write(formsPath, 'Written by another program');
    expect(await save()).toContain(
      `The staged content of ${formsPath} differs`,
    );
    expect(await onDisk(formsPath)).toBe('Written by another program');
    expect(await gitStatus(formsPath)).toEqual([0, 2, 3]);
    expect(await head()).toBeNull();
  }, 30_000);

  it('refuses the commit for a slide that nobody edited', async () => {
    await stageOlderText(endPath, 'End text');
    await type(' and more');
    expect(await save()).toContain(`The staged content of ${endPath} differs`);
    expect(await gitStatus(endPath)).toEqual([0, 2, 3]);
    expect(await head()).toBeNull();
  }, 30_000);

  describe('when another program changes the file before it is staged', () => {
    const outside = 'Written by another program';
    const changed = `${formsPath} was changed outside the editor`;

    /** Makes the next writes of the matching files fail, or runs work first. */
    function onWrite(part: string, work: () => void | Promise<void>) {
      const { promises } = fsInstance.fs;
      const writeFile = promises.writeFile.bind(promises);
      return jest
        .spyOn(promises, 'writeFile')
        .mockImplementation(async (...args) => {
          if (String(args[0]).includes(part)) await work();
          return Reflect.apply(writeFile, promises, args);
        });
    }
    const deny = () => {
      throw new Error('Write denied');
    };

    /** Chooses Save in the dialog that shows the error of the last attempt. */
    async function saveAgain() {
      const dialog = getByRole(document.body, 'dialog');
      // The dialog clears the error of the last attempt when a save starts.
      await run(() =>
        fireEvent.click(getByRole(dialog, 'button', { name: 'Save' })),
      );
      await waitUntil(() =>
        expect(
          saveError(dialog) ??
            document.body.textContent?.includes('Files Saved'),
        ).toBeTruthy(),
      );
      return saveError(dialog);
    }

    // The new Git object of the slide, or the course file, cannot be written.
    describe.each([
      ['staging', '/objects/', 'not staged in Git'],
      ['writing the course file', 'RC5.yaml', 'Write denied'],
    ])('after %s failed', (_name, part, failure) => {
      const failOnce = async () => {
        const refusal = onWrite(part, deny);
        expect(await save()).toContain(failure);
        refusal.mockRestore();
      };

      it('refuses the commit and keeps the older staged text', async () => {
        await stageOlderText(formsPath, original);
        const before = await gitStatus(formsPath);
        await typeAndUndo(original);
        await failOnce();
        await write(formsPath, outside);
        expect(await saveAgain()).toContain(changed);
        expect(await head()).toBeNull();
        expect(await gitStatus(formsPath)).toEqual(before);
        expect(await onDisk(formsPath)).toBe(outside);
        expect(await stagedText(formsPath)).toBe(staged);
      }, 30_000);

      it('refuses the commit when nothing was staged before', async () => {
        await commitOlderText();
        const before = await head();
        await typeAndUndo(original);
        await failOnce();
        await write(formsPath, outside);
        expect(await saveAgain()).toContain(changed);
        expect(await head()).toBe(before);
        expect(await stagedText(formsPath)).toBe(staged);
      }, 30_000);

      it('refuses the commit when the file is gone', async () => {
        await commitOlderText();
        const before = await head();
        await typeAndUndo(original);
        await failOnce();
        await fsInstance.fs.promises.unlink(`${root}/${formsPath}`);
        expect(await saveAgain()).toContain(changed);
        expect(await head()).toBe(before);
        expect(await stagedText(formsPath)).toBe(staged);
      }, 30_000);

      it('commits the slide when nothing changed its file', async () => {
        await commitOlderText();
        await typeAndUndo(original);
        await failOnce();
        expect(await saveAgain()).toBeUndefined();
        expect(await committed(formsPath)).toBe(original);
      }, 30_000);
    });

    it('refuses the commit of the save that checked the file', async () => {
      await commitOlderText();
      const before = await head();
      await typeAndUndo(original);
      onWrite('RC5.yaml', () => write(formsPath, outside));
      expect(await save()).toContain(changed);
      expect(await head()).toBe(before);
      expect(await stagedText(formsPath)).toBe(staged);
    }, 30_000);

    it('commits the text of the editor once the author changed the slide', async () => {
      await commitOlderText();
      await typeAndUndo(original);
      const refusal = onWrite('/objects/', deny);
      expect(await save()).toContain('not staged in Git');
      refusal.mockRestore();
      await write(formsPath, outside);
      expect(await saveAgain()).toContain(changed);
      await run(() =>
        fireEvent.click(getByRole(document.body, 'button', { name: 'Cancel' })),
      );
      await type(' and more');
      expect(await save()).toBeUndefined();
      expect(await committed(formsPath)).toBe(`${original} and more`);
    }, 30_000);

    it('asks before the window closes until a save has reached the files', async () => {
      expect(canClose()).toBe(true);
      await type(' and more');
      const refusal = onWrite('RC5.yaml', deny);
      expect(await save()).toContain('Write denied');
      refusal.mockRestore();
      expect(canClose()).toBe(false);
      expect(await saveAgain()).toBeUndefined();
      expect(canClose()).toBe(true);
      expect(await committed(formsPath)).toBe(`${original} and more`);
    }, 30_000);

    it('commits the other slide of the refused save with the next one', async () => {
      await commitOlderText();
      await typeAndUndo(original);
      await clickLabel('Next Slide');
      await waitUntil(() => expect(slideText()).toBe('End text'));
      await type(' and more');
      const change = onWrite('RC5.yaml', () => write(formsPath, outside));
      expect(await save()).toContain(changed);
      change.mockRestore();
      await run(() =>
        fireEvent.click(getByRole(document.body, 'button', { name: 'Cancel' })),
      );
      // The files are saved, so the author can still discard or leave.
      expect(store.getState().courseBuilder.unstagedSavedFiles).toEqual([]);

      await clickLabel('Previous Slide');
      await waitUntil(() => expect(slideText()).toBe(original));
      await type(' and more');
      expect(await save()).toBeUndefined();
      expect(await committed(formsPath)).toBe(`${original} and more`);
      expect(await committed(endPath)).toBe('End text and more');
    }, 30_000);

    /** What Changes lists, which is also what its Commit would commit. */
    const readReviewed = async () => (await git.readChanges()).reviewed;

    describe.each([
      ['an older staged text', true, [0, 2, 3]],
      ['a change that was never staged', false, [1, 2, 1]],
    ])('beside another undone slide with %s', (_name, isStaged, columns) => {
      /** What Source Control lists for the two slides. */
      const listed = () =>
        git.modifiedFiles
          .map(({ name }) => name)
          .filter((name) => [formsPath, endPath].includes(name))
          .sort();
      const closeDialog = () =>
        run(() =>
          fireEvent.click(
            getByRole(document.body, 'button', { name: 'Cancel' }),
          ),
        );
      /** Ticks the other slide in Source Control and commits there. */
      const commitOtherSlide = async () => {
        await run(() => git.handleStageFile(endPath));
        await run(() =>
          git.handleCommit({
            authorName: 'Author',
            authorEmail: 'author@example.com',
            commitMessage: 'The other slide',
          }),
        );
      };

      beforeEach(async () => {
        await write(endPath, staged);
        if (isStaged) {
          await stageOlderText(formsPath, original);
          await isomorphicGit.add({ ...gitFiles(), filepath: endPath });
        } else await commitOlderText();
        await write(endPath, 'End text');
        await typeAndUndo(original);
        await clickLabel('Next Slide');
        await waitUntil(() => expect(slideText()).toBe('End text'));
        await typeAndUndo('End text');
        const change = onWrite('RC5.yaml', () => write(formsPath, outside));
        expect(await save()).toContain(changed);
        change.mockRestore();
        await closeDialog();
      }, 30_000);

      it('lists both slides in Source Control after the refusal', () => {
        expect(listed()).toEqual([endPath, formsPath]);
      });

      it('lists both slides in Changes after the refusal, and commits them there', async () => {
        const commitReviewed = async () => {
          const reviewed = await readReviewed();
          expect([...reviewed.files.keys()]).toEqual(
            expect.arrayContaining([endPath, formsPath]),
          );
          const request = {
            authorName: 'Author',
            authorEmail: 'author@example.com',
            commitMessage: 'Both slides',
          };
          await run(() => git.handleCommit(request, reviewed));
        };

        if (isStaged) {
          // The author may have staged a part on purpose, so Changes asks first.
          await expect(commitReviewed()).rejects.toThrow(
            `The staged content of ${endPath}, ${formsPath} differs`,
          );
          for (const path of [endPath, formsPath])
            await run(() => git.handleStageFile(path));
        }
        await commitReviewed();
        expect(await committed(formsPath)).toBe(outside);
        expect(await committed(endPath)).toBe('End text');
        expect(listed()).toEqual([]);
        expect((await readReviewed()).files.size).toBe(0);
      }, 30_000);

      it('lists the slide that the next save leaves out, until it is committed', async () => {
        await clickLabel('Previous Slide');
        await waitUntil(() => expect(slideText()).toBe(original));
        await type(' and more');
        const refusal = await save();
        if (isStaged) {
          expect(refusal).toContain(`The staged content of ${endPath} differs`);
          await closeDialog();
        } else expect(refusal).toBeUndefined();
        expect(listed()).toContain(endPath);
        expect((await readReviewed()).files.has(endPath)).toBe(true);
        expect(await gitStatus(endPath)).toEqual(columns);

        await commitOtherSlide();
        expect(await committed(formsPath)).toBe(`${original} and more`);
        expect(await committed(endPath)).toBe('End text');
        expect(listed()).toEqual([]);
      }, 30_000);
    });

    it('lists the other slide of the refused save after the course is opened again', async () => {
      await commitOlderText();
      await typeAndUndo(original);
      await clickLabel('Next Slide');
      await waitUntil(() => expect(slideText()).toBe('End text'));
      await type(' and more');
      const change = onWrite('RC5.yaml', () => write(formsPath, outside));
      expect(await save()).toContain(changed);
      change.mockRestore();
      await run(() =>
        fireEvent.click(getByRole(document.body, 'button', { name: 'Cancel' })),
      );
      await run(() => git.handleLoadCourse('alpha'));
      // The opened course no longer knows which files the save left out.
      expect(store.getState().courseBuilder.filesLeftToStage).toBeUndefined();
      const listed = () => git.modifiedFiles.map(({ name }) => name);
      expect(listed()).toEqual(expect.arrayContaining([endPath, formsPath]));
      expect([...(await readReviewed()).files.keys()]).toEqual(
        expect.arrayContaining([endPath, formsPath]),
      );

      await clickTree('Start');
      await waitUntil(() => expect(slideText()).toBe('Start text'));
      await type(' again');
      expect(await save()).toBeUndefined();
      expect(listed()).toEqual(expect.arrayContaining([endPath, formsPath]));
      expect(await committed(endPath)).toBe('End text');
    }, 30_000);
  });

  describe.each([100, 250])('with a value typed back after %i ms', (delay) => {
    const slide = block('quiz', quiz);

    /** Opens a quiz that is changed since the last commit, but not edited. */
    async function openQuiz() {
      await run(() =>
        store.dispatch(app.saveSlideContent({ position: 0, content: slide })),
      );
      await saveFiles();
      await waitUntil(() => find('[name="passingScore"]'));
      await commitOlderText(slide);
    }
    async function typeAndTypeBack(name: string, text: string) {
      const input = find(`[name="${name}"]`);
      const fieldType =
        name === 'title' ? HTMLTextAreaElement : HTMLInputElement;
      if (!(input instanceof fieldType)) throw new Error(`No ${name}`);
      const { value } = input;
      startFakeClock();
      await run(() => fireEvent.keyDown(input));
      await run(() => fireEvent.change(input, { target: { value: text } }));
      await wait(delay);
      await run(() => fireEvent.change(input, { target: { value } }));
      await wait(2000);
      jest.useRealTimers();
      expect(input.value).toBe(value);
    }

    it.each([
      ['passingScore', '800'],
      ['title', 'Checksx'],
    ])(
      'commits the slide of %s with the next slide',
      async (name, text) => {
        await openQuiz();
        await typeAndTypeBack(name, text);
        expect(lessons.getUnsavedFieldMessage()).toBeUndefined();
        await clickLabel('Next Slide');
        expect(store.getState().commonApp.modal.type).toBe('');
        await waitUntil(() => expect(slideText()).toBe('End text'));
        await type(' and more');
        expect(await save()).toBeUndefined();
        expect(await committed(endPath)).toBe('End text and more');
        expect(await committed(formsPath)).toBe(slide);
      },
      30_000,
    );
  });
});

/** Answers the question about a field that the slide does not hold. */
async function answerFieldQuestion(answer: 'Stay' | 'Leave without saving') {
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain(unsavedField);
  const button = Array.from(dialog?.querySelectorAll('button') ?? []).find(
    ({ textContent }) => textContent === answer,
  );
  if (!button) throw new Error(`The question does not offer ${answer}.`);
  await run(() => fireEvent.click(button));
  expect(store.getState().commonApp.modal.type).not.toBe(leaveFieldModalId);
}

/** Chooses the other course in the list of courses. */
async function chooseAnotherCourse() {
  await run(() => fireEvent.click(find('#courses')));
  const option = getByRole(document.body, 'option', {
    name: 'beta',
    description: 'beta',
  });
  await run(() => fireEvent.click(option));
}

describe.each([
  [
    'Project Files',
    () => clickLabel('Project Files'),
    () => expect(editor().viewMode).toBe(app.ViewModeEnum.CodeEditor),
  ],
  [
    'Source Control',
    () => clickLabel('Source Control'),
    () => expect(editor().viewMode).toBe(app.ViewModeEnum.GitEditor),
  ],
  [
    'Recent projects',
    () => clickLabel('Recent projects'),
    () => expect(editor().viewMode).toBe(app.ViewModeEnum.RepoSelector),
  ],
  [
    'another course',
    chooseAnotherCourse,
    () => expect(editor().courseSource?.basePath).toBe('beta'),
  ],
  [
    'a new course',
    () => newCourse(),
    () =>
      expect(store.getState().commonApp.modal.type).toBe('createCourseModalId'),
  ],
] as const)('opening %s from a saved slide', (_name, leave, hasLeft) => {
  it('asks when a field has text its block refuses', async () => {
    await openSlideWith(quote, true);
    await waitUntil(() => find('[aria-label="Author Name"]'));
    await typeIn('Author Name', 'Second line', true);
    expect(find('[aria-label="Save Files"]')).toHaveProperty('disabled', true);

    await leave();
    await answerFieldQuestion('Stay');
    expect(editor().viewMode).toBe(app.ViewModeEnum.Designer);
    expect(editor().courseSource?.basePath).toBe('alpha');
    expect(find('[aria-label="Author Name"]').textContent).toContain(
      'Second line',
    );

    await leave();
    await answerFieldQuestion('Leave without saving');
    await waitUntil(hasLeft);
  }, 30_000);

  it('does not ask when no field was changed', async () => {
    await openSlideWith(quote, true);
    await waitUntil(() => find('[aria-label="Author Name"]'));
    await leave();
    await waitUntil(hasLeft);
    expect(document.body.textContent).not.toContain(unsavedField);
  }, 30_000);
});

/** Tells the page that another page took the browser storage. */
const loseStorage = async () => {
  await run(() =>
    jest
      .mocked(fsInstance.onStoreLost)
      .mock.calls.forEach(([tellLoss]) => tellLoss('browser-store')),
  );
  expect(git.storageEnd).toBe('lost');
};

describe.each([
  ['a saved course', async () => undefined],
  ['a course with changes', renameDownload],
])('Recent projects after the storage of %s was lost', (_name, prepare) => {
  const openLost = async (change?: () => Promise<void>) => {
    await openSlideWith([quote, block('download', downloads)].join('\n\n'));
    await waitUntil(() => find('[name="files[1].name"]'));
    await prepare();
    await change?.();
    await loseStorage();
  };

  it('asks about a field whose text its block refuses', async () => {
    await openLost(() => typeIn('Author Name', 'Second line', true));

    await clickLabel('Recent projects');
    expect(store.getState().commonApp.modal.type).toBe(leaveFieldModalId);
    await answerFieldQuestion('Stay');
    expect(editor().viewMode).toBe(app.ViewModeEnum.Designer);
    expect(find('[aria-label="Author Name"]').textContent).toContain(
      'Second line',
    );
    expect(app.hasUnsavedText()).toBe(true);

    await clickLabel('Recent projects');
    await answerFieldQuestion('Leave without saving');
    expect(editor().viewMode).toBe(app.ViewModeEnum.RepoSelector);
  }, 30_000);

  it('opens Projects at once when no field holds refused text', async () => {
    await openLost();
    await clickLabel('Recent projects');
    expect(editor().viewMode).toBe(app.ViewModeEnum.RepoSelector);
    expect(store.getState().commonApp.modal.type).toBe('');
  }, 30_000);
});
