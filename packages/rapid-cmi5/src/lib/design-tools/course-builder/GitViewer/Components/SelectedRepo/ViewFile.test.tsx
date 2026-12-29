import { useContext } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { createFsFromVolume, Volume } from 'memfs';

import { Provider } from 'react-redux';

import { FileStepProvider } from '../../../../../app/leaveStep';
import {
  runFilesChange,
  runUpload,
} from '../../../../../services/course/exclusiveSave';
import { filesChangingMessage } from '../../../../../services/course/messages';
import { createNewFsInstance } from '../../../../../services/storage/gitFsInstance';
import { hasUnsavedText } from '../../../../../services/storage/unsavedText';
import { GitContext } from '../../../../../state/session/GitContext';
import courseBuilder, {
  setIsChangingFiles,
} from '../../../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  recalculateFileTree,
  setCurrentRepo,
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

/** Writes nothing, but is refused as the save of the project is. */
const save = jest.fn((): Promise<void> => runUpload(async () => undefined));

const Project = ({ children }: { children: JSX.Element }) => (
  <GitContext.Provider
    value={{ ...useContext(GitContext), handleUpdateFile: save }}
  >
    {children}
  </GitContext.Provider>
);

const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };

const openFile = async () => {
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  store.dispatch(setCurrentRepo(repo));
  store.dispatch(setSelectedFile('course/slide.md'));
  store.dispatch(setFileContent({ content: 'First', type: 'string' }));
  render(
    <Provider store={store}>
      <ThemeProvider theme={createTheme()}>
        <Project>
          <FileStepProvider>
            <ViewFile />
          </FileStepProvider>
        </Project>
      </ThemeProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'First'),
  );
  return store;
};
const saveButton = () => screen.getByRole('button', { name: 'Save' });

afterEach(() => jest.restoreAllMocks());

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
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Typed' } });

  await act(() =>
    runFilesChange(async () => {
      fireEvent.click(saveButton());
    }),
  );

  expect(screen.getByRole('alert').textContent).toBe(filesChangingMessage);
  expect(store.getState().repoManager.fileState.fileContent).toBe('First');
  expect(hasUnsavedText()).toBe(true);
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.getByRole('textbox')).toHaveProperty('value', 'Typed');
  expect(saveButton()).toHaveProperty('disabled', false);
});

it('cannot be edited while files of the project change', async () => {
  const store = await openFile();
  const isReadOnly = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox').readOnly;

  expect(isReadOnly()).toBe(false);
  act(() => {
    store.dispatch(setIsChangingFiles(true));
  });
  expect(isReadOnly()).toBe(true);
});

it('does not count a text as unsaved once the file holds it', async () => {
  const store = await openFile();
  const field = screen.getByRole('textbox');
  fireEvent.change(field, { target: { value: 'Typed' } });
  expect(hasUnsavedText()).toBe(true);

  act(() => {
    store.dispatch(setFileContent({ content: 'Typed', type: 'string' }));
  });
  expect(hasUnsavedText()).toBe(false);

  act(() => {
    store.dispatch(setFileContent({ content: 'Remote', type: 'string' }));
  });
  expect(field).toHaveProperty('value', 'Remote');
});

it.each([
  ['has its old text', 'First'],
  ['holds a part of the new text', 'Ty'],
  ['is gone', null],
])(
  'keeps the unsaved text in a refresh after a failed save when the file %s',
  async (_state, left) => {
    const path = '/inBrowser/repo/course/slide.md';
    const volume = Volume.fromJSON({ [path]: 'First' });
    const fs = createNewFsInstance(false);
    fs.fs = createFsFromVolume(volume);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(fs.fs.promises, 'writeFile').mockImplementation(async () => {
      if (left === null) volume.unlinkSync(path);
      else volume.writeFileSync(path, left);
      throw new Error('The disk is full.');
    });
    save.mockImplementationOnce(() =>
      fs.updateFile(repo, 'course/slide.md', 'Typed'),
    );
    const store = await openFile();
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Typed' },
    });
    fireEvent.click(saveButton());
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The disk is full.',
    );
    fireEvent.click(screen.getByText('Cancel'));

    await act(() => store.dispatch(recalculateFileTree(repo)).unwrap());

    expect(
      store.getState().repoManager.fileState.directoryTree.map(({ id }) => id),
    ).toContain('course');
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'Typed');
    expect(hasUnsavedText()).toBe(true);
    expect(saveButton()).toHaveProperty('disabled', false);
  },
);
