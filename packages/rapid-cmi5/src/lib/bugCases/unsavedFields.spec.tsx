import { fireEvent, screen, within } from '@testing-library/dom';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import {
  addBrowserGaps,
  clickMoreTool,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { unsavedFieldBlocksMessage } from '../services/course/messages';
import type * as Ui from '@rapid-cmi5/ui';
import type * as Mui from '@mui/material';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as ReactRedux from 'react-redux';
import type * as Toolpad from '@toolpad/core';
import type * as Toolkit from '@reduxjs/toolkit';
import type * as CourseBuilder from '../state/store/courseBuilderReducer';
import type * as RepoManager from '../state/store/repoManagerReducer';
import type * as UnsavedText from '../services/storage/unsavedText';
import type * as Repository from '../services/storage/repository';
import type * as Types from '../state/dialogs/CourseBuilderTypes';
import type * as Git from '../state/session/GitContext';
import type * as FsInstance from '../services/storage/gitFsInstance';
import type * as GitOps from '../services/git/gitOperations';
import type * as CourseOps from '../services/course/useCourseOperationsUtils';
import type * as Lessons from '../state/course/RC5Context';
import type * as LeaveStep from '../app/leaveStep';
import type * as Drawer from '../app/test/CourseControls';
import type * as Assets from '../state/course/LessonAssetsContext';

type Bundle = Pick<typeof React, 'act' | 'createElement' | 'useContext'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider' | 'useSelector'> &
  Pick<typeof Toolpad, 'NotificationsProvider'> &
  Pick<typeof Toolkit, 'configureStore'> &
  Pick<typeof Mui, 'createTheme' | 'ThemeProvider'> &
  Pick<
    typeof Lexical,
    | '$createParagraphNode'
    | '$createTextNode'
    | '$getRoot'
    | 'getNearestEditorFromDOMNode'
  > &
  Pick<
    typeof Ui,
    'ApiProviders' | 'commonAppReducer' | 'commonAppTransReducer'
  > &
  Pick<typeof CourseBuilder, 'changeViewMode' | 'updateDirtyDisplay'> &
  Pick<typeof RepoManager, 'selectCourse' | 'setCurrentRepo'> &
  Pick<typeof Repository, 'fsType'> &
  Pick<typeof UnsavedText, 'downloadTexts' | 'hasUnsavedText'> &
  Pick<typeof Types, 'ViewModeEnum'> &
  Pick<typeof Git, 'GitContext' | 'GitContextProvider'> &
  Pick<typeof FsInstance, 'createNewFsInstance'> &
  Pick<typeof GitOps, 'GitOperations'> &
  Pick<typeof CourseOps, 'createNewCourseInFs'> &
  Pick<typeof Lessons, 'RC5Context' | 'RC5ContextProvider'> &
  Pick<typeof LeaveStep, 'useLeaveStep'> &
  Pick<typeof Drawer, 'CourseControls'> &
  Pick<typeof Assets, 'CurrentLessonAssetsContextProvider'> & {
    courseBuilder: typeof CourseBuilder.default;
    repoManager: typeof RepoManager.default;
    RC5VisualEditor: () => React.JSX.Element;
    RC5Modals: () => React.JSX.Element;
  };

const entry = `
  export { act, createElement, useContext } from 'react';
  export { createRoot } from 'react-dom/client';
  export { Provider, useSelector } from 'react-redux';
  export { NotificationsProvider } from '@toolpad/core';
  export { configureStore } from '@reduxjs/toolkit';
  export { createTheme, ThemeProvider } from '@mui/material';
  export { $createParagraphNode, $createTextNode, $getRoot, getNearestEditorFromDOMNode } from 'lexical';
  export { ApiProviders, commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
  export { default as courseBuilder, changeViewMode, updateDirtyDisplay } from '../state/store/courseBuilderReducer';
  export { default as repoManager, selectCourse, setCurrentRepo } from '../state/store/repoManagerReducer';
  export { fsType } from '../services/storage/repository';
  export { downloadTexts, hasUnsavedText } from '../services/storage/unsavedText';
  export { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
  export { GitContext, GitContextProvider } from '../state/session/GitContext';
  export { createNewFsInstance } from '../services/storage/gitFsInstance';
  export { GitOperations } from '../services/git/gitOperations';
  export { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
  export { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
  export { default as RC5VisualEditor } from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
  export { useLeaveStep } from '../app/leaveStep';
  export { CourseControls } from '../app/test/CourseControls';
  export { default as RC5Modals } from '../app/RC5Modals';
  export { CurrentLessonAssetsContextProvider } from '../state/course/LessonAssetsContext';
`;

let app: Bundle;
let removeBrowserGaps: () => void;

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  // A download frees its address 40 seconds later, in the middle of a later case.
  URL.revokeObjectURL ??= () => undefined;
  app = loadEditor<Bundle>(entry);
}, 60_000);

