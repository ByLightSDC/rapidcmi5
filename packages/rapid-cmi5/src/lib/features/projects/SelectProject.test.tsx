import { act, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import courseBuilder from '../../state/store/courseBuilderReducer';
import repoManager from '../../state/store/repoManagerReducer';
import { GitContextProvider } from '../../state/session/GitContext';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import SelectProjectHomePage from './SelectProject';

const mockToast = jest.fn();
const mockSelection = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));
jest.mock('@mui/material', () => ({
  ...jest.requireActual('@mui/material'),
  useTheme: () => ({ gradients: {} }),
}));
jest.mock('../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));
jest.mock('./dialogs/DocumentationDialog', () => () => null);
jest.mock('./dialogs/RepositoryCompatibilityDialog', () => () => null);
jest.mock('./components/LoadingOverlay', () => () => null);
jest.mock('./components/ElectronSelection', () => () => null);
jest.mock('./components/WebAppSelection', () => (props: unknown) => {
  mockSelection(props);
  return null;
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

function renderProjects() {
  const fs = createNewFsInstance(false);
  let volume = new Volume();
  volume.mkdirSync('/inBrowser');
  fs.fs = createFsFromVolume(volume);
  // The browser publishes a sandbox only after all its files have been saved.
  const saving = new GitFS();
  fs.savesTogether = () => true;
  fs.inOneSave = async (_, work) => {
    const draft = Volume.fromJSON(volume.toJSON());
    saving.fs = createFsFromVolume(draft);
    const result = await work(saving);
    volume = draft;
    fs.fs = saving.fs;
    return result;
  };
  fs.isBrowserFsLoaded = true;
  jest.spyOn(fs, 'getRecentProjects').mockResolvedValue([]);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const write = jest
    .spyOn(saving, 'createFile')
    .mockRejectedValueOnce(new Error('Quota exceeded'));
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  render(
    <Provider store={store}>
      <GitContextProvider>
        <SelectProjectHomePage />
      </GitContextProvider>
    </Provider>,
  );
  const selection = () =>
    mockSelection.mock.calls[mockSelection.mock.calls.length - 1][0];
  const launch = () =>
    act(async () => {
      await selection().onOpenSandbox();
    });
  return { fs, write, store, launch, selection };
}

it('reports a failed sandbox write and clears the loading overlay', async () => {
  const { launch, selection, store } = renderProjects();
  await launch();
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ severity: 'error' }),
  );
  expect(selection().isSandboxLaunching).toBe(false);
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
});

it('retries an incomplete sandbox and preserves a completed one', async () => {
  const { launch, fs, write, store } = renderProjects();
  const git = new GitOperations(fs);
  await launch();
  expect(write).toHaveBeenCalledTimes(1);
  expect(await git.checkSandBox()).toBe(false);
  expect(await fs.fs.promises.readdir('/inBrowser')).toEqual([]);
  await launch();
  expect(await git.checkSandBox()).toBe(true);
  expect(store.getState().repoManager.fileState.selectedCourse?.basePath).toBe(
    'sandbox',
  );
  expect(mockToast).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(3);
  await launch();
  expect(write).toHaveBeenCalledTimes(3);
});
