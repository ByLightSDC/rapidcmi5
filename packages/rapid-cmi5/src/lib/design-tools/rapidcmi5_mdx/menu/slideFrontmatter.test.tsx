import { useContext, useEffect } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider, useSelector } from 'react-redux';

import courseBuilder, {
  addASlide,
  changeViewMode,
  currentSlideNum,
  displayData,
  navigateSlide,
  updateCourseData,
  updateDirtyDisplay,
  updateScenario,
  updateTeamScenario,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  selectCourse,
  setCurrentRepo,
} from '../../../state/store/repoManagerReducer';
import {
  MessageType,
  ViewModeEnum,
} from '../../../state/dialogs/CourseBuilderTypes';
import { discardNotReadMessage } from '../../../services/course/messages';
import {
  GitContext,
  GitContextProvider,
} from '../../../state/session/GitContext';
import { GitFS } from '../../../services/storage/fileSystem';
import { createNewFsInstance } from '../../../services/storage/gitFsInstance';
import {
  acquireWriter,
  writerLease,
} from '../../../services/storage/writerLock';
import { GitOperations } from '../../../services/git/gitOperations';
import { createNewCourseInFs } from '../../../services/course/useCourseOperationsUtils';
import {
  RC5Context,
  RC5ContextProvider,
} from '../../../state/course/RC5Context';
import { useCourseData } from '../../../state/course/useCourseData';
import { LessonDrawer } from '../drawers/LessonDrawer';
import { useDebouncedDirtyFlag } from '../editors/useDebouncedDirtyFlag';
import { useLeaveStep } from '../../../app/leaveStep';
import RC5Modals from '../../../app/RC5Modals';
import {
  saveCourseFileBeforeModalId,
  saveCourseFileModalId,
  warningModalId,
} from '../../../state/dialogs/constants';
import { SaveSlideButton } from '../toolbar/components/SaveSlideButton';
import { SlideMenu, SlideNavigation } from './SlideMenu';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => jest.fn(),
}));
jest.mock('../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock('../../course-builder/modals/git/SelectGitDialogs', () => () => null);
jest.mock(
  '../../course-builder/modals/courses/SaveCourseForm',
  () => () => null,
);
jest.mock(
  '../../course-builder/selectors/CourseSelector',
  () =>
    ({ onSelect }: { onSelect: (coursePath: string) => void }) => (
      <button onClick={() => onSelect('beta')}>Open beta</button>
    ),
);
jest.mock('../drawers/components/Renamer', () => ({
  Renamer: ({ onSave }: { onSave: (name: string) => void }) => (
    <button onClick={() => onSave('Renamed')}>Apply name</button>
  ),
}));
jest.mock('react-dnd', () => ({
  DndProvider: ({ children }: React.PropsWithChildren) => children,
  useDrag: () => [{}, jest.fn()],
  useDrop: () => [{}, jest.fn()],
}));
jest.mock('react-dnd-html5-backend', () => ({}));

const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };
const invalid = '---\ntitle: [\n---\nunsaved text';

const createStore = () =>
  configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let fs: GitFS;
let markdown: string;
let hasCrashed: boolean;
let hasLostEdit: boolean;
let isUnwritable = false;
let unsavedFields: string[] = [];
let scheduleMark: () => void;
let lessons: React.ContextType<typeof RC5Context>;
let course: ReturnType<typeof useCourseData>;

/** Stands for a repository whose git data was read, which shows Save Files. */
const GitLoaded = ({ children }: React.PropsWithChildren) => {
  const git = useContext(GitContext);
  return (
    <GitContext.Provider value={{ ...git, isGitLoaded: true }}>
      {children}
    </GitContext.Provider>
  );
};

