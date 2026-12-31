import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { FieldValues, useForm } from 'react-hook-form';
import { Provider } from 'react-redux';
import { commonAppSlice } from '../redux/commonAppReducer';
import { FormCrudType } from '../redux/utils/types';
import { lightTheme } from '../styles/muiTheme';
import { FileFormFieldArray } from './FileFormFieldArray';

jest.mock('../utility/useToaster', () => ({ useToaster: () => jest.fn() }));

const download = jest.fn();
const store = configureStore({
  reducer: { commonApp: commonAppSlice.reducer },
});

function Files({ name, empty = false }: { name: string; empty?: boolean }) {
  const formMethods = useForm<FieldValues>({
    defaultValues: {
      [name]: empty ? [] : [{ name: 'first.pdf', path: 'first.pdf' }],
    },
  });
  return (
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <FileFormFieldArray
          arrayFieldName={name}
          crudType={FormCrudType.edit}
          downloadHandler={download}
          formMethods={formMethods}
          formState={formMethods.formState}
        />
      </ThemeProvider>
    </Provider>
  );
}

const shownNames = () =>
  screen.getAllByRole<HTMLInputElement>('textbox').map((field) => field.value);

const upload = (name: string) =>
  act(async () => {
    fireEvent.change(screen.getByTestId('file-upload'), {
      target: { files: [new File(['content'], name)] },
    });
  });

it.each(['files', 'attachments'])(
  'shows a file in the list of %s as soon as it is uploaded',
  async (name) => {
    render(<Files name={name} />);
    expect(shownNames()).toEqual(['first.pdf']);

    await upload('second.pdf');
    await upload('third.pdf');
    expect(shownNames()).toEqual(['first.pdf', 'second.pdf', 'third.pdf']);

    const buttons = screen.getAllByRole('button', { name: 'Download' });
    await act(async () => {
      fireEvent.click(buttons[2]);
    });
    expect(download).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'third.pdf' }),
    );
  },
);

it('names the action and explains what the learner can download', async () => {
  render(<Files name="files" empty />);
  expect(screen.getByRole('button', { name: 'Choose file' })).toBeTruthy();
  expect(
    screen.getByText('Choose a file for learners to download.'),
  ).toBeTruthy();
  await upload('guide.pdf');
  expect(
    screen.queryByText('Choose a file for learners to download.'),
  ).toBeNull();
  expect(screen.getByRole('button', { name: 'Download' }).textContent).toBe(
    'Download',
  );
});

it('names the file to remove after a rename and falls back to its position', async () => {
  render(<Files name="files" />);
  await upload('second.pdf');
  const first = screen.getAllByRole('textbox')[0];
  fireEvent.change(first, { target: { value: 'guide.pdf' } });
  expect(screen.getByRole('button', { name: 'Remove guide.pdf' })).toBeTruthy();
  fireEvent.change(first, { target: { value: '' } });
  expect(screen.getByRole('button', { name: 'Remove file 1' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove second.pdf' }));
  expect(shownNames()).toEqual(['']);
});

it('adds a dropped file to the same list as a chosen file', async () => {
  render(<Files name="files" />);
  await act(async () => {
    fireEvent.drop(screen.getByRole('button', { name: 'Choose file' }), {
      dataTransfer: { files: [new File(['content'], 'notes.pdf')] },
    });
  });
  expect(shownNames()).toEqual(['first.pdf', 'notes.pdf']);
});