afterAll(() => removeBrowserGaps());

const repo = { repoName: 'training', fileSystemType: 'inBrowser' };
const root = '/inBrowser/training';

const block = (name: string, json: object) =>
  `:::${name}\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`\n:::`;
const quiz = block('quiz', {
  cmi5QuizId: 'quiz-1',
  title: 'Checks',
  passingScore: 80,
  moveOnCriteria: 'completed',
  questions: [],
});
const download = block('download', {
  files: [
    { name: 'Worksheet', path: 'worksheet.pdf', type: 'application/pdf' },
  ],
});
const tip = ':::tip{title="Note"}\nLake\n:::';
const quote = '::::quotes\n:::quoteContent{author="Alex"}\nLake\n:::\n::::';

let fsInstance: ReturnType<typeof FsInstance.createNewFsInstance>;
let store: ReturnType<typeof createStore>;
let container: HTMLElement;
let reactRoot: ReturnType<Bundle['createRoot']>;
let lessons: React.ContextType<typeof Lessons.RC5Context>;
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

function Probe() {
  git = app.useContext(app.GitContext);
  lessons = app.useContext(app.RC5Context);
  return null;
}

/** Shows Save Files as in a project without a remote of which Git is read. */
function Project({ children }: { children: React.ReactNode }) {
  const git = app.useContext(app.GitContext);
  const value = { ...git, isGitLoaded: true, isRepoConnectedToRemote: false };
  return app.createElement(app.GitContext.Provider, { value }, children);
}

/**
 * The slide view, which closes with its editor when another view opens, as in
 * the app. A discard makes a new editor.
 */
function SlideView() {
  const { editorRevision } = app.useContext(app.RC5Context);
  const viewMode = app.useSelector(
    (state: ReturnType<typeof store.getState>) => state.courseBuilder.viewMode,
  );
  if (viewMode !== app.ViewModeEnum.Designer) return null;
  return app.createElement(
    app.CurrentLessonAssetsContextProvider,
    null,
    app.createElement(app.CourseControls),
    app.createElement(app.RC5VisualEditor, { key: editorRevision }),
  );
}

/** The ways out of the slide view that the frame of the project has. */
function LeaveButtons() {
  const leave = app.useLeaveStep();
  const button = (label: string, view: Types.ViewModeEnum) =>
    app.createElement('button', {
      'aria-label': label,
      onClick: () => leave(view),
    });
  return [
    button('Visual Designer', app.ViewModeEnum.Designer),
    button('Project Files', app.ViewModeEnum.CodeEditor),
    button('Source Control', app.ViewModeEnum.GitEditor),
    button('Recent projects', app.ViewModeEnum.RepoSelector),
  ];
}

const run = async (work: () => unknown) => {
  await app.act(async () => {
    await work();
  });
};
const wait = (milliseconds: number) =>
  run(() => new Promise<void>((resolve) => realTimeout(resolve, milliseconds)));

/** Waits in real time, at most ten seconds, until the check passes. */
async function waitUntil<Result>(check: () => Result): Promise<Result> {
  for (let attempt = 0; ; attempt++) {
    try {
      return check();
    } catch (error) {
      if (attempt >= 1000) throw error;
    }
    await wait(10);
  }
}

const find = (selector: string) => {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Nothing matches ${selector}`);
  return element;
};
const clickLabel = async (label: string) => {
  if (label === 'Edit Markdown') return clickMoreTool(label, run);
  return run(() => fireEvent.click(find(`[aria-label="${label}"]`)));
};
const newCourse = async () => {
  await run(() => fireEvent.click(find('[aria-label^="Course menu,"]')));
  await run(() =>
    fireEvent.click(screen.getByRole('menuitem', { name: 'New course' })),
  );
};

