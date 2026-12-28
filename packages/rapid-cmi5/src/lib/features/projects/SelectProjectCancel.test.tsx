import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import type { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { TestFolder } from '../../services/storage/test/folderHandle';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import { GitContextProvider } from '../../state/session/GitContext';
import { store } from '../../state/store/store';
import SelectProjectHomePage from './SelectProject';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToaster,
}));
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));
const mockSaved = new Map<string, unknown>();
let mockReadError: Error | undefined;
jest.mock('idb-keyval', () => ({
  get: async (key: string) => {
    if (mockReadError) throw mockReadError;
    return mockSaved.get(key);
  },
  getMany: async (keys: string[]) => keys.map((key) => mockSaved.get(key)),
  keys: async () => [...mockSaved.keys()],
}));

const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const aborted = () => new DOMException('Aborted', 'AbortError');
let folder: TestFolder;
let gitFs: GitFS;

beforeEach(async () => {
  mockToaster.mockClear();
  mockReadError = undefined;
  setWebLocks(createWebLocks());
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  folder = new TestFolder('Networks');
  folder.put('.git/HEAD', 'ref: refs/heads/main\n');
  mockSaved.set('courses/one', {
    id: 'one',
    name: folder.name,
    isValid: true,
    lastAccessed: '2026-01-01T00:00:00.000Z',
    dirHandle: folder.handle(),
  });
  window.showDirectoryPicker = jest.fn(() => Promise.reject(aborted()));
  gitFs = createNewFsInstance(false);
  render(
    <Provider store={store}>
      <ThemeProvider
        theme={createTheme({ gradients: {}, button: {} } as ThemeOptions)}
      >
        <GitContextProvider>
          <SelectProjectHomePage />
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
  await screen.findByText('Networks');
});

afterEach(async () => {
  await gitFs.closeStore('picked-folders');
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  jest.restoreAllMocks();
});

/** Waits until no work on the storage is left, so nothing can report later. */
const settle = () => act(() => gitFs.closeStore('picked-folders'));

it('says that a project was not opened when the read of its shortcut is aborted', async () => {
  mockReadError = aborted();
  await userEvent.click(screen.getByText('Networks'));
  await waitFor(() =>
    expect(mockToaster).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          'Open repository failed: The browser could not use its list of projects. Try again.',
        severity: 'error',
      }),
    ),
  );
});

it('says nothing when the author closes the folder picker', async () => {
  await userEvent.click(screen.getByTestId('open-repo-button'));
  await waitFor(() =>
    expect(window.showDirectoryPicker).toHaveBeenCalledTimes(1),
  );
  await settle();
  expect(mockToaster).not.toHaveBeenCalled();
});

it('says nothing when the author answers a question with Cancel', async () => {
  await userEvent.click(screen.getByText('Networks'));
  const dialog = await screen.findByTestId('repository-compatibility-dialog');
  await userEvent.click(within(dialog).getByText('Cancel'));
  await settle();
  expect(mockToaster).not.toHaveBeenCalled();
  expect(folder.files()).toEqual(['.git/HEAD']);
});
