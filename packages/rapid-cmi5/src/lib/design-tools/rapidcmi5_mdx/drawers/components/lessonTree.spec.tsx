import { useContext } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import {
  type CourseData,
  MoveOnCriteriaEnum,
  Operation,
} from '@rapid-cmi5/cmi5-build-common';
import { commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
import { configureStore } from '@reduxjs/toolkit';
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';
import YAML from 'yaml';

import RC5Modals from '../../../../app/RC5Modals';
import { PartialSaveError } from '../../../../services/course/partialSaveError';
import { GitOperations } from '../../../../services/git/gitOperations';
import { GitFS } from '../../../../services/storage/fileSystem';
import { createNewFsInstance } from '../../../../services/storage/gitFsInstance';
import {
  RC5Context,
  RC5ContextProvider,
} from '../../../../state/course/RC5Context';
import {
  ILessonNode,
  LessonTreeNodeType,
} from '../../../../state/course/lessonNode';
import { useCourseData } from '../../../../state/course/useCourseData';
import { ViewModeEnum } from '../../../../state/dialogs/CourseBuilderTypes';
import {
  GitContext,
  GitContextProvider,
} from '../../../../state/session/GitContext';
import courseBuilder, {
  changeSuggestedLessons,
  changeViewMode,
  openCourse as openCourseData,
  saveSlideContent,
  updateBlockIndex,
  updateCourseData,
} from '../../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  selectCourse,
  setCurrentRepo,
} from '../../../../state/store/repoManagerReducer';
import { SlideMenu } from '../../menu/SlideMenu';
import { LessonDrawer } from '../LessonDrawer';

jest.mock('../../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock(
  '../../../course-builder/GitViewer/Components/SelectedRepo/DirectoryTree',
  () => () => null,
);
jest.mock(
  '../../../course-builder/modals/courses/cmi5PlayerTests/TestInPlayerDialog',
  () => () => null,
);
type DropTarget = Record<
  'hover' | 'drop',
  (item: ILessonNode, monitor: object) => void
>;
/** What each row of the tree gives to drag and drop, by the id of the row. */
const mockRows = new Map<
  unknown,
  DropTarget & { item: ILessonNode; canDrag: boolean }
>();
let mockTarget: DropTarget;
// Drag and drop ships as ES modules, so the tests call its functions directly.
jest.mock('react-dnd', () => ({
  DndProvider: ({ children }: React.PropsWithChildren) => children,
  useDrop: (target: DropTarget) => {
    mockTarget = target;
    return [{}, jest.fn()];
  },
  useDrag: (source: { item: ILessonNode; canDrag: boolean }) => {
    mockRows.set(source.item.id, { ...source, ...mockTarget });
    return [{}, jest.fn()];
  },
}));
jest.mock('react-dnd-html5-backend', () => ({}));

/** The name of a block and its lessons, each with the titles of its slides. */
type Outline = [string, [string, string[]][]][];

const repo = { repoName: 'atlas', fileSystemType: fsType.inBrowser };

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
let showApplied: (path?: string) => void;
let fs: GitFS;
let course: ReturnType<typeof useCourseData>;
let project: React.ContextType<typeof GitContext>;
let lessonActions: React.ContextType<typeof RC5Context>;

const Probe = () => {
  course = useCourseData();
  project = useContext(GitContext);
  lessonActions = useContext(RC5Context);
  return null;
};

const editor = () => store.getState().courseBuilder;

const outline = (): Outline =>
  editor().courseData.blocks.map(({ blockName, aus }) => [
    blockName,
    aus.map(({ auName, slides }) => [
      auName,
      slides.map(({ slideTitle }) => slideTitle),
    ]),
  ]);

const openSlide = () =>
  course.lessonSlides[course.currentSlideIndex]?.slideTitle;

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

/** The row of a lesson or a slide in the tree, without the rows below it. */
const row = (name: string) => {
  const content = screen.getByText(name).closest('[role="treeitem"] > div');
  if (!(content instanceof HTMLElement)) throw new Error(`No row for ${name}`);
  return within(content);
};

const chooseInMenu = async (
  name: string,
  menu: 'lesson options' | 'slide options',
  action: string,
) => {
  await click(
    row(name).getByLabelText(
      menu === 'slide options' ? menu + ' for ' + name : menu,
    ),
  );
  await click(screen.getByText(action));
  if (action === 'Delete Slide')
    await click(screen.getByRole('button', { name: 'Delete' }));
};

const enterName = async (name: string) => {
  const input = screen.getByRole('textbox');
  await act(async () => {
    fireEvent.change(input, { target: { value: name } });
  });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter' });
  });
};

const typeNewLesson = async (name: string) => {
  await click(screen.getByTestId('create-lesson'));
  await act(async () => {
    fireEvent.change(screen.getByRole('textbox', { name: /Lesson Name/ }), {
      target: { value: name },
    });
  });
};