const clickButton = (name: string) =>
  run(() =>
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name }),
    ),
  );
const readFile = async (path: string) =>
  String(await fsInstance.fs.promises.readFile(`${root}/${path}`, 'utf8'));
const openCourse = () =>
  store.getState().courseBuilder.courseSource?.basePath ?? null;
const dialogText = () => screen.queryByRole('dialog')?.textContent ?? '';

/** Opens the second slide of the first of two courses. */
async function openSlide(content: string) {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  fsInstance = app.createNewFsInstance(false);
  fsInstance.fs = createFsFromVolume(new Volume());
  const r = { ...repo, fileSystemType: app.fsType.inBrowser };
  await new app.GitOperations(fsInstance).initGitRepo(r, 'work');
  for (const name of ['alpha', 'beta']) {
    await app.createNewCourseInFs({
      r,
      fsInstance,
      courseTitle: name,
      coursePath: name,
      courseAu: 'intro',
      courseDescription: name,
      courseId: `https://example.com/${name}/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69`,
      baseSlideTitle: 'Start',
      baseSlideContent: 'Start text',
    });
  }
  await fsInstance.createFile(r, 'alpha/intro/fields.md', content);
  const course: CourseData = YAML.parse(await readFile('alpha/RC5.yaml'));
  course.blocks[0].aus[0].slides.push({
    slideTitle: 'Fields',
    filepath: 'alpha/intro/fields.md',
  });
  await fsInstance.fs.promises.writeFile(
    `${root}/alpha/RC5.yaml`,
    YAML.stringify(course),
  );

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
  const children = h(
    app.GitContextProvider,
    null,
    h(
      app.RC5ContextProvider,
      null,
      h(Probe),
      h(Project, null, h(app.RC5Modals), h(LeaveButtons), h(SlideView)),
    ),
  );
  const page = h(
    app.ThemeProvider,
    { theme },
    h(
      app.NotificationsProvider,
      null,
      h(app.ApiProviders, { isElectron: false, children }),
    ),
  );
  await run(() => reactRoot.render(h(app.Provider, { store, children: page })));
  await waitUntil(() => {
    expect(openCourse()).toBe('alpha');
    find('[aria-label="Save Files"]');
    find('[aria-label="Next Slide"]');
  });
  await wait(100);
  await clickLabel('Next Slide');
}

/** Presses Enter at the end of a field that holds one paragraph. */
async function addParagraph(label: string, text = '') {
  const element = await waitUntil(() => find(`[aria-label="${label}"]`));
  const field = app.getNearestEditorFromDOMNode(element);
  if (!field) throw new Error(`Missing editor ${label}`);
  await run(() =>
    field.update(
      () => {
        const paragraph = app.$createParagraphNode();
        if (text) paragraph.append(app.$createTextNode(text));
        app.$getRoot().append(paragraph);
      },
      { discrete: true },
    ),
  );
}

/** Chooses the other course in the list, as the author does. */
async function chooseOtherCourse() {
  await run(() => fireEvent.click(find('[aria-label^="Course menu,"]')));
  await run(() =>
    fireEvent.click(screen.getByRole('menuitem', { name: 'Switch course' })),
  );
  await run(() =>
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'beta' })),
  );
  await wait(100);
}

/** Fills in the form for a new course and submits it. */
async function createGamma() {
  const fill = (name: string, value: string) =>
    run(() =>
      fireEvent.change(find(`[name="${name}"]`), { target: { value } }),
    );
  await waitUntil(() => find('[name="courseName"]'));
  await fill('courseName', 'gamma');
  await fill('courseDescription', 'gamma');
  await fill('courseId', 'https://example.com/gamma');
  await fill('firstAuName', 'intro');
  await wait(100);
  await clickButton('Create');
}

/** Reads the field changes in the file that the author can download. */
async function readExportedFields(): Promise<string | undefined> {
  const blobs: Blob[] = [];
  const { createObjectURL } = URL;
  URL.createObjectURL = (blob: Blob) => {
    blobs.push(blob);
    return 'blob:unsaved-text';
  };
  try {
    await run(() => app.downloadTexts());
  } finally {
    URL.createObjectURL = createObjectURL;
  }
  const data = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blobs[0]);
  });
  // One document is downloaded as it is, without the field changes.
  const zip = await JSZip.loadAsync(data).catch(() => undefined);
  return zip?.file('unfinished-fields.json')?.async('string');
}