/** Stands for the slide editor, which loads the text of the open slide. */
const Editor = () => {
  lessons = useContext(RC5Context);
  course = useCourseData();
  const shown = useSelector(displayData);
  const slideIndex = useSelector(currentSlideNum);
  const { addEditor, editorRevision } = lessons;
  const { schedule, flush, cancel } = useDebouncedDirtyFlag();
  scheduleMark = schedule;
  const { currentCourse } = useContext(GitContext);
  // Like the real editor, it loads the stored text when that text changes,
  // when another slide opens, and when it is created again.
  useEffect(() => {
    markdown = shown;
  }, [shown, slideIndex, currentCourse, editorRevision]);
  useEffect(() => {
    const methods = {
      getMarkdown: () => markdown,
      setMarkdown: (text: string) => {
        markdown = text;
      },
      insertMarkdown: jest.fn(),
      focus: jest.fn(),
      getContentEditableHTML: () => '',
      getSelectionMarkdown: () => '',
    };
    addEditor({
      markPendingEdit: flush,
      cancelPendingEdit: cancel,
      get current() {
        return hasCrashed ? null : methods;
      },
      getUnwritablePart: () => (isUnwritable ? 'slide' : null),
      getUnsavedFields: () => unsavedFields,
      takeLostEdit: () => {
        const isLost = hasLostEdit;
        hasLostEdit = false;
        return isLost;
      },
    });
  }, [addEditor, cancel, flush]);
  return null;
};

/** Stands for the controls of the frame that leave the slide. */
const Exits = () => {
  const leave = useLeaveStep();
  const views = [
    ViewModeEnum.RepoSelector,
    ViewModeEnum.CodeEditor,
    ViewModeEnum.GitEditor,
  ];
  return (
    <>
      {views.map((view) => (
        <button key={view} onClick={() => leave(view)}>
          {`Go to ${view}`}
        </button>
      ))}
    </>
  );
};

const editor = () => store.getState().courseBuilder;
const modal = () => store.getState().commonApp.modal;
const slides = () => editor().courseData.blocks[0].aus[0].slides;
const selected = () =>
  store.getState().repoManager.fileState.selectedCourse?.basePath;
const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};

/** Types in the open slide without storing the text, as the editor does. */
const type = (text: string) =>
  act(() => {
    markdown = text;
    store.dispatch(updateDirtyDisplay({ reason: 'typed' }));
  });

/** Types like the real editor, which marks the edit one second later. */
const typeJustNow = (text: string) =>
  act(() => {
    markdown = text;
    scheduleMark();
  });

const confirmSlideDeletion = () =>
  run(() => fireEvent.click(screen.getByRole('button', { name: 'Delete' })));

const click = async (label: string) => {
  await run(() => fireEvent.click(screen.getByLabelText(label)));
  if (label === 'Delete Slide') await confirmSlideDeletion();
};

const choose = async (menu: string, action: string, index = 0) => {
  await run(() =>
    fireEvent.click(
      screen.getAllByLabelText(
        menu === 'slide options' ? /^slide options for / : menu,
      )[index],
    ),
  );
  await run(() =>
    fireEvent.click(screen.getByRole('menuitem', { name: action })),
  );
  if (action === 'Delete Slide') await confirmSlideDeletion();
};

const clickTree = (text: string) =>
  run(() => fireEvent.click(screen.getAllByText(text)[0]));

const clickText = (text: string) =>
  run(() => fireEvent.click(screen.getByText(text)));

const addCourse = (name: string) =>
  createNewCourseInFs({
    r: repo,
    fsInstance: fs,
    courseTitle: name,
    coursePath: name,
    courseAu: 'intro',
    courseDescription: name,
    courseId: `https://example.com/${name}`,
    baseSlideContent: `text of ${name}`,
  });

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  hasCrashed = false;
  hasLostEdit = false;
  isUnwritable = false;
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(new Volume());
  await new GitOperations(fs).initGitRepo(repo);
  for (const name of ['alpha', 'beta']) await addCourse(name);
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(selectCourse({ basePath: 'alpha', courseData: null }));
  const theme = {
    ...createTheme(),
    nav: { fill: 'white', icon: 'black' },
    button: {},
    input: {},
  };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <GitContextProvider>
          <RC5ContextProvider>
            <Editor />
            <SlideMenu />
            <SlideNavigation />
            <Exits />
            <GitLoaded>
              <SaveSlideButton />
            </GitLoaded>
            <LessonDrawer />
            <RC5Modals />
          </RC5ContextProvider>
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
  await waitFor(() => expect(editor().courseSource?.basePath).toBe('alpha'));
  // Selecting the course loads it a second time.
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));

  // The first lesson gets a second slide that is saved, and the first slide is open.
  act(() => {
    store.dispatch(
      addASlide({
        blockIndex: 0,
        auIndex: 0,
        slide: {
          slideTitle: 'Slide 2',
          content: 'text of slide 2',
          filepath: 'alpha/intro/slide-2.md',
        },
      }),
    );
    store.dispatch(navigateSlide(0));
  });
  await run(() => lessons.saveCourseFile());
  store.dispatch(updateDirtyDisplay({ counter: 0 }));
  expect(markdown).toBe('text of alpha');
  expect(slides()).toHaveLength(2);
});

