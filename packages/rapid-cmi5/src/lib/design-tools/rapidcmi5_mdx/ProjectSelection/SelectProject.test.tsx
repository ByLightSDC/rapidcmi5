import { act, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import courseBuilder from '../../../redux/courseBuilderReducer';
import repoManager from '../../../redux/repoManagerReducer';
import { GitContextProvider } from '../../course-builder/GitViewer/session/GitContext';
import { GitOperations } from '../../course-builder/GitViewer/utils/gitOperations';
import { createNewFsInstance } from '../../course-builder/GitViewer/utils/gitFsInstance';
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
jest.mock('../../course-builder/GitViewer/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock('../modals/useRC5Prompts', () => ({ useRC5Prompts: () => ({}) }));
jest.mock('./Dialogs/DocumentationDialog', () => () => null);
jest.mock('./Dialogs/RepositoryCompatibilityDialog', () => () => null);
jest.mock('./Components/LoadingOverlay', () => () => null);
jest.mock('./Components/ElectronSelection', () => () => null);
jest.mock('./Components/WebAppSelection', () => (props: unknown) => {
  mockSelection(props);
  return null;
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

function renderProjects() {
  const fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(new Volume());
  fs.isBrowserFsLoaded = true;
  jest.spyOn(fs, 'getRecentProjects').mockResolvedValue([]);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const write = jest
    .spyOn(fs, 'createFile')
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