/** Opens a course that has the same folders in another project. */
const openTwin = () => {
  const { courseData } = editor();
  store.dispatch(
    openCourseData({
      courseData,
      source: { repoPath: '/inBrowser/twin', basePath: 'field' },
    }),
  );
};

/** Writes a course in which every slide holds its own title as text. */
async function writeCourse(folder: string, blocks: Outline, courseId: string) {
  const files: [string, string][] = [];
  const courseData = {
    courseTitle: 'Field',
    courseId,
    blocks: blocks.map(([blockName, lessons], i) => ({
      blockName,
      aus: lessons.map(([auName, titles], j) => {
        const dirPath = `${folder}/lesson-${i}-${j}`;
        return {
          auName,
          dirPath,
          slides: titles.map((slideTitle, k) => {
            const filepath = `${dirPath}/slide-${k}.md`;
            files.push([filepath, `# ${slideTitle}`]);
            return { slideTitle, filepath };
          }),
        };
      }),
    })),
  };
  await fs.createFile(repo, `${folder}/RC5.yaml`, YAML.stringify(courseData));
  for (const [path, text] of files) await fs.createFile(repo, path, text);
}

/** Opens another course in the way that the course list does. */
const switchCourse = async (folder: string) => {
  await act(() => project.handleLoadCourse(folder));
  expect(editor().courseSource?.basePath).toBe(folder);
};