afterEach(() => jest.restoreAllMocks());

const expectWarning = () =>
  expect(modal()).toMatchObject({
    type: warningModalId,
    meta: {
      title: 'Invalid YAML Frontmatter',
      message: expect.stringContaining('The action was stopped'),
      canDiscardCourse: true,
    },
  });

describe('a slide with invalid frontmatter', () => {
  // Each row names the action, the slide that is open and the action itself.
  const attempts: [string, number, () => Promise<void>][] = [
    ['Next Slide', 0, () => click('Next Slide')],
    ['Previous Slide', 1, () => click('Previous Slide')],
    ['Add Slide', 0, () => click('Add Slide')],
    ['Save Files', 0, () => click('Save Files')],
    ['another slide in the lesson tree', 0, () => clickTree('Slide 2')],
    ['Create Course', 0, () => choose('New', 'Course')],
    [
      'Create Course in the menu',
      0,
      () => choose('course options', 'Create Course'),
    ],
    ['Create Lesson', 0, () => click('create new lesson')],
    ['Publish', 0, () => choose('course options', 'Export')],
    ['another course', 0, () => clickText('Open beta')],
    ['All Projects', 0, () => clickText('Go to Repo Selector')],
    ['Project Files', 0, () => clickText('Go to Code Editor')],
    ['Git', 0, () => clickText('Go to Git Editor')],
    [
      'deleting another slide',
      1,
      () => choose('slide options', 'Delete Slide'),
    ],
    [
      'reordering slides',
      0,
      () => run(() => course.handleReorderSlide(0, 0, 1, 0)),
    ],
    ['changing the lesson', 0, () => run(() => course.changeLesson(0, 0, 1))],
  ];

  it.each(attempts)(
    'keeps the edit and the slide on %s',
    async (_name, slideIndex, leave) => {
      act(() => {
        store.dispatch(navigateSlide(slideIndex));
      });
      type(invalid);
      const before = editor();

      await leave();

      expect(markdown).toBe(invalid);
      expectWarning();
      expect(selected()).toBe('alpha');
      expect(editor()).toStrictEqual(before);
    },
  );

  it('keeps the edit and the course folder when the course is renamed', async () => {
    type(invalid);
    await choose('course options', 'Rename Course');
    await clickText('Apply name');

    expect(markdown).toBe(invalid);
    expectWarning();
    expect(await fs.dirExists('/inBrowser/training/alpha')).toBe(true);
    expect(await fs.dirExists('/inBrowser/training/renamed')).toBe(false);
  });

  it('deletes the open slide without a warning', async () => {
    type(invalid);
    await click('Delete Slide');

    expect(slides().map((slide) => slide.content)).toEqual(['text of slide 2']);
    expect(markdown).toBe('text of slide 2');
    expect(modal().type).toBe('');
  });

  /** Adds a second lesson, then deletes the lesson at the index from the tree. */
  const deleteLesson = async (lessonIndex: number) => {
    const { courseData } = editor();
    const [block] = courseData.blocks;
    const [lesson] = block.aus;
    act(() => {
      store.dispatch(
        updateCourseData({
          ...courseData,
          blocks: [
            {
              ...block,
              aus: [
                lesson,
                {
                  ...lesson,
                  auName: 'Lesson 2',
                  dirPath: 'alpha/lesson-2',
                  slides: [
                    {
                      slideTitle: 'Only slide',
                      content: 'text of lesson 2',
                      filepath: 'alpha/lesson-2/only-slide.md',
                    },
                  ],
                },
              ],
            },
          ],
        }),
      );
      store.dispatch(navigateSlide(1));
    });
    type(invalid);
    const before = editor();
    await choose('lesson options', 'Delete Lesson', lessonIndex);
    await run(() =>
      fireEvent.click(screen.getByRole('button', { name: 'Delete' })),
    );
    return before;
  };

  it('keeps the edit and the slide on deleting another lesson', async () => {
    const before = await deleteLesson(1);

    expect(markdown).toBe(invalid);
    expect(editor()).toStrictEqual(before);
    expectWarning();
  });

  it('deletes the open lesson without a warning', async () => {
    await deleteLesson(0);

    expect(editor().courseData.blocks[0].aus.map((au) => au.auName)).toEqual([
      'Lesson 2',
    ]);
    expect(markdown).toBe('text of lesson 2');
    expect(modal().type).toBe('');
  });

  it('keeps the edit when the author closes the warning', async () => {
    type(invalid);
    await click('Next Slide');
    await clickText('Ok');

    expect(markdown).toBe(invalid);
    expect(modal().type).toBe('');
    expect(editor().dirtyDisplay).toBeGreaterThan(0);
  });

  it('discards the unsaved course changes from the warning', async () => {
    act(() => {
      store.dispatch(
        addASlide({
          blockIndex: 0,
          auIndex: 0,
          slide: {
            slideTitle: 'Slide 3',
            content: 'text of slide 3',
            filepath: 'alpha/intro/slide-3.md',
          },
        }),
      );
      store.dispatch(navigateSlide(0));
    });
    type(invalid);
    await click('Next Slide');
    await clickText('Discard all unsaved course changes');

    await waitFor(() => expect(modal().type).toBe(''));
    expect(markdown).toBe('text of alpha');
    expect(slides()).toHaveLength(2);
    expect(editor()).toMatchObject({ dirtyDisplay: 0, courseOperations: {} });
  });

  it('shows why the course could not be reloaded and keeps the edit', async () => {
    type(invalid);
    await click('Next Slide');
    await fs.fs.promises.unlink('/inBrowser/training/alpha/RC5.yaml');
    await clickText('Discard all unsaved course changes');

    await waitFor(() =>
      expect(modal().meta?.title).toBe('Cannot Discard Changes'),
    );
    expect(screen.getByText(discardNotReadMessage)).toBeTruthy();
    expect(markdown).toBe(invalid);
    expect(editor().dirtyDisplay).toBeGreaterThan(0);

    // The author can still go on, by discarding again as the message says.
    await clickText('Discard all unsaved course changes');
    await waitFor(() => expect(modal().type).toBe(''));
    expect(editor()).toMatchObject({
      dirtyDisplay: 0,
      courseSource: { basePath: 'beta' },
    });
  });
});

