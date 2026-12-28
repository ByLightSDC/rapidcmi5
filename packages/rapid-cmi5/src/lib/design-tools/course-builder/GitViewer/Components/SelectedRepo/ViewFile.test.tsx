import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';

import { Provider } from 'react-redux';

import { runFilesChange } from '../../../../../services/course/exclusiveSave';
import { filesChangingMessage } from '../../../../../services/course/messages';
import { hasUnsavedText } from '../../../../../services/storage/unsavedText';
import courseBuilder, {
  setIsChangingFiles,
} from '../../../../../state/store/courseBuilderReducer';
import repoManager, {
  setFileContent,
  setSelectedFile,
} from '../../../../../state/store/repoManagerReducer';
import ViewFile from './ViewFile';

interface MockEditorProps {
  value: string;
  options: { readOnly?: boolean };
  onChange: (value: string) => void;
}

jest.mock('monaco-editor', () => ({}));
// The code editor cannot be drawn here. Like the real one, this reports a text
// that is replaced while it is read-only as if the author had typed it.
jest.mock('@monaco-editor/react', () => {
  const { useEffect, useRef } = jest.requireActual('react');
  const Editor = ({ value, options, onChange }: MockEditorProps) => {
    const shown = useRef(value);
    const report = useRef(onChange);
    useEffect(() => {
      if (value !== shown.current && options.readOnly) report.current(value);
      shown.current = value;
    }, [value]);
    useEffect(() => {
      report.current = onChange;
    });
    return (
      <textarea
        value={value}
        readOnly={options.readOnly}
        onChange={({ target }) => onChange(target.value)}
      />
    );
  };
  return { Editor };
});

const openFile = async () => {
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  store.dispatch(setSelectedFile('course/slide.md'));
  store.dispatch(setFileContent({ content: 'First', type: 'string' }));
  render(
    <Provider store={store}>
      <ThemeProvider theme={createTheme()}>
        <ViewFile />
      </ThemeProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'First'),
  );
  return store;
};
const saveButton = () => screen.getByRole('button', { name: 'Save' });

it('does not count the text that a pull brings as unsaved', async () => {
  const store = await openFile();

  act(() => {
    store.dispatch(setIsChangingFiles(true));
  });
  act(() => {
    store.dispatch(setFileContent({ content: 'Remote', type: 'string' }));
  });
  act(() => {
    store.dispatch(setIsChangingFiles(false));
  });

  expect(screen.getByRole('textbox')).toHaveProperty('value', 'Remote');
  expect(hasUnsavedText()).toBe(false);
  expect(saveButton()).toHaveProperty('disabled', true);
});

it('keeps a text as unsaved when its save is refused', async () => {
  const store = await openFile();
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Typed' } });

  await act(() =>
    runFilesChange(async () => {
      fireEvent.click(saveButton());
    }),
  );

  expect(alert).toHaveBeenCalledWith(filesChangingMessage);
  expect(store.getState().repoManager.fileState.fileContent).toBe('First');
  expect(hasUnsavedText()).toBe(true);
  expect(saveButton()).toHaveProperty('disabled', false);
});
