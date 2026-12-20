import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer, setModal } from '@rapid-cmi5/ui';
import { createFsFromVolume, IFs, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder, {
  changeViewMode,
} from '../../../redux/courseBuilderReducer';
import repoManager, {
  fsType,
  selectCourse,
  setCurrentRepo,
} from '../../../redux/repoManagerReducer';
import { ViewModeEnum } from '../../course-builder/CourseBuilderTypes';
import { GitContextProvider } from '../../course-builder/GitViewer/session/GitContext';
import { GitFS } from '../../course-builder/GitViewer/utils/fileSystem';
import { createNewFsInstance } from '../../course-builder/GitViewer/utils/gitFsInstance';
import { GitOperations } from '../../course-builder/GitViewer/utils/gitOperations';
import { createNewCourseInFs } from '../../course-builder/GitViewer/utils/useCourseOperationsUtils';
import { RC5ContextProvider } from '../contexts/RC5Context';
import { deleteCourseModalId, warningModalId } from './constants';
import RC5Modals from './RC5Modals';

jest.mock('../../course-builder/GitViewer/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock('../../course-builder/modals/git/SelectGitDialogs', () => () => null);
jest.mock(
  '../../course-builder/modals/courses/SaveCourseForm',
  () => () => null,
);

const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

// The buttons read colors that only the theme of the app has.
const theme = createTheme({ button: {}, input: {} } as ThemeOptions);

let store: ReturnType<typeof createStore>;
let fs: GitFS;
let finishDeletion: () => void;

const selected = () =>
  store.getState().repoManager.fileState.selectedCourse?.basePath;

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(new Volume());
  await new GitOperations(fs).initGitRepo(repo);
  for (const name of ['alpha', 'beta']) {
    await createNewCourseInFs({
      r: repo,
      fsInstance: fs,
      courseTitle: name,
      coursePath: name,
      courseAu: 'intro',
      courseDescription: name,
      courseId: name,
    });
  }
  const deleteDir = fs.deleteDir;
  const allowed = new Promise<void>((resolve) => {
    finishDeletion = resolve;
  });
  jest.spyOn(fs, 'deleteDir').mockImplementation(async (...args) => {
    await allowed;
    return deleteDir(...args);
  });

  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(selectCourse({ basePath: 'alpha', courseData: null }));
  render(
    <Provider store={store}>
      <GitContextProvider>
        <RC5ContextProvider>
          <ThemeProvider theme={theme}>
            <RC5Modals />
          </ThemeProvider>
        </RC5ContextProvider>
      </GitContextProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(store.getState().courseBuilder.courseSource?.basePath).toBe('alpha'),
  );
  // This is what the delete button of the drawer does.
  act(() => {
    store.dispatch(
      setModal({
        type: deleteCourseModalId,
        id: null,
        name: 'alpha',
        meta: { title: 'Delete Course', message: '', coursePath: 'alpha' },
      }),
    );
  });
});

afterEach(() => jest.restoreAllMocks());

const button = (name: string) => screen.getByRole('button', { name });

it('stays open without buttons to use until the next course is open', async () => {
  fireEvent.click(button('Delete'));

  expect(await screen.findByText(/is being deleted/)).toBeTruthy();
  expect(button('Delete')).toHaveProperty('disabled', true);
  expect(button('Cancel')).toHaveProperty('disabled', true);
  fireEvent.keyDown(screen.getByTestId(deleteCourseModalId), { key: 'Escape' });
  // Another message does not take the place of this dialog.
  act(() => {
    store.dispatch(setModal({ type: '', id: null, name: null }));
  });
  expect(screen.getByText(/is being deleted/)).toBeTruthy();
  expect(selected()).toBe('alpha');

  finishDeletion();
  await waitFor(() =>
    expect(screen.queryByTestId(deleteCourseModalId)).toBeNull(),
  );
  expect(selected()).toBe('beta');
});

it('closes and shows the reason when the deletion fails', async () => {
  jest
    .spyOn(fs.fs.promises as IFs['promises'], 'rmdir')
    .mockRejectedValue(new Error('Access denied'));
  fireEvent.click(button('Delete'));
  expect(await screen.findByText(/is being deleted/)).toBeTruthy();

  finishDeletion();
  await waitFor(() =>
    expect(screen.queryByTestId(deleteCourseModalId)).toBeNull(),
  );
  expect(screen.getByText('Could not delete this course')).toBeTruthy();
  fireEvent.click(button('Ok'));
  await waitFor(() => expect(screen.queryByTestId(warningModalId)).toBeNull());
  expect(selected()).toBe('alpha');
});

it('deletes nothing when the author cancels', async () => {
  fireEvent.click(button('Cancel'));

  await waitFor(() =>
    expect(screen.queryByTestId(deleteCourseModalId)).toBeNull(),
  );
  expect(fs.deleteDir).not.toHaveBeenCalled();
});
