import { act, fireEvent, render, screen } from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer } from '@rapid-cmi5/ui';
import { Provider } from 'react-redux';

import { createNewLessonModalId } from '../../../../state/dialogs/constants';
import { CreateLessonForm } from './CreateLessonForm';

const similarName =
  'A lesson with a similar name already exists in this course';

const renderForm = () => {
  const onCreateLesson = jest.fn();
  render(
    <Provider
      store={configureStore({ reducer: { commonApp: commonAppReducer } })}
    >
      <ThemeProvider
        theme={{ ...createTheme(), button: {}, input: {} } as never}
      >
        <CreateLessonForm
          defaultData={{
            courseName: 'Course',
            repoPath: '/repo',
            coursePath: 'course',
            blockIndex: 0,
            auName: '',
            existingAuNames: ['Other'],
            existingAuFolders: ['lab-1', 'other'],
          }}
          modalObj={{ type: createNewLessonModalId } as never}
          handleCloseModal={jest.fn()}
          handleModalAction={jest.fn()}
          onCreateLesson={onCreateLesson}
        />
      </ThemeProvider>
    </Provider>,
  );
  return onCreateLesson;
};

const enterName = async (name: string) => {
  const input = await screen.findByRole('textbox', { name: /Lesson Name/ });
  await act(async () => {
    fireEvent.change(input, { target: { value: name } });
    if (name) fireEvent.blur(input);
  });
};

const createButton = () => screen.getByRole('button', { name: 'Create' });

it.each(['Lab 1', 'Lab-1', 'LAB 1', 'lab 1!'])(
  'refuses the name %s, which gives the folder of another lesson',
  async (name) => {
    renderForm();
    await enterName(name);

    expect(await screen.findByText(similarName)).toBeTruthy();
    expect(createButton()).toHaveProperty('disabled', true);
  },
);

it('accepts a name with a folder of its own', async () => {
  const onCreateLesson = renderForm();
  await enterName('Lab 2');
  expect(screen.queryByText(similarName)).toBeNull();
  await act(async () => {
    fireEvent.click(createButton());
  });

  expect(onCreateLesson).toHaveBeenCalledWith(
    expect.objectContaining({ auName: 'Lab 2' }),
  );
});

it('still reports a name that is used in the same block', async () => {
  renderForm();
  await enterName('other');

  expect(
    await screen.findByText('A lesson with this name already exists'),
  ).toBeTruthy();
});