async function openCourse(
  blocks: Outline,
  courseId = 'https://example.com/field',
) {
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(new Volume());
  await new GitOperations(fs).initGitRepo(repo);
  await writeCourse('field', blocks, courseId);
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(selectCourse({ basePath: 'field', courseData: null }));
  const theme = {
    ...createTheme(),
    nav: { fill: 'white', icon: 'black' },
    button: {},
    input: {},
  };
  const page = (appliedPath?: string) => (
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <NotificationsProvider>
          <GitContextProvider>
            <RC5ContextProvider>
              <Probe />
              <LessonDrawer
                suggested={
                  appliedPath
                    ? {
                        appliedPath,
                        reviewing: false,
                        rows: null,
                        onOpenSlide: () => undefined,
                      }
                    : undefined
                }
              />
              <SlideMenu />
              <RC5Modals />
            </RC5ContextProvider>
          </GitContextProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>
  );
  const view = render(page());
  await waitFor(() => expect(editor().courseSource?.basePath).toBe('field'));
  // Selecting the course loads it a second time.
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(outline()).toEqual(blocks);
  showApplied = (path) => view.rerender(page(path));
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('a course with one block', () => {
  const oneBlock: Outline = [
    [
      'North',
      [
        ['Map', ['Lake', 'River']],
        ['Trail', ['Hill', 'Peak']],
      ],
    ],
  ];

  beforeEach(() => openCourse(oneBlock));

  it('offers every action on every lesson and slide', async () => {
    expect(
      screen.getAllByRole('treeitem').map((item) => item.textContent),
    ).toEqual([
      'Map1Lake2RiverAdd slide',
      '1Lake',
      '2River',
      'Trail1Hill2PeakAdd slide',
      '1Hill',
      '2Peak',
    ]);
    expect(screen.getAllByLabelText('lesson options')).toHaveLength(2);
    expect(screen.getAllByLabelText(/^slide options for /)).toHaveLength(4);
    expect(row('Map').queryByRole('img')).toBeNull();
    await click(row('Map').getByLabelText('lesson options'));
    expect(screen.getByText('Current lesson')).toBeTruthy();
    expect(screen.getAllByLabelText('add slide')).toHaveLength(1);
  });

  it('keeps the outline open after undoing an added lesson', async () => {
    await click(screen.getByText('Trail'));
    expect(screen.queryByText('Hill')).toBeNull();
    const first = editor().courseData.blocks[0].aus[0];
    const added = {
      ...first,
      auName: 'Camp',
      dirPath: 'field/camp',
      slides: [
        {
          ...first.slides[0],
          slideTitle: 'Tent',
          filepath: 'field/camp/tent.md',
        },
      ],
    };
    const position = { blockIndex: 0, at: [2] };
    act(() => {
      store.dispatch(
        changeSuggestedLessons({ ...position, add: [added], remove: [] }),
      );
    });
    showApplied(added.dirPath);
    expect(screen.getByText('Tent')).toBeTruthy();
    await click(screen.getByText('Camp'));
    showApplied(added.dirPath);
    expect(screen.queryByText('Tent')).toBeNull();
    await click(screen.getByText('Camp'));
    act(() => {
      store.dispatch(
        changeSuggestedLessons({
          ...position,
          add: [],
          remove: [added],
          returnTo: first.slides[0].filepath,
        }),
      );
    });
    showApplied();
    expect(screen.queryByText('Camp')).toBeNull();
    showApplied();
    expect(screen.queryByText('Hill')).toBeNull();
    expect(screen.getByText('Lake')).toBeTruthy();
  });

  it('moves the open slide down and back from its menu', async () => {
    await chooseInMenu('Lake', 'slide options', 'Move down');
    expect(outline()[0][1][0]).toEqual(['Map', ['River', 'Lake']]);
    expect(openSlide()).toBe('Lake');
    await chooseInMenu('Lake', 'slide options', 'Move up');
    expect(outline()).toEqual(oneBlock);
    expect(openSlide()).toBe('Lake');
  });

  it('moves a lesson without changing the open slide', async () => {
    await chooseInMenu('Trail', 'lesson options', 'Move up');
    expect(outline()[0][1].map(([name]) => name)).toEqual(['Trail', 'Map']);
    expect(openSlide()).toBe('Lake');
    await chooseInMenu('Trail', 'lesson options', 'Move down');
    expect(outline()).toEqual(oneBlock);
  });

  it('inserts after the chosen slide in another lesson', async () => {
    await chooseInMenu('Hill', 'slide options', 'Add slide after');
    await waitFor(() =>
      expect(outline()[0][1][1]).toEqual([
        'Trail',
        ['Hill', 'Slide 2', 'Peak'],
      ]),
    );
  });

  it('adds a slide below another expanded lesson', async () => {
    await click(screen.getByRole('button', { name: 'Add slide to Trail' }));
    await waitFor(() =>
      expect(outline()[0][1][1]).toEqual([
        'Trail',
        ['Hill', 'Peak', 'Slide 3'],
      ]),
    );
  });

  it('changes a lesson that is not open', async () => {
    await chooseInMenu('Trail', 'lesson options', 'Rename Lesson');
    await enterName('Walk');
    await chooseInMenu('Peak', 'slide options', 'Rename Slide');
    await enterName('Summit');
    await chooseInMenu('Hill', 'slide options', 'Delete Slide');

    expect(openSlide()).toBe('Lake');
    expect(outline()).toEqual([
      [
        'North',
        [
          ['Map', ['Lake', 'River']],
          ['Walk', ['Summit']],
        ],
      ],
    ]);
  });

  it('refuses the name of another lesson', async () => {
    await chooseInMenu('Trail', 'lesson options', 'Rename Lesson');
    await enterName('map');

    expect(
      screen.getByText('A lesson with this name already exists'),
    ).toBeTruthy();
    expect(outline()).toEqual(oneBlock);
  });
});

it('shows a course that has the id of a lesson in the tree', async () => {
  await openCourse([['North', [['Map', ['Lake']]]]], 'lesson-0-0');

  expect(screen.queryByTestId('lesson-tree-error')).toBeNull();
  expect(row('Map').getByLabelText('lesson options')).toBeTruthy();
});

it('explains why the only lesson cannot be deleted', async () => {
  await openCourse([['North', [['Map', ['Lake']]]]]);
  await click(row('Map').getByLabelText('lesson options'));
  const lesson = screen.getByRole('menuitem', { name: 'Delete Lesson' });
  expect(lesson.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByText('A course needs at least one lesson')).toBeTruthy();
});

it('explains why a section must keep its only lesson', async () => {
  await openCourse([
    ['North', [['Map', ['Lake']]]],
    ['South', [['Path', ['Hill']]]],
  ]);
  await click(row('Map').getByLabelText('lesson options'));
  expect(
    screen.getByText('This is the only lesson in this section'),
  ).toBeTruthy();
});

it('announces an untitled slide by the label used to move it', async () => {
  await openCourse([['North', [['Map', ['', 'River']]]]]);
  await chooseInMenu('Slide 1', 'slide options', 'Move down');
  expect(
    await screen.findByText('Slide 1 moved to position 2 of 2.'),
  ).toBeTruthy();
  expect(
    row('Slide 2').getByLabelText('slide options for Slide 2'),
  ).toBeTruthy();
  expect(openSlide()).toBe('');
});

it('opens an older untitled slide with a label the author can rename', async () => {
  await openCourse([['North', [['Map', ['']]]]]);
  await chooseInMenu('Slide 1', 'slide options', 'Rename Slide');
  await enterName('Lake');
  expect(openSlide()).toBe('Lake');
});

describe('Delete Slide in the menu of a slide', () => {
  const deleteItem = async (slide: string) => {
    await click(row(slide).getByLabelText('slide options for ' + slide));
    return screen.getByRole('menuitem', { name: 'Delete Slide' });
  };

  it('keeps an untitled slide when its deletion from the toolbar is cancelled', async () => {
    await openCourse([['North', [['Map', ['', 'River']]]]]);
    await click(screen.getByLabelText('Delete Slide'));
    expect(screen.getByRole('dialog').textContent).toContain('Slide 1');
    await click(screen.getByRole('button', { name: 'Cancel' }));
    expect(outline()[0][1][0][1]).toEqual(['', 'River']);
  });

  it('does not delete the replacement when the slide moves during confirmation', async () => {
    await openCourse([['North', [['Map', ['Lake', 'River']]]]]);
    await click(await deleteItem('River'));
    act(() => {
      course.handleReorderSlide(0, 0, 1, 0);
    });
    await click(screen.getByRole('button', { name: 'Delete' }));
    expect(outline()[0][1][0][1]).toEqual(['River', 'Lake']);
  });

  it('skips a default name left after a deletion without changing author titles', async () => {
    await openCourse([['North', [['Map', ['Slide 2']]]]]);
    await click(screen.getByLabelText('add slide'));
    await waitFor(() => expect(openSlide()).toBe('Slide 3'));
    await click(screen.getByLabelText('Add Slide'));
    await waitFor(() => expect(openSlide()).toBe('Slide 4'));
    expect(outline()[0][1][0][1]).toEqual(['Slide 2', 'Slide 3', 'Slide 4']);
  });

  it('is disabled on the only slide of a lesson', async () => {
    await openCourse([['North', [['Map', ['Lake']]]]]);

    const item = await deleteItem('Lake');
    expect(item.getAttribute('aria-disabled')).toBe('true');

    // Code can click an item that a mouse and the keyboard cannot reach.
    await click(item);
    expect(outline()).toEqual([['North', [['Map', ['Lake']]]]]);
  });

  it('removes the slide that was chosen from a lesson with two', async () => {
    await openCourse([['North', [['Map', ['Lake', 'River']]]]]);
    const item = await deleteItem('River');
    expect(item.getAttribute('aria-disabled')).toBeNull();

    await click(item);
    const question = screen.getByRole('dialog');
    expect(question.textContent).toContain('River');
    expect(outline()[0][1][0][1]).toEqual(['Lake', 'River']);
    await click(screen.getByRole('button', { name: 'Delete' }));

    expect(outline()).toEqual([['North', [['Map', ['Lake']]]]]);
  });
});

describe('a course with two blocks', () => {
  // The second block has more lessons than the first one, and an equal lesson name.
  const north: Outline[number] = ['North', [['Map', ['Lake', 'River']]]];
  const twoBlocks: Outline = [
    north,
    [
      'South',
      [
        ['Map', ['Hill', 'Peak']],
        ['Trail', ['Oak', 'Pine']],
      ],
    ],
  ];

  beforeEach(async () => {
    await openCourse(twoBlocks);
  });

  it('offers actions only in the open block', async () => {
    expect(openSlide()).toBe('Lake');
    expect(screen.getAllByLabelText('lesson options')).toHaveLength(1);
    expect(screen.getAllByLabelText(/^slide options for /)).toHaveLength(2);
    expect(
      screen
        .getAllByText('Map')
        .filter(
          (name) =>
            name.closest('[role="treeitem"]')?.getAttribute('aria-current') ===
            'true',
        ),
    ).toHaveLength(1);

    await click(screen.getByText('Oak'));

    expect(openSlide()).toBe('Oak');
    expect(screen.getAllByLabelText('lesson options')).toHaveLength(2);
    expect(screen.getAllByLabelText(/^slide options for /)).toHaveLength(4);
    await click(row('Trail').getByLabelText('lesson options'));
    expect(screen.getByText('Current lesson')).toBeTruthy();
  });

  describe('with a slide of the second block open', () => {
    beforeEach(async () => {
      await click(screen.getByText('Oak'));
      expect(openSlide()).toBe('Oak');
    });

    const actions: [string, () => Promise<void>, [string, string[]][]][] = [
      [
        'Rename Slide',
        async () => {
          await chooseInMenu('Pine', 'slide options', 'Rename Slide');
          await enterName('Birch');
        },
        [
          ['Map', ['Hill', 'Peak']],
          ['Trail', ['Oak', 'Birch']],
        ],
      ],
      [
        'Delete Slide',
        () => chooseInMenu('Hill', 'slide options', 'Delete Slide'),
        [
          ['Map', ['Peak']],
          ['Trail', ['Oak', 'Pine']],
        ],
      ],
      [
        'Rename Lesson',
        async () => {
          await chooseInMenu('Trail', 'lesson options', 'Rename Lesson');
          await enterName('Walk');
        },
        [
          ['Map', ['Hill', 'Peak']],
          ['Walk', ['Oak', 'Pine']],
        ],
      ],
      [
        'Delete Lesson',
        async () => {
          await chooseInMenu('Trail', 'lesson options', 'Delete Lesson');
          await click(screen.getByRole('button', { name: 'Delete' }));
        },
        [['Map', ['Hill', 'Peak']]],
      ],
      [
        'Add Slide',
        () => click(screen.getByLabelText('add slide')),
        [
          ['Map', ['Hill', 'Peak']],
          ['Trail', ['Oak', 'Pine', 'Slide 3']],
        ],
      ],
    ];

    it.each(actions)(
      '%s changes only that block',
      async (_, change, lessons) => {
        await change();

        // A new slide is stored after a free file name was found for it.
        await waitFor(() =>
          expect(outline()).toEqual([north, ['South', lessons]]),
        );
      },
    );

    it('Move On Criteria changes only that lesson', async () => {
      await chooseInMenu('Trail', 'lesson options', 'Move On Criteria');
      expect(
        screen.getByRole('combobox', { name: /Move On Criteria/i }),
      ).toBeTruthy();
      fireEvent.mouseDown(
        screen.getByRole('combobox', { name: /Move On Criteria/i }),
      );
      await click(screen.getByRole('option', { name: 'Completed and passed' }));
      await click(screen.getByRole('button', { name: 'Save' }));

      expect(
        editor().courseData.blocks.map(({ aus }) =>
          aus.map(({ moveOnCriteria }) => moveOnCriteria),
        ),
      ).toEqual([
        [undefined],
        [undefined, MoveOnCriteriaEnum.CompletedAndPassed],
      ]);
    });
  });
});

describe('dragging in a course with two blocks', () => {
  const lessons: Outline[number][1] = [
    ['Map', ['Lake']],
    ['Trail', ['Oak']],
  ];

  const dragged = (id: string) => {
    const found = mockRows.get(id);
    if (!found) throw new Error(`No row ${id}`);
    return found;
  };
  /** Moves one row over another one, or drops it there. */
  const drag = (action: 'hover' | 'drop', from: string, to: string) =>
    act(() =>
      dragged(to)[action](dragged(from).item, {
        getClientOffset: () => ({ x: 0, y: 0 }),
      }),
    );

  beforeEach(async () => {
    mockRows.clear();
    await openCourse([
      ['North', lessons],
      ['South', lessons],
    ]);
  });

  it('starts only from the rows of the open block', () => {
    const canDrag = [0, 1].map((block) => dragged(`lesson-${block}-0`).canDrag);
    expect(canDrag).toEqual([true, false]);
  });

  it('moves a lesson only in the open block', () => {
    const before = outline();
    drag('drop', 'lesson-1-0', 'lesson-1-1');
    expect(outline()).toEqual(before);
    drag('drop', 'lesson-0-0', 'lesson-1-1');
    expect(outline()).toEqual(before);

    drag('drop', 'lesson-0-0', 'lesson-0-1');
    expect(outline()).toEqual([
      ['North', [lessons[1], lessons[0]]],
      ['South', lessons],
    ]);
  });

  it('shows a place for the lesson only in its block', () => {
    const tree = screen.getByTestId('course-tree');
    const before = tree.innerHTML;
    drag('hover', 'lesson-0-0', 'lesson-1-1');
    expect(tree.innerHTML).toBe(before);

    drag('hover', 'lesson-0-0', 'lesson-0-1');
    expect(tree.innerHTML).not.toBe(before);
  });
});

describe('while Add Slide looks for a free file name', () => {
  const blocks: Outline = [
    [
      'North',
      [
        ['Map', ['Lake']],
        ['Coast', ['Reef']],
      ],
    ],
    ['South', [['Trail', ['Hill', 'Peak']]]],
  ];
  let release: () => void;

  beforeEach(async () => {
    await openCourse(blocks);

    const { stat } = fs.fs.promises;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const isHeld = new Promise<void>((resolve) => {
      jest
        .spyOn(fs.fs.promises, 'stat')
        .mockImplementation(async (...args: unknown[]) => {
          if (String(args[0]).endsWith('/lesson-0-0/slide-2.md')) {
            resolve();
            await gate;
          }
          return Reflect.apply(stat, fs.fs.promises, args);
        });
    });
    await click(row('Map').getByLabelText('add slide'));
    await isHeld;
  });

  const finish = () =>
    act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

  it('keeps the slide open that was opened in another block', async () => {
    await click(screen.getByText('Hill'));
    await finish();
    act(() => {
      store.dispatch(saveSlideContent({ position: 0, content: 'new text' }));
    });

    expect(openSlide()).toBe('Hill');
    expect(
      editor().courseData.blocks[1].aus[0].slides.map(({ content }) => content),
    ).toEqual(['new text', '# Peak']);
    expect(outline()).toEqual([
      [
        'North',
        [
          ['Map', ['Lake', 'Slide 2']],
          ['Coast', ['Reef']],
        ],
      ],
      blocks[1],
    ]);
  });

  it('adds nothing after the lesson got another place', async () => {
    act(() => course.handleReorderLesson(0, 1));
    const moved = outline();
    expect(moved).not.toEqual(blocks);
    await finish();

    expect(outline()).toEqual(moved);
    expect(screen.getByText(/slide was not added/)).toBeTruthy();
  });

  it('adds nothing to another course that was opened', async () => {
    const other: Outline = [['East', [['Harbour', ['Pier']]]]];
    await writeCourse('other', other, 'https://example.com/other');
    await switchCourse('other');
    await finish();

    expect(outline()).toEqual(other);
    expect(screen.getByText(/slide was not added/)).toBeTruthy();
  });
});

describe.each([
  ['in the tree', () => row('Map').getByLabelText('add slide')],
  ['above the slide', () => screen.getByLabelText('Add Slide')],
])('while Add Slide %s waits and two lessons share a folder', (_, button) => {
  let release: () => void;

  beforeEach(async () => {
    await openCourse([
      [
        'North',
        [
          ['Map', ['Lake']],
          ['Coast', ['Reef']],
        ],
      ],
    ]);
    act(() => {
      const { courseData } = editor();
      const [block] = courseData.blocks;
      const [map, coast] = block.aus;
      store.dispatch(
        updateCourseData({
          ...courseData,
          blocks: [
            { ...block, aus: [map, { ...coast, dirPath: map.dirPath }] },
          ],
        }),
      );
    });
    const { stat } = fs.fs.promises;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const isHeld = new Promise<void>((resolve) => {
      jest
        .spyOn(fs.fs.promises, 'stat')
        .mockImplementation(async (...args: unknown[]) => {
          if (String(args[0]).endsWith('/lesson-0-0/slide-2.md')) {
            resolve();
            await gate;
          }
          return Reflect.apply(stat, fs.fs.promises, args);
        });
    });
    await click(button());
    await isHeld;
  });

  const finish = () =>
    act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

  it('adds the slide when nothing else happened', async () => {
    await finish();

    expect(outline()[0][1]).toEqual([
      ['Map', ['Lake', 'Slide 2']],
      ['Coast', ['Reef']],
    ]);
  });

  it.each([
    ['moved', () => course.handleReorderLesson(0, 1)],
    ['deleted', () => lessonActions.deleteLesson(0)],
    [
      'given another folder',
      () => {
        const { courseData } = editor();
        const [block] = courseData.blocks;
        const [map, ...others] = block.aus;
        store.dispatch(
          updateCourseData({
            ...courseData,
            blocks: [
              {
                ...block,
                aus: [{ ...map, dirPath: 'field/chart' }, ...others],
              },
            ],
          }),
        );
      },
    ],
    ['replaced by the one of another project', openTwin],
  ])('adds nothing after the lesson was %s', async (_name, change) => {
    act(change);
    const changed = outline();
    await finish();

    expect(outline()).toEqual(changed);
    expect(screen.getByText(/slide was not added/)).toBeTruthy();
  });
});

it.each([
  ['a save', false],
  ['a save that stopped before the course file', true],
])(
  'returns to the open lesson after %s gave its folder to another one',
  async (_, isStopped) => {
    await openCourse([
      ['North', [['Map', ['Lake']]]],
      ['South', [['Trail', ['Hill']]]],
    ]);
    const save = () =>
      act(async () => {
        await lessonActions.saveCourseFile();
      });
    await save();
    await click(screen.getByText('Hill'));
    await chooseInMenu('Trail', 'lesson options', 'Rename Lesson');
    await enterName('Map');
    await click(screen.getByText('Lake'));
    await act(async () => {
      lessonActions.changeLessonName('Chart', {
        id: 'lesson-0-0',
        name: 'Map',
        type: LessonTreeNodeType.Lesson,
        block: 0,
        lesson: 0,
        children: [],
        parent: null,
      });
    });
    if (isStopped) {
      const { writeFile } = fs.fs.promises;
      const spy = jest
        .spyOn(fs.fs.promises, 'writeFile')
        .mockImplementation(async (...args: unknown[]) => {
          if (String(args[0]).includes('RC5.yaml')) throw new Error('No space');
          return Reflect.apply(writeFile, fs.fs.promises, args);
        });
      let error: unknown;
      await act(async () => {
        error = await lessonActions.saveCourseFile().catch((reason) => reason);
      });
      expect(error).toBeInstanceOf(PartialSaveError);
      spy.mockRestore();
    }
    await save();

    expect(editor().courseData.blocks.map(({ aus }) => aus[0].dirPath)).toEqual(
      ['field/chart', 'field/map'],
    );
    const mountedPath = editor().currentAuPath;

    await writeCourse(
      'other',
      [['East', [['Harbour', ['Pier']]]]],
      'https://example.com/other',
    );
    await switchCourse('other');
    expect(openSlide()).toBe('Pier');
    await switchCourse('field');
    expect(openSlide()).toBe('Lake');
    expect(mountedPath).toBe('field/chart');
  },
);

describe('two blocks with one name', () => {
  const blocks: Outline = [
    ['Unit', [['Map', ['Lake']]]],
    ['Unit', [['Trail', ['Hill']]]],
  ];

  beforeEach(async () => {
    await openCourse(blocks);
    await click(screen.getByText('Hill'));
    expect(openSlide()).toBe('Hill');
  });

  it('checks a new name against the lessons of the open block', async () => {
    await typeNewLesson('Trail');
    fireEvent.blur(screen.getByRole('textbox', { name: /Lesson Name/ }));

    expect(
      await screen.findByText('A lesson with this name already exists'),
    ).toBeTruthy();
  });

  it('adds a lesson to the open block', async () => {
    await typeNewLesson('Camp');
    await click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() =>
      expect(outline()).toEqual([
        blocks[0],
        [
          'Unit',
          [
            ['Trail', ['Hill']],
            ['Camp', ['Slide 1']],
          ],
        ],
      ]),
    );
    expect(openSlide()).toBe('Slide 1');
  });

  it.each([-1, 2])('refuses a lesson for block %s', async (blockIndex) => {
    let failure: unknown;
    await act(async () => {
      failure = await course
        .handleCreateLesson({
          auName: 'Camp',
          blockIndex,
          courseName: 'field',
          repoPath: editor().courseSource?.repoPath ?? '',
          coursePath: 'field',
        })
        .catch((error: unknown) => error);
    });

    expect(failure).toEqual(new Error(`Invalid blockIndex ${blockIndex}`));
    expect(outline()).toEqual(blocks);
    expect(openSlide()).toBe('Hill');
  });

  it.each([
    [-1, 0],
    [2, 0],
    [0, 1],
    [0, -1],
  ])('refuses to open lesson %s %s', (blockIndex, auIndex) => {
    act(() => course.changeLesson(blockIndex, auIndex, 0));

    expect(openSlide()).toBe('Hill');
    expect(editor().currentBlockIndex).toBe(1);
  });
});

