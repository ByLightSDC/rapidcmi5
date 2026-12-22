import { fireEvent, screen } from '@testing-library/dom';
import { configureStore } from '@reduxjs/toolkit';
import { createFsFromVolume, Volume } from 'memfs';
import {
  addBrowserGaps,
  loadEditor,
  nextTurn,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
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
  act: typeof React.act;
  createElement: typeof React.createElement;
  useContext: typeof React.useContext;
  createRoot: typeof ReactDom.createRoot;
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

const entry = `
export { act, createElement, useContext } from 'react';
export { createRoot } from 'react-dom/client';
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
  return null;
};

type Lesson = { name: string; slides: { name: string; text: string }[] };

const repoPath = '/inBrowser/training';
const slidePath = (lesson: string, slide: string) =>
  `${repoPath}/course/${lesson}/${slide}.md`;
const readSlide = (lesson: string, slide: string) =>
  String(volume.readFileSync(slidePath(lesson, slide), 'utf8'));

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
  editor.act(() => {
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

/** Lets the editor apply the work that a click queued, as a browser does before the next event. */
const settle = () =>
  editor.act(() => new Promise<void>((resolve) => nextTurn(resolve)));
const click = async (element: Element) => {
  editor.act(() => {
    fireEvent.click(element);
  });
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
  editor.act(async () => {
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
  waitUntil(() =>
    screen.getByRole('button', { name: 'Select Class Deployment' }),
  );

/** Chooses a class deployment in the open scenario form and types its id. */
const editScenario = async (classId: string) => {
  await click(screen.getByRole('button', { name: 'Select Class Deployment' }));
  const field = classIdField();
  expect(field).not.toBeNull();
  editor.act(() => {
    if (field) fireEvent.change(field, { target: { value: classId } });
  });
  await settle();
  // The edit waits in the form, and the slide does not hold it yet.
  expect(classIdField()?.value).toBe(classId);
  expect(lessons.getMarkdownData()).not.toContain(classId);
};

const saveCourse = async () => {
  await editor.act(async () => {
    expect(lessons.saveSlide()).toBe(true);
    await lessons.saveCourseFile();
  });
};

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
  editor.act(() => reactRoot?.unmount());
  reactRoot = undefined;
  container?.remove();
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

/** Tells whether the one Scenario button of the block library is enabled. */
const canInsertScenario = () => {
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    '#insert-activity-scenario',
  );
  expect(buttons).toHaveLength(1);
  return !buttons[0].disabled;
};
/** Opens the activities of the block library, where a scenario is added. */
const openActivities = () => click(screen.getByText('Activities...'));

/** Reads the JSON of the one block of a kind in a slide file. */
const readBlock = (lesson: string, slide: string, kind: string) => {
  const blocks = [
    ...readSlide(lesson, slide).matchAll(
      new RegExp(`:::${kind}\\n\`\`\`json\\n([\\s\\S]*?)\\n\`\`\`\\n:::`, 'g'),
    ),
  ];
  expect(blocks).toHaveLength(1);
  const parsed: unknown = JSON.parse(blocks[0][1]);
  expect(parsed).toEqual(expect.any(Object));
  return Object(parsed);
};
const readScenario = (lesson: string, slide: string) =>
  readBlock(lesson, slide, 'scenario');
const fileNames = (lesson: string, slide: string): unknown[] => {
  const { files } = readBlock(lesson, slide, 'download');
  expect(files).toEqual(expect.any(Array));
  return files.map(({ name }: { name: unknown }) => name);
};

/** The class ids that the one scenario form on screen shows. */
const shownClassIds = () => {
  const ids = screen
    .queryAllByRole<HTMLInputElement>('textbox', { name: /Class Id/ })
    .map(({ value }) => value);
  const choices = screen.queryAllByRole('button', {
    name: 'Select Class Deployment',
  });
  expect(ids.length + choices.length).toBe(1);
  return ids;
};

const selection = () => {
  const { currentAuIndex, currentSlideIndex } = store.getState().courseBuilder;
  return [currentAuIndex, currentSlideIndex];
};

const downloads = {
  files: [
    { name: 'Worksheet', path: 'worksheet.pdf', type: 'application/pdf' },
    { name: 'Answers', path: 'answers.pdf', type: 'application/pdf' },
  ],
};
const downloadBlock = [
  ':::download',
  '```json',
  JSON.stringify(downloads, null, 2),
  '```',
  ':::',
  '',
].join('\n');

const secondFileField = () =>
  container?.querySelector('[name="files[1].name"]') ?? null;
const downloadForm = () =>
  waitUntil(() => expect(secondFileField()).not.toBeNull());

