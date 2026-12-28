import { fireEvent } from '@testing-library/dom';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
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
  Pick<typeof CourseBuilder, 'changeViewMode' | 'navigateSlide'> &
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
  export { default as courseBuilder, changeViewMode, navigateSlide } from '../state/store/courseBuilderReducer';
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
        h(app.CurrentLessonAssetsContextProvider, null, h(app.RC5VisualEditor)),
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
  await click('[data-testid="array-expand"]');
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

// The quiz saves an edit 500 ms after it was made, the downloads after 1,000 ms.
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

/** Chooses Save in the open dialog without a commit or a push. */
async function chooseSave() {
  // Another dialog is open while the app looks for a saved sign-in.
  await waitUntil(() =>
    expect(
      document.querySelector('[role="dialog"] input[type="checkbox"]'),
    ).not.toBeNull(),
  );
  const dialog = document.querySelector('[role="dialog"]');
  const choices = dialog?.querySelectorAll('input[type="checkbox"]');
  const save = Array.from(dialog?.querySelectorAll('button') ?? []).find(
    ({ textContent }) => textContent === 'Save',
  );
  if (!choices?.length || !save) {
    throw new Error('The save dialog is not open.');
  }
  await run(() => choices.forEach((choice) => fireEvent.click(choice)));
  // The form of the dialog passes its choices on after 100 ms.
  await app.act(
    () => new Promise<void>((resolve) => realTimeout(resolve, 200)),
  );
  await run(() => fireEvent.click(save));
  await waitUntil(() => {
    expect(document.body.textContent).toContain('Files Saved Locally');
    expect(store.getState().commonApp.modal.type).toBe('');
  });
}

const unsavedField = 'A field on the slide has a change that is not saved.';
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
  await run(() => fireEvent.mouseDown(find('#courses')));
  const option = Array.from(document.querySelectorAll('[role="option"]')).find(
    (item) => item.textContent === 'beta',
  );
  if (!option) throw new Error('The other course is missing.');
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
    () => clickLabel('create new course'),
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
