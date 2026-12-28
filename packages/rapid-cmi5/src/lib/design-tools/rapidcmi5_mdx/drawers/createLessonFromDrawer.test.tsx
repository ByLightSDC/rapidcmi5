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
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder, {
  closeCourse,
  updateBlockIndex,
  updateCourseAuData,
  updateCourseData,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../../../state/store/repoManagerReducer';
import { GitContextProvider } from '../../../state/session/GitContext';
import { courseConflictsMessage } from '../../../services/course/messages';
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
jest.mock('../../course-builder/selectors/CourseSelector', () => () => null);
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

it('says why it creates no lesson while the course is closed', async () => {
  const reason = courseConflictsMessage('course');
  act(() => {
    store.dispatch(closeCourse(reason));
  });

  await act(async () => {
    fireEvent.click(screen.getByTestId('create-lesson'));
  });

  // The drawer shows the reason too, so one of the two is the answer.
  expect(await screen.findAllByText(reason)).toHaveLength(2);
  expect(screen.queryByRole('textbox', { name: /Lesson Name/ })).toBeNull();
});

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
  });

  expect(
    await screen.findByText('A lesson with this name already exists'),
  ).toBeTruthy();
});