describe('a slide whose file already has invalid frontmatter', () => {
  const stored = '---\ntitle: one: two\n---\ntext in the file';

  beforeEach(async () => {
    await fs.fs.promises.writeFile(
      `/inBrowser/training/${slides()[0].filepath}`,
      stored,
    );
    await run(() => lessons.discardLessonChanges());
    expect(markdown).toBe(stored);
  });

  it('can be left without a warning when it was not edited', async () => {
    await click('Next Slide');

    expect(markdown).toBe('text of slide 2');
    expect(slides()[0].content).toBe(stored);
    expect(editor()).toMatchObject({ dirtyDisplay: 0, courseOperations: {} });
    expect(modal().type).toBe('');
  });

  it('keeps an edit that leaves it invalid', async () => {
    type(`${stored} and more`);
    await click('Next Slide');

    expect(markdown).toBe(`${stored} and more`);
    expectWarning();
  });
});

describe('a project whose storage was lost', () => {
  afterEach(async () => {
    // The next test starts in a tab that did not lose its storage.
    await (await acquireWriter('browser-store')).release();
  });

  it.each(['typed text', invalid])(
    'can be left with the text %j, which stays in memory',
    async (text) => {
      await run(() => fs.acquireStore('browser-store'));
      type(text);
      await run(() => writerLease('browser-store')?.lose());
      await clickText('Go to Repo Selector');

      expect(modal().type).toBe('');
      expect(editor().viewMode).toBe(ViewModeEnum.RepoSelector);
      expect(slides()[0].content).toBe(text);
      expect(editor().dirtyDisplay).toBeGreaterThan(0);
    },
  );
});