/** Saves the course and leaves nothing marked by the save. */
const save = () =>
  run(async () => {
    expect(lessons.saveSlide(true)).toBe(true);
    await lessons.saveCourseFile();
  });

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(async () => {
  await run(() => reactRoot.unmount());
  container.remove();
  jest.restoreAllMocks();
});

describe.each([
  ['the title of a tip', tip, 'Admonition Title'],
  ['the author name of a quote', quote, 'Author Name'],
])('a paragraph that %s cannot hold', (_field, content, label) => {
  beforeEach(async () => {
    await openSlide(content);
    await addParagraph(label);
  }, 30_000);

  const isInField = () =>
    expect(find(`[aria-label="${label}"]`).children).toHaveLength(2);

  it('stays in its field when the author does not leave for another course', async () => {
    await chooseOtherCourse();
    expect(dialogText()).toContain('Save your changes?');
    await clickButton('Cancel');
    await wait(100);

    expect(openCourse()).toBe('alpha');
    isInField();
  }, 30_000);

  it('keeps the field when Escape dismisses the question', async () => {
    await chooseOtherCourse();
    const dialog = screen.getByRole('dialog');
    await run(() => fireEvent.keyDown(dialog, { key: 'Escape' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(openCourse()).toBe('alpha');
    isInField();
  }, 30_000);

  it('goes when the author leaves for another course without it', async () => {
    await chooseOtherCourse();
    await clickButton("Don't save");

    await waitUntil(() => expect(openCourse()).toBe('beta'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(app.hasUnsavedText()).toBe(false);
    expect(await readFile('alpha/intro/fields.md')).toBe(content);
    expect(await readFile('beta/intro/start.md')).toBe('Start text');

    // Nothing of it stops the next course.
    await run(() => fireEvent.click(find('[aria-label^="Course menu,"]')));
    await run(() =>
      fireEvent.click(screen.getByRole('menuitem', { name: 'Switch course' })),
    );
    await run(() =>
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'alpha' })),
    );
    await waitUntil(() => expect(openCourse()).toBe('alpha'));
    expect(screen.queryByRole('dialog')).toBeNull();
  }, 30_000);

  it('goes when the author leaves for a new course without it', async () => {
    await newCourse();
    expect(dialogText()).toContain('Save your changes?');
    await clickButton("Don't save");
    await createGamma();

    await waitUntil(() => expect(openCourse()).toBe('gamma'));
    await waitUntil(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(app.hasUnsavedText()).toBe(false);
    expect(await readFile('alpha/intro/fields.md')).toBe(content);
  }, 30_000);

  it('stays when the author gives up the new course', async () => {
    await newCourse();
    await clickButton("Don't save");
    await waitUntil(() => screen.getByRole('dialog'));
    await clickButton('Cancel');

    await waitUntil(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(openCourse()).toBe('alpha');
    isInField();
    expect(app.hasUnsavedText()).toBe(true);
  }, 30_000);

  it('is named by a save on the way to another course, which stays closed', async () => {
    await run(() =>
      store.dispatch(app.updateDirtyDisplay({ reason: 'another edit' })),
    );
    await chooseOtherCourse();
    expect(dialogText()).toContain('Save your changes?');
    await clickButton('Save');
    await waitUntil(() => expect(dialogText()).toContain(`"${label}"`));
    await wait(100);
    expect(screen.queryByRole('dialog')).not.toBeNull();
    expect(openCourse()).toBe('alpha');
    isInField();
  }, 30_000);

  it('is named on the way to the project list, which stays closed', async () => {
    await clickLabel('Recent projects');
    await clickButton('Save');
    await waitUntil(() => expect(dialogText()).toContain(`"${label}"`));
    expect(store.getState().courseBuilder.viewMode).toBe(
      app.ViewModeEnum.Designer,
    );
    isInField();
    expect(app.hasUnsavedText()).toBe(true);
  }, 30_000);

  it('stops a rename and stays in its field', async () => {
    await run(() =>
      expect(lessons.changeCourseName('Renamed')).rejects.toThrow(
        unsavedFieldBlocksMessage,
      ),
    );

    expect(find(`[aria-label="${label}"]`).children).toHaveLength(2);
    await expect(readFile('renamed/RC5.yaml')).rejects.toThrow('ENOENT');
  }, 30_000);
});

it('creates no course over the text of a field that the author was not asked about', async () => {
  await openSlide([tip, quote].join('\n\n'));
  await addParagraph('Author Name');
  await newCourse();
  await clickButton('Save');
  expect(dialogText()).toContain('"Author Name"');
  await clickButton("Don't save");
  await waitUntil(() => find('[name="courseName"]'));
  await addParagraph('Admonition Title');
  await createGamma();

  await waitUntil(() =>
    expect(dialogText()).toContain(unsavedFieldBlocksMessage),
  );
  expect(openCourse()).toBe('alpha');
  await expect(readFile('gamma/RC5.yaml')).rejects.toThrow('ENOENT');
  expect(find('[aria-label="Admonition Title"]').children).toHaveLength(2);
  expect(find('[aria-label="Author Name"]').children).toHaveLength(2);
}, 30_000);

/** Types a passing score, and waits until its form has tried to store it. */
async function enterScore(value: string) {
  const score = () => find('[name="passingScore"]');
  await waitUntil(score);
  await wait(100);
  await run(() => {
    score().focus();
    fireEvent.change(score(), { target: { value } });
  });
  await run(() => score().blur());
  await wait(800);
}

describe.each([
  {
    field: 'the author name of a quote',
    content: quote,
    type: () => addParagraph('Author Name', 'Jones'),
    typed: 'Jones',
    saved: 'author="Alex"',
  },
  {
    field: 'the passing score of a quiz',
    content: quiz,
    type: () => enterScore('101'),
    typed: '101',
    saved: '"passingScore": 80',
  },
])('text that $field cannot hold', ({ content, type, typed, saved }) => {
  beforeEach(async () => {
    await openSlide(content);
    await type();
    await clickLabel('Previous Slide');
    expect(dialogText()).toContain('Changes Not Saved');
    expect(await readExportedFields()).toContain(typed);
  }, 30_000);

  it('stays when the author stays on its slide, also after a save', async () => {
    await clickButton('Ok');
    await save();

    expect(store.getState().courseBuilder.currentSlideIndex).toBe(1);
    expect(await readExportedFields()).toContain(typed);
    expect(await readFile('alpha/intro/fields.md')).toContain(saved);
    // Another window that asks for the project is told about the text.
    expect(app.hasUnsavedText()).toBe(true);
  }, 30_000);

  it('goes when the author discards it, and stops nothing after that', async () => {
    await clickButton('Discard this text');
    await wait(100);
    expect(await readExportedFields()).toBeUndefined();
    // A quiz got an id with the first edit, which the rename saves.
    await run(() => lessons.changeCourseName('Renamed'));
    expect(app.hasUnsavedText()).toBe(false);
    expect(await readFile('renamed/intro/fields.md')).toContain(saved);

    await chooseOtherCourse();
    await waitUntil(() => expect(openCourse()).toBe('beta'));
    expect(screen.queryByRole('dialog')).toBeNull();
  }, 30_000);
});

it('opens another course after a passing score out of range was corrected', async () => {
  await openSlide(quiz);
  await enterScore('101');
  await clickLabel('Previous Slide');
  await clickButton('Ok');
  await enterScore('90');
  await save();
  expect(await readFile('alpha/intro/fields.md')).toContain(
    '"passingScore": 90',
  );

  await chooseOtherCourse();
  await waitUntil(() => expect(openCourse()).toBe('beta'));
}, 30_000);

/** Adds a file to the open download, of which the upload waits for the case. */
async function startUpload(): Promise<() => void> {
  const picker = await waitUntil(() =>
    find(':not([role="dialog"]) input[type="file"]'),
  );
  const { promises } = fsInstance.fs;
  const writeFile = promises.writeFile;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let isWriting = false;
  jest.spyOn(promises, 'writeFile').mockImplementation(async (...args) => {
    if (String(args[0]).endsWith('guide.pdf')) {
      isWriting = true;
      await released;
    }
    return Reflect.apply(writeFile, promises, args);
  });
  const file = new File(['guide'], 'guide.pdf', { type: 'application/pdf' });
  file.arrayBuffer = async () => new TextEncoder().encode('guide').buffer;
  await run(() => fireEvent.change(picker, { target: { files: [file] } }));
  await waitUntil(() => expect(isWriting).toBe(true));
  return release;
}

it('keeps a download of which the upload ends during a rename', async () => {
  await openSlide(download);
  const release = await startUpload();

  let failure: unknown;
  let hasEnded = false;
  // Outside of act, as in the app, where React works in its own time.
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  void lessons
    .changeCourseName('Renamed')
    .catch((error: unknown) => (failure = error))
    .finally(() => (hasEnded = true));
  const pause = (ms: number) =>
    new Promise<void>((resolve) => realTimeout(resolve, ms));
  await pause(50);
  release();
  while (!hasEnded) await pause(10);
  await pause(1500);
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

  expect(failure).toBeUndefined();
  expect(openCourse()).toBe('renamed');
  expect(await readFile('renamed/intro/fields.md')).toContain('guide.pdf');
}, 30_000);

const tabs = (body: string) =>
  `::::tabs\n:::tabContent{title="One"}\n${body}\n:::\n::::`;

/** Adds text at the end of a nested editor, right after a key was pressed. */
async function typeAtEnd(selector: string, text: string) {
  const element = await waitUntil(() => find(selector));
  const field = app.getNearestEditorFromDOMNode(element);
  if (!field) throw new Error(`Missing editor ${selector}`);
  await run(() => {
    fireEvent.keyDown(element, { key: 'e' });
    field.update(() => app.$getRoot().selectEnd().insertText(text), {
      discrete: true,
    });
  });
}

/** Changes the passing score and leaves the cursor in its field. */
async function changeScore(value: string) {
  const score = await waitUntil(() => find('[name="passingScore"]'));
  await wait(100);
  await run(() => {
    score.focus();
    fireEvent.keyDown(score, { key: '9' });
    fireEvent.change(score, { target: { value } });
  });
}

/** Holds the first read of a file until the case releases it. */
function holdRead(path: string) {
  const { promises } = fsInstance.fs;
  const readFileOf = promises.readFile;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let isHeld = false;
  jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
    if (!isHeld && String(args[0]) === `${root}/${path}`) {
      isHeld = true;
      await released;
    }
    return Reflect.apply(readFileOf, promises, args);
  });
  return { isHeld: () => isHeld, release: () => run(() => release()) };
}

const slideFile = 'intro/fields.md';
const isNothingUnsaved = () => {
  expect(app.hasUnsavedText()).toBe(false);
  expect(find('[aria-label="Save Files"]')).toHaveProperty('disabled', true);
};

describe.each([
  {
    field: 'the passing score of a quiz',
    content: quiz,
    type: () => changeScore('90'),
    typed: '"passingScore": 90',
  },
  {
    field: 'the author name of a quote',
    content: quote,
    type: () => typeAtEnd('[aria-label="Author Name"]', ' Jones'),
    typed: 'author="Alex Jones"',
  },
  {
    field: 'the body of a tab',
    content: tabs('Intro'),
    type: () => typeAtEnd('[role="tabpanel"] [contenteditable]', ' shore'),
    typed: 'Intro shore',
  },
  {
    field: 'the passing score of a quiz in a tab',
    content: tabs(quiz),
    type: () => changeScore('90'),
    typed: '"passingScore": 90',
  },
])('text typed in $field a moment ago', ({ content, type, typed }) => {
  const expectBetaUnchanged = async () => {
    expect(await fsInstance.fs.promises.readdir(`${root}/beta/intro`)).toEqual([
      'start.md',
    ]);
    expect(await readFile('beta/intro/start.md')).toBe('Start text');
  };
  beforeEach(async () => {
    await openSlide(content);
    await expectBetaUnchanged();
    await type();
  }, 30_000);

  it('is in the course after a rename', async () => {
    await run(() => lessons.changeCourseName('Renamed'));
    expect(openCourse()).toBe('renamed');
    expect(await readFile(`renamed/${slideFile}`)).toContain(typed);
    await wait(1200);
    isNothingUnsaved();
  }, 30_000);

  it('is in the course after a rename during which the author leaves', async () => {
    const read = holdRead('renamed/RC5.yaml');
    let renamed: Promise<unknown> = Promise.resolve();
    await run(() => {
      renamed = lessons.changeCourseName('Renamed');
      renamed.catch(() => undefined);
    });
    await waitUntil(() => expect(read.isHeld()).toBe(true));
    await clickLabel('Project Files');
    expect(dialogText()).toBe('');
    await read.release();
    await run(() => renamed);
    await clickLabel('Visual Designer');
    await waitUntil(() => expect(openCourse()).toBe('renamed'));
    await waitUntil(() => find('[aria-label="Save Files"]'));
    expect(await readFile(`renamed/${slideFile}`)).toContain(typed);
    await save();
    expect(await readFile(`renamed/${slideFile}`)).toContain(typed);
    await expectBetaUnchanged();
  }, 30_000);

  it('is only in its own course when another one is opened', async () => {
    await chooseOtherCourse();
    expect(dialogText()).toContain('Save your changes?');
    const read = holdRead('beta/RC5.yaml');
    await clickButton('Save');
    await waitUntil(() => expect(read.isHeld()).toBe(true));
    // The way to another view stores the open slide, also during the read.
    await clickLabel('Project Files');
    expect(dialogText()).toBe('');
    await read.release();
    await wait(100);
    await clickLabel('Visual Designer');
    await waitUntil(() => expect(openCourse()).toBe('beta'));
    await waitUntil(() => find('[aria-label="Save Files"]'));
    await wait(1200);
    await save();
    expect(await readFile(`alpha/${slideFile}`)).toContain(typed);
    await expectBetaUnchanged();
  }, 30_000);

  it('goes into no course after a discard', async () => {
    await chooseOtherCourse();
    const read = holdRead('alpha/RC5.yaml');
    await clickButton("Don't save");
    await waitUntil(() => expect(read.isHeld()).toBe(true));
    await wait(1200);
    await read.release();
    await waitUntil(() => expect(openCourse()).toBe('beta'));
    await wait(1200);
    isNothingUnsaved();
    await save();
    expect(await readFile(`alpha/${slideFile}`)).not.toContain(typed);
    await expectBetaUnchanged();
  }, 30_000);

  it('holds up an action that replaces files, and stays', async () => {
    const start = 'alpha/intro/start.md';
    let failure: unknown;
    await run(async () => {
      try {
        await git.handleRevertFile(start);
      } catch (error) {
        failure = error;
      }
    });
    expect(failure).toHaveProperty(
      'message',
      expect.stringContaining('You have unsaved changes'),
    );
    await save();
    expect(await readFile(`alpha/${slideFile}`)).toContain(typed);
  }, 30_000);

  it('stays after its saved file was reverted from another view', async () => {
    await clickLabel('Source Control');
    await waitUntil(() =>
      expect(store.getState().courseBuilder.viewMode).toBe(
        app.ViewModeEnum.GitEditor,
      ),
    );
    await run(() =>
      git.handleCommit({
        authorName: 'Author',
        authorEmail: 'author@example.com',
        commitMessage: 'Save the slide',
      }),
    );
    const path = `alpha/${slideFile}`;
    await fsInstance.fs.promises.writeFile(`${root}/${path}`, 'Replaced');
    await run(() => git.handleRevertFile(path));
    expect(await readFile(path)).toContain(typed);
    await clickLabel('Visual Designer');
    await waitUntil(() => find('[aria-label="Save Files"]'));
    await save();
    expect(await readFile(path)).toContain(typed);
  }, 30_000);

  it('is saved before the project list opens, and stays when the sandbox is made', async () => {
    await clickLabel('Recent projects');
    expect(dialogText()).toContain('Save your changes?');
    await clickButton('Save');
    await waitUntil(() =>
      expect(store.getState().courseBuilder.viewMode).toBe(
        app.ViewModeEnum.RepoSelector,
      ),
    );
    // The files in memory stand in for the browser storage.
    fsInstance.isBrowserFsLoaded = true;
    await run(() => git.openSandbox());
    expect(openCourse()).toBe('network-foundations');
    await wait(1200);
    expect(await readFile(`alpha/${slideFile}`)).toContain(typed);
    const { promises } = fsInstance.fs;
    const folder = '/inBrowser/sandbox/network-foundations/packet-delivery';
    for (const name of await promises.readdir(folder)) {
      const text = await promises.readFile(`${folder}/${name}`, 'utf8');
      expect(String(text)).not.toContain(typed);
    }
  }, 30_000);

  it.each(['Edit Markdown', 'Preview'])(
    'is in the renamed course after %s was chosen',
    async (view) => {
      await clickLabel(view);
      await run(() => lessons.changeCourseName('Renamed'));
      expect(await readFile(`renamed/${slideFile}`)).toContain(typed);
    },
    30_000,
  );

  it('is only in its own course when a new one is created', async () => {
    await newCourse();
    await clickButton('Save');
    await wait(100);
    expect(await readFile(`alpha/${slideFile}`)).toContain(typed);
    await run(() =>
      git.handleCreateCourse({
        courseName: 'gamma',
        courseDescription: '',
        courseId: 'https://example.com/gamma',
        firstAuName: 'intro',
      } as never),
    );
    expect(openCourse()).toBe('gamma');
    await wait(1200);
    await save();
    const { promises } = fsInstance.fs;
    for (const name of await promises.readdir(`${root}/gamma/intro`)) {
      expect(await readFile(`gamma/intro/${name}`)).not.toContain(typed);
    }
  }, 30_000);
});

async function endUploadInQuestion(leave: () => Promise<unknown>) {
  await openSlide(download);
  const name = await waitUntil(() => find('[name="files[0].name"]'));
  await run(() => {
    name.focus();
    fireEvent.keyDown(name, { key: 'a' });
    fireEvent.change(name, { target: { value: 'Paper' } });
  });
  const release = await startUpload();
  await leave();
  expect(dialogText()).toContain('Save your changes?');
  await run(release);
  await wait(2500);
  await clickButton('Save');
  await wait(1200);

  // The save stored the slide as it was when the question came.
  expect(openCourse()).toBe('alpha');
  expect(app.hasUnsavedText()).toBe(true);
  await save();
  const text = await readFile(`alpha/${slideFile}`);
  expect(text).toContain('Paper');
  expect(text).toContain('guide.pdf');
}

it(
  'keeps a download of which the upload ends in the question before another course',
  () => endUploadInQuestion(chooseOtherCourse),
  30_000,
);

it('keeps an upload that finishes while Project Files waits for the save', async () => {
  await openSlide(download);
  const name = await waitUntil(() => find('[name="files[0].name"]'));
  await run(() => fireEvent.change(name, { target: { value: 'Paper' } }));
  await wait(1200);
  const release = await startUpload();
  const read = holdRead('alpha/RC5.yaml');
  try {
    await clickLabel('Project Files');
    await waitUntil(() => expect(read.isHeld()).toBe(true));
    await run(release);
    await wait(1500);
  } finally {
    release();
    await read.release();
  }
  await waitUntil(() =>
    expect(store.getState().courseBuilder.savingCourse).toBe(false),
  );
  expect(store.getState().courseBuilder.viewMode).toBe(
    app.ViewModeEnum.Designer,
  );
  expect(app.hasUnsavedText()).toBe(true);
  await clickButton('Close');
  await save();
  const text = await readFile(`alpha/${slideFile}`);
  expect(text).toContain('Paper');
  expect(text).toContain('guide.pdf');
}, 30_000);

it('keeps a passing score out of range when Markdown was chosen before a save', async () => {
  await openSlide(quiz);
  await enterScore('101');
  await clickLabel('Edit Markdown');
  expect(dialogText()).toContain('Changes Not Saved');
  await clickButton('Ok');
  await save();
  expect(await readExportedFields()).toContain('101');
  expect(await readFile(`alpha/${slideFile}`)).toContain('"passingScore": 80');

  await run(() =>
    expect(lessons.changeCourseName('Renamed')).rejects.toThrow(
      unsavedFieldBlocksMessage,
    ),
  );
  await chooseOtherCourse();
  expect(dialogText()).toContain('Save your changes?');
  await clickButton('Cancel');
  expect(openCourse()).toBe('alpha');
  expect(await readExportedFields()).toContain('101');
}, 30_000);
