import { act, fireEvent, render, screen } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createTheme, ThemeProvider } from '@mui/material';
import courseBuilder, {
  openCourse,
  updateDirtyDisplay,
} from '../../../../redux/courseBuilderReducer';
import { GitContext } from '../../GitViewer/session/GitContext';
import { RC5Context } from '../../../rapidcmi5_mdx/contexts/RC5Context';
import { saveCourseFileModalId } from '../../../rapidcmi5_mdx/modals/constants';
import { SaveCourseForm } from './SaveCourseForm';

const explanation = /Discard is not available/;
const createStore = () => configureStore({ reducer: { courseBuilder } });

const renderForm = (
  store: ReturnType<typeof createStore>,
  discardLessonChanges: () => Promise<void>,
) => {
  const handleCloseModal = jest.fn();
  const handleModalAction = jest.fn();
  render(
    <Provider store={store}>
      <ThemeProvider
        theme={{ ...createTheme(), button: {}, input: {} } as never}
      >
        <GitContext.Provider
          value={{ isRepoConnectedToRemote: false } as never}
        >
          <RC5Context.Provider value={{ discardLessonChanges } as never}>
            <SaveCourseForm
              defaultData={{ commit: { commitMessage: 'message' } } as never}
              modalObj={{ type: saveCourseFileModalId } as never}
              handleCloseModal={handleCloseModal}
              handleModalAction={handleModalAction}
            />
          </RC5Context.Provider>
        </GitContext.Provider>
      </ThemeProvider>
    </Provider>,
  );
  return { handleCloseModal, handleModalAction };
};

const discardButton = () => screen.getByRole('button', { name: 'Discard' });

it('discards the changes when the files match the last save', async () => {
  const store = createStore();
  store.dispatch(updateDirtyDisplay({ counter: 2 }));
  const discard = jest.fn().mockResolvedValue(undefined);
  const { handleModalAction } = renderForm(store, discard);

  expect(screen.queryByText(explanation)).toBeNull();
  await act(async () => fireEvent.click(discardButton()));

  expect(discard).toHaveBeenCalled();
  expect(handleModalAction).toHaveBeenCalled();
  expect(store.getState().courseBuilder.dirtyDisplay).toBe(0);
});

it('does not offer Discard after a save that stopped part way', () => {
  const store = createStore();
  store.dispatch(
    openCourse({
      courseData: store.getState().courseBuilder.courseData,
      source: null,
    }),
  );
  store.dispatch({
    type: 'courseBuilder/recordSaveProgress',
    payload: { steps: [], changedFiles: ['course/renamed'] },
  });
  renderForm(store, jest.fn());

  expect(discardButton()).toHaveProperty('disabled', true);
  expect(screen.getByText(explanation)).toBeTruthy();
});

it('shows why the changes could not be discarded and keeps them', async () => {
  const store = createStore();
  store.dispatch(updateDirtyDisplay({ counter: 2 }));
  const { handleModalAction } = renderForm(
    store,
    jest.fn().mockRejectedValue(new Error('Could not read the course')),
  );

  await act(async () => fireEvent.click(discardButton()));

  expect(screen.getByText('Could not read the course')).toBeTruthy();
  expect(handleModalAction).not.toHaveBeenCalled();
  expect(store.getState().courseBuilder.dirtyDisplay).toBe(2);
});
