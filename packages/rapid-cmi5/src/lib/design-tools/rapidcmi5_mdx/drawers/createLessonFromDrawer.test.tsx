import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import {
  commonAppReducer,
  commonAppTransReducer,
  setModal,
  defaultCourseData,
} from '@rapid-cmi5/ui';
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder, {
  closeCourse,
  openCourse,
  updateBlockIndex,
  updateCourseAuData,
  updateCourseData,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
  unselectCourse,
} from '../../../state/store/repoManagerReducer';
import { GitContextProvider } from '../../../state/session/GitContext';
import {
  createCourseModalId,
  revertCommitModalId,
} from '../../../state/dialogs/constants';
import { ViewModeEnum } from '../../../state/dialogs/CourseBuilderTypes';
import {
  courseConflictsMessage,
  courseUnreadableMessage,
} from '../../../services/course/messages';
import { runExclusiveSave } from '../../../services/course/exclusiveSave';
import { GitOperations } from '../../../services/git/gitOperations';
import { createNewFsInstance } from '../../../services/storage/gitFsInstance';
import { createNewCourseInFs } from '../../../services/course/useCourseOperationsUtils';
import SelectGitDialogs from '../../course-builder/modals/git/SelectGitDialogs';
import { RC5ContextProvider } from '../../../state/course/RC5Context';
import { LessonDrawer } from './LessonDrawer';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  ButtonOptions: () => null,
}));
jest.mock('../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock(
  '../../course-builder/GitViewer/Components/SelectedRepo/DirectoryTree',
  () => () => null,
);
jest.mock(
  '../../course-builder/modals/courses/cmi5PlayerTests/TestInPlayerDialog',
  () => () => null,
);
jest.mock('./components/LessonTree', () => () => null);
jest.mock('./components/LessonTreeNode', () => ({}));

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
const blocks = () => store.getState().courseBuilder.courseData.blocks;
const lessonsByBlock = () =>
  blocks().map(({ blockName, aus }) => [
    blockName,
    aus.map(({ auName, dirPath }) => [auName, dirPath]),
  ]);

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(new Volume());
  const r = { repoName: 'repo', fileSystemType: fsType.inBrowser };
  await new GitOperations(fs).initGitRepo(r);
  await createNewCourseInFs({
    r,
    fsInstance: fs,
    courseTitle: 'Course',
    coursePath: 'course',
    courseAu: 'intro',
    courseDescription: 'Course',
    courseId: 'course',
  });
  store = createStore();
  store.dispatch(setCurrentRepo(r.repoName));
  const theme = {
    ...createTheme(),
    nav: { fill: 'white', icon: 'black' },
    button: {},
    input: {},
  };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <NotificationsProvider>
          <GitContextProvider>
            <RC5ContextProvider>
              <LessonDrawer />
              <SelectGitDialogs />
            </RC5ContextProvider>
          </GitContextProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(store.getState().courseBuilder.courseSource?.basePath).toBe(
      'course',
    ),
  );
  // Selecting the course loads it a second time.
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));

  // None of the block names is the path of the course.
  act(() => {
    const { courseData } = store.getState().courseBuilder;
    const [{ aus }] = courseData.blocks;
    store.dispatch(
      updateCourseData({
        ...courseData,
        blocks: [
          { blockName: 'Module 1', aus },
          {
            blockName: 'Module 2',
            aus: [{ auName: 'Start', dirPath: 'course/start', slides: [] }],
          },
        ],
      }),
    );
    store.dispatch(updateBlockIndex(1));
  });
});

afterEach(() => jest.restoreAllMocks());

const openForm = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId('create-lesson'));
  });
  const input = await screen.findByRole('textbox', { name: /Lesson Name/ });
  await act(async () => {
    fireEvent.change(input, { target: { value: name } });
    if (name) fireEvent.blur(input);
  });
};

const submit = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  });

const isRefused = () =>
  waitFor(() =>
    expect(
      screen.getByText(
        'A lesson with a similar name already exists in this course',
      ),
    ).toBeTruthy(),
  );

it('asks for one confirmation word on Reset without a name error', () => {
  act(() => {
    store.dispatch(
      setModal({
        type: revertCommitModalId,
        name: 'atlas',
        id: null,
        meta: { commitHash: 'abcd' },
      }),
    );
  });
  const input = screen.getByRole('textbox', { name: /Type confirm to reset/ });
  expect(input.getAttribute('aria-invalid')).toBe('false');
  const reset = screen.getByRole('button', { name: 'Reset' });
  expect(reset).toHaveProperty('disabled', true);
  fireEvent.change(input, { target: { value: 'confirm' } });
  expect(reset).toHaveProperty('disabled', false);
});

it('starts a new course without errors and suggests its ID under Advanced', async () => {
  act(() => {
    store.dispatch(
      setModal({ type: createCourseModalId, id: null, name: null, meta: {} }),
    );
  });
  await screen.findByText('New course');
  expect(screen.queryByText(/Field is required/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: /Course ID/ }).value,
  ).toMatch(/^https:\/\/course\/[a-f0-9-]{36}$/);
  await userEvent.type(
    screen.getByRole('textbox', { name: /Course Name/ }),
    '{Enter}',
  );
  await waitFor(() =>
    expect(screen.getAllByText(/Field is required/).length).toBeGreaterThan(0),
  );
});