it('keeps the slide open that was chosen in the tree when a later lesson is deleted', async () => {
  await openCourse([
    [
      'North',
      [
        ['Map', ['Lake', 'River']],
        ['Coast', ['Reef']],
        ['Trail', ['Hill']],
      ],
    ],
  ]);
  await click(screen.getByText('River'));
  await click(screen.getByText('Hill'));
  await click(screen.getByText('Lake'));
  await chooseInMenu('Coast', 'lesson options', 'Delete Lesson');
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));

  expect(openSlide()).toBe('Lake');
});

describe('the form for a new lesson', () => {
  const field: Outline = [['North', [['Map', ['Lake']]]]];
  const other: Outline = [['East', [['Harbour', ['Pier']]]]];
  const create = () => click(screen.getByRole('button', { name: 'Create' }));

  beforeEach(async () => {
    await openCourse(field);
    await writeCourse('other', other, 'https://example.com/other');
    await typeNewLesson('Forest');
  });

  it('adds nothing to another course that was opened behind it', async () => {
    await switchCourse('other');
    const before = editor();
    await create();

    expect(
      await screen.findByText(/lesson was not created/, {
        selector: '[role="alert"] *',
      }),
    ).toBeTruthy();
    expect(outline()).toEqual(other);
    expect(editor()).toEqual(before);
  });

  it('adds nothing to the course with the same folder in another project', async () => {
    act(openTwin);
    await create();

    expect(outline()).toEqual(field);
  });

  it('adds nothing to another course that opens while a folder is looked for', async () => {
    const { stat } = fs.fs.promises;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const isHeld = new Promise<void>((resolve) => {
      jest
        .spyOn(fs.fs.promises, 'stat')
        .mockImplementation(async (...args: unknown[]) => {
          if (String(args[0]).endsWith('/field/forest')) {
            resolve();
            await gate;
          }
          return Reflect.apply(stat, fs.fs.promises, args);
        });
    });
    await create();
    await isHeld;
    act(() => {
      const { courseData, courseSource } = editor();
      if (!courseSource) throw new Error('No course is open');
      const [block] = courseData.blocks;
      store.dispatch(
        openCourseData({
          courseData: {
            ...courseData,
            blocks: [{ ...block, blockName: 'East' }],
          },
          source: { ...courseSource, basePath: 'other' },
        }),
      );
    });
    const before = editor();
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(editor()).toEqual(before);
  });

  it('still adds the lesson when its course was read again', async () => {
    await switchCourse('field');
    await create();

    await waitFor(() =>
      expect(outline()).toEqual([
        [
          'North',
          [
            ['Map', ['Lake']],
            ['Forest', ['Slide 1']],
          ],
        ],
      ]),
    );
  });
});

