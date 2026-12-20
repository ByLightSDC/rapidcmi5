import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import { fireEvent, render, screen } from '@testing-library/react';
import { FieldValues, useForm, UseFormReturn } from 'react-hook-form';
import { Provider } from 'react-redux';

import { commonAppSlice } from '../redux/commonAppReducer';
import { lightTheme } from '../styles/muiTheme';
import { FormFieldArray } from './FormFieldArray';

let formMethods: UseFormReturn;

const TestForm = () => {
  formMethods = useForm<FieldValues>({
    defaultValues: { tags: ['a', 'b', 'c'] },
  });
  return (
    <FormFieldArray
      allowReOrder={true}
      arrayFieldName="tags"
      defaultValues=""
      errors={{}}
      formMethods={formMethods}
    />
  );
};

const dropOnRow = (index: number) => {
  const row = screen.getByTestId(`tags_${index}`);
  fireEvent.dragOver(row);
  fireEvent.drop(row);
};

const getHandle = (index: number) =>
  screen
    .getByTestId(`tags_${index}`)
    .querySelector('[draggable="true"]') as HTMLElement;

describe('FormFieldArray reorder', () => {
  beforeEach(() => {
    const store = configureStore({
      reducer: { commonApp: commonAppSlice.reducer },
    });
    render(
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>
          <TestForm />
        </ThemeProvider>
      </Provider>,
    );
    fireEvent.click(document.getElementById('reorder-button') as HTMLElement);
  });

  it('ignores a drop that did not start from a handle', () => {
    dropOnRow(1);
    expect(formMethods.getValues('tags')).toEqual(['a', 'b', 'c']);
  });

  it('moves a row once per handle drag', () => {
    fireEvent.dragStart(getHandle(0));
    dropOnRow(2);
    expect(formMethods.getValues('tags')).toEqual(['b', 'c', 'a']);

    dropOnRow(1);
    expect(formMethods.getValues('tags')).toEqual(['b', 'c', 'a']);
  });

  it('forgets the dragged row when the drag is cancelled', () => {
    fireEvent.dragStart(getHandle(0));
    fireEvent.dragEnd(getHandle(0));
    dropOnRow(2);
    expect(formMethods.getValues('tags')).toEqual(['a', 'b', 'c']);
  });
});