it('waits for blur before asking for a lesson name', async () => {
  await openForm('');
  expect(screen.getByText('New lesson')).toBeTruthy();
  expect(screen.queryByText('Field is required')).toBeNull();
  fireEvent.blur(screen.getByRole('textbox', { name: /Lesson Name/ }));
  expect(await screen.findByText('Field is required')).toBeTruthy();
});

it('creates the lesson in the current block and under the course', async () => {
  await openForm('Topic');
  await submit();

  await waitFor(() =>
    expect(lessonsByBlock()).toEqual([
      ['Module 1', [['intro', 'course/intro']]],
      [
        'Module 2',
        [
          ['Start', 'course/start'],
          ['Topic', 'course/topic'],
        ],
      ],
    ]),
  );
});

it('creates the lesson with Enter in its name', async () => {
  await openForm('Topic');
  await userEvent.type(
    screen.getByRole('textbox', { name: /Lesson Name/ }),
    '{Enter}',
  );
  await waitFor(() =>
    expect(lessonsByBlock()[1][1]).toContainEqual(['Topic', 'course/topic']),
  );
});

it('refuses the folder of a lesson that is not saved yet', async () => {
  await openForm('My Lab');
  await submit();
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(blocks()[1].aus[1].dirPath).toBe('course/my-lab');
  await openForm('My-Lab');

  await isRefused();
});

it.each(['Intro', 'Renamed'])(
  'refuses the folder and the new name of a lesson in another block (%s)',
  async (name) => {
    // The folder of this lesson gets its new name in the next save.
    act(() => {
      store.dispatch(
        updateCourseAuData({
          blockIndex: 0,
          lessonIndex: 0,
          au: { ...blocks()[0].aus[0], auName: 'Renamed' },
        }),
      );
    });
    await openForm(name);

    await isRefused();
  },
);

it('does not create a lesson while the course is being saved', async () => {
  let finish: () => void = () => undefined;
  const saving = runExclusiveSave(
    () => new Promise<void>((resolve) => (finish = resolve)),
  );
  await openForm('Topic');
  await submit();

  expect(
    await screen.findByText(/The course is already being saved/),
  ).toBeTruthy();
  expect(blocks()[1].aus).toHaveLength(1);

  finish();
  await saving;
  await submit();
  await waitFor(() => expect(blocks()[1].aus).toHaveLength(2));
});

it('offers course creation before adding slides without a course', async () => {
  act(() => {
    store.dispatch(unselectCourse());
    store.dispatch(updateBlockIndex(0));
    store.dispatch(openCourse({ courseData: defaultCourseData, source: null }));
  });
  expect(screen.getByRole('button', { name: 'New course' })).toBeTruthy();
  expect(screen.queryByTestId('course-tree')).toBeNull();
});

it.each([courseConflictsMessage('course'), courseUnreadableMessage('course')])(
  'offers Project Files while a course is closed for %s',
  async (reason) => {
    act(() => {
      store.dispatch(closeCourse(reason));
    });
    const add = screen.getByTestId('create-lesson');
    expect(add).toHaveProperty('disabled', true);
    expect(
      document.getElementById(add.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('Open a course first');
    fireEvent.click(add);
    expect(screen.queryByRole('textbox', { name: /Lesson Name/ })).toBeNull();
    expect(screen.queryByText(reason)).toBeNull();
    expect(reason).toContain('course menu');
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Open Project Files' }),
      );
    });
    await waitFor(() =>
      expect(store.getState().courseBuilder.viewMode).toBe(
        ViewModeEnum.CodeEditor,
      ),
    );
  },
);

it('keeps the typed name when the lessons of the course change', async () => {
  await openForm('Topic');

  // Reading the course again gives an equal copy of its lessons.
  await act(async () => {
    store.dispatch(
      updateCourseData(
        structuredClone(store.getState().courseBuilder.courseData),
      ),
    );
  });

  expect(screen.getByRole('textbox', { name: /Lesson Name/ })).toHaveProperty(
    'value',
    'Topic',
  );
});

it('checks a name against the lessons that arrive before it is typed', async () => {
  await openForm('');
  await act(async () => {
    const { courseData } = store.getState().courseBuilder;
    const [module1, module2] = courseData.blocks;
    store.dispatch(
      updateCourseData({
        ...courseData,
        blocks: [
          module1,
          {
            ...module2,
            aus: [
              ...module2.aus,
              { auName: 'Topic', dirPath: 'course/topic', slides: [] },
            ],
          },
        ],
      }),
    );
  });

  await act(async () => {
    fireEvent.change(screen.getByRole('textbox', { name: /Lesson Name/ }), {
      target: { value: 'Topic' },
    });
    fireEvent.blur(screen.getByRole('textbox', { name: /Lesson Name/ }));
  });

  expect(
    await screen.findByText('A lesson with this name already exists'),
  ).toBeTruthy();
});

it('offers the first lesson in an empty course', async () => {
  act(() => {
    const { courseData } = store.getState().courseBuilder;
    store.dispatch(updateBlockIndex(0));
    store.dispatch(
      updateCourseData({
        ...courseData,
        blocks: [{ blockName: 'Module 1', aus: [] }],
      }),
    );
  });
  expect(screen.getByText('No lessons yet')).toBeTruthy();
  await openForm('Topic');
  await submit();
  await waitFor(() =>
    expect(lessonsByBlock()).toEqual([
      ['Module 1', [['Topic', 'course/topic']]],
    ]),
  );
});