describe('a project with a field whose text its block refuses', () => {
  beforeEach(() => {
    unsavedFields = ['Author Name'];
    type('typed text');
  });
  afterEach(async () => {
    unsavedFields = [];
    await (await acquireWriter('browser-store')).release();
  });
  const refusal =
    /^The field "Author Name" has a change that is not saved\. .*lost when you leave\.$/;

  it('asks each time before a lost project is left', async () => {
    await run(() => fs.acquireStore('browser-store'));
    await run(() => writerLease('browser-store')?.lose());
    for (let asked = 0; asked < 2; asked += 1) {
      await clickText('Go to Repo Selector');
      expect(modal().meta).toMatchObject({
        title: 'Leave Without Saving?',
        message: expect.stringMatching(refusal),
      });
      expect(editor().viewMode).toBe(ViewModeEnum.Designer);
      await clickText('Stay');
    }
    unsavedFields = [];
    await clickText('Go to Repo Selector');
    expect(modal().type).toBe('');
    expect(editor().viewMode).toBe(ViewModeEnum.RepoSelector);
    expect(slides()[0].content).toBe('typed text');
  });

  it.each(['Go to Repo Selector', 'Go to Code Editor', 'Go to Git Editor'])(
    'offers to save first when %s would leave a project that can be saved',
    async (way) => {
      await clickText(way);
      expect(modal()).toMatchObject({
        type: saveCourseFileModalId,
        meta: { title: 'Save Changes First?' },
      });
      expect(editor().viewMode).toBe(ViewModeEnum.Designer);
    },
  );
});

describe('a slide whose editor has crashed', () => {
  it('warns once that the changes since the last save are lost', async () => {
    type('typed text');
    hasCrashed = true;
    hasLostEdit = true;
    const before = editor();
    await clickText('Go to Code Editor');

    expect(modal()).toMatchObject({
      type: warningModalId,
      meta: {
        title: 'Changes Not Saved',
        message:
          'The slide editor crashed. All changes made to this slide since you last saved or left it are lost. To go on, repeat the action.',
      },
    });
    expect(screen.queryByRole('button', { name: /discard/i })).toBeNull();
    expect(editor()).toStrictEqual(before);

    await clickText('Ok');
    await clickText('Go to Code Editor');

    expect(modal().type).toBe(saveCourseFileModalId);
    expect(slides()[0].content).toBe('text of alpha');
  });

  it('can be left without a warning when nothing was typed', async () => {
    expect(lessons.hasEditorCrashed()).toBe(false);
    hasCrashed = true;
    expect(lessons.hasEditorCrashed()).toBe(true);
    await click('Next Slide');

    expect(editor().currentSlideIndex).toBe(1);
    expect(slides()[0].content).toBe('text of alpha');
    expect(modal().type).toBe('');
  });
});

describe('a slide that is left within a second of typing', () => {
  it.each([
    ['another course', () => clickText('Open beta')],
    ['Create Course', () => choose('New', 'Course')],
    ['Publish', () => choose('course options', 'Export')],
    ['Git', () => clickText('Go to Git Editor')],
  ])('asks to save first on %s', async (_name, leave) => {
    typeJustNow('typed text');
    expect(editor().dirtyDisplay).toBe(0);
    await leave();

    expect(modal().meta?.title).toBe('Save Changes First?');
    expect(slides()[0].content).toBe('typed text');
    expect(selected()).toBe('alpha');
  });

  it('has nothing unsaved a second after it was saved', async () => {
    typeJustNow('typed text');
    await click('Next Slide');
    expect(editor().dirtyDisplay).toBe(1);
    await run(() => lessons.saveCourseFile());
    expect(editor().dirtyDisplay).toBe(0);

    await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
    expect(editor().dirtyDisplay).toBe(0);
    expect(slides()[0].content).toBe('typed text');
  });

  it.each([
    ['the last slide from the toolbar', 1, () => click('Delete Slide')],
    ['the first slide from the toolbar', 0, () => click('Delete Slide')],
    // The first match in the tree is the first slide.
    [
      'the first slide from the tree',
      0,
      () => choose('slide options', 'Delete Slide'),
    ],
  ])('forgets the edit when it deletes %s', async (_name, index, remove) => {
    act(() => {
      store.dispatch(navigateSlide(index));
    });
    jest.useFakeTimers();
    try {
      typeJustNow('typed text');
      await remove();
      const deleted = editor();
      expect(deleted).toMatchObject({
        currentSlideIndex: 0,
        dirtyDisplay: 1,
        dirtyReason: 'delete slide',
      });
      act(() => {
        jest.advanceTimersByTime(1100);
      });

      expect(editor()).toStrictEqual(deleted);
      expect(slides()).toHaveLength(1);
      expect(markdown).toBe(index ? 'text of alpha' : 'text of slide 2');
    } finally {
      jest.useRealTimers();
    }
  });

  it('still warns that the text is lost when the editor crashed', async () => {
    typeJustNow('typed text');
    hasCrashed = true;
    hasLostEdit = true;
    await clickText('Go to Git Editor');

    expect(modal().meta?.title).toBe('Changes Not Saved');
    expect(slides()[0].content).toBe('text of alpha');
  });
});