/** Removes the second file of the open download block, which then waits in the form. */
const removeSecondFile = async () => {
  let row = secondFileField()?.parentElement;
  const deletes = () =>
    Array.from(
      row?.querySelectorAll('[aria-label="Delete Item From Array"]') ?? [],
    );
  while (row && deletes().length !== 1) row = row.parentElement;
  expect(deletes()).toHaveLength(1);
  await click(deletes()[0]);
  expect(secondFileField()).toBeNull();
  expect(lessons.getMarkdownData()).toContain('Answers');
};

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

const slideRoutes: [string, () => Promise<void>][] = [
  ['the toolbar', () => click(screen.getByLabelText('Delete Slide'))],
  [
    'the lesson tree',
    async () => {
      await click(screen.getAllByLabelText('slide options')[1]);
      await click(screen.getByText('Delete Slide'));
    },
  ],
];
const deleteFirstLesson = async () => {
  await click(screen.getAllByLabelText('lesson options')[0]);
  await click(screen.getByText('Delete Lesson'));
  await click(screen.getByRole('button', { name: 'Delete' }));
};

describe('deleting work while a scenario edit waits for its autosave', () => {
  describe.each(slideRoutes)(
    'when the author deletes the open slide with %s',
    (_route, remove) => {
      let isOnDisk: boolean;
      let nextText: string;
      let canAdd: boolean;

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
        isOnDisk = volume.existsSync(slidePath('intro', 'two'));
        nextText = readSlide('intro', 'one');
        canAdd = canInsertScenario();
      });

      it('removes the slide from disk', () => {
        expect(isOnDisk).toBe(false);
      });

      it('leaves the slide that opens next as it was', () => {
        expect(nextText).toBe('First');
      });

      it('lets the lesson take a new scenario', () => {
        expect(canAdd).toBe(true);
      });
    },
  );

  describe('when the author deletes the open lesson', () => {
    let isOnDisk: boolean;
    let nextText: string;
    let canAdd: boolean;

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
      await deleteFirstLesson();
      expect([lessonCount(), editorText()]).toEqual([1, 'Lab text']);
      await passAutosaveDelays();
      jest.useRealTimers();
      await saveCourse();
      await openActivities();
      isOnDisk = volume.existsSync(slidePath('intro', 'one'));
      nextText = readSlide('lab', 'start');
      canAdd = canInsertScenario();
    });

    it('removes the lesson from disk', () => {
      expect(isOnDisk).toBe(false);
    });

    it('leaves the lesson that opens next as it was', () => {
      expect(nextText).toBe('Lab text');
    });

    // The next lesson still counts the deleted lesson's scenario, so the
    // author cannot add one to it.
    it.failing('lets the lesson that opens next take a new scenario', () => {
      expect(canAdd).toBe(true);
    });
  });

  describe('when the author deletes a tabs block that holds a scenario edit', () => {
    let canAdd: boolean;

    beforeEach(async () => {
      await openCourse([
        {
          name: 'intro',
          slides: [{ name: 'one', text: `First\n\n${inTabs(scenario(''))}` }],
        },
      ]);
      await scenarioForm();
      await openActivities();
      expect(canInsertScenario()).toBe(true);
      holdTimers();
      await editScenario('class-a');
      await click(deleteButtonOf('Tab 1'));
      expect(editorText()).toBe('First');
      await passAutosaveDelays();
      jest.useRealTimers();
      canAdd = canInsertScenario();
    });

    it('ties no scenario to the lesson', () => {
      expect(canAdd).toBe(true);
    });
  });
});

