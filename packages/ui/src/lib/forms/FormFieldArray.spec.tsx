import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReactElement } from 'react';
import { FieldValues, useForm, UseFormReturn } from 'react-hook-form';
import { Provider } from 'react-redux';

import { commonAppSlice } from '../redux/commonAppReducer';
import { lightTheme } from '../styles/muiTheme';
import { FormFieldArray } from './FormFieldArray';

let formMethods: UseFormReturn;

const TestForm = ({ errors = {} }: { errors?: object }) => {
  formMethods = useForm<FieldValues>({
    defaultValues: { tags: ['a', 'b', 'c'] },
  });
  return (
    <FormFieldArray
      allowReOrder={true}
      arrayFieldName="tags"
      defaultValues=""
      errors={errors}
      formMethods={formMethods}
    />
  );
};

const renderInApp = (form: ReactElement) => {
  const store = configureStore({
    reducer: { commonApp: commonAppSlice.reducer },
  });
  render(
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>{form}</ThemeProvider>
    </Provider>,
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
    renderInApp(<TestForm />);
    fireEvent.click(screen.getByTestId('reorder-button'));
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

describe('FormFieldArray error on the whole list', () => {
  const listError = { type: 'min', message: 'Add at least four tags' };

  // The form library stores an error on the whole list in either place,
  // depending on its release and on whether the list has rows.
  const places = [
    ['on the list errors', { tags: listError }],
    ['under the root key of the list errors', { tags: { root: listError } }],
  ] as const;

  it.each(places)('shows an error stored %s', (_place, errors) => {
    renderInApp(<TestForm errors={errors} />);

    expect(screen.getByText('Add at least four tags')).toBeTruthy();
  });

  it.each(places)(
    'keeps Add working with an error stored %s',
    (_place, errors) => {
      renderInApp(<TestForm errors={errors} />);

      const addButton = screen.getByRole('button', { name: 'Add' });
      expect(addButton.hasAttribute('disabled')).toBe(false);
      fireEvent.click(addButton);
      expect(formMethods.getValues('tags')).toEqual(['a', 'b', 'c', '']);
    },
  );

  it('disables Add while only a row has an error', () => {
    renderInApp(
      <TestForm errors={{ tags: [undefined, { message: 'Bad tag' }] }} />,
    );

    expect(
      screen.getByRole('button', { name: 'Add' }).hasAttribute('disabled'),
    ).toBe(true);
  });
});

it('removes only the selected row when two files share a name', () => {
  function Files() {
    const form = useForm<FieldValues>({
      defaultValues: {
        files: [{ name: 'notes' }, { name: 'picture' }, { name: 'notes' }],
      },
    });
    return (
      <FormFieldArray
        arrayFieldName="files"
        defaultValues={{ name: '' }}
        formMethods={form}
        errors={{}}
        arrayRenderItem={({ rowIndex }) => (
          <span>{form.getValues(`files.${rowIndex}.name`)}</span>
        )}
      />
    );
  }

  renderInApp(<Files />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
  expect(
    screen.getAllByText(/^(notes|picture)$/).map((row) => row.textContent),
  ).toEqual(['picture', 'notes']);
});