describe('a course whose file changes the blocks', () => {
  const north: Outline[number] = [
    'North',
    [
      ['Map', ['Lake']],
      ['Coast', ['Reef']],
    ],
  ];
  const south: Outline[number] = [
    'South',
    [
      ['Trail', ['Hill']],
      ['Walk', ['Oak']],
    ],
  ];
  /** Changes the blocks in the file of the course, without the editor. */
  const changeFile = async (change: (blocks: CourseData['blocks']) => void) => {
    const courseData = structuredClone(editor().courseData);
    change(courseData.blocks);
    await fs.createFile(repo, 'field/RC5.yaml', YAML.stringify(courseData));
  };
  const create = () => click(screen.getByRole('button', { name: 'Create' }));
  const openHill = async () => {
    await click(screen.getByText('Hill'));
    expect(openSlide()).toBe('Hill');
  };
  const confirmDelete = () =>
    click(screen.getByRole('button', { name: 'Delete' }));

  beforeEach(() => openCourse([north, south]));

  it('deletes the chosen lesson when two blocks have a lesson in one folder', async () => {
    await changeFile(([first, second]) => {
      second.aus[0].dirPath = first.aus[0].dirPath;
    });
    await switchCourse('field');
    await openHill();
    await chooseInMenu('Walk', 'lesson options', 'Delete Lesson');
    await confirmDelete();

    expect(outline()).toEqual([north, ['South', [['Trail', ['Hill']]]]]);
    expect(editor().courseOperations).toEqual({
      'field/lesson-1-1': Operation.Delete,
    });
    expect(openSlide()).toBe('Hill');
  });

  it.each<[string, (blocks: CourseData['blocks']) => void]>([
    ['its blocks in another order', (blocks) => blocks.reverse()],
    [
      'another name of the block',
      ([, block]) => {
        block.blockName = 'West';
      },
    ],
    [
      'another name of the lesson',
      ([, block]) => {
        block.aus[1].auName = 'Path';
      },
    ],
    [
      'another folder of the lesson',
      ([, block]) => {
        block.aus[1].dirPath = 'field/path';
      },
    ],
  ])('deletes nothing when it was read again with %s', async (_, change) => {
    await openHill();
    await chooseInMenu('Walk', 'lesson options', 'Delete Lesson');
    await changeFile(change);
    await switchCourse('field');
    const before = outline();
    await confirmDelete();

    expect(await screen.findByText(/lesson was not deleted/)).toBeTruthy();
    expect(outline()).toEqual(before);
    expect(editor().courseOperations).toEqual({});
  });

  it.each([
    ['another block', () => store.dispatch(updateBlockIndex(0))],
    ['the course with the same folder in another project', openTwin],
  ])('deletes nothing when %s was opened', async (_, open) => {
    await openHill();
    await chooseInMenu('Walk', 'lesson options', 'Delete Lesson');
    act(() => {
      open();
    });
    await confirmDelete();

    expect(await screen.findByText(/lesson was not deleted/)).toBeTruthy();
    expect(outline()).toEqual([north, south]);
  });

  it('deletes the lesson when the course was read again unchanged', async () => {
    await openHill();
    await chooseInMenu('Walk', 'lesson options', 'Delete Lesson');
    await switchCourse('field');
    await confirmDelete();

    expect(outline()).toEqual([north, ['South', [['Trail', ['Hill']]]]]);
  });

  it.each<[string, (blocks: CourseData['blocks']) => void]>([
    ['its blocks in another order', (blocks) => blocks.reverse()],
    ['the open block removed', (blocks) => blocks.pop()],
  ])('adds nothing when it was read again with %s', async (_, change) => {
    await openHill();
    await typeNewLesson('Path');
    await changeFile(change);
    await switchCourse('field');
    const before = outline();
    await create();

    expect(
      await screen.findByText(/not created, because its block was changed/, {
        selector: '[role="alert"] *',
      }),
    ).toBeTruthy();
    expect(outline()).toEqual(before);
  });

  it('adds nothing when the form was opened while the blocks were read in another order', async () => {
    await openHill();
    await changeFile((blocks) => blocks.reverse());
    const { readFile } = fs.fs.promises;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    jest
      .spyOn(fs.fs.promises, 'readFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (String(args[0]).endsWith('/field/RC5.yaml')) await gate;
        return Reflect.apply(readFile, fs.fs.promises, args);
      });
    let read: Promise<unknown> = Promise.resolve();
    await act(async () => {
      read = project.handleLoadCourse('field');
    });
    await typeNewLesson('Path');
    await act(async () => {
      release();
      await read;
    });
    await create();

    expect(outline()).toEqual([south, north]);
  });

  it('adds the lesson when a save moved the folders of its block', async () => {
    await openHill();
    await typeNewLesson('Path');
    await act(async () => {
      await lessonActions.saveCourseFile();
    });
    expect(editor().courseData.blocks[1].aus[0].dirPath).toBe('field/trail');
    await create();

    await waitFor(() =>
      expect(outline()).toEqual([
        north,
        ['South', [...south[1], ['Path', ['Slide 1']]]],
      ]),
    );
  });
});

it('returns to the next lesson after a save gave the folder of a deleted one to another block', async () => {
  await openCourse([
    [
      'North',
      [
        ['Map', ['Lake']],
        ['Coast', ['Reef']],
      ],
    ],
    ['South', [['Trail', ['Hill']]]],
  ]);
  const save = () =>
    act(async () => {
      await lessonActions.saveCourseFile();
    });
  await save();
  await click(screen.getByText('Hill'));
  await chooseInMenu('Trail', 'lesson options', 'Rename Lesson');
  await enterName('Map');
  await click(screen.getByText('Lake'));
  act(() => lessonActions.deleteLesson(0));
  await save();

  expect(editor().courseData.blocks[1].aus[0].dirPath).toBe('field/map');
  expect(openSlide()).toBe('Reef');
  expect(editor().currentAuPath).toBe('field/coast');

  await writeCourse(
    'other',
    [['East', [['Harbour', ['Pier']]]]],
    'https://example.com/other',
  );
  await switchCourse('other');
  await switchCourse('field');
  expect(openSlide()).toBe('Reef');
});