describe('a slide with valid text that is not stored yet', () => {
  it.each([
    ['the button', () => choose('New', 'Course')],
    ['the menu', () => choose('course options', 'Create Course')],
  ])('stores the text on Create Course from %s', async (_name, create) => {
    type('typed text');
    await create();

    expect(slides()[0].content).toBe('typed text');
    expect(modal()).toMatchObject({
      type: saveCourseFileBeforeModalId,
      meta: { notify: MessageType.createCourse },
    });
  });
});

it('offers no deletion of the only slide in the lesson tree', async () => {
  const checkDeletion = async (index: number, disabled: string | null) => {
    await run(() =>
      fireEvent.click(screen.getAllByLabelText(/^slide options for /)[index]),
    );
    const item = screen.getByRole('menuitem', { name: 'Delete Slide' });
    expect(item.getAttribute('aria-disabled')).toBe(disabled);
    await run(() => fireEvent.keyDown(item, { key: 'Escape' }));
  };
  expect(screen.getAllByLabelText(/^slide options for /)).toHaveLength(2);
  await checkDeletion(0, null);
  await checkDeletion(1, null);
  await choose('slide options', 'Delete Slide');
  expect(slides()).toHaveLength(1);
  expect(screen.getAllByLabelText(/^slide options for /)).toHaveLength(1);
  await checkDeletion(0, 'true');
});

describe('deleting the open slide with a scenario that is not stored yet', () => {
  const scenario = { uuid: 'scenario-1', name: 'Scenario 1' };

  // Each row names the menu, the text of the slide and the action itself.
  const menus: [string, () => Promise<void>][] = [
    ['toolbar', () => click('Delete Slide')],
    ['lesson tree', () => choose('slide options', 'Delete Slide')],
  ];
  const texts = [
    ['valid', ''],
    ['invalid', '---\ntitle: [\n---\n'],
  ];
  const rows = menus.flatMap(([menu, remove]) =>
    texts.map(([kind, frontmatter]) => ({ menu, kind, frontmatter, remove })),
  );

  it.each(rows)(
    'clears the scenario of the lesson from the $menu with $kind text',
    async ({ frontmatter, remove }) => {
      act(() => {
        store.dispatch(updateScenario({ scenario }));
      });
      type(`${frontmatter}:::scenario\n:::`);
      await remove();

      expect(slides()).toHaveLength(1);
      expect(editor().scenario).toBeUndefined();
      expect(editor().courseData.blocks[0].aus[0]).toMatchObject({
        rangeosScenarioName: undefined,
        rangeosScenarioUUID: undefined,
      });
      expect(modal().type).toBe('');
    },
  );

  it.each(rows)(
    'clears the team scenario from the $menu with $kind text',
    async ({ frontmatter, remove }) => {
      act(() => {
        store.dispatch(updateTeamScenario({ scenario }));
      });
      type(`${frontmatter}:::consoles\n:::`);
      await remove();

      expect(slides()).toHaveLength(1);
      expect(editor().teamScenario).toBeUndefined();
      expect(modal().type).toBe('');
    },
  );
});

describe('a slide that cannot be edited in rich text', () => {
  const rename = (name: string) =>
    act(() =>
      lessons.changeSlideName(name, {
        id: 'slide-0-0-0',
        parent: 'lesson-0-0',
        children: [],
        name: slides()[0].slideTitle,
        block: 0,
        lesson: 0,
        slide: 0,
      }),
    );
  const saveSlide = () => run(() => lessons.saveSlide());

  it('counts as left as it was until its text changes', async () => {
    isUnwritable = true;
    const message = expect.stringContaining('was left as it was');
    expect(lessons.getUnsavedPartMessage()).toEqual(message);

    rename('Tides');
    await saveSlide();
    expect(slides()[0].slideTitle).toBe('Tides');
    expect(lessons.getUnsavedPartMessage()).toEqual(message);

    type('Text from source mode');
    await saveSlide();
    expect(slides()[0].content).toBe('Text from source mode');
    expect(lessons.getUnsavedPartMessage()).toBeUndefined();

    rename('Tides again');
    expect(lessons.getUnsavedPartMessage()).toBeUndefined();
  });
});