describe('deleting work while a removed download file waits for its autosave', () => {
  const text = (isSame: boolean, title: string) =>
    `${isSame ? 'Files' : title}\n\n${downloadBlock}`;

  describe.each(
    slideRoutes.flatMap(([route, remove]) => [
      [route, 'the same text', remove, true] as const,
      [route, 'other text', remove, false] as const,
    ]),
  )(
    'when the author deletes the open slide with %s, next to a slide with %s',
    (_route, _name, remove, isSame) => {
      let nextFiles: unknown[];

      beforeEach(async () => {
        await openCourse([
          {
            name: 'intro',
            slides: [
              { name: 'one', text: text(isSame, 'First') },
              { name: 'two', text: text(isSame, 'Second') },
            ],
          },
        ]);
        await click(screen.getByLabelText('Next Slide'));
        await downloadForm();
        expect(selection()).toEqual([0, 1]);
        holdTimers();
        await removeSecondFile();
        await remove();
        expect(
          store.getState().courseBuilder.courseData.blocks[0].aus[0].slides,
        ).toHaveLength(1);
        expect(selection()).toEqual([0, 0]);
        await passAutosaveDelays();
        jest.useRealTimers();
        await saveCourse();
        expect(volume.existsSync(slidePath('intro', 'two'))).toBe(false);
        nextFiles = fileNames('intro', 'one');
      });

      const keepsBothFiles = () =>
        expect(nextFiles).toEqual(['Worksheet', 'Answers']);
      if (isSame) {
        // The removal made on the deleted slide is saved into the slide that
        // opens next, because the form that holds it stays open on equal text.
        it.failing(
          'keeps both files in the slide that opens next',
          keepsBothFiles,
        );
      } else {
        it('keeps both files in the slide that opens next', keepsBothFiles);
      }
    },
  );

  describe.each([
    ['the same text', true],
    ['other text', false],
  ])(
    'when the author deletes the open lesson, before a lesson with %s',
    (_name, isSame) => {
      let nextFiles: unknown[];

      beforeEach(async () => {
        await openCourse([
          {
            name: 'intro',
            slides: [{ name: 'one', text: text(isSame, 'First') }],
          },
          {
            name: 'lab',
            slides: [{ name: 'start', text: text(isSame, 'Lab') }],
          },
        ]);
        await downloadForm();
        holdTimers();
        await removeSecondFile();
        await deleteFirstLesson();
        expect(lessonCount()).toBe(1);
        expect(selection()).toEqual([0, 0]);
        await passAutosaveDelays();
        jest.useRealTimers();
        await saveCourse();
        expect(volume.existsSync(slidePath('intro', 'one'))).toBe(false);
        nextFiles = fileNames('lab', 'start');
      });

      const keepsBothFiles = () =>
        expect(nextFiles).toEqual(['Worksheet', 'Answers']);
      if (isSame) {
        // The removal made in the deleted lesson is saved into the lesson that
        // opens next, because the form that holds it stays open on equal text.
        it.failing(
          'keeps both files in the lesson that opens next',
          keepsBothFiles,
        );
      } else {
        it('keeps both files in the lesson that opens next', keepsBothFiles);
      }
    },
  );
});

describe.each([
  ['a tabs block that holds it', inTabs(chosenScenario), 'Tab 1', true],
  ['its own block', chosenScenario, 'Scenario', false],
])(
  'removing the chosen scenario of a lesson by deleting %s',
  (_name, block, blockStart, isInTabs) => {
    let canAdd: boolean;

    beforeEach(async () => {
      await openCourse([
        { name: 'intro', slides: [{ name: 'one', text: `First\n\n${block}` }] },
      ]);
      await scenarioForm();
      await openActivities();
      expect(canInsertScenario()).toBe(false);
      await click(deleteButtonOf(blockStart));
      expect(editorText()).toBe('First');
      canAdd = canInsertScenario();
    });

    const takesNewScenario = () => expect(canAdd).toBe(true);
    if (isInTabs) {
      // The lesson still counts the removed scenario, so the author cannot
      // add a replacement.
      it.failing('lets the lesson take a new scenario', takesNewScenario);
    } else {
      it('lets the lesson take a new scenario', takesNewScenario);
    }
  },
);

describe('Discard while a scenario edit waits for its autosave', () => {
  const saved = {
    uuid: '',
    name: 'Lab one',
    moveOnCriteria: 'completed',
    rc5id: 'lab',
  };
  const text = `First\n\n${scenario('Lab one')}`;

  beforeEach(async () => {
    await openCourse([{ name: 'intro', slides: [{ name: 'one', text }] }]);
    await scenarioForm();
  });

  describe.each([
    ['the saved course is read slowly', true],
    ['it finishes before the autosave delay', false],
  ])('when %s', (_name, isSlow) => {
    let savedScenario: object;
    let shownIds: string[];

    beforeEach(async () => {
      holdTimers();
      await editScenario('class-a');
      if (isSlow) {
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
        await editor.act(() => discarded);
      } else {
        await editor.act(() => lessons.discardLessonChanges());
        await passAutosaveDelays();
      }
      jest.useRealTimers();
      await scenarioForm();
      await saveCourse();
      savedScenario = readScenario('intro', 'one');
      shownIds = shownClassIds();
    });

    it('keeps the saved scenario in the slide', () => {
      expect(savedScenario).toEqual(saved);
    });

    it('shows the saved scenario', () => {
      expect(shownIds).toEqual([]);
    });
  });

  describe('when it is refused because a save runs', () => {
    let savedClassId: unknown;

    beforeEach(async () => {
      const write = holdStorage('write', 'course/RC5.yaml');
      let saving: Promise<void> = Promise.resolve();
      editor.act(() => {
        expect(lessons.saveSlide()).toBe(true);
        saving = lessons.saveCourseFile().then(() => undefined);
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
      await editor.act(() => saving);
      await saveCourse();
      savedClassId = readScenario('intro', 'one').defaultClassId;
    });

    it('keeps the edit for the next save', () => {
      expect(savedClassId).toBe('class-a');
    });
  });
});
