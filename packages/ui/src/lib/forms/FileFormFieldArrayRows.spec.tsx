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

function Files({ name }: { name: string }) {
  const formMethods = useForm<FieldValues>({
    defaultValues: { [name]: [{ name: 'first.pdf', path: 'first.pdf' }] },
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

    const buttons = screen.getAllByRole('button', { name: 'Download File' });
    await act(async () => {
      fireEvent.click(buttons[2]);
    });
    expect(download).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'third.pdf' }),
    );
  },
);
